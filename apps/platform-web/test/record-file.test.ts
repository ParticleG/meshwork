import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { RECORD_RUNTIME } from "../src/runtime/engine/identity";
import {
  decodeRecordSettings,
  encodeRecord,
  MAX_RECORD_FILE_BYTES,
  readRecordFile,
  recordFile,
  type PortableRecord
} from "../src/runtime/record-file";
import { createBlobValue, resolveSettings } from "../src/runtime/settings";
import { blobSpec, pack, png } from "./runtime-fixtures";

const encoder = new TextEncoder();
const hash = "a".repeat(64);
const record: PortableRecord = {
  ...RECORD_RUNTIME,
  kind: "replay",
  createdAt: 123,
  packageId: "@example/record",
  version: "1.0.0",
  seed: 42,
  pins: [
    { id: "@example/library", version: "1.0.0", digest: `sha256:${hash}` },
    { id: "@example/record", version: "1.0.0", digest: `sha256:${hash}` }
  ],
  settings: {},
  initialHash: hash,
  steps: [
    { input: { type: "press", id: "read", at: 10 }, hash },
    {
      input: {
        type: "effect",
        id: "response",
        value: { ok: true, data: { z: 7, a: 8 } },
        at: 10
      },
      hash
    },
    {
      input: {
        type: "effect",
        id: "other",
        value: { ok: false, error: "Denied" },
        at: 10
      },
      hash
    },
    { input: { type: "release", id: "read", at: 10 }, hash },
    { input: { type: "cell", x: 127, y: 0, at: 18 }, hash },
    { input: { type: "tick", at: 50 }, hash }
  ]
};
const name = "game.nmesh-record";
const APP = `${record.packageId}@${record.version}`;
const LIB = "@example/library@1.0.0";
const fromJson = (fields: Record<string, unknown>) =>
  recordFile(
    name,
    encoder.encode(JSON.stringify({ formatVersion: 2, ...record, ...fields })),
    []
  );

test("record-only and bounded bundle framing preserve effect data order", async () => {
  const bytes = encodeRecord(record);
  const bare = await readRecordFile(recordFile(name, bytes, []));
  const decoded = await decodeRecordSettings(bare.record, []);
  expect(decoded).toEqual(record);
  expect(bare.archives).toEqual([]);
  expect(new TextDecoder().decode(encodeRecord(decoded))).toBe(
    new TextDecoder().decode(bytes)
  );
  expect(new TextDecoder().decode(bytes)).toContain('"data":{"z":7,"a":8}');
  const packed = await readRecordFile(
    recordFile(name, bytes, [Uint8Array.of(1, 2), Uint8Array.of(3)])
  );
  expect(
    await Promise.all(
      packed.archives.map(async part => [
        ...new Uint8Array(await part.arrayBuffer())
      ])
    )
  ).toEqual([[1, 2], [3]]);
});

test("rejects old files before looking for ABI 2 settings, and never accepts private host fields", async () => {
  await rejects(
    readRecordFile(
      fromJson({ formatVersion: 1, guestAbiVersion: 1, settings: undefined })
    ),
    /unsupported.*record format version/i
  );
  await rejects(
    readRecordFile(fromJson({ guestAbiVersion: 1, settings: undefined })),
    /unsupported guest ABI/
  );
  await rejects(
    readRecordFile(fromJson({ settings: undefined })),
    /transcript fields/
  );
  const hostData = {
    id: "local-record-id",
    title: "Local record title",
    bindings: { key: "KeyA" },
    grants: { network: true },
    userStore: { note: "private" }
  };
  expect(encodeRecord({ ...record, ...hostData })).toEqual(
    encodeRecord(record)
  );
  for (const key of Object.keys(hostData))
    await rejects(readRecordFile(fromJson({ [key]: {} })), /transcript fields/);
});

test("rejects incompatible identities and malformed or forged transcript fields", async () => {
  await rejects(readRecordFile(fromJson({ guestAbiVersion: 99 })), /guest ABI/);
  await rejects(
    readRecordFile(fromJson({ engineIdentity: "some-other-engine" })),
    /different execution engine/
  );
  await rejects(
    readRecordFile(fromJson({ initialHash: "bad" })),
    /transcript metadata/
  );
  await rejects(
    readRecordFile(fromJson({ pins: [...record.pins, ...record.pins] })),
    /duplicate pin/
  );
  await rejects(
    readRecordFile(fromJson({ pins: [record.pins[0]] })),
    /application is not pinned/
  );
  const json = new TextDecoder().decode(encodeRecord(record));
  await rejects(
    readRecordFile(
      recordFile(name, encoder.encode(`{"seed":1,${json.slice(1)}`), [])
    ),
    /duplicate object key/
  );
});

test("requires exact ABI 2 input fields, effect envelopes, and nondecreasing integer times", async () => {
  for (const input of [
    { type: "action", id: "read", at: 0 },
    { type: "press", id: "read" },
    { type: "press", id: "read", at: 0, code: "KeyA" },
    { type: "release", id: 9, at: 0 },
    { type: "release", id: "r".repeat(257), at: 0 },
    { type: "cell", x: 128, y: 0, at: 0 },
    { type: "cell", x: 0, y: 0.5, at: 0 },
    { type: "tick", at: -1 },
    { type: "tick", at: 0.5 },
    { type: "tick", at: 0, extra: 1 },
    { type: "settings", at: 0, changes: {}, bindings: {} },
    { type: "effect", at: 0, id: "", value: { ok: true, data: null } },
    { type: "effect", at: 0, id: "result", value: { ok: false, data: 123 } },
    { type: "effect", at: 0, id: "result", value: { ok: false, error: 123 } },
    { type: "effect", at: 0, id: "result", value: { ok: true } },
    {
      type: "effect",
      at: 0,
      id: "result",
      value: { ok: true, data: null, error: "extra" }
    },
    { type: "effect", at: 1, id: "result", value: { ok: true, data: null } }
  ]) {
    await rejects(
      readRecordFile(fromJson({ steps: [{ input, hash }] })),
      /recorded input/
    );
  }
  await rejects(
    readRecordFile(
      fromJson({
        steps: [
          { input: { type: "tick", at: Number.MAX_SAFE_INTEGER + 1 }, hash }
        ]
      })
    ),
    /integer is outside the safe range/
  );
  await rejects(
    readRecordFile(
      fromJson({
        steps: [
          { input: { type: "press", id: "read", at: 1 }, hash },
          { input: { type: "release", id: "read", at: 0 }, hash }
        ]
      })
    ),
    /recorded input time/
  );
});

async function settingFixture() {
  const lib = await pack({
    id: "@example/library",
    kind: "lib",
    settings: {
      value: {
        type: "binary",
        label: "Level",
        category: "gameplay",
        maxBytes: 4,
        live: true
      }
    }
  });
  const app = await pack({
    id: record.packageId,
    dependencies: {
      "@example/library": { id: "@example/library", version: "1.0.0" }
    },
    settings: {
      face: {
        type: "image",
        label: "Tile",
        category: "display",
        live: true,
        maxBytes: 128,
        maxWidth: 8,
        maxHeight: 8,
        default: "face.png"
      },
      value: {
        type: "json",
        label: "Rules",
        category: "gameplay",
        maxBytes: 1024,
        default: null,
        live: true
      }
    },
    files: { "face.png": png(1, 1) }
  });
  const graph = [lib, app];
  const pins = graph.map(
    ({
      manifest: {
        package: { id, version }
      },
      packageDigest
    }) => ({
      id,
      version,
      digest: packageDigest
    })
  );
  return { lib, app, graph, pins };
}

test("snapshots and live inputs recover user blob bytes by declaration, leaving JSON and package references alone", async () => {
  const { lib, app, graph, pins } = await settingFixture();
  const image = blobSpec(app, "face");
  const binary = blobSpec(lib, "value");
  const firstImage = await createBlobValue(image, png(3, 2), "image/png");
  const nextImage = await createBlobValue(image, png(2, 4), "image/png");
  const firstFile = await createBlobValue(
    binary,
    Uint8Array.of(0, 255, 128),
    "application/octet-stream"
  );
  const nextFile = await createBlobValue(
    binary,
    Uint8Array.of(42),
    "application/octet-stream"
  );
  const json = {
    sha256: firstFile.sha256,
    mediaType: firstFile.mediaType,
    bytes: 3,
    data: "AP+A"
  };
  const defaults = resolveSettings(graph, {}, {});
  const original: PortableRecord = {
    ...record,
    pins,
    settings: {
      [APP]: { face: firstImage, value: json },
      [LIB]: { value: firstFile }
    },
    steps: [
      {
        input: {
          type: "settings",
          at: 30,
          changes: {
            [APP]: { face: nextImage, value: { data: "not base64" } },
            [LIB]: { value: nextFile }
          }
        },
        hash
      },
      {
        input: {
          type: "settings",
          at: 60,
          changes: {
            [APP]: { face: defaults[APP]!.face! },
            [LIB]: { value: null }
          }
        },
        hash
      }
    ]
  };

  const transcript = encodeRecord(original);
  const { record: wire } = await readRecordFile(
    recordFile(name, transcript, [])
  );
  // The two `value` keys have identical JSON on the wire but different pinned declarations.
  expect(wire.settings[APP]!.value).toEqual(json);
  expect(wire.settings[LIB]!.value).toEqual(json);
  expect(wire.settings[APP]!.face).toEqual({
    ...firstImage,
    data: Buffer.from(png(3, 2)).toString("base64")
  });
  const decoded = await decodeRecordSettings(wire, graph);
  expect(decoded).toEqual(original);
  expect(encodeRecord(decoded)).toEqual(transcript);
});

test("rejects malformed settings containers, unpinned packages, and unknown setting keys", async () => {
  for (const settings of [
    null,
    [],
    { [APP]: [] },
    { [APP]: {} },
    { [APP]: { "bad.key": 3 } },
    { "@example/other@1.0.0": { value: true } }
  ])
    await rejects(
      readRecordFile(fromJson({ settings })),
      /settings (map|package)|setting keys/
    );
  for (const changes of [
    {},
    { [APP]: {} },
    { [APP]: null },
    { [record.packageId]: { value: 1 } }
  ])
    await rejects(
      readRecordFile(
        fromJson({
          steps: [{ input: { type: "settings", at: 0, changes }, hash }]
        })
      ),
      /settings (map|package)|setting keys/
    );
  const { graph, pins } = await settingFixture();
  const { record: wire } = await readRecordFile(
    fromJson({ pins, settings: { [APP]: { unknown: true } } })
  );
  await rejects(decodeRecordSettings(wire, graph), /unknown setting/);
});

test("checks base64, content digests, byte counts, media types and image dimensions in both settings locations", async () => {
  const { app, lib, graph, pins } = await settingFixture();
  const file = await createBlobValue(
    blobSpec(lib, "value"),
    Uint8Array.of(42),
    "application/octet-stream"
  );
  const image = await createBlobValue(
    blobSpec(app, "face"),
    png(3, 2),
    "image/png"
  );
  const rawFile = { ...file, data: "Kg==" };
  const rawImage = {
    ...image,
    data: Buffer.from(png(3, 2)).toString("base64")
  };
  for (const corrupted of [
    { [LIB]: { value: { ...rawFile, data: "!!!!" } } },
    { [LIB]: { value: { ...rawFile, data: "Kw==" } } },
    { [LIB]: { value: { ...rawFile, sha256: `sha256:${hash}` } } },
    { [LIB]: { value: { ...rawFile, bytes: 2 } } },
    { [LIB]: { value: { ...rawFile, bytes: 5, data: "AAAAAAA=" } } },
    { [LIB]: { value: { ...rawFile, mediaType: "not a type" } } },
    { [LIB]: { value: { ...rawFile, path: "main.js" } } },
    { [APP]: { face: { ...rawImage, width: 1 } } },
    { [APP]: { face: { ...rawImage, mediaType: "image/webp" } } },
    {
      [APP]: {
        face: { ...rawImage, data: Buffer.from(png(8, 8)).toString("base64") }
      }
    }
  ]) {
    for (const fields of [
      { settings: corrupted },
      {
        steps: [
          { input: { type: "settings", at: 0, changes: corrupted }, hash }
        ]
      }
    ]) {
      const { record: wire } = await readRecordFile(
        fromJson({ pins, ...fields })
      );
      await rejects(
        decodeRecordSettings(wire, graph),
        /invalid value for setting/
      );
    }
  }
});

test("empty records still count the initial settings against the transcript budget", () => {
  const value = "x".repeat(256 * 1024);
  const group = Object.fromEntries(
    Array.from({ length: 64 }, (_, n) => [`key${n}`, value])
  );
  expect(() =>
    encodeRecord({ ...record, settings: { [APP]: group }, steps: [] })
  ).toThrow(/transcript exceeds 16 MiB/);
});

test("rejects oversized, incomplete, and trailing bundle data", async () => {
  const bytes = encodeRecord(record);
  const incomplete = recordFile(name, bytes, [Uint8Array.of(1)]);
  await rejects(readRecordFile(incomplete), /complete package graph/);
  const complete = recordFile(name, bytes, [
    Uint8Array.of(1),
    Uint8Array.of(2)
  ]);
  await rejects(readRecordFile(complete.slice(0, -1)), /bundled archive size/);
  await rejects(
    readRecordFile(new Blob([complete, Uint8Array.of(1)])),
    /bundle framing/
  );
  class Oversized extends Blob {
    override get size() {
      return MAX_RECORD_FILE_BYTES + 1;
    }
    override slice(): Blob {
      throw new Error("Oversized file must not be read");
    }
  }
  await rejects(readRecordFile(new Oversized()), /file size/);
});
