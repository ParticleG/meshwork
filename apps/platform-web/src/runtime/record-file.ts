import {
  NMESH_ARCHIVE_MAX_BYTES,
  parseStrictJson
} from "@meshwork/package-format";
import type { JsonValue } from "@meshwork/core";
import { assertRecordRuntime, RECORD_RUNTIME } from "./engine/identity";
import { GUEST_JSON_MAX_DEPTH } from "./engine/protocol";
import type { Input } from "./scene";
import {
  MAX_RECORD_STEPS,
  type Pin,
  type SessionRecord,
  type Step
} from "./session";

export const RECORD_FILE_EXTENSION = ".nmesh-record";
export const MAX_RECORD_FILE_BYTES = 128 * 1024 * 1024;
const MAX_TRANSCRIPT_BYTES = 16 * 1024 * 1024;
const MAX_RECORD_PACKAGES = 64;
const MAGIC = 0x4e4d5243; // NMRC
const FORMAT_VERSION = 1;
const HEADER_BYTES = 8;
const encoder = new TextEncoder();

export type PortableRecord = Omit<
  SessionRecord,
  "id" | "title" | "guestAbiVersion" | "engineIdentity"
> &
  typeof RECORD_RUNTIME;

function invalid(detail: string): never {
  throw new Error(`Invalid Meshwork record: ${detail}`);
}

function fields(
  value: unknown,
  ...keys: string[]
): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key))
  );
}

function integer(value: unknown, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= max
  );
}

function packageId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 128 &&
    /^@[a-z0-9][a-z0-9_-]*\/[a-z0-9][a-z0-9_-]*$/.test(value)
  );
}

function version(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 50 &&
    /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(value) &&
    value.split(".").every(part => Number.isSafeInteger(Number(part)))
  );
}

function hash(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function readPins(value: unknown): Pin[] {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > MAX_RECORD_PACKAGES
  )
    invalid("package pins");
  const pins: Pin[] = [];
  const seen = new Set<string>();
  for (const pin of value as unknown[]) {
    if (
      !fields(pin, "id", "version", "digest") ||
      !packageId(pin.id) ||
      !version(pin.version) ||
      typeof pin.digest !== "string" ||
      !/^sha256:[0-9a-f]{64}$/.test(pin.digest)
    )
      invalid("package pin");
    const key = `${pin.id}@${pin.version}`;
    if (seen.has(key)) invalid(`duplicate pin ${key}`);
    seen.add(key);
    pins.push({ id: pin.id, version: pin.version, digest: pin.digest });
  }
  return pins;
}

function readInput(input: unknown): Input {
  if (fields(input, "type") && input.type === "tick") return { type: "tick" };
  if (
    fields(input, "type", "x", "y") &&
    input.type === "cell" &&
    integer(input.x, 127) &&
    integer(input.y, 127)
  )
    return { type: "cell", x: input.x, y: input.y };
  if (
    fields(input, "type", "id") &&
    input.type === "action" &&
    typeof input.id === "string" &&
    input.id.length <= 256
  )
    return { type: "action", id: input.id };
  if (
    fields(input, "type", "id", "value") &&
    input.type === "effect" &&
    typeof input.id === "string" &&
    input.id.length > 0 &&
    input.id.length <= 256
  ) {
    const value = input.value;
    if (
      (fields(value, "ok", "data") && value.ok === true) ||
      (fields(value, "ok", "error") &&
        value.ok === false &&
        typeof value.error === "string")
    ) {
      // The enclosing strict JSON parser has already validated the payload.
      return { type: "effect", id: input.id, value: value as JsonValue };
    }
  }
  return invalid("recorded input");
}

function readTranscript(bytes: Uint8Array): PortableRecord {
  const raw = parseStrictJson(bytes, {
    maxBytes: MAX_TRANSCRIPT_BYTES,
    maxDepth: GUEST_JSON_MAX_DEPTH + 4,
    maxItems: 1_000_000
  });
  if (
    !fields(
      raw,
      "formatVersion",
      "guestAbiVersion",
      "engineIdentity",
      "kind",
      "createdAt",
      "packageId",
      "version",
      "seed",
      "pins",
      "initialHash",
      "steps"
    )
  )
    invalid("transcript fields");
  if (raw.formatVersion !== FORMAT_VERSION)
    throw new Error("Unsupported Meshwork record format version");
  if (
    typeof raw.guestAbiVersion !== "number" ||
    typeof raw.engineIdentity !== "string"
  )
    invalid("runtime identity");
  assertRecordRuntime({
    guestAbiVersion: raw.guestAbiVersion,
    engineIdentity: raw.engineIdentity
  });
  const {
    kind,
    createdAt,
    packageId: id,
    version: release,
    seed,
    initialHash,
    steps
  } = raw;
  if (
    (kind !== "save" && kind !== "replay") ||
    !integer(createdAt, 8.64e15) ||
    !packageId(id) ||
    !version(release) ||
    !integer(seed, 0xffffffff) ||
    !hash(initialHash) ||
    !Array.isArray(steps) ||
    steps.length > MAX_RECORD_STEPS
  )
    invalid("transcript metadata");
  const pins = readPins(raw.pins);
  if (!pins.some(pin => pin.id === id && pin.version === release))
    invalid("application is not pinned");
  const transcript = (steps as unknown[]).map((step): Step => {
    if (!fields(step, "input", "hash") || !hash(step.hash))
      invalid("recorded step");
    return { input: readInput(step.input), hash: step.hash };
  });
  return {
    ...RECORD_RUNTIME,
    kind,
    createdAt,
    packageId: id,
    version: release,
    seed,
    initialHash,
    pins,
    steps: transcript
  };
}

export function encodeRecord(record: PortableRecord): Uint8Array<ArrayBuffer> {
  const {
    guestAbiVersion,
    engineIdentity,
    kind,
    createdAt,
    packageId,
    version,
    seed,
    pins,
    initialHash,
    steps
  } = record;
  const metadata = JSON.stringify({
    formatVersion: FORMAT_VERSION,
    guestAbiVersion,
    engineIdentity,
    kind,
    createdAt,
    packageId,
    version,
    seed,
    pins,
    initialHash
  });
  let json = `${metadata.slice(0, -1)},"steps":[`;
  for (const [index, step] of steps.entries()) {
    // Preserve guest-visible key order inside recorded effect values.
    const item = JSON.stringify(step);
    if (json.length + item.length + 3 > MAX_TRANSCRIPT_BYTES)
      invalid("transcript exceeds 16 MiB");
    json += (index === 0 ? "" : ",") + item;
  }
  const bytes = encoder.encode(`${json}]}`);
  readTranscript(bytes); // Do not produce a file the importer would reject.
  return bytes;
}

export function recordFile(
  name: string,
  transcript: Uint8Array<ArrayBuffer>,
  archives: readonly Uint8Array<ArrayBuffer>[]
): File {
  const header = new DataView(new ArrayBuffer(HEADER_BYTES));
  header.setUint32(0, MAGIC);
  header.setUint32(4, transcript.length);
  const parts: BlobPart[] = [header, transcript];
  let size = HEADER_BYTES + transcript.length;
  for (const archive of archives) {
    size += 4 + archive.length;
    if (size > MAX_RECORD_FILE_BYTES) invalid("file exceeds 128 MiB");
    const length = new DataView(new ArrayBuffer(4));
    length.setUint32(0, archive.length);
    parts.push(length, archive);
  }
  return new File(parts, name, { type: "application/octet-stream" });
}

export async function readRecordFile(
  file: Blob
): Promise<{ record: PortableRecord; archives: Blob[] }> {
  if (file.size < HEADER_BYTES || file.size > MAX_RECORD_FILE_BYTES)
    invalid("file size");
  const header = new DataView(await file.slice(0, HEADER_BYTES).arrayBuffer());
  if (header.getUint32(0) !== MAGIC) invalid("file signature");
  const size = header.getUint32(4);
  let next = HEADER_BYTES + size;
  if (!size || size > MAX_TRANSCRIPT_BYTES || next > file.size)
    invalid("transcript size");
  const record = readTranscript(
    new Uint8Array(await file.slice(HEADER_BYTES, next).arrayBuffer())
  );
  const archives: Blob[] = [];
  while (next < file.size) {
    if (file.size - next < 4 || archives.length >= record.pins.length)
      invalid("bundle framing");
    const length = new DataView(
      await file.slice(next, next + 4).arrayBuffer()
    ).getUint32(0);
    const start = next + 4;
    next = start + length;
    if (!length || length > NMESH_ARCHIVE_MAX_BYTES || next > file.size)
      invalid("bundled archive size");
    archives.push(file.slice(start, next));
  }
  if (archives.length && archives.length !== record.pins.length)
    invalid("bundle must carry the complete package graph");
  return { record, archives };
}
