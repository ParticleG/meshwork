import type { Sha256Digest } from "@meshwork/package-format";
import {
  boundedRecordText,
  cloneStoredSessionRecord,
  enforceRepositoryQuota,
  identityFromSessionRecordStorageKey,
  sessionRecordStorageKey,
  snapshotSessionRecordIdentity,
  snapshotStoredSessionRecord,
  validateStoredSessionRecord
} from "./repository";
import {
  computeSessionRecordDigest,
  decodeSessionRecord,
  recordBody
} from "./schema";
import {
  MAX_RECORD_BYTES,
  SessionRecordError,
  type SessionRecordIdentity,
  type SessionRecordRepository,
  type StoredSessionRecord
} from "./types";

export interface RawSessionRecordRow {
  readonly key: IDBValidKey;
  readonly value: unknown;
}

export interface SessionRecordObjectStore {
  getAll(): Promise<readonly RawSessionRecordRow[]>;
  get(key: string): Promise<RawSessionRecordRow | null>;
  put(key: string, record: StoredSessionRecord): Promise<void>;
  delete(key: IDBValidKey): Promise<void>;
}

export interface SessionRecordIndexedDbAdapter {
  transaction<T>(
    mode: "readonly" | "readwrite",
    operation: (store: SessionRecordObjectStore) => Promise<T>
  ): Promise<T>;
}

function validatedRawRecord(
  row: RawSessionRecordRow
): StoredSessionRecord | null {
  const identity = identityFromSessionRecordStorageKey(row.key);
  if (identity === null) return null;
  try {
    validateStoredSessionRecord(row.value);
    if (row.value.kind !== identity.kind || row.value.id !== identity.id)
      return null;
    return cloneStoredSessionRecord(row.value);
  } catch {
    return null;
  }
}

function quotaRows(rows: readonly RawSessionRecordRow[]): readonly unknown[] {
  return rows.map(row => ({ key: row.key, value: row.value }));
}
function rawRecordBytes(value: unknown): Uint8Array {
  try {
    if (
      value !== null &&
      typeof value === "object" &&
      "bytes" in value &&
      value.bytes instanceof Uint8Array &&
      value.bytes.byteLength <= MAX_RECORD_BYTES
    ) {
      const copy: Uint8Array = Uint8Array.prototype.slice.call(value.bytes);
      return copy;
    }
  } catch {
    /* Hostile metadata cannot prevent quarantine of the row. */
  }
  return new Uint8Array();
}

function malformedRecordPlaceholder(
  identity: SessionRecordIdentity,
  value: unknown
): StoredSessionRecord {
  return snapshotStoredSessionRecord({
    ...identity,
    bytes: rawRecordBytes(value),
    quarantined: true,
    error: {
      code: boundedRecordText("repository-malformed"),
      message: boundedRecordText("Stored record was malformed and quarantined")
    }
  });
}
function malformedKeyHash(key: IDBValidKey): string {
  let hash = 0x811c9dc5;
  const mix = (value: number): void => {
    hash ^= value;
    hash = Math.imul(hash, 0x01000193);
  };
  const pending: unknown[] = [key];
  const seen = new Set<object>();
  while (pending.length > 0) {
    const value = pending.pop();
    if (typeof value === "string") {
      mix(1);
      for (let index = 0; index < value.length; index += 1)
        mix(value.charCodeAt(index));
    } else if (typeof value === "number") {
      pending.push(`number:${Object.is(value, -0) ? "0" : String(value)}`);
    } else if (value instanceof Date) {
      pending.push(`date:${value.getTime()}`);
    } else if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
      mix(2);
      const bytes =
        value instanceof ArrayBuffer
          ? new Uint8Array(value)
          : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      for (const byte of bytes) mix(byte);
    } else if (Array.isArray(value) && !seen.has(value)) {
      seen.add(value);
      mix(3);
      mix(value.length);
      for (let index = value.length - 1; index >= 0; index -= 1)
        pending.push(value[index]);
    }
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export class IndexedDbSessionRecordRepository implements SessionRecordRepository {
  #transaction: Promise<void> = Promise.resolve();

  constructor(private readonly adapter: SessionRecordIndexedDbAdapter) {}

  async #exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const prior = this.#transaction;
    const { promise, resolve: release } = Promise.withResolvers<void>();
    this.#transaction = promise;
    await prior;
    try {
      return await operation();
    } finally {
      release();
    }
  }

  async list(): Promise<readonly StoredSessionRecord[]> {
    return this.#exclusive(() =>
      this.adapter.transaction("readwrite", async store => {
        const rows = await store.getAll();
        const candidate: RawSessionRecordRow[] = [];
        const records: StoredSessionRecord[] = [];
        const migratedKeys: IDBValidKey[] = [];
        const repairs: {
          readonly key: string;
          readonly record: StoredSessionRecord;
        }[] = [];
        const usedKeys = new Set<string>();
        for (const row of rows) {
          const identity = identityFromSessionRecordStorageKey(row.key);
          if (identity !== null)
            usedKeys.add(sessionRecordStorageKey(identity));
        }
        for (const row of rows) {
          let identity = identityFromSessionRecordStorageKey(row.key);
          if (identity === null) {
            const baseId = `corrupt-${malformedKeyHash(row.key)}`;
            let id = baseId;
            let collision = 0;
            while (usedKeys.has(sessionRecordStorageKey({ kind: "save", id })))
              id = `${baseId}-${++collision}`;
            identity = Object.freeze({ kind: "save" as const, id });
            migratedKeys.push(row.key);
          }
          const record = validatedRawRecord(row);
          if (record !== null) {
            candidate.push(row);
            records.push(record);
            continue;
          }
          const placeholder = malformedRecordPlaceholder(identity, row.value);
          const key = sessionRecordStorageKey(identity);
          usedKeys.add(key);
          candidate.push({ key, value: placeholder });
          repairs.push({ key, record: placeholder });
          records.push(cloneStoredSessionRecord(placeholder));
        }
        enforceRepositoryQuota(quotaRows(candidate));
        for (const repair of repairs)
          await store.put(repair.key, repair.record);
        for (const key of migratedKeys) await store.delete(key);
        return Object.freeze(records);
      })
    );
  }

  async get(
    identity: SessionRecordIdentity
  ): Promise<StoredSessionRecord | null> {
    const snapshot = snapshotSessionRecordIdentity(identity);
    const key = sessionRecordStorageKey(snapshot);
    return this.#exclusive(() =>
      this.adapter.transaction("readonly", async store => {
        const row = await store.get(key);
        if (row === null) return null;
        const record = validatedRawRecord(row);
        if (record === null)
          throw new SessionRecordError(
            "invalid-schema",
            "repository",
            `Stored ${snapshot.kind} record ${snapshot.id} is malformed`
          );
        return record;
      })
    );
  }

  async put(record: StoredSessionRecord): Promise<void> {
    const snapshot = snapshotStoredSessionRecord(record);
    const identity = snapshotSessionRecordIdentity({
      kind: snapshot.kind,
      id: snapshot.id
    });
    const key = sessionRecordStorageKey(identity);
    await this.#exclusive(() =>
      this.adapter.transaction("readwrite", async store => {
        const rows = await store.getAll();
        const candidate = rows.filter(row => row.key !== key);
        candidate.push({ key, value: snapshot });
        enforceRepositoryQuota(quotaRows(candidate));
        await store.put(key, snapshot);
      })
    );
  }

  async delete(identity: SessionRecordIdentity): Promise<void> {
    const snapshot = snapshotSessionRecordIdentity(identity);
    const key = sessionRecordStorageKey(snapshot);
    await this.#exclusive(() =>
      this.adapter.transaction("readwrite", store => store.delete(key))
    );
  }

  async quarantine(
    identity: SessionRecordIdentity,
    code: string,
    message: string
  ): Promise<void> {
    const snapshot = snapshotSessionRecordIdentity(identity);
    const key = sessionRecordStorageKey(snapshot);
    const boundedCode = boundedRecordText(String(code));
    const boundedMessage = boundedRecordText(String(message));
    await this.#exclusive(() =>
      this.adapter.transaction("readwrite", async store => {
        const row = await store.get(key);
        if (row === null)
          throw new SessionRecordError(
            "repository-failure",
            "repository",
            `Cannot quarantine missing ${snapshot.kind} record ${snapshot.id}`
          );
        const rawBytes = rawRecordBytes(row.value);
        const quarantined = snapshotStoredSessionRecord({
          id: snapshot.id,
          kind: snapshot.kind,
          bytes: rawBytes,
          quarantined: true,
          error: { code: boundedCode, message: boundedMessage }
        });
        const rows = await store.getAll();
        const candidate = rows.filter(row => row.key !== key);
        candidate.push({ key, value: quarantined });
        enforceRepositoryQuota(quotaRows(candidate));
        await store.put(key, quarantined);
      })
    );
  }
  async clearQuarantine(
    identity: SessionRecordIdentity,
    expectedRecordDigest: Sha256Digest
  ): Promise<boolean> {
    const snapshot = snapshotSessionRecordIdentity(identity);
    const key = sessionRecordStorageKey(snapshot);
    return this.#exclusive(() =>
      this.adapter.transaction("readwrite", async store => {
        const row = await store.get(key);
        if (row === null) return false;
        const existing = validatedRawRecord(row);
        if (existing === null) return false;
        try {
          const decoded = decodeSessionRecord(existing.bytes.slice());
          if (
            decoded.kind !== snapshot.kind ||
            decoded.id !== snapshot.id ||
            decoded.recordDigest !== expectedRecordDigest ||
            computeSessionRecordDigest(recordBody(decoded)) !==
              expectedRecordDigest
          )
            return false;
        } catch {
          return false;
        }
        if (!existing.quarantined) return true;
        await store.put(
          key,
          snapshotStoredSessionRecord({
            ...existing,
            quarantined: false,
            error: null
          })
        );
        return true;
      })
    );
  }
}

function request<T>(value: IDBRequest<T>): Promise<T> {
  const { promise, resolve, reject } = Promise.withResolvers<T>();
  value.onsuccess = () => resolve(value.result);
  value.onerror = () =>
    reject(value.error ?? new Error("IndexedDB request failed"));
  return promise;
}

export function createBrowserSessionRecordAdapter(
  options: {
    readonly databaseName?: string;
    readonly storeName?: string;
  } = {}
): SessionRecordIndexedDbAdapter {
  const databaseName = options.databaseName ?? "meshwork-session-records-v2";
  const storeName = options.storeName ?? "records";
  let databasePromise: Promise<IDBDatabase> | undefined;
  const open = (): Promise<IDBDatabase> => {
    if (databasePromise === undefined) {
      const { promise, resolve, reject } = Promise.withResolvers<IDBDatabase>();
      const opening = indexedDB.open(databaseName, 1);
      opening.onupgradeneeded = () => {
        if (!opening.result.objectStoreNames.contains(storeName))
          opening.result.createObjectStore(storeName);
      };
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () =>
        reject(opening.error ?? new Error("IndexedDB open failed"));
      databasePromise = promise;
    }
    return databasePromise;
  };
  return {
    async transaction<T>(
      mode: "readonly" | "readwrite",
      operation: (store: SessionRecordObjectStore) => Promise<T>
    ): Promise<T> {
      const database = await open();
      const transaction = database.transaction(storeName, mode);
      const raw = transaction.objectStore(storeName);
      if (raw.keyPath !== null) {
        transaction.abort();
        throw new SessionRecordError(
          "repository-failure",
          "repository",
          "Session record object store uses an incompatible key path"
        );
      }
      const {
        promise: completion,
        resolve: resolveCompletion,
        reject: rejectCompletion
      } = Promise.withResolvers<void>();
      transaction.oncomplete = () => resolveCompletion();
      transaction.onabort = () =>
        rejectCompletion(
          transaction.error ?? new Error("IndexedDB transaction aborted")
        );
      transaction.onerror = () =>
        rejectCompletion(
          transaction.error ?? new Error("IndexedDB transaction failed")
        );
      const store: SessionRecordObjectStore = {
        getAll: async () => {
          const [keys, values] = await Promise.all([
            request(raw.getAllKeys()),
            request(raw.getAll())
          ]);
          if (keys.length !== values.length)
            throw new SessionRecordError(
              "repository-failure",
              "repository",
              "IndexedDB returned mismatched session record keys and values"
            );
          return keys.map((key, index) => ({ key, value: values[index] }));
        },
        get: async key => {
          const [resolvedKey, value] = await Promise.all([
            request(raw.getKey(key)),
            request(raw.get(key))
          ]);
          return resolvedKey === undefined ? null : { key: resolvedKey, value };
        },
        put: async (key, record) => {
          await request(raw.put(record, key));
        },
        delete: async key => {
          await request(raw.delete(key));
        }
      };
      try {
        const result = await operation(store);
        await completion;
        return result;
      } catch (cause) {
        try {
          transaction.abort();
        } catch {
          /* transaction already settled */
        }
        try {
          await completion;
        } catch {
          /* original failure is authoritative */
        }
        throw cause;
      }
    }
  };
}
