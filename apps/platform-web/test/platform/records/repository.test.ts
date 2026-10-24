import { describe, expect, test } from "bun:test";
import { decodeSessionRecord } from "../../../src/platform/records/schema";
import { IndexedDbSessionRecordRepository } from "../../../src/platform/records/indexeddb-repository";
import type {
  RawSessionRecordRow,
  SessionRecordIndexedDbAdapter,
  SessionRecordObjectStore
} from "../../../src/platform/records/indexeddb-repository";
import { MemorySessionRecordRepository } from "../../../src/platform/records/memory-repository";
import {
  MAX_RECORDS_PER_KIND,
  sessionRecordStorageKey
} from "../../../src/platform/records/repository";
import {
  MAX_RECORD_BYTES,
  MAX_RECORD_TEXT_BYTES,
  SessionRecordError,
  type SessionRecordIdentity,
  type StoredSessionRecord
} from "../../../src/platform/records/types";

const encoder = new TextEncoder();
const save = (id: string): SessionRecordIdentity => ({ kind: "save", id });
const replay = (id: string): SessionRecordIdentity => ({ kind: "replay", id });

function stored(
  identity: SessionRecordIdentity,
  bytes = new Uint8Array([1, 2, 3])
): StoredSessionRecord {
  return {
    ...identity,
    bytes,
    quarantined: false,
    error: null
  };
}

class HostileAdapter implements SessionRecordIndexedDbAdapter {
  readonly rows = new Map<IDBValidKey, unknown>();
  transactionCalls = 0;

  async transaction<T>(
    mode: "readonly" | "readwrite",
    operation: (store: SessionRecordObjectStore) => Promise<T>
  ): Promise<T> {
    this.transactionCalls += 1;
    const candidate = new Map(this.rows);
    const store: SessionRecordObjectStore = {
      getAll: async () =>
        [...candidate].map(([key, value]): RawSessionRecordRow => ({
          key,
          value
        })),
      get: async key =>
        candidate.has(key) ? { key, value: candidate.get(key) } : null,
      put: async (key, record) => {
        candidate.set(key, record);
      },
      delete: async key => {
        candidate.delete(key);
      }
    };
    const result = await operation(store);
    if (mode === "readwrite") {
      this.rows.clear();
      for (const [key, value] of candidate) this.rows.set(key, value);
    }
    return result;
  }
}

describe("session record hostile boundaries", () => {
  test("duplicate JSON keys are rejected before schema authority", () => {
    expect(() =>
      decodeSessionRecord(
        encoder.encode('{"recordFormatVersion":1,"recordFormatVersion":1}')
      )
    ).toThrow(SessionRecordError);
    try {
      decodeSessionRecord(
        encoder.encode('{"recordFormatVersion":1,"recordFormatVersion":1}')
      );
    } catch (error) {
      expect((error as SessionRecordError).code).toBe("invalid-json");
      expect((error as SessionRecordError).phase).toBe("decode");
    }
  });

  test("memory persistence snapshots input before queueing", async () => {
    const repository = new MemorySessionRecordRepository();
    const source = new Uint8Array([1, 2, 3]);
    const envelope = stored(save("stable"), source);
    const pending = repository.put(envelope);
    source[0] = 99;
    envelope.bytes[1] = 88;
    await pending;
    const first = await repository.get(save("stable"));
    expect(first?.bytes).toEqual(new Uint8Array([1, 2, 3]));
    first!.bytes[1] = 77;
    await repository.quarantine(save("stable"), "invalid-json", "corrupt");
    const quarantined = await repository.get(save("stable"));
    expect(quarantined).toMatchObject({
      quarantined: true,
      error: { code: "invalid-json", message: "corrupt" }
    });
    expect(quarantined?.bytes).toEqual(new Uint8Array([1, 2, 3]));
  });

  test("save and replay with the same id remain independent", async () => {
    const repository = new MemorySessionRecordRepository();
    await repository.put(stored(save("shared"), new Uint8Array([1])));
    await repository.put(stored(replay("shared"), new Uint8Array([2])));
    expect((await repository.get(save("shared")))?.bytes).toEqual(
      new Uint8Array([1])
    );
    expect((await repository.get(replay("shared")))?.bytes).toEqual(
      new Uint8Array([2])
    );
    await repository.delete(save("shared"));
    expect(await repository.get(save("shared"))).toBeNull();
    expect((await repository.get(replay("shared")))?.bytes).toEqual(
      new Uint8Array([2])
    );
  });

  test("oversized replacement failure preserves the previous row", async () => {
    const repository = new MemorySessionRecordRepository();
    await repository.put(stored(replay("stable"), new Uint8Array([7])));
    expect(
      repository.put(
        stored(replay("stable"), new Uint8Array(MAX_RECORD_BYTES + 1))
      )
    ).rejects.toMatchObject({ code: "record-too-large" });
    expect((await repository.get(replay("stable")))?.bytes).toEqual(
      new Uint8Array([7])
    );
  });

  test("quotas allow 1000 rows of each kind and reject each 1001st", async () => {
    const repository = new MemorySessionRecordRepository();
    for (let index = 0; index < MAX_RECORDS_PER_KIND; index += 1) {
      await repository.put(stored(save(`save-${index}`), new Uint8Array()));
      await repository.put(stored(replay(`replay-${index}`), new Uint8Array()));
    }
    expect(
      repository.put(stored(save("save-overflow"), new Uint8Array()))
    ).rejects.toMatchObject({ code: "quota-exceeded" });
    expect(
      repository.put(stored(replay("replay-overflow"), new Uint8Array()))
    ).rejects.toMatchObject({ code: "quota-exceeded" });
    expect((await repository.list()).length).toBe(MAX_RECORDS_PER_KIND * 2);
  });

  test("quarantine metadata is bounded by encoded bytes", async () => {
    const repository = new MemorySessionRecordRepository();
    await repository.put(stored(save("bounded")));
    await repository.quarantine(
      save("bounded"),
      "界".repeat(200),
      "🙂".repeat(200)
    );
    const error = (await repository.get(save("bounded")))!.error!;
    expect(encoder.encode(error.code).byteLength).toBeLessThanOrEqual(
      MAX_RECORD_TEXT_BYTES
    );
    expect(encoder.encode(error.message).byteLength).toBeLessThanOrEqual(
      MAX_RECORD_TEXT_BYTES
    );
  });

  test("IndexedDB isolates bad rows and repairs a malformed value by raw key", async () => {
    const adapter = new HostileAdapter();
    const goodIdentity = replay("good");
    const badIdentity = save("bad");
    adapter.rows.set(
      sessionRecordStorageKey(goodIdentity),
      stored(goodIdentity)
    );
    adapter.rows.set("not-a-composite-key", { arbitrary: true });
    adapter.rows.set(sessionRecordStorageKey(badIdentity), {
      id: "wrong",
      bytes: new Uint8Array([9, 8])
    });
    const repository = new IndexedDbSessionRecordRepository(adapter);

    const listed = await repository.list();
    expect(listed).toHaveLength(3);
    expect(listed[0]).toEqual(stored(goodIdentity));
    const migrated = listed[1]!;
    expect(migrated).toMatchObject({
      kind: "save",
      quarantined: true,
      error: { code: "repository-malformed" }
    });
    expect(migrated.id.startsWith("corrupt-")).toBe(true);
    expect(listed[2]).toMatchObject({
      ...badIdentity,
      quarantined: true,
      error: { code: "repository-malformed" }
    });
    expect((await repository.get(badIdentity))?.bytes).toEqual(
      new Uint8Array([9, 8])
    );
    expect(adapter.rows.has("not-a-composite-key")).toBe(false);
    if (migrated.kind !== "save") throw new Error("Expected migrated save");
    await repository.delete({ kind: migrated.kind, id: migrated.id });
    expect(
      await repository.get({ kind: migrated.kind, id: migrated.id })
    ).toBeNull();
    await repository.quarantine(badIdentity, "x".repeat(500), "y".repeat(500));
    const repaired = await repository.get(badIdentity);
    expect(repaired).toMatchObject({
      ...badIdentity,
      quarantined: true
    });
    expect(repaired?.bytes).toEqual(new Uint8Array([9, 8]));
    expect(repaired?.error?.code.length).toBe(MAX_RECORD_TEXT_BYTES);
  });

  test("byte copies ignore overridden slice and reject oversize before copying", async () => {
    const repository = new MemorySessionRecordRepository();
    const safe = new Uint8Array([3, 4]);
    safe.slice = () => {
      throw new Error("hostile slice");
    };
    await repository.put(stored(save("intrinsic-copy"), safe));
    expect((await repository.get(save("intrinsic-copy")))?.bytes).toEqual(
      new Uint8Array([3, 4])
    );

    const oversized = new Uint8Array(MAX_RECORD_BYTES + 1);
    oversized.slice = () => {
      throw new Error("oversized slice must not run");
    };
    expect(
      repository.put(stored(save("too-large"), oversized))
    ).rejects.toMatchObject({ code: "record-too-large" });
    expect(await repository.get(save("too-large"))).toBeNull();
  });

  test("malformed oversized bytes become an empty bounded placeholder", async () => {
    const adapter = new HostileAdapter();
    const identity = replay("oversized-malformed");
    const oversized = new Uint8Array(MAX_RECORD_BYTES + 1);
    oversized.slice = () => {
      throw new Error("malformed slice must not run");
    };
    adapter.rows.set(sessionRecordStorageKey(identity), {
      id: identity.id,
      kind: null,
      bytes: oversized
    });
    const repository = new IndexedDbSessionRecordRepository(adapter);
    const [placeholder] = await repository.list();
    expect(placeholder).toMatchObject({ ...identity, quarantined: true });
    expect(placeholder?.bytes).toEqual(new Uint8Array());
  });

  test("malformed and null-kind raw rows consume row quota", async () => {
    const adapter = new HostileAdapter();
    for (let index = 0; index < MAX_RECORDS_PER_KIND; index += 1) {
      adapter.rows.set(`malformed-${index}`, {
        id: `raw-${index}`,
        kind: null,
        bytes: new Uint8Array()
      });
    }
    const repository = new IndexedDbSessionRecordRepository(adapter);
    expect(repository.put(stored(save("overflow")))).rejects.toMatchObject({
      code: "quota-exceeded"
    });
    expect(adapter.rows.size).toBe(MAX_RECORDS_PER_KIND);
  });

  test("IndexedDB snapshots bytes before a hostile adapter can await", async () => {
    const adapter = new HostileAdapter();
    const repository = new IndexedDbSessionRecordRepository(adapter);
    const bytes = new Uint8Array([4, 5, 6]);
    const pending = repository.put(stored(save("snapshot"), bytes));
    bytes.fill(0);
    await pending;
    expect((await repository.get(save("snapshot")))?.bytes).toEqual(
      new Uint8Array([4, 5, 6])
    );
  });
  test("identity operations reject inherited, accessor, extra, symbol, and trapped fields before dispatch", async () => {
    const identities: unknown[] = [
      Object.create({ kind: "save", id: "inherited" }),
      Object.defineProperties(
        {},
        {
          kind: { enumerable: true, get: () => "save" },
          id: { enumerable: true, value: "accessor" }
        }
      ),
      { kind: "save", id: "extra", extra: true },
      { kind: "save", id: "symbol", [Symbol("extra")]: true },
      new Proxy(
        {},
        {
          ownKeys() {
            throw new Error("trap must be contained");
          }
        }
      )
    ];
    for (const hostile of identities) {
      const adapter = new HostileAdapter();
      const repository = new IndexedDbSessionRecordRepository(adapter);
      const identity = hostile as SessionRecordIdentity;
      for (const operation of [
        () => repository.get(identity),
        () => repository.delete(identity),
        () => repository.quarantine(identity, "code", "message")
      ]) {
        expect(operation()).rejects.toMatchObject({
          code: "invalid-schema",
          phase: "repository"
        });
      }
      expect(adapter.transactionCalls).toBe(0);
    }
  });
});
