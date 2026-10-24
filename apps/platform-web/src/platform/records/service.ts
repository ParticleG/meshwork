import { decodeSessionRecord, encodeSessionRecord } from "./schema";
import { createSessionRecord, verifySessionRecord } from "./verification";
import {
  SessionRecordError,
  type CreateSessionRecordOptions,
  type SessionRecord,
  type SessionRecordEnvironment,
  type SessionRecordIdentity,
  type SessionRecordPinStore,
  type SessionRecordRepository,
  type StoredSessionRecord,
  type VerifiedSessionRecord
} from "./types";

function errorMetadata(cause: unknown): {
  readonly code: string;
  readonly message: string;
} {
  return {
    code:
      cause instanceof SessionRecordError ? cause.code : "repository-failure",
    message:
      cause instanceof Error ? cause.message : "Unknown session record failure"
  };
}

function recordIdentity(record: SessionRecord): SessionRecordIdentity {
  return Object.freeze({ kind: record.kind, id: record.id });
}

function cloneStored(record: StoredSessionRecord): StoredSessionRecord {
  return {
    ...record,
    bytes: record.bytes.slice(),
    error: record.error === null ? null : { ...record.error }
  };
}

function doubleFailure(
  originalCause: unknown,
  rollbackCause: unknown
): {
  readonly originalCause: unknown;
  readonly rollbackCause: unknown;
} {
  return Object.freeze({ originalCause, rollbackCause });
}

export class SessionRecordService {
  readonly #ownerQueues = new Map<string, Promise<void>>();

  constructor(
    private readonly repository: SessionRecordRepository,
    private readonly pins?: SessionRecordPinStore
  ) {}

  create(options: CreateSessionRecordOptions): SessionRecord {
    return createSessionRecord(options);
  }

  async write(
    record: SessionRecord,
    environment: SessionRecordEnvironment
  ): Promise<VerifiedSessionRecord> {
    const encoded = encodeSessionRecord(record);
    const staged = decodeSessionRecord(encoded);
    const verified = verifySessionRecord(staged, environment);
    const identity = recordIdentity(verified.record);
    const packageReferences = Object.freeze(
      verified.packageReferences.map(reference =>
        Object.freeze({ ...reference })
      )
    );
    const stored: StoredSessionRecord = {
      id: identity.id,
      kind: identity.kind,
      bytes: encodeSessionRecord(verified.record),
      quarantined: false,
      error: null
    };

    return this.#enqueue(identity, async () => {
      const previousValue = await this.repository.get(identity);
      const previous =
        previousValue === null ? null : cloneStored(previousValue);
      await this.repository.put(cloneStored(stored));
      if (this.pins === undefined) return verified;

      try {
        await this.pins.commit(identity, packageReferences);
      } catch (originalCause) {
        try {
          if (previous === null) await this.repository.delete(identity);
          else await this.repository.put(cloneStored(previous));
        } catch (rollbackCause) {
          throw new SessionRecordError(
            "repository-failure",
            "repository",
            "Package pin commit failed and record rollback failed; repair required",
            { cause: doubleFailure(originalCause, rollbackCause) }
          );
        }
        throw new SessionRecordError(
          "pin-failure",
          "pin",
          "Package pin commit failed; record write rolled back",
          { cause: originalCause }
        );
      }
      return verified;
    });
  }

  async read(
    identity: SessionRecordIdentity,
    environment: SessionRecordEnvironment
  ): Promise<VerifiedSessionRecord | null> {
    const requestedIdentity = Object.freeze({ ...identity });
    const stored = await this.repository.get(requestedIdentity);
    if (stored === null) return null;
    try {
      const record = decodeSessionRecord(stored.bytes.slice());
      const stagedIdentity = recordIdentity(record);
      if (
        stagedIdentity.kind !== requestedIdentity.kind ||
        stagedIdentity.id !== requestedIdentity.id ||
        stagedIdentity.id !== stored.id ||
        stagedIdentity.kind !== stored.kind
      )
        throw new SessionRecordError(
          "identity-mismatch",
          "identity",
          "Repository key metadata disagrees with encoded record"
        );
      const verified = verifySessionRecord(record, environment);
      if (stored.quarantined)
        await this.repository.put({
          ...cloneStored(stored),
          quarantined: false,
          error: null
        });
      return verified;
    } catch (cause) {
      const metadata = errorMetadata(cause);
      await this.repository.quarantine(
        requestedIdentity,
        metadata.code,
        metadata.message
      );
      throw cause;
    }
  }

  async list(
    environment: SessionRecordEnvironment
  ): Promise<readonly VerifiedSessionRecord[]> {
    const storedRecords = await this.repository.list();
    const verified: VerifiedSessionRecord[] = [];
    for (const stored of storedRecords) {
      if (stored.quarantined) continue;
      let identity: SessionRecordIdentity | null =
        stored.kind === "save" || stored.kind === "replay"
          ? Object.freeze({ kind: stored.kind, id: stored.id })
          : null;
      try {
        const record = decodeSessionRecord(stored.bytes.slice());
        const stagedIdentity = recordIdentity(record);
        identity ??= stagedIdentity;
        if (
          stagedIdentity.id !== stored.id ||
          stagedIdentity.kind !== stored.kind
        )
          throw new SessionRecordError(
            "identity-mismatch",
            "identity",
            "Repository metadata disagrees with encoded record"
          );
        verified.push(verifySessionRecord(record, environment));
      } catch (cause) {
        if (identity !== null) {
          const metadata = errorMetadata(cause);
          await this.repository.quarantine(
            identity,
            metadata.code,
            metadata.message
          );
        }
      }
    }
    return Object.freeze(verified);
  }

  async listStored(): Promise<readonly StoredSessionRecord[]> {
    return this.repository.list();
  }

  async delete(identity: SessionRecordIdentity): Promise<void> {
    const requestedIdentity = Object.freeze({ ...identity });
    return this.#enqueue(requestedIdentity, async () => {
      const stored = await this.repository.get(requestedIdentity);
      if (stored === null) return;
      const previous = cloneStored(stored);
      let stagedIdentity: SessionRecordIdentity;
      if (previous.quarantined) {
        if (
          previous.kind !== requestedIdentity.kind ||
          previous.id !== requestedIdentity.id
        )
          throw new SessionRecordError(
            "identity-mismatch",
            "identity",
            "Repository key metadata disagrees with requested record"
          );
        stagedIdentity = requestedIdentity;
      } else {
        const decoded = decodeSessionRecord(previous.bytes.slice());
        stagedIdentity = recordIdentity(decoded);
        if (
          stagedIdentity.kind !== requestedIdentity.kind ||
          stagedIdentity.id !== requestedIdentity.id ||
          stagedIdentity.id !== previous.id ||
          stagedIdentity.kind !== previous.kind
        )
          throw new SessionRecordError(
            "identity-mismatch",
            "identity",
            "Repository key metadata disagrees with encoded record"
          );
      }

      await this.repository.delete(stagedIdentity);
      if (this.pins === undefined) return;
      try {
        await this.pins.remove(stagedIdentity);
      } catch (originalCause) {
        try {
          await this.repository.put(cloneStored(previous));
        } catch (rollbackCause) {
          throw new SessionRecordError(
            "repository-failure",
            "repository",
            "Package pin removal failed and record restoration failed; repair required",
            { cause: doubleFailure(originalCause, rollbackCause) }
          );
        }
        throw new SessionRecordError(
          "pin-failure",
          "pin",
          "Package pin removal failed; record deletion rolled back",
          { cause: originalCause }
        );
      }
    });
  }

  #enqueue<T>(
    identity: SessionRecordIdentity,
    operation: () => Promise<T>
  ): Promise<T> {
    const key = `${identity.kind}\0${identity.id}`;
    const previous = this.#ownerQueues.get(key) ?? Promise.resolve();
    const result = previous.then(() => operation());
    const settled = result.then(
      () => undefined,
      () => undefined
    );
    this.#ownerQueues.set(key, settled);
    void settled.then(() => {
      if (this.#ownerQueues.get(key) === settled) this.#ownerQueues.delete(key);
    });
    return result;
  }
}
