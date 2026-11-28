import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import {
  applySettingsChanges,
  checkSnapshot,
  createBlobValue,
  readImageSize,
  resolveSettings,
  toGuestSettings
} from "../src/runtime/settings";
import { blobSpec, pack, png, vp8l, webp } from "./runtime-fixtures";

const APP = "@example/app@1.0.0";
const LIB = "@example/lib@1.0.0";

async function graph() {
  const lib = await pack({
    id: "@example/lib",
    kind: "lib",
    settings: {
      ghost: {
        type: "boolean",
        label: "Ghost piece",
        category: "display",
        live: true,
        default: true
      }
    }
  });
  const plain = await pack({ id: "@example/plain", kind: "lib" });
  const app = await pack({
    id: "@example/app",
    settings: {
      speed: {
        type: "integer",
        label: "Speed",
        category: "gameplay",
        minimum: 1,
        maximum: 10,
        default: 5
      },
      theme: {
        type: "choice",
        label: "Theme",
        category: "display",
        options: [
          { value: "light", label: "Light" },
          { value: "dark", label: "Dark" }
        ],
        minItems: 1,
        maxItems: 1,
        default: ["light"]
      },
      name: {
        type: "string",
        label: "Name",
        category: "other",
        maxLength: 8,
        default: "anon"
      }
    }
  });
  return [lib, plain, app];
}

test("user values override platform values override package defaults, except on locked keys", async () => {
  const packages = await graph();
  expect(resolveSettings(packages, {}, {})).toEqual({
    [LIB]: { ghost: true },
    [APP]: { speed: 5, theme: ["light"], name: "anon" }
  });
  // User values are keyed by package id, so they reach every version and dependency.
  const user = {
    "@example/app": { speed: 9, theme: ["dark"], name: "kim" },
    "@example/lib": { ghost: false }
  };
  expect(resolveSettings(packages, {}, user)).toEqual({
    [LIB]: { ghost: false },
    [APP]: { speed: 9, theme: ["dark"], name: "kim" }
  });
  const platform = {
    values: { "@example/app": { speed: 7, name: "host" } },
    locked: { "@example/app": ["speed", "theme"] }
  };
  expect(resolveSettings(packages, platform, user)).toEqual({
    [LIB]: { ghost: false },
    // A locked key keeps the platform value, or the default when the platform supplies none.
    [APP]: { speed: 7, theme: ["light"], name: "kim" }
  });
  expect(resolveSettings(packages, platform, {})[APP]).toEqual({
    speed: 7,
    theme: ["light"],
    name: "host"
  });
});

test("an invalid value at any layer falls back to the next lower layer", async () => {
  const packages = await graph();
  const platform = {
    values: { "@example/app": { speed: 7.5, theme: ["dark"], name: "host" } }
  };
  const user = {
    "@example/app": {
      speed: 11,
      theme: ["dark", "light"],
      name: "far too long",
      unknown: 1
    },
    "@example/lib": { ghost: "no" }
  };
  expect(resolveSettings(packages, platform, user)).toEqual({
    [LIB]: { ghost: true },
    [APP]: { speed: 5, theme: ["dark"], name: "host" }
  });
  const defaults = { speed: 5, theme: ["light"], name: "anon" };
  const malformed = {
    values: { "@example/app": null },
    locked: { "@example/app": "speed" }
  } as never;
  expect(
    resolveSettings(packages, malformed, { "@example/app": 3 } as never)[APP]
  ).toEqual(defaults);
  // Inherited properties are never values.
  expect(
    resolveSettings(
      packages,
      {},
      Object.create({ "@example/app": { speed: 9 } }) as never
    )[APP]
  ).toEqual(defaults);
});

test("image sizes come from PNG and WebP headers alone", () => {
  expect(readImageSize(png(3, 2), "image/png")).toEqual({
    width: 3,
    height: 2
  });
  expect(readImageSize(vp8l(5, 7), "image/webp")).toEqual({
    width: 5,
    height: 7
  });
  expect(
    readImageSize(
      webp("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, 9, 0, 4, 0]),
      "image/webp"
    )
  ).toEqual({ width: 9, height: 4 });
  // A 300×200 canvas; flag 0x02 marks an animation.
  const canvas = (flags: number) =>
    webp("VP8X", [flags, 0, 0, 0, 0x2b, 0x01, 0, 0xc7, 0, 0]);
  expect(readImageSize(canvas(0x10), "image/webp")).toEqual({
    width: 300,
    height: 200
  });
  expect(readImageSize(canvas(0x02), "image/webp")).toBeUndefined();
  for (const [bytes, mediaType] of [
    [png(3, 2), "image/webp"],
    [vp8l(5, 7), "image/png"],
    [png(3, 2), "image/gif"],
    [png(3, 2).subarray(0, 32), "image/png"],
    [png(0, 2), "image/png"],
    [vp8l(5, 7).subarray(0, 24), "image/webp"],
    [webp("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2b, 9, 0, 4, 0]), "image/webp"]
  ] as const)
    expect(readImageSize(bytes, mediaType)).toBeUndefined();
  const shifted = new Uint8Array(40);
  shifted.set(png(6, 5), 7);
  expect(readImageSize(shifted.subarray(7), "image/png")).toEqual({
    width: 6,
    height: 5
  });
});

test("blob values: oversized default images cannot be packed, defaults are measured from headers, user files must match their bytes and bounds", async () => {
  const small = {
    type: "image",
    label: "Small face",
    category: "display",
    maxBytes: 4096,
    maxWidth: 16,
    maxHeight: 16
  } as const;
  await rejects(
    pack({
      id: "@example/oversized",
      settings: { small: { ...small, default: "face.png" } },
      files: { "face.png": png(32, 24) }
    }),
    /setting small default image exceeds its maximum dimensions/
  );
  const app = await pack({
    id: "@example/blobs",
    settings: {
      face: {
        type: "image",
        label: "Face",
        category: "display",
        live: true,
        maxBytes: 4096,
        maxWidth: 64,
        maxHeight: 64,
        default: "face.png"
      },
      small,
      blank: {
        type: "image",
        label: "Blank",
        category: "display",
        maxBytes: 4096,
        maxWidth: 64,
        maxHeight: 64
      },
      level: {
        type: "binary",
        label: "Level",
        category: "gameplay",
        live: true,
        maxBytes: 64,
        default: "level.json"
      }
    },
    files: {
      "face.png": png(32, 24),
      "level.json": new TextEncoder().encode('{"rows":3}')
    }
  });
  const key = "@example/blobs@1.0.0";
  const faceFile = app.manifest.files["face.png"]!;
  const levelFile = app.manifest.files["level.json"]!;
  const defaults = resolveSettings([app], {}, {});
  const defaultFace = {
    sha256: faceFile.sha256,
    mediaType: "image/png",
    bytes: 33,
    width: 32,
    height: 24,
    path: "face.png"
  };
  expect(defaults).toEqual({
    [key]: {
      face: defaultFace,
      small: null,
      blank: null,
      level: {
        sha256: levelFile.sha256,
        mediaType: "application/json",
        bytes: 10,
        path: "level.json"
      }
    }
  });

  const image = vp8l(48, 40);
  const face = await createBlobValue(
    blobSpec(app, "face"),
    image,
    "image/webp"
  );
  expect(face).toEqual({
    sha256: `sha256:${new Bun.CryptoHasher("sha256").update(image).digest("hex")}`,
    mediaType: "image/webp",
    bytes: image.byteLength,
    width: 48,
    height: 40,
    data: image
  });
  expect(face.data).not.toBe(image);
  const resolveFace = (value: unknown) =>
    resolveSettings([app], {}, { "@example/blobs": { face: value } })[key]
      ?.face;
  expect(resolveFace(face)).toBe(face);
  expect(resolveFace(null)).toBeNull();
  for (const invalid of [
    { ...face, bytes: face.bytes + 1 },
    { ...face, width: 47 },
    { ...face, mediaType: "image/png" },
    { ...face, path: "face.png" },
    { ...face, sha256: "sha256:00" },
    { ...face, extra: true },
    { ...face, data: [...image] },
    { ...defaultFace, path: "missing.png" },
    { ...defaultFace, sha256: levelFile.sha256 },
    defaults[key]?.level
  ])
    expect(resolveFace(invalid)).toEqual(defaultFace);
  expect(
    resolveSettings([app], {}, { "@example/blobs": { small: face } })[key]
      ?.small
  ).toBeNull();

  const level = await createBlobValue(
    blobSpec(app, "level"),
    new Uint8Array([1, 2, 3]),
    ""
  );
  expect(level).toMatchObject({
    mediaType: "application/octet-stream",
    bytes: 3
  });
  expect(Object.keys(level)).not.toContain("width");
  const resolveLevel = (value: unknown) =>
    resolveSettings([app], {}, { "@example/blobs": { level: value } })[key]
      ?.level;
  expect(resolveLevel(level)).toBe(level);
  expect(resolveLevel({ ...level, width: 1 })).toEqual(defaults[key]?.level);

  await rejects(
    createBlobValue(blobSpec(app, "level"), new Uint8Array(65), ""),
    /exceeds 64 bytes/
  );
  await rejects(
    createBlobValue(blobSpec(app, "level"), new Uint8Array(1), "not a type"),
    /invalid media type/
  );
  await rejects(
    createBlobValue(blobSpec(app, "face"), image, "image/png"),
    /PNG or WebP/
  );
  await rejects(
    createBlobValue(blobSpec(app, "small"), image, "image/webp"),
    /exceeds 16×16 pixels/
  );

  // Guests see images without bytes and binaries as base64.
  const snapshot = resolveSettings(
    [app],
    {},
    { "@example/blobs": { face, level } }
  );
  expect(toGuestSettings(snapshot, [app])).toEqual({
    [key]: {
      face: {
        sha256: face.sha256,
        mediaType: "image/webp",
        width: 48,
        height: 40
      },
      small: null,
      blank: null,
      level: {
        sha256: level.sha256,
        mediaType: "application/octet-stream",
        bytes: 3,
        base64: "AQID"
      }
    }
  });
  expect(toGuestSettings(defaults, [app])[key]?.level).toEqual({
    sha256: levelFile.sha256,
    mediaType: "application/json",
    bytes: 10,
    base64: btoa('{"rows":3}')
  });
});

test("session changes touch only live keys with valid values; record snapshots must match their graph", async () => {
  const packages = await graph();
  const snapshot = resolveSettings(packages, {}, {});
  for (const [changes, error] of [
    [{}, "must change at least one setting"],
    [{ [LIB]: {} }, "must change at least one setting"],
    [{ "@example/plain@1.0.0": { ghost: false } }, "has no settings"],
    [{ [LIB]: { shadow: false } }, "declares no setting shadow"],
    [{ [APP]: { speed: 6 } }, "cannot change during a session"],
    [{ [LIB]: { ghost: 1 } }, "Invalid value for setting ghost"]
  ] as const)
    expect(() => applySettingsChanges(packages, snapshot, changes)).toThrow(
      error
    );
  const next = applySettingsChanges(packages, snapshot, {
    [LIB]: { ghost: false }
  });
  expect(next).toEqual({ ...snapshot, [LIB]: { ghost: false } });
  expect(snapshot[LIB]).toEqual({ ghost: true });
  expect(checkSnapshot(packages, snapshot)).toBe(true);
  expect(checkSnapshot(packages, next)).toBe(true);
  for (const invalid of [
    null,
    {},
    { ...snapshot, "@example/plain@1.0.0": {} },
    { ...snapshot, [APP]: { ...snapshot[APP], extra: 1 } },
    { ...snapshot, [APP]: { speed: 5, theme: ["light"] } },
    { ...snapshot, [APP]: { ...snapshot[APP], speed: 0 } }
  ])
    expect(checkSnapshot(packages, invalid)).toBe(false);
});
