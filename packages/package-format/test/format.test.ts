import { describe, expect, test } from "bun:test";
import { Buffer } from "node:buffer";
import {
  NMESH_CODE_MAX_BYTES,
  computePackageDigest,
  packNmesh,
  validateNmeshArchive,
  type NmeshAuthorManifest
} from "../src/index.js";
import { readStrictZip } from "../src/zip.js";
import { encoder, packageDescriptor, wasmHeader } from "./archive-fixtures.js";

function application(): NmeshAuthorManifest {
  const descriptor = packageDescriptor("application");
  return {
    ...descriptor,
    package: { ...descriptor.package, title: "Fixture" }
  };
}

const code = () => encoder.encode("export const value = '✓';");

describe("deterministic authoring", () => {
  test("canonicalizes dependency, origin and file order before packing", async () => {
    const a = { id: "@fixture/a", version: "2.0.0" };
    const b = { id: "@fixture/b", version: "1.0.0" };
    const one = "https://example.test";
    const two = "http://localhost:8080";
    const first = await packNmesh({
      manifest: {
        ...application(),
        dependencies: { a, b },
        permissions: { network: [one, two], userData: true }
      },
      files: { "main.js": code(), "lib/data.json": encoder.encode("[]") }
    });
    const second = await packNmesh({
      manifest: {
        ...application(),
        dependencies: { b, a },
        permissions: { userData: true, network: [two, one] }
      },
      files: { "lib/data.json": encoder.encode("[]"), "main.js": code() }
    });
    expect(first.bytes).toEqual(second.bytes);
    expect(first.packageDigest).toBe(second.packageDigest);
    expect(first.archiveDigest).toBe(second.archiveDigest);
    expect(first.archiveDigest).not.toBe(first.packageDigest);
    const validated = await validateNmeshArchive(first.bytes);
    expect(validated.manifest.package.id).toBe("@fixture/application");
    expect(validated.entries["main.js"]).toEqual(code());
    expect(validated.entries["nmesh.json"]).toBeUndefined();
    expect(validated.entries["manifest.json"]).toBeUndefined();
    expect(validated.manifest.files["main.js"]?.mediaType).toBe(
      "text/javascript"
    );
    expect(computePackageDigest(validated.manifest)).toBe(first.packageDigest);
    expect(validated.packageDigest).toBe(first.packageDigest);
    expect(validated.archiveDigest).toBe(first.archiveDigest);
  });

  test("uses DEFLATE except for entries that would exceed the ZIP ratio limit", async () => {
    const padding = "a".repeat(20_000);
    const payload = encoder.encode(JSON.stringify({ padding }));
    const packed = await packNmesh({
      manifest: application(),
      files: { "main.js": code(), "data.json": payload }
    });
    const entries = readStrictZip(packed.bytes);
    expect(entries.find(entry => entry.path === "data.json")?.method).toBe(0);
    expect(entries.find(entry => entry.path === "main.js")?.method).toBe(8);
    const validated = await validateNmeshArchive(packed.bytes);
    expect(validated.entries["data.json"]).toEqual(payload);
    expect(validated.payloads["data.json"]).toEqual({ padding });
    expect(Object.isFrozen(validated.payloads["data.json"])).toBe(true);
  });

  test("packs generated modules with long DEFLATE back-references", async () => {
    const moves = Array.from({ length: 12 }, (_, i) => ({
      from: { x: i, y: i + 1 },
      to: { x: i + 1, y: i }
    }));
    for (const count of [6, 12]) {
      const table = JSON.stringify(moves.slice(0, count));
      const bytes = encoder.encode(
        `const home = ${table};\nconst away = ${table};\nexport { home, away };\n`
      );
      const packed = await packNmesh({
        manifest: application(),
        files: { "main.js": bytes }
      });
      const entry = readStrictZip(packed.bytes).find(
        entry => entry.path === "main.js"
      );
      expect(entry?.method).toBe(8);
      expect(entry?.bytes).toEqual(bytes);
    }
  });

  test("packs WebAssembly executable entries without treating them as text", async () => {
    const packed = await packNmesh({
      manifest: packageDescriptor("application", "main.wasm"),
      files: { "main.wasm": wasmHeader }
    });
    const app = await validateNmeshArchive(packed.bytes);
    expect(app.entries["main.wasm"]).toEqual(wasmHeader);
    expect(app.manifest.files["main.wasm"]?.mediaType).toBe("application/wasm");
  });

  test("snapshots author inputs before asynchronous observation", async () => {
    const dependency = { id: "@fixture/assets", version: "1.0.0" };
    const network = ["https://example.test"];
    const manifest = {
      ...application(),
      dependencies: { assets: dependency },
      permissions: { network }
    };
    const bytes = code();
    const pending = packNmesh({ manifest, files: { "main.js": bytes } });
    Object.assign(manifest.package, { title: "mutated" });
    dependency.version = "2.0.0";
    network.pop();
    bytes.fill(0);

    const packed = await pending;
    expect(packed.manifest.package.title).toBe("Fixture");
    expect(packed.manifest.dependencies.assets?.version).toBe("1.0.0");
    expect(packed.manifest.permissions?.network).toEqual([
      "https://example.test"
    ]);
    expect(
      (await validateNmeshArchive(packed.bytes)).entries["main.js"]
    ).toEqual(code());
  });

  test("copies Node Buffer inputs instead of retaining shared slice views", async () => {
    const payload = Buffer.from(code());
    const packPromise = packNmesh({
      manifest: application(),
      files: { "main.js": payload }
    });
    payload.fill(0);
    const packed = await packPromise;
    const archive = Buffer.from(packed.bytes);
    const validation = validateNmeshArchive(archive);
    archive.fill(0);
    expect((await validation).entries["main.js"]).toEqual(code());
  });

  test("rejects author file metadata and v1 manifests", async () => {
    const files = { "main.js": code() };
    const invalid = { ...application(), files: {} };
    await expect(packNmesh({ manifest: invalid, files })).rejects.toThrow(
      "unknown field files"
    );
    const legacy = { ...application(), formatVersion: 1 };
    await expect(
      packNmesh({ manifest: legacy as unknown as NmeshAuthorManifest, files })
    ).rejects.toThrow("unsupported format version");
  });

  test("rejects missing entries, forbidden media, unsafe paths and invalid payloads", async () => {
    const manifest = application();
    await expect(
      packNmesh({ manifest, files: { "other.js": code() } })
    ).rejects.toThrow("does not reference a listed file");
    await expect(
      packNmesh({ manifest, files: { "main.js": code(), "module.ts": code() } })
    ).rejects.toThrow("forbidden or unsupported media");
    await expect(
      packNmesh({
        manifest,
        files: { "main.js": code(), "../escape.js": code() }
      })
    ).rejects.toThrow("normalized ASCII path");
    await expect(
      packNmesh({
        manifest,
        files: { "main.js": new Uint8Array(NMESH_CODE_MAX_BYTES + 1) }
      })
    ).rejects.toThrow("media size quota");
    await expect(
      packNmesh({
        manifest,
        files: {
          "main.js": code(),
          "data.json": encoder.encode('{"x":1,"x":2}')
        }
      })
    ).rejects.toThrow("duplicate object key");
  });
});
