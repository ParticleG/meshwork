import { describe, expect, test } from "bun:test";
import {
  NMESH_CODE_MAX_BYTES,
  NMESH_IMAGE_MAX_BYTES,
  NMESH_JSON_MAX_BYTES,
  NMESH_MAX_DEPENDENCIES,
  NMESH_MAX_FILES,
  NMESH_MAX_NETWORK_ORIGINS,
  NMESH_MAX_ORIGIN_BYTES,
  NMESH_MAX_PATH_BYTES,
  NMESH_MAX_SPECIFIER_BYTES,
  computePackageDigest,
  validateNmeshManifest,
  type NmeshEntry,
  type NmeshFile,
  type NmeshManifest,
  type NmeshMediaType,
  type NmeshPackageKind
} from "../src/index.js";
import { packageDescriptor } from "./archive-fixtures.js";

const HASH = `sha256:${"a".repeat(64)}` as const;

function file(mediaType: NmeshMediaType, bytes = 8): NmeshFile {
  return { sha256: HASH, bytes, mediaType };
}

function complete(
  kind: NmeshPackageKind = "application",
  entry: NmeshEntry = kind === "assets" ? "data.json" : "main.js"
): NmeshManifest {
  const mediaType =
    entry === "main.js"
      ? "text/javascript"
      : entry === "main.wasm"
        ? "application/wasm"
        : "application/json";
  return {
    ...packageDescriptor(kind, entry),
    files: { [entry]: file(mediaType) }
  };
}

describe(".nmesh v2 manifest", () => {
  test("checks executable and asset entry kinds and deeply freezes the manifest", () => {
    for (const kind of ["application", "lib", "template"] as const) {
      for (const entry of ["main.js", "main.wasm"] as const) {
        const value = complete(kind, entry);
        const validated = validateNmeshManifest({
          ...value,
          dependencies: { shared: { id: "@other/lib", version: "0.9.0" } },
          permissions: { network: ["https://example.test"], userData: false }
        });
        expect(validated.entry).toBe(entry);
        expect(validated.package.kind).toBe(kind);
        for (const field of [
          validated,
          validated.package,
          validated.dependencies,
          validated.dependencies.shared,
          validated.permissions,
          validated.permissions?.network,
          validated.files,
          validated.files[entry]
        ])
          expect(Object.isFrozen(field)).toBe(true);
        expect(computePackageDigest(validated)).toMatch(
          /^sha256:[0-9a-f]{64}$/
        );
      }
    }
    expect(validateNmeshManifest(complete("assets")).entry).toBe("data.json");
    expect(() => validateNmeshManifest(complete("assets", "main.js"))).toThrow(
      "invalid entry for assets"
    );
    expect(() =>
      validateNmeshManifest(complete("application", "data.json"))
    ).toThrow("invalid entry for application");
  });

  test("rejects version 1 and undeclared shape including legacy fields", () => {
    const base = complete();
    expect(() => validateNmeshManifest({ ...base, formatVersion: 1 })).toThrow(
      "unsupported format version"
    );
    expect(() => validateNmeshManifest({ ...base, compatibility: {} })).toThrow(
      "unknown field compatibility"
    );
    expect(() =>
      validateNmeshManifest({
        ...base,
        package: { ...base.package, kind: "rules" }
      })
    ).toThrow("package.kind is unsupported");
    expect(() =>
      validateNmeshManifest({
        ...base,
        package: { ...base.package, description: "legacy metadata" }
      })
    ).toThrow("unknown field description");
    expect(() => validateNmeshManifest({ ...base, dependencies: [] })).toThrow(
      "dependencies must be an object"
    );
  });

  test("enforces package IDs, exact versions and title limits", () => {
    const base = complete();
    for (const id of ["fixture/name", "@Fixture/name", "@fixture/-name"])
      expect(() =>
        validateNmeshManifest({ ...base, package: { ...base.package, id } })
      ).toThrow("package ID");
    for (const version of [
      "01.0.0",
      "1.2",
      "1.2.3-beta",
      "9007199254740992.0.0"
    ])
      expect(() =>
        validateNmeshManifest({
          ...base,
          package: { ...base.package, version }
        })
      ).toThrow("exact safe major.minor.patch");
    const title = "🍏".repeat(32);
    expect(
      validateNmeshManifest({ ...base, package: { ...base.package, title } })
        .package.title
    ).toBe(title);
    expect(() =>
      validateNmeshManifest({
        ...base,
        package: { ...base.package, title: `${title}x` }
      })
    ).toThrow("at most 128 UTF-8 bytes");
    for (const invalid of ["\ud800", "\udc00", "x\ud800"])
      expect(() =>
        computePackageDigest({
          ...base,
          package: { ...base.package, title: invalid }
        })
      ).toThrow("unpaired UTF-16 surrogate");
  });

  test("validates exact dependency coordinates and supports aliases", () => {
    const base = complete();
    const ref = { id: base.package.id, version: "0.1.0" };
    const dependencies = { alias: ref, "@fixture/some-name": ref };
    const validated = validateNmeshManifest({ ...base, dependencies });
    expect(validated.dependencies).toEqual(dependencies);
    expect(validated.dependencies.toString).toBeUndefined();
    expect(() =>
      validateNmeshManifest({
        ...base,
        dependencies: { alias: { ...ref, version: "^1.0.0" } }
      })
    ).toThrow("exact safe major.minor.patch");
    expect(() =>
      validateNmeshManifest({
        ...base,
        dependencies: { alias: { ...ref, range: "1.0.0" } }
      })
    ).toThrow("unknown field range");
    expect(() =>
      validateNmeshManifest({
        ...base,
        dependencies: { alias: { ...ref, version: base.package.version } }
      })
    ).toThrow("cannot target its own package coordinate");
    for (const alias of [
      "",
      "__proto__",
      "constructor",
      "prototype",
      "./local",
      "/absolute",
      "some/../local",
      "node:fs",
      "https://example.test/lib",
      "a".repeat(NMESH_MAX_SPECIFIER_BYTES + 1)
    ]) {
      expect(() =>
        validateNmeshManifest({ ...base, dependencies: { [alias]: ref } })
      ).toThrow("invalid dependency import specifier");
    }
    const tooMany = Object.fromEntries(
      Array.from({ length: NMESH_MAX_DEPENDENCIES + 1 }, (_, i) => [
        `d${i}`,
        ref
      ])
    );
    expect(() =>
      validateNmeshManifest({ ...base, dependencies: tooMany })
    ).toThrow("dependencies cannot exceed");
  });

  test("restricts permissions to canonical bounded origins and booleans", () => {
    const base = complete();
    const network = [
      "https://example.test",
      "http://localhost:3000",
      "http://127.0.0.1:5000",
      "https://example.test:8443"
    ];
    const parsed = validateNmeshManifest({
      ...base,
      permissions: { network, userData: true }
    });
    expect(parsed.permissions).toEqual({
      network: [...network].sort(),
      userData: true
    });
    for (const origin of [
      "http://example.test",
      "http://localhost.example.test",
      "http://[::1]:3000",
      "https://*.example.test",
      "https://user:secret@example.test",
      "https://example.test/",
      "https://example.test/path",
      "https://example.test?x=1",
      "https://example.test#fragment",
      "https://example.test:443",
      "https://EXAMPLE.TEST",
      "https://example.test\\outside",
      "null"
    ])
      expect(() =>
        validateNmeshManifest({ ...base, permissions: { network: [origin] } })
      ).toThrow("canonical HTTPS or local HTTP origin");
    expect(() =>
      validateNmeshManifest({
        ...base,
        permissions: {
          network: ["https://example.test", "https://example.test"]
        }
      })
    ).toThrow("duplicate network origin");
    expect(() =>
      validateNmeshManifest({
        ...base,
        permissions: { network: new Array(NMESH_MAX_NETWORK_ORIGINS + 1) }
      })
    ).toThrow("origins");
    expect(() =>
      validateNmeshManifest({
        ...base,
        permissions: {
          network: [`https://${"x".repeat(NMESH_MAX_ORIGIN_BYTES)}`]
        }
      })
    ).toThrow("UTF-8 bytes");
    expect(() =>
      validateNmeshManifest({ ...base, permissions: { userData: "true" } })
    ).toThrow("userData must be a boolean");
    expect(() =>
      validateNmeshManifest({ ...base, permissions: { filesystem: true } })
    ).toThrow("unknown field filesystem");
  });

  test("enforces listed paths, compatible media, and file quotas", () => {
    const app = complete();
    const assets = complete("assets");
    for (const path of [
      "data/../extra.json",
      "mods\\extra.json",
      "/extra.json",
      `${"x".repeat(NMESH_MAX_PATH_BYTES)}.json`
    ])
      expect(() =>
        validateNmeshManifest({
          ...app,
          files: { ...app.files, [path]: file("application/json") }
        })
      ).toThrow("normalized ASCII path");
    for (const path of ["manifest.json", "NMESH.json"])
      expect(() =>
        validateNmeshManifest({
          ...app,
          files: { ...app.files, [path]: file("application/json") }
        })
      ).toThrow("reserved manifest path");
    expect(() =>
      validateNmeshManifest({
        ...app,
        files: { "other.js": file("text/javascript") }
      })
    ).toThrow("does not reference a listed file");
    expect(() =>
      validateNmeshManifest({
        ...assets,
        files: { ...assets.files, "mods/helper.js": file("text/javascript") }
      })
    ).toThrow("unsupported media for assets");
    expect(() =>
      validateNmeshManifest({
        ...assets,
        files: { ...assets.files, "Data.json": file("application/json") }
      })
    ).toThrow("case-colliding file path");
    for (const [base, path, metadata] of [
      [app, "main.js", file("text/javascript", NMESH_CODE_MAX_BYTES + 1)],
      [app, "nested.json", file("application/json", NMESH_JSON_MAX_BYTES + 1)],
      [assets, "board.png", file("image/png", NMESH_IMAGE_MAX_BYTES + 1)]
    ] as const)
      expect(() =>
        validateNmeshManifest({
          ...base,
          files: { ...base.files, [path]: metadata }
        })
      ).toThrow("media size quota");
    const tooMany = Object.fromEntries(
      Array.from({ length: NMESH_MAX_FILES }, (_, i) => [
        `f${i}.js`,
        file("text/javascript")
      ])
    );
    expect(() =>
      validateNmeshManifest({ ...app, files: { ...app.files, ...tooMany } })
    ).toThrow("files must contain between");
    const tooLarge = Object.fromEntries(
      Array.from({ length: 16 }, (_, i) => [
        `f${i}.js`,
        file("text/javascript", NMESH_CODE_MAX_BYTES)
      ])
    );
    expect(() =>
      validateNmeshManifest({ ...app, files: { ...app.files, ...tooLarge } })
    ).toThrow("package size quota");
  });
});
