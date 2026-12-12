import {
  NMESH_ARCHIVE_MAX_BYTES,
  NMESH_SETTINGS_MAX_KEYS,
  parseStrictJson,
  type ValidatedNmeshPackage
} from "@meshwork/package-format";
import type { JsonValue } from "@meshwork/core";
import { assertRecordRuntime, RECORD_RUNTIME } from "./engine/identity";
import { coordinate, GUEST_JSON_MAX_DEPTH } from "./engine/protocol";
import {
  MAX_RECORD_STEPS,
  type HostInput,
  type Pin,
  type SessionRecord,
  type Step
} from "./session";
import type { SettingsSnapshot } from "./settings";
import { decodeValue, encodeValue } from "./settings-codec";

export const RECORD_FILE_EXTENSION = ".nmesh-record";
export const MAX_RECORD_FILE_BYTES = 128 * 1024 * 1024;
const MAX_TRANSCRIPT_BYTES = 16 * 1024 * 1024;
const MAX_RECORD_PACKAGES = 64;
const MAGIC = 0x4e4d5243; // NMRC
const FORMAT_VERSION = 2;
const HEADER_BYTES = 8;
const encoder = new TextEncoder();

export type PortableRecord = Omit<
  SessionRecord,
  "id" | "title" | "guestAbiVersion" | "engineIdentity"
> &
  typeof RECORD_RUNTIME;

// Until the pinned graph is available, a `data` field is just JSON, not necessarily blob bytes.
type EncodedSettings = Record<string, Record<string, JsonValue>>;
type EncodedInput =
  | Exclude<HostInput, { type: "settings" }>
  | { type: "settings"; at: number; changes: EncodedSettings };
type EncodedRecord = Omit<PortableRecord, "settings" | "steps"> & {
  settings: EncodedSettings;
  steps: { input: EncodedInput; hash: string }[];
};

function invalid(detail: string): never {
  throw new Error(`Invalid Meshwork record: ${detail}`);
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function fields(
  value: unknown,
  ...keys: string[]
): value is Record<string, unknown> {
  return (
    object(value) &&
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

function readPins(value: unknown) {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > MAX_RECORD_PACKAGES
  )
    invalid("package pins");
  const pins: Pin[] = [];
  const coordinates = new Set<string>();
  for (const pin of value as unknown[]) {
    if (
      !fields(pin, "id", "version", "digest") ||
      !packageId(pin.id) ||
      !version(pin.version) ||
      typeof pin.digest !== "string" ||
      !/^sha256:[0-9a-f]{64}$/.test(pin.digest)
    )
      invalid("package pin");
    const key = coordinate(pin.id, pin.version);
    if (coordinates.has(key)) invalid(`duplicate pin ${key}`);
    coordinates.add(key);
    pins.push({ id: pin.id, version: pin.version, digest: pin.digest });
  }
  return { pins, coordinates };
}

function readSettings(
  raw: unknown,
  coordinates: ReadonlySet<string>,
  changes: boolean
): EncodedSettings {
  if (!object(raw) || (changes && !Object.keys(raw).length))
    invalid("settings map");
  for (const [key, values] of Object.entries(raw)) {
    if (!coordinates.has(key) || !object(values)) invalid("settings package");
    const names = Object.keys(values);
    if (
      !names.length ||
      names.length > NMESH_SETTINGS_MAX_KEYS ||
      !names.every(name => /^[a-z][A-Za-z0-9]{0,31}$/.test(name))
    )
      invalid("setting keys");
  }
  // parseStrictJson has already validated every leaf; its declaration determines its meaning.
  return raw as EncodedSettings;
}

function readInput(
  input: unknown,
  coordinates: ReadonlySet<string>,
  lastAt: number
): EncodedInput {
  if (!object(input)) invalid("recorded input");
  const { type, at } = input;
  if (!integer(at, Number.MAX_SAFE_INTEGER) || at < lastAt)
    invalid("recorded input time");
  switch (type) {
    case "tick":
      if (fields(input, "type", "at")) return { type, at };
      break;
    case "cell":
      if (
        fields(input, "type", "x", "y", "at") &&
        integer(input.x, 127) &&
        integer(input.y, 127)
      )
        return { type, x: input.x, y: input.y, at };
      break;
    case "press":
    case "release":
      if (
        fields(input, "type", "id", "at") &&
        typeof input.id === "string" &&
        input.id.length <= 256
      )
        return { type, id: input.id, at };
      break;
    case "effect": {
      const { id, value } = input;
      if (
        fields(input, "type", "id", "value", "at") &&
        at === lastAt &&
        typeof id === "string" &&
        id.length > 0 &&
        id.length <= 256 &&
        ((fields(value, "ok", "data") && value.ok === true) ||
          (fields(value, "ok", "error") &&
            value.ok === false &&
            typeof value.error === "string"))
      )
        return { type, id, value: value as JsonValue, at };
      break;
    }
    case "settings":
      if (fields(input, "type", "at", "changes"))
        return {
          type,
          at,
          changes: readSettings(input.changes, coordinates, true)
        };
      break;
  }
  return invalid("recorded input");
}

function readTranscript(bytes: Uint8Array): EncodedRecord {
  const raw = parseStrictJson(bytes, {
    maxBytes: MAX_TRANSCRIPT_BYTES,
    maxDepth: GUEST_JSON_MAX_DEPTH + 4,
    maxItems: 1_000_000
  });
  if (!object(raw)) invalid("transcript fields");
  // Older formats do not have a settings snapshot. Report the incompatibility first.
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
      "settings",
      "initialHash",
      "steps"
    )
  )
    invalid("transcript fields");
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
  const { pins, coordinates } = readPins(raw.pins);
  if (!coordinates.has(coordinate(id, release)))
    invalid("application is not pinned");
  const settings = readSettings(raw.settings, coordinates, false);
  let lastAt = 0;
  const transcript = (steps as unknown[]).map(step => {
    if (!fields(step, "input", "hash") || !hash(step.hash))
      invalid("recorded step");
    const input = readInput(step.input, coordinates, lastAt);
    lastAt = input.at;
    return { input, hash: step.hash };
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
    settings,
    steps: transcript
  };
}

/** Recover and validate the settings using the pinned declarations, not the shape of a JSON value. */
export async function decodeRecordSettings(
  record: EncodedRecord,
  graph: readonly ValidatedNmeshPackage[]
): Promise<PortableRecord> {
  const packages = new Map(
    graph.map(pkg => {
      const { id, version } = pkg.manifest.package;
      return [coordinate(id, version), pkg];
    })
  );
  async function decode(raw: EncodedSettings): Promise<SettingsSnapshot> {
    let snapshot: SettingsSnapshot = raw;
    for (const [coord, group] of Object.entries(raw)) {
      const pkg = packages.get(coord);
      const specs = pkg?.manifest.settings;
      if (!pkg || !specs) invalid(`no settings declared by ${coord}`);
      let values: SettingsSnapshot[string] = group;
      for (const [key, encoded] of Object.entries(group)) {
        const spec = Object.hasOwn(specs, key) ? specs[key] : undefined;
        if (!spec) invalid(`unknown setting ${key} of ${coord}`);
        const value = await decodeValue(pkg, spec, encoded);
        if (value === undefined)
          invalid(`invalid value for setting ${key} of ${coord}`);
        if (value !== encoded) {
          if (snapshot === raw) snapshot = { ...raw };
          if (values === group) snapshot[coord] = values = { ...group };
          values[key] = value;
        }
      }
    }
    return snapshot;
  }

  const settings = await decode(record.settings);
  let steps: Step[] = record.steps;
  for (const [index, step] of record.steps.entries()) {
    if (step.input.type !== "settings") continue;
    const changes = await decode(step.input.changes);
    if (changes === step.input.changes) continue;
    if (steps === record.steps) steps = record.steps.slice();
    steps[index] = { input: { ...step.input, changes }, hash: step.hash };
  }
  return settings === record.settings && steps === record.steps
    ? record
    : { ...record, settings, steps };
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
    settings,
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
  let json = metadata.slice(0, -1);
  function append(part: string): void {
    if (json.length + part.length > MAX_TRANSCRIPT_BYTES)
      invalid("transcript exceeds 16 MiB");
    json += part;
  }
  // Encode a setting at a time: a snapshot or a single live change can exceed the entire file budget.
  function appendSettings(snapshot: SettingsSnapshot): void {
    if (!object(snapshot)) invalid("settings map");
    append("{");
    let groupSeparator = "";
    for (const [coord, values] of Object.entries(snapshot)) {
      if (!object(values)) invalid("settings package");
      append(`${groupSeparator}${JSON.stringify(coord)}:{`);
      groupSeparator = ",";
      let separator = "";
      for (const [key, value] of Object.entries(values)) {
        append(`${separator}${JSON.stringify(key)}:`);
        append(JSON.stringify(encodeValue(value)));
        separator = ",";
      }
      append("}");
    }
    append("}");
  }
  append(',"settings":');
  appendSettings(settings);
  append(',"steps":[');
  for (const [index, step] of steps.entries()) {
    if (index) append(",");
    if (step.input.type === "settings") {
      if (
        !fields(step, "input", "hash") ||
        !fields(step.input, "type", "at", "changes")
      )
        invalid("recorded settings input");
      append(
        `{"input":{"type":"settings","at":${JSON.stringify(step.input.at)},"changes":`
      );
      appendSettings(step.input.changes);
      append(`},"hash":${JSON.stringify(step.hash)}}`);
    } else {
      // Preserve guest-visible key order inside recorded effect values.
      append(JSON.stringify(step));
    }
  }
  append("]}");
  const bytes = encoder.encode(json);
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
): Promise<{ record: EncodedRecord; archives: Blob[] }> {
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
