import { describe, expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import {
  NMESH_SETTING_CATEGORIES,
  NMESH_SETTINGS_MAX_KEYS,
  checkSettingValue,
  packNmesh,
  validateNmeshArchive,
  validateNmeshManifest,
  type NmeshAuthorManifest,
  type NmeshEntry,
  type NmeshFile,
  type NmeshManifest,
  type NmeshMediaType,
  type NmeshPackageKind,
  type NmeshSettingSpec
} from "../src/index.js";
import { encoder, packageDescriptor } from "./archive-fixtures.js";

const HASH = `sha256:${"a".repeat(64)}` as const;

function file(mediaType: NmeshMediaType, bytes = 8): NmeshFile {
  return { sha256: HASH, bytes, mediaType };
}

function manifest(
  settings: unknown,
  extraFiles: Record<string, NmeshFile> = {},
  kind: NmeshPackageKind = "application",
  entry: NmeshEntry = kind === "assets" ? "data.json" : "main.js"
): Record<string, unknown> {
  const mediaType =
    entry === "main.js"
      ? "text/javascript"
      : entry === "main.wasm"
        ? "application/wasm"
        : "application/json";
  return {
    ...packageDescriptor(kind, entry),
    ...(settings === undefined ? {} : { settings }),
    files: { [entry]: file(mediaType), ...extraFiles }
  };
}

function one(
  value: Record<string, unknown>,
  extraFiles?: Record<string, NmeshFile>
): NmeshManifest {
  return validateNmeshManifest(manifest({ value }, extraFiles));
}

function spec(type: string, fields: Record<string, unknown>) {
  return { type, label: "Value", category: "gameplay", ...fields };
}

const boolean = spec("boolean", { default: true });
const integer = spec("integer", { minimum: 0, maximum: 10, default: 4 });
const number = spec("number", { minimum: 0, maximum: 1, default: 0.5 });
const string = spec("string", { maxLength: 8, default: "abc" });
const choice = spec("choice", {
  options: [
    { value: "a", label: "A" },
    { value: "b", label: "B" },
    { value: "c", label: "C" }
  ],
  minItems: 1,
  maxItems: 1,
  default: ["a"]
});
const json = spec("json", { maxBytes: 64, default: { b: 1, a: [true] } });
const image = spec("image", { maxBytes: 64, maxWidth: 4, maxHeight: 4 });
const binary = spec("binary", { maxBytes: 64 });

function accepts(value: Record<string, unknown>): void {
  expect(() => one(value)).not.toThrow();
}

function rejectsSpec(value: Record<string, unknown>, message: string): void {
  expect(() => one(value)).toThrow(message);
}

function png(width = 1, height = 1): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48,
    0x44, 0x52
  ]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

describe("application ABI", () => {
  test("requires a bounded integer ABI on applications only", () => {
    const base = manifest(undefined);
    for (const abi of [1, 2, 65_535])
      expect(validateNmeshManifest({ ...base, abi }).abi).toBe(abi);
    const missing = { ...base };
    delete missing.abi;
    expect(() => validateNmeshManifest(missing)).toThrow("abi must be");
    for (const abi of [0, -1, 65_536, 1.5, "2", null])
      expect(() => validateNmeshManifest({ ...base, abi })).toThrow(
        "abi must be"
      );
    for (const kind of ["lib", "template", "assets"] as const) {
      const other = manifest(undefined, {}, kind);
      expect(validateNmeshManifest(other).abi).toBeUndefined();
      expect(() => validateNmeshManifest({ ...other, abi: 2 })).toThrow(
        "abi is only allowed for application packages"
      );
    }
  });
});

describe("package settings declaration", () => {
  test("exports the category list and key limit", () => {
    expect(NMESH_SETTING_CATEGORIES).toEqual([
      "gameplay",
      "controls",
      "display",
      "audio",
      "accessibility",
      "other"
    ]);
    expect(NMESH_SETTINGS_MAX_KEYS).toBe(64);
  });

  test("allows settings only on applications and JavaScript libs/templates", () => {
    for (const kind of ["application", "lib", "template"] as const)
      expect(
        validateNmeshManifest(manifest({ flag: boolean }, {}, kind)).settings
          ?.flag
      ).toEqual(boolean as NmeshSettingSpec);
    expect(
      validateNmeshManifest(
        manifest({ flag: boolean }, {}, "application", "main.wasm")
      ).settings?.flag?.type
    ).toBe("boolean");
    for (const kind of ["lib", "template"] as const)
      expect(() =>
        validateNmeshManifest(
          manifest({ flag: boolean }, {}, kind, "main.wasm")
        )
      ).toThrow("settings are not allowed");
    expect(() =>
      validateNmeshManifest(manifest({ flag: boolean }, {}, "assets"))
    ).toThrow("settings are not allowed");
  });

  test("bounds the settings object, key count and key syntax", () => {
    expect(() => validateNmeshManifest(manifest([]))).toThrow(
      "settings must be an object"
    );
    const keys = (count: number) =>
      Object.fromEntries(
        Array.from({ length: count }, (_, i) => [`k${i}`, boolean])
      );
    expect(
      Object.keys(
        validateNmeshManifest(manifest(keys(NMESH_SETTINGS_MAX_KEYS)))
          .settings ?? {}
      )
    ).toHaveLength(64);
    expect(() =>
      validateNmeshManifest(manifest(keys(NMESH_SETTINGS_MAX_KEYS + 1)))
    ).toThrow("settings cannot exceed 64 keys");
    for (const key of ["a", "repeatDelay", `a${"B".repeat(31)}`])
      expect(() =>
        validateNmeshManifest(manifest({ [key]: boolean }))
      ).not.toThrow();
    for (const key of [
      "",
      "Abc",
      "1abc",
      "a_b",
      "a-b",
      `a${"B".repeat(32)}`,
      "constructor",
      "prototype"
    ])
      expect(() => validateNmeshManifest(manifest({ [key]: boolean }))).toThrow(
        "invalid setting key"
      );
  });

  test("validates common fields and rejects unknown fields", () => {
    accepts({ ...boolean, label: "x".repeat(80) });
    rejectsSpec({ ...boolean, label: "" }, "label must be");
    rejectsSpec({ ...boolean, label: "x".repeat(81) }, "label must be");
    rejectsSpec({ ...boolean, label: "\ud800" }, "label must be");
    accepts({ ...boolean, description: "x".repeat(512) });
    rejectsSpec({ ...boolean, description: "x".repeat(513) }, "description");
    for (const category of NMESH_SETTING_CATEGORIES)
      accepts({ ...boolean, category });
    rejectsSpec({ ...boolean, category: "network" }, "category is unsupported");
    accepts({ ...boolean, live: true });
    accepts({ ...boolean, live: false });
    rejectsSpec({ ...boolean, live: "yes" }, "live must be a boolean");
    rejectsSpec({ ...boolean, type: "color" }, "type is unsupported");
    rejectsSpec(
      { ...boolean, minimum: 0 },
      "unknown field settings.value.minimum"
    );
    const missing: Record<string, unknown> = { ...boolean };
    delete missing.label;
    rejectsSpec(missing, "missing field settings.value.label");
    expect(() => validateNmeshManifest(manifest({ value: [] }))).toThrow(
      "settings.value must be an object"
    );
  });

  test("validates boolean settings", () => {
    accepts(boolean);
    accepts({ ...boolean, default: false });
    rejectsSpec(
      { ...boolean, default: "true" },
      "default is not a valid value"
    );
    rejectsSpec({ ...boolean, default: undefined }, "default is not a valid");
  });

  test("validates integer bounds, step grid and unit", () => {
    accepts(integer);
    accepts({ ...integer, minimum: 4, maximum: 4 });
    accepts({ ...integer, minimum: 1, step: 3, default: 7, unit: "ms" });
    accepts({
      ...integer,
      minimum: Number.MIN_SAFE_INTEGER,
      maximum: Number.MAX_SAFE_INTEGER,
      step: 2,
      default: Number.MAX_SAFE_INTEGER
    });
    accepts({ ...integer, unit: "x".repeat(16) });
    rejectsSpec({ ...integer, unit: "x".repeat(17) }, "unit must be");
    rejectsSpec({ ...integer, minimum: 0.5 }, "minimum must be a safe integer");
    rejectsSpec(
      { ...integer, maximum: Number.MAX_SAFE_INTEGER + 1 },
      "maximum must be a safe integer"
    );
    rejectsSpec({ ...integer, minimum: 11 }, "maximum must be between");
    for (const step of [0, -1, 1.5])
      rejectsSpec({ ...integer, step }, "step must be");
    for (const value of [-1, 11, 4.5, "4"])
      rejectsSpec({ ...integer, default: value }, "default is not a valid");
    rejectsSpec(
      { ...integer, minimum: 1, step: 3, default: 6 },
      "default is not a valid"
    );
    rejectsSpec(
      {
        ...integer,
        minimum: Number.MIN_SAFE_INTEGER,
        maximum: Number.MAX_SAFE_INTEGER,
        step: 2,
        default: Number.MAX_SAFE_INTEGER - 1
      },
      "default is not a valid"
    );
  });

  test("validates number bounds and tolerant step grid", () => {
    accepts(number);
    accepts({ ...number, step: 0.1, default: 0.3 });
    accepts({ ...number, minimum: -1, maximum: -1, default: -1 });
    for (const value of [Infinity, Number.NaN, "0"])
      rejectsSpec({ ...number, minimum: value }, "minimum must be a finite");
    rejectsSpec({ ...number, maximum: Infinity }, "maximum must be a finite");
    rejectsSpec({ ...number, minimum: 2 }, "must not be less than minimum");
    for (const step of [0, -0.1])
      rejectsSpec({ ...number, step }, "step must be positive");
    rejectsSpec({ ...number, step: Infinity }, "step must be a finite");
    for (const value of [-0.1, 1.1, Infinity, "0.5"])
      rejectsSpec({ ...number, default: value }, "default is not a valid");
    rejectsSpec(
      { ...number, step: 0.1, default: 0.35 },
      "default is not a valid"
    );
  });

  test("validates string length, full-match pattern and line breaks", () => {
    accepts(string);
    accepts({ ...string, maxLength: 1024, default: "x".repeat(1024) });
    accepts({ ...string, default: "" });
    for (const maxLength of [0, 1025, 1.5])
      rejectsSpec({ ...string, maxLength }, "maxLength must be");
    rejectsSpec(
      { ...string, default: "x".repeat(9) },
      "default is not a valid"
    );
    rejectsSpec({ ...string, default: "\ud800" }, "default is not a valid");
    accepts({ ...string, pattern: "[a-c]+" });
    accepts({
      ...string,
      pattern: "x".repeat(256),
      maxLength: 512,
      default: "x".repeat(256)
    });
    rejectsSpec({ ...string, pattern: "x".repeat(257) }, "pattern must be");
    for (const pattern of ["(", "\\", "\\p{Unknown}", "a{2,1}"])
      rejectsSpec({ ...string, pattern }, "not a valid Unicode regular");
    rejectsSpec({ ...string, pattern: "a|b" }, "default is not a valid");
    const alternatives = one({ ...string, pattern: "a|b", default: "a" })
      .settings?.value as NmeshSettingSpec;
    expect(checkSettingValue(alternatives, "b")).toBe(true);
    expect(checkSettingValue(alternatives, "ab")).toBe(false);
    rejectsSpec({ ...string, default: "a\nb" }, "default is not a valid");
    rejectsSpec(
      { ...string, multiline: false, default: "a\rb" },
      "default is not a valid"
    );
    accepts({ ...string, multiline: true, default: "a\nb" });
    rejectsSpec({ ...string, multiline: 1 }, "multiline must be a boolean");
  });

  test("validates choice options, item bounds and defaults", () => {
    accepts(choice);
    accepts({ ...choice, minItems: 0, maxItems: 3, default: [] });
    accepts({ ...choice, minItems: 0, maxItems: 3, default: ["a", "c"] });
    accepts({ ...choice, minItems: 3, maxItems: 3, default: ["a", "b", "c"] });
    const options = (count: number) =>
      Array.from({ length: count }, (_, i) => ({ value: `o${i}`, label: "O" }));
    accepts({ ...choice, options: options(64), default: ["o0"] });
    for (const count of [0, 65])
      rejectsSpec(
        { ...choice, options: options(count), default: [] },
        "between 1 and 64 options"
      );
    rejectsSpec({ ...choice, options: {} }, "between 1 and 64 options");
    for (const value of ["", "-a", "a b", "x".repeat(65), 1])
      rejectsSpec(
        { ...choice, options: [{ value, label: "X" }] },
        "not a valid option value"
      );
    accepts({
      ...choice,
      options: [{ value: `A${"x._-".repeat(15)}xyz`, label: "X" }],
      default: [`A${"x._-".repeat(15)}xyz`]
    });
    rejectsSpec(
      {
        ...choice,
        options: [
          { value: "a", label: "A" },
          { value: "a", label: "B" }
        ]
      },
      "duplicate option value a"
    );
    for (const label of ["", "x".repeat(81)])
      rejectsSpec(
        { ...choice, options: [{ value: "a", label }] },
        "label must be"
      );
    rejectsSpec(
      { ...choice, options: [{ value: "a", label: "A", icon: "x" }] },
      "unknown field"
    );
    rejectsSpec({ ...choice, options: ["a"] }, "must be an object");
    rejectsSpec({ ...choice, minItems: 4, maxItems: 3 }, "minItems must be");
    rejectsSpec({ ...choice, minItems: -1 }, "minItems must be");
    rejectsSpec(
      { ...choice, minItems: 0, maxItems: 0, default: [] },
      "maxItems"
    );
    rejectsSpec({ ...choice, minItems: 2, maxItems: 1 }, "maxItems");
    rejectsSpec({ ...choice, maxItems: 4 }, "maxItems");
    for (const value of [[], ["a", "b"], ["d"], "a", [1]])
      rejectsSpec({ ...choice, default: value }, "default is not a valid");
    for (const value of [
      ["b", "a"],
      ["a", "a"]
    ])
      rejectsSpec(
        { ...choice, minItems: 0, maxItems: 3, default: value },
        "default is not a valid"
      );
  });

  test("validates json byte limits with canonical encoding", () => {
    const parsed = one(json).settings?.value;
    expect(parsed?.type === "json" && parsed.default).toEqual({
      a: [true],
      b: 1
    });
    // Canonical `{"a":[true],"b":1}` is 18 bytes.
    accepts({ ...json, maxBytes: 18 });
    rejectsSpec({ ...json, maxBytes: 17 }, "default is not a valid");
    // `"é"` is 4 UTF-8 bytes and `"€"` is 5.
    accepts({ ...json, maxBytes: 4, default: "é" });
    rejectsSpec({ ...json, maxBytes: 4, default: "€" }, "default is not");
    accepts({ ...json, maxBytes: 65_536, default: null });
    for (const maxBytes of [0, 65_537])
      rejectsSpec({ ...json, maxBytes }, "maxBytes must be");
    for (const value of [undefined, Infinity, new Date(0)])
      rejectsSpec({ ...json, default: value }, "default is not a valid");
  });

  test("validates image setting bounds and default files", () => {
    accepts(image);
    accepts({ ...image, maxBytes: 1_048_576, maxWidth: 4096, maxHeight: 4096 });
    for (const maxBytes of [0, 1_048_577])
      rejectsSpec({ ...image, maxBytes }, "maxBytes must be");
    for (const maxWidth of [0, 4097])
      rejectsSpec({ ...image, maxWidth }, "maxWidth must be");
    for (const maxHeight of [0, 4097])
      rejectsSpec({ ...image, maxHeight }, "maxHeight must be");
    for (const [path, mediaType] of [
      ["face.png", "image/png"],
      ["face.webp", "image/webp"]
    ] as const)
      expect(() =>
        one({ ...image, default: path }, { [path]: file(mediaType, 64) })
      ).not.toThrow();
    rejectsSpec(
      { ...image, default: "face.png" },
      "does not reference a listed file"
    );
    expect(() =>
      one(
        { ...image, default: "face.json" },
        {
          "face.json": file("application/json")
        }
      )
    ).toThrow("must reference a PNG or WebP image");
    expect(() =>
      one(
        { ...image, default: "face.png" },
        {
          "face.png": file("image/png", 65)
        }
      )
    ).toThrow("exceeds the setting's maxBytes");
    rejectsSpec(
      { ...image, default: 1 },
      "default must be a package file path"
    );
  });

  test("validates binary setting bounds and default files", () => {
    accepts(binary);
    accepts({ ...binary, maxBytes: 262_144, mediaType: "x".repeat(128) });
    for (const maxBytes of [0, 262_145])
      rejectsSpec({ ...binary, maxBytes }, "maxBytes must be");
    for (const mediaType of ["", "x".repeat(129)])
      rejectsSpec({ ...binary, mediaType }, "mediaType must be");
    for (const [path, mediaType] of [
      ["blob.json", "application/json"],
      ["face.png", "image/png"],
      ["main.js", "text/javascript"]
    ] as const)
      expect(() =>
        one({ ...binary, default: path }, { [path]: file(mediaType, 64) })
      ).not.toThrow();
    rejectsSpec(
      { ...binary, default: "blob.json" },
      "does not reference a listed file"
    );
    expect(() =>
      one(
        { ...binary, default: "blob.json" },
        {
          "blob.json": file("application/json", 65)
        }
      )
    ).toThrow("exceeds the setting's maxBytes");
  });

  test("deeply freezes settings", () => {
    const settings = validateNmeshManifest(
      manifest({ choice, json, integer })
    ).settings;
    for (const value of [
      settings,
      settings?.choice,
      settings?.choice?.type === "choice" && settings.choice.options,
      settings?.choice?.type === "choice" && settings.choice.options[0],
      settings?.choice?.type === "choice" && settings.choice.default,
      settings?.json?.type === "json" && settings.json.default
    ])
      expect(Object.isFrozen(value)).toBe(true);
  });
});

describe("settings in archives", () => {
  const author = (settings: unknown) =>
    ({
      ...packageDescriptor("application"),
      settings
    }) as unknown as NmeshAuthorManifest;
  const code = () => encoder.encode("export default 1;");

  test("packs image and binary defaults and round-trips settings", async () => {
    const settings = {
      face: { ...image, default: "faces/face.png" },
      blob: { ...binary, default: "blob.json" },
      choice,
      json
    };
    const packed = await packNmesh({
      manifest: author(settings),
      files: {
        "main.js": code(),
        "faces/face.png": png(4, 4),
        "blob.json": encoder.encode("[1]")
      }
    });
    const validated = await validateNmeshArchive(packed.bytes);
    expect(validated.manifest.abi).toBe(2);
    expect(validated.manifest.settings?.face).toEqual({
      ...image,
      default: "faces/face.png"
    } as NmeshSettingSpec);
    expect(validated.images["faces/face.png"]).toEqual({
      mediaType: "image/png",
      width: 4,
      height: 4
    });
  });

  test("rejects default paths that are missing, mistyped, too large or oversized", async () => {
    const files = { "main.js": code(), "face.png": png(5, 4) };
    await rejects(
      packNmesh({
        manifest: author({ face: { ...image, default: "other.png" } }),
        files
      }),
      /does not reference a listed file/
    );
    await rejects(
      packNmesh({
        manifest: author({
          face: { ...image, default: "face.png", maxBytes: 32 }
        }),
        files
      }),
      /exceeds the setting's maxBytes/
    );
    await rejects(
      packNmesh({
        manifest: author({ face: { ...image, default: "face.png" } }),
        files
      }),
      /exceeds its maximum dimensions/
    );
    await rejects(
      packNmesh({
        manifest: author({
          face: { ...image, default: "face.png", maxHeight: 3 }
        }),
        files: { "main.js": code(), "face.png": png(4, 4) }
      }),
      /exceeds its maximum dimensions/
    );
  });
});

describe("checkSettingValue", () => {
  const specOf = (value: Record<string, unknown>) =>
    one(value).settings?.value as NmeshSettingSpec;

  test("validates values exactly like defaults", () => {
    const cases: [Record<string, unknown>, unknown[], unknown[]][] = [
      [boolean, [true, false], ["true", 1, null]],
      [{ ...integer, step: 2 }, [0, 2, 10], [1, -2, 12, 2.5, "2", Number.NaN]],
      [
        { ...number, step: 0.25 },
        [0, 0.25, 0.75, 1],
        [0.3, -0.25, 1.25, Infinity, "0.5"]
      ],
      [
        { ...string, pattern: "[a-z]*" },
        ["", "abc", "abcdefgh"],
        ["ABC", "abcdefghi", "a\nb", 1]
      ],
      [
        { ...choice, minItems: 0, maxItems: 2, default: [] },
        [[], ["a"], ["a", "c"], ["b", "c"]],
        [["c", "a"], ["a", "a"], ["a", "b", "c"], ["x"], "a", [1]]
      ],
      [json, [null, [1, 2], { a: "b" }], [undefined, () => 1, "x".repeat(70)]]
    ];
    for (const [declared, valid, invalid] of cases) {
      const parsed = specOf(declared);
      for (const value of valid)
        expect(checkSettingValue(parsed, value)).toBe(true);
      for (const value of invalid)
        expect(checkSettingValue(parsed, value)).toBe(false);
    }
  });

  test("returns false for host-validated blob settings", () => {
    expect(checkSettingValue(specOf(image), "face.png")).toBe(false);
    expect(checkSettingValue(specOf(binary), null)).toBe(false);
  });
});
