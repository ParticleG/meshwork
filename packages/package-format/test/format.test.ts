import { describe, expect, test } from "bun:test";
import { Buffer } from "node:buffer";
import { zipSync } from "fflate";
import {
  packNmesh,
  validateNmeshArchive,
  validateNmeshManifest,
  type NmeshGameAuthorManifest,
  type NmeshResourceAuthorManifest
} from "../src/index.js";
import { readStrictZip, writeStoreZip } from "../src/zip.js";

const encoder = new TextEncoder();
function author(): NmeshGameAuthorManifest {
  return {
    formatVersion: 1,
    apiVersion: 1,
    coreSemanticsVersion: 2,
    package: {
      id: "@fixture/rules-only-game",
      version: "0.2.0",
      kind: "game",
      title: "Rules-only game"
    },
    compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
    dependencies: [
      { id: "@meshwork/rules-disk-flipping", range: "^0.1.0", role: "rules" }
    ],
    game: {
      gameId: "disk-flipping",
      rules: "@meshwork/rules-disk-flipping",
      config: "game/config.json",
      topology: "square",
      defaultResources: []
    }
  };
}
const config = () =>
  encoder.encode(
    '{"mode":"local-two-player","players":["dark","light"],"schemaVersion":1}'
  );

describe("deterministic authoring", () => {
  test("repeated independent inputs produce identical bytes and identities", async () => {
    const first = await packNmesh({
      manifest: author(),
      files: { "game/config.json": config() }
    });
    const second = await packNmesh({
      manifest: author(),
      files: { "game/config.json": config() }
    });
    expect(first.bytes).toEqual(second.bytes);
    expect(first.packageDigest).toBe(second.packageDigest);
    expect(first.archiveDigest).toBe(second.archiveDigest);
    expect(first.archiveDigest).not.toBe(first.packageDigest);
    const validated = await validateNmeshArchive(first.bytes);
    expect(validated.manifest.package.id).toBe("@fixture/rules-only-game");
    expect(validated.entries["game/config.json"]).toEqual(config());
    expect(Object.isFrozen(validated.manifest)).toBe(true);
    expect(Object.isFrozen(validated.payloads["game/config.json"])).toBe(true);
  });

  test("stores only payloads whose level-9 DEFLATE ratio exceeds the archive limit", async () => {
    const padding = "a".repeat(20_000);
    const payload = encoder.encode(JSON.stringify({ padding }));
    const packed = await packNmesh({
      manifest: author(),
      files: { "game/config.json": payload }
    });
    const validated = await validateNmeshArchive(packed.bytes);
    expect(
      readStrictZip(packed.bytes).find(
        entry => entry.path === "game/config.json"
      )?.method
    ).toBe(0);
    expect(validated.entries["game/config.json"]).toEqual(payload);
    expect(validated.payloads["game/config.json"]).toEqual({ padding });
    expect(validated.manifest.package.id).toBe("@fixture/rules-only-game");
    expect(validated.packageDigest).toBe(packed.packageDigest);
  });

  test("snapshots author inputs before asynchronous observation", async () => {
    const manifest = author();
    const bytes = config();
    const pending = packNmesh({
      manifest,
      files: { "game/config.json": bytes }
    });
    Object.assign(manifest.package, { title: "mutated" });
    bytes.fill(0);
    const packed = await pending;
    expect(packed.manifest.package.title).toBe("Rules-only game");
    expect(
      (await validateNmeshArchive(packed.bytes)).payloads["game/config.json"]
    ).toEqual({
      mode: "local-two-player",
      players: ["dark", "light"],
      schemaVersion: 1
    });
  });

  test("copies Node Buffer inputs instead of retaining shared slice views", async () => {
    const payloadBuffer = Buffer.from(config());
    const packPromise = packNmesh({
      manifest: author(),
      files: { "game/config.json": payloadBuffer }
    });
    payloadBuffer.fill(0);
    const packed = await packPromise;
    const archiveBuffer = Buffer.from(packed.bytes);
    const validationPromise = validateNmeshArchive(archiveBuffer);
    archiveBuffer.fill(0);
    const validated = await validationPromise;
    expect(validated.entries["game/config.json"]).toEqual(config());
    expect(validated.payloads["game/config.json"]).toEqual({
      mode: "local-two-player",
      players: ["dark", "light"],
      schemaVersion: 1
    });
  });

  test.each([
    ["high", "\ud800"],
    ["low", "\udc00"]
  ] as const)(
    "rejects a lone %s surrogate in an author package title",
    async (_, title) => {
      const base = author();
      await expect(
        packNmesh({
          manifest: {
            ...base,
            package: { ...base.package, title }
          },
          files: { "game/config.json": config() }
        })
      ).rejects.toThrow("package.title contains an unpaired UTF-16 surrogate");
    }
  );

  test.each([
    ["assets", "constructor", "resources/board.png"],
    ["locales", "prototype", "resources/en.json"]
  ] as const)(
    "rejects unsafe resource.%s author key %s",
    async (map, key, filePath) => {
      const manifest: NmeshResourceAuthorManifest = {
        formatVersion: 1,
        apiVersion: 1,
        coreSemanticsVersion: 2,
        package: {
          id: "@fixture/unsafe-resource-key",
          version: "0.1.0",
          kind: "resource",
          title: "Unsafe resource key"
        },
        compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
        dependencies: [],
        resource: {
          contracts: ["@meshwork/rules-disk-flipping/v1"],
          assets: map === "assets" ? { [key]: filePath } : {},
          locales: map === "locales" ? { [key]: filePath } : {}
        }
      };
      const payload =
        map === "assets" ? new Uint8Array([0]) : encoder.encode("{}");
      await expect(
        packNmesh({
          manifest,
          files: { [filePath]: payload }
        })
      ).rejects.toThrow(`resource.${map} has invalid key ${key}`);
    }
  );

  test("rejects missing, extra, forbidden, and traversing content", async () => {
    await expect(
      packNmesh({
        manifest: author(),
        files: { "game/other.json": encoder.encode("{}") }
      })
    ).rejects.toThrow("does not reference");
    await expect(
      packNmesh({
        manifest: author(),
        files: {
          "game/config.json": config(),
          "game/extra.json": encoder.encode("{}")
        }
      })
    ).rejects.toThrow("exhaustively");
    await expect(
      packNmesh({
        manifest: author(),
        files: { "game/config.js": encoder.encode("export default 1") }
      })
    ).rejects.toThrow("forbidden or unsupported");
    await expect(
      packNmesh({
        manifest: author(),
        files: { "game/../config.json": config() }
      })
    ).rejects.toThrow("normalized ASCII path");
  });
});

describe("strict validation", () => {
  test("rejects unknown manifest fields and mismatched kind roots", () => {
    const complete = {
      ...author(),
      files: {
        "game/config.json": {
          sha256: `sha256:${"0".repeat(64)}`,
          bytes: 2,
          mediaType: "application/json"
        }
      },
      surprise: true
    };
    expect(() => validateNmeshManifest(complete)).toThrow(
      "unknown field surprise"
    );
    const { surprise: ignored, ...knownFields } = complete;
    expect(ignored).toBe(true);
    expect(() =>
      validateNmeshManifest({
        ...knownFields,
        package: { ...knownFields.package, kind: "rules" }
      })
    ).toThrow("matching package.kind");
  });

  test("rejects duplicate JSON keys in manifest and payload", async () => {
    const duplicateManifest = encoder.encode(
      '{"formatVersion":1,"formatVersion":1}'
    );
    const archive = writeStoreZip([
      { path: "manifest.json", bytes: duplicateManifest }
    ]);
    await expect(validateNmeshArchive(archive)).rejects.toThrow(
      "duplicate object key"
    );
    const invalidPayload = encoder.encode('{"x":1,"x":2}');
    await expect(
      packNmesh({
        manifest: author(),
        files: { "game/config.json": invalidPayload }
      })
    ).rejects.toThrow("duplicate object key");
  });

  test("detects archive corruption and input mutation cannot alter results", async () => {
    const packed = await packNmesh({
      manifest: author(),
      files: { "game/config.json": config() }
    });
    const stablePromise = validateNmeshArchive(packed.bytes);
    packed.bytes.fill(0);
    const stable = await stablePromise;
    expect(stable.manifest.package.version).toBe("0.2.0");
    const corrupted = stable.entries["game/config.json"]!.slice();
    corrupted[0] = corrupted[0]! ^ 1;
    const invalid = writeStoreZip([
      {
        path: "manifest.json",
        bytes: encoder.encode(JSON.stringify(stable.manifest))
      },
      { path: "game/config.json", bytes: corrupted }
    ]);
    await expect(validateNmeshArchive(invalid)).rejects.toThrow(
      "SHA-256 mismatch"
    );
  });

  test("accepts DEFLATE archives and pack output uses deterministic DEFLATE", async () => {
    const packed = await packNmesh({
      manifest: author(),
      files: { "game/config.json": config() }
    });
    const validated = await validateNmeshArchive(packed.bytes);
    const deflated = zipSync(
      {
        "manifest.json": encoder.encode(JSON.stringify(validated.manifest)),
        "game/config.json": config()
      },
      { level: 6 }
    );
    expect((await validateNmeshArchive(deflated)).packageDigest).toBe(
      packed.packageDigest
    );
    expect(
      new DataView(
        packed.bytes.buffer,
        packed.bytes.byteOffset,
        packed.bytes.byteLength
      ).getUint16(8, true)
    ).toBe(8);
  });
});
