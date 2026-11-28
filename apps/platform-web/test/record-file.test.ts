import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { RECORD_RUNTIME } from "../src/runtime/engine/identity";
import {
  encodeRecord,
  MAX_RECORD_FILE_BYTES,
  readRecordFile,
  recordFile,
  type PortableRecord
} from "../src/runtime/record-file";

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
    { id: "@example/library", version: "2.0.0", digest: `sha256:${hash}` },
    { id: "@example/record", version: "1.0.0", digest: `sha256:${hash}` }
  ],
  initialHash: hash,
  steps: [
    { input: { type: "action", id: "read" }, hash },
    {
      input: {
        type: "effect",
        id: "response",
        value: { ok: true, data: { z: 7, a: 8 } }
      },
      hash
    }
  ]
};
const name = "game.nmesh-record";
const fromJson = (fields: Record<string, unknown>) =>
  recordFile(
    name,
    encoder.encode(JSON.stringify({ formatVersion: 1, ...record, ...fields })),
    []
  );

test("record-only and bounded bundle framing preserve effect data order", async () => {
  const bytes = encodeRecord(record);
  const bare = await readRecordFile(recordFile(name, bytes, []));
  expect(bare.record).toEqual(record);
  expect(bare.archives).toEqual([]);
  expect(new TextDecoder().decode(encodeRecord(bare.record))).toBe(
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

test("rejects incompatible identities and malformed or forged transcript fields", async () => {
  await rejects(
    readRecordFile(fromJson({ formatVersion: 2 })),
    /record format version/
  );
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
    readRecordFile(
      fromJson({ steps: [{ input: { type: "tick", extra: 1 }, hash }] })
    ),
    /recorded input/
  );
  await rejects(
    readRecordFile(
      fromJson({
        steps: [
          {
            input: {
              type: "effect",
              id: "result",
              value: { ok: false, data: 123 }
            },
            hash
          }
        ]
      })
    ),
    /recorded input/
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
