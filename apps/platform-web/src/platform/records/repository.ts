import {
  MAX_RECORD_BYTES,
  MAX_RECORD_TEXT_BYTES,
  SessionRecordError,
  type SessionRecordIdentity,
  type SessionRecordKind,
  type StoredSessionRecord
} from "./types";

export const MAX_RECORDS_PER_KIND = 1_000;
export const MAX_RECORD_STORAGE_BYTES = 64 * 1024 * 1024;
const encoder = new TextEncoder();
export type ValidStoredSessionRecord = Omit<StoredSessionRecord, "kind"> & {
  readonly kind: SessionRecordKind;
};

function invalid(message: string): never {
  throw new SessionRecordError("invalid-schema", "repository", message);
}

function textBytes(value: string): number {
  return encoder.encode(value).byteLength;
}
function copyRecordBytes(bytes: Uint8Array): Uint8Array {
  if (bytes.byteLength > MAX_RECORD_BYTES)
    throw new SessionRecordError(
      "record-too-large",
      "repository",
      "Stored record bytes exceed the per-record limit"
    );
  const copy: Uint8Array = Uint8Array.prototype.slice.call(bytes);
  return copy;
}

export function boundedRecordText(value: string): string {
  const encoded = encoder.encode(value);
  if (encoded.byteLength <= MAX_RECORD_TEXT_BYTES) return value;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for (let end = MAX_RECORD_TEXT_BYTES; end > 0; end -= 1) {
    try {
      return decoder.decode(encoded.subarray(0, end));
    } catch {
      /* end fell within one encoded character */
    }
  }
  return "";
}

function sessionRecordIdentityFields(identity: unknown): {
  readonly kind: SessionRecordKind;
  readonly id: string;
} {
  try {
    if (
      identity === null ||
      typeof identity !== "object" ||
      Array.isArray(identity)
    )
      invalid("Session record identity must be an object");
    const keys = Reflect.ownKeys(identity);
    if (keys.length !== 2 || !keys.includes("kind") || !keys.includes("id"))
      invalid("Session record identity must contain only own kind and id");
    const descriptors = Object.getOwnPropertyDescriptors(identity);
    const kindDescriptor = descriptors.kind;
    const idDescriptor = descriptors.id;
    if (
      kindDescriptor === undefined ||
      idDescriptor === undefined ||
      !kindDescriptor.enumerable ||
      !idDescriptor.enumerable ||
      !("value" in kindDescriptor) ||
      !("value" in idDescriptor)
    )
      invalid(
        "Session record identity fields must be enumerable data properties"
      );
    const kind: unknown = kindDescriptor.value;
    const id: unknown = idDescriptor.value;
    if (kind !== "save" && kind !== "replay")
      invalid("Session record identity has invalid kind");
    if (
      typeof id !== "string" ||
      id.length === 0 ||
      textBytes(id) > MAX_RECORD_TEXT_BYTES
    )
      invalid("Session record identity has invalid ID");
    return { kind, id };
  } catch (cause) {
    if (cause instanceof SessionRecordError) throw cause;
    throw new SessionRecordError(
      "invalid-schema",
      "repository",
      "Session record identity cannot be inspected safely",
      { cause }
    );
  }
}

export function snapshotSessionRecordIdentity(
  identity: SessionRecordIdentity
): SessionRecordIdentity {
  const { kind, id } = sessionRecordIdentityFields(identity);
  return Object.freeze({ kind, id });
}

export function validateSessionRecordIdentity(
  identity: unknown
): asserts identity is SessionRecordIdentity {
  sessionRecordIdentityFields(identity);
}

export function sessionRecordStorageKey(
  identity: SessionRecordIdentity
): string {
  const snapshot = snapshotSessionRecordIdentity(identity);
  return JSON.stringify([snapshot.kind, snapshot.id]);
}

export function identityFromSessionRecordStorageKey(
  key: unknown
): SessionRecordIdentity | null {
  if (typeof key !== "string") return null;
  try {
    const decoded: unknown = JSON.parse(key);
    if (!Array.isArray(decoded) || decoded.length !== 2) return null;
    const identity = {
      kind: decoded[0],
      id: decoded[1]
    } as SessionRecordIdentity;
    validateSessionRecordIdentity(identity);
    return sessionRecordStorageKey(identity) === key
      ? Object.freeze({ ...identity })
      : null;
  } catch {
    return null;
  }
}

export function cloneStoredSessionRecord(
  record: StoredSessionRecord
): StoredSessionRecord {
  return Object.freeze({
    id: record.id,
    kind: record.kind,
    bytes: copyRecordBytes(record.bytes),
    quarantined: record.quarantined,
    error:
      record.error === null
        ? null
        : Object.freeze({
            code: record.error.code,
            message: record.error.message
          })
  });
}

/** Captures every caller-owned field and byte before an asynchronous boundary. */
export function snapshotStoredSessionRecord(
  source: StoredSessionRecord
): ValidStoredSessionRecord {
  if (source === null || typeof source !== "object" || Array.isArray(source))
    invalid("Stored record must be an object");
  const id = source.id;
  const kind = source.kind;
  const sourceBytes = source.bytes;
  const bytes =
    sourceBytes instanceof Uint8Array
      ? copyRecordBytes(sourceBytes)
      : sourceBytes;
  const quarantined = source.quarantined;
  const sourceError = source.error;
  let error: unknown = sourceError;
  if (
    sourceError !== null &&
    typeof sourceError === "object" &&
    !Array.isArray(sourceError)
  )
    error = Object.freeze({
      code: sourceError.code,
      message: sourceError.message
    });
  const snapshot = Object.freeze({ id, kind, bytes, quarantined, error });
  validateStoredSessionRecord(snapshot);
  return snapshot;
}

export function validateStoredSessionRecord(
  record: unknown
): asserts record is ValidStoredSessionRecord {
  if (record === null || typeof record !== "object" || Array.isArray(record))
    invalid("Stored record must be an object");
  const keys = Object.keys(record);
  if (
    keys.length !== 5 ||
    !["id", "kind", "bytes", "quarantined", "error"].every(key =>
      keys.includes(key)
    ) ||
    !("id" in record) ||
    !("kind" in record) ||
    !("bytes" in record) ||
    !("quarantined" in record) ||
    !("error" in record)
  )
    invalid("Stored record contains unknown or missing fields");
  if (
    typeof record.id !== "string" ||
    record.id.length === 0 ||
    textBytes(record.id) > MAX_RECORD_TEXT_BYTES
  )
    invalid("Stored record has invalid ID");
  if (record.kind !== "save" && record.kind !== "replay")
    invalid("Stored record has invalid kind");
  if (!(record.bytes instanceof Uint8Array))
    invalid("Stored record bytes must be Uint8Array");
  if (record.bytes.byteLength > MAX_RECORD_BYTES)
    throw new SessionRecordError(
      "record-too-large",
      "repository",
      "Stored record bytes exceed the per-record limit"
    );
  if (typeof record.quarantined !== "boolean")
    invalid("Stored quarantine flag is invalid");
  if (record.error !== null) {
    if (typeof record.error !== "object" || Array.isArray(record.error))
      invalid("Stored quarantine error is invalid");
    const errorKeys = Object.keys(record.error);
    if (
      errorKeys.length !== 2 ||
      !errorKeys.includes("code") ||
      !errorKeys.includes("message") ||
      !("code" in record.error) ||
      !("message" in record.error) ||
      typeof record.error.code !== "string" ||
      typeof record.error.message !== "string" ||
      textBytes(record.error.code) > MAX_RECORD_TEXT_BYTES ||
      textBytes(record.error.message) > MAX_RECORD_TEXT_BYTES
    )
      invalid("Stored quarantine error is invalid");
  }
}

export function persistedSessionRecordBytes(value: unknown): number {
  const pending: unknown[] = [value];
  const seen = new Set<object>();
  let bytes = 0;
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === null || current === undefined) {
      bytes += 1;
    } else if (typeof current === "string") {
      bytes += textBytes(current);
    } else if (typeof current === "boolean") {
      bytes += 1;
    } else if (typeof current === "number" || typeof current === "bigint") {
      bytes += 8;
    } else if (typeof current === "object" && !seen.has(current)) {
      seen.add(current);
      if (current instanceof Uint8Array || current instanceof ArrayBuffer) {
        bytes += current.byteLength;
      } else {
        for (const key of Object.keys(current)) {
          bytes += textBytes(key);
          const descriptor = Object.getOwnPropertyDescriptor(current, key);
          if (descriptor !== undefined && "value" in descriptor)
            pending.push(descriptor.value);
        }
      }
    }
    if (bytes > MAX_RECORD_STORAGE_BYTES) return bytes;
  }
  return bytes;
}
function repositoryQuotaKind(record: unknown): SessionRecordKind {
  try {
    if (record !== null && typeof record === "object" && "key" in record) {
      const identity = identityFromSessionRecordStorageKey(record.key);
      return identity?.kind ?? "save";
    }
    if (
      record !== null &&
      typeof record === "object" &&
      "kind" in record &&
      record.kind === "replay"
    )
      return "replay";
  } catch {
    /* Uninspectable hostile rows consume the deterministic save bucket. */
  }
  return "save";
}

export function enforceRepositoryQuota(records: readonly unknown[]): void {
  let bytes = 0;
  let saves = 0;
  let replays = 0;
  for (const record of records) {
    if (repositoryQuotaKind(record) === "replay") replays += 1;
    else saves += 1;
    bytes += persistedSessionRecordBytes(record);
    if (
      bytes > MAX_RECORD_STORAGE_BYTES ||
      saves > MAX_RECORDS_PER_KIND ||
      replays > MAX_RECORDS_PER_KIND
    )
      throw new SessionRecordError(
        "quota-exceeded",
        "repository",
        "Session record repository quota exceeded"
      );
  }
}
