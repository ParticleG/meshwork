import {
  MAX_RECORDS_PER_KIND,
  MAX_RECORD_STORAGE_BYTES,
  boundedRecordText,
  cloneStoredSessionRecord,
  persistedSessionRecordBytes,
  sessionRecordStorageKey,
  snapshotSessionRecordIdentity,
  snapshotStoredSessionRecord
} from "./repository";
import type { Sha256Digest } from "@meshwork/package-format";
import {
  computeSessionRecordDigest,
  decodeSessionRecord,
  recordBody
} from "./schema";
import {
  SessionRecordError,
  type SessionRecordIdentity,
  type SessionRecordRepository,
  type StoredSessionRecord
} from "./types";

export class MemorySessionRecordRepository implements SessionRecordRepository {
  #records = new Map<string, StoredSessionRecord>();
  #transaction: Promise<void> = Promise.resolve();
  #saveCount = 0;
  #replayCount = 0;
  #storageBytes = 0;

  #store(key: string, record: StoredSessionRecord): void {
    const existing = this.#records.get(key);
    let saveCount = this.#saveCount;
    let replayCount = this.#replayCount;
    if (existing?.kind === "save") saveCount -= 1;
    else if (existing?.kind === "replay") replayCount -= 1;
    if (record.kind === "save") saveCount += 1;
    else replayCount += 1;

    const existingBytes =
      existing === undefined
        ? 0
        : persistedSessionRecordBytes({ key, value: existing });
    const storageBytes =
      this.#storageBytes -
      existingBytes +
      persistedSessionRecordBytes({ key, value: record });
    if (
      saveCount > MAX_RECORDS_PER_KIND ||
      replayCount > MAX_RECORDS_PER_KIND ||
      storageBytes > MAX_RECORD_STORAGE_BYTES
    )
      throw new SessionRecordError(
        "quota-exceeded",
        "repository",
        "Session record repository quota exceeded"
      );

    this.#records.set(key, record);
    this.#saveCount = saveCount;
    this.#replayCount = replayCount;
    this.#storageBytes = storageBytes;
  }

  #remove(key: string): void {
    const existing = this.#records.get(key);
    if (existing === undefined) return;
    this.#records.delete(key);
    if (existing.kind === "save") this.#saveCount -= 1;
    else this.#replayCount -= 1;
    this.#storageBytes -= persistedSessionRecordBytes({
      key,
      value: existing
    });
  }

  async #exclusive<T>(operation: () => T | Promise<T>): Promise<T> {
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
      Object.freeze([...this.#records.values()].map(cloneStoredSessionRecord))
    );
  }

  async get(
    identity: SessionRecordIdentity
  ): Promise<StoredSessionRecord | null> {
    const snapshot = snapshotSessionRecordIdentity(identity);
    const key = sessionRecordStorageKey(snapshot);
    return this.#exclusive(() => {
      const record = this.#records.get(key);
      return record === undefined ? null : cloneStoredSessionRecord(record);
    });
  }

  async put(record: StoredSessionRecord): Promise<void> {
    const snapshot = snapshotStoredSessionRecord(record);
    const identity = snapshotSessionRecordIdentity({
      kind: snapshot.kind,
      id: snapshot.id
    });
    const key = sessionRecordStorageKey(identity);
    await this.#exclusive(() => {
      this.#store(key, snapshot);
    });
  }

  async delete(identity: SessionRecordIdentity): Promise<void> {
    const snapshot = snapshotSessionRecordIdentity(identity);
    const key = sessionRecordStorageKey(snapshot);
    await this.#exclusive(() => {
      this.#remove(key);
    });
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
    await this.#exclusive(() => {
      const existing = this.#records.get(key);
      if (existing === undefined)
        throw new SessionRecordError(
          "repository-failure",
          "repository",
          `Cannot quarantine missing ${snapshot.kind} record ${snapshot.id}`
        );
      const quarantined = snapshotStoredSessionRecord({
        ...existing,
        quarantined: true,
        error: { code: boundedCode, message: boundedMessage }
      });
      this.#store(key, quarantined);
    });
  }
  async clearQuarantine(
    identity: SessionRecordIdentity,
    expectedRecordDigest: Sha256Digest
  ): Promise<boolean> {
    const snapshot = snapshotSessionRecordIdentity(identity);
    const key = sessionRecordStorageKey(snapshot);
    return this.#exclusive(() => {
      const existing = this.#records.get(key);
      if (existing === undefined) return false;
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
      this.#store(
        key,
        snapshotStoredSessionRecord({
          ...existing,
          quarantined: false,
          error: null
        })
      );
      return true;
    });
  }
}
