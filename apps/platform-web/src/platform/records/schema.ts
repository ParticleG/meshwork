import {
  assertJsonValue,
  canonicalHash,
  canonicalSerialize,
  validateRngState,
  validateSchedulerState,
  validateSnapshot,
  type JsonArray,
  type JsonObject,
  type JsonValue,
  type ReplayTranscript,
  type Snapshot
} from "@meshwork/core";
import { validateGameId } from "../first-party-games";
import { parseStrictJson, type Sha256Digest } from "@meshwork/package-format";
import type { ExactLock, RulesApprovalEntry } from "../packages/types";
import {
  MAX_CHECKPOINTS,
  MAX_RECORD_BYTES,
  MAX_RECORD_DEPTH,
  MAX_RECORD_ITEMS,
  MAX_RECORD_TEXT_BYTES,
  MAX_TRANSCRIPT_RECORDS,
  SESSION_RECORD_DOMAIN,
  SessionRecordError,
  type SessionRecord,
  type SessionRecordBody,
  type SessionRecordCheckpoint
} from "./types";

const encoder = new TextEncoder();
const digestPattern = /^sha256:[0-9a-f]{64}$/;

function fail(message: string): never {
  throw new SessionRecordError("invalid-schema", "schema", message);
}
function isJsonArray(value: JsonValue): value is JsonArray {
  return Array.isArray(value);
}
function isJsonObject(value: JsonValue): value is JsonObject {
  return value !== null && typeof value === "object" && !isJsonArray(value);
}
function object(value: unknown, name: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    fail(`${name} must be an object`);
  return value as Record<string, unknown>;
}
function exact(
  value: Record<string, unknown>,
  keys: readonly string[],
  name: string
): void {
  const actual = Object.keys(value);
  if (actual.length !== keys.length || keys.some(key => !actual.includes(key)))
    fail(`${name} contains unknown or missing fields`);
}
function text(
  value: unknown,
  name: string,
  maxBytes = MAX_RECORD_TEXT_BYTES
): asserts value is string {
  if (typeof value !== "string" || encoder.encode(value).byteLength > maxBytes)
    fail(`${name} must be a bounded string`);
}
function digest(value: unknown, name: string): asserts value is Sha256Digest {
  if (typeof value !== "string" || !digestPattern.test(value))
    fail(`${name} must be a canonical SHA-256 digest`);
}
function safe(
  value: unknown,
  name: string,
  positive = false
): asserts value is number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < (positive ? 1 : 0) ||
    Object.is(value, -0)
  )
    fail(
      `${name} must be a ${positive ? "positive" : "non-negative"} safe integer`
    );
}
function denseArray(
  value: unknown,
  name: string,
  maximum: number
): readonly unknown[] {
  if (!Array.isArray(value) || value.length > maximum)
    fail(`${name} must be a bounded array`);
  for (let index = 0; index < value.length; index += 1)
    if (!(index in value)) fail(`${name} must not be sparse`);
  return value;
}
function validateJson(
  value: unknown,
  name: string
): asserts value is JsonValue {
  try {
    assertJsonValue(value);
  } catch (cause) {
    throw new SessionRecordError(
      "invalid-schema",
      "schema",
      `${name} must be JSON`,
      { cause }
    );
  }
}
function validateRecordSnapshot(
  value: unknown,
  name: string
): asserts value is Snapshot {
  validateJson(value, name);
  if (!isJsonObject(value)) fail(`${name} must be an object`);
  exact(
    value,
    [
      "coreSemanticsVersion",
      "revision",
      "logicalTick",
      "nextSequence",
      "nextEventOrder",
      "state",
      "rng",
      "scheduler",
      "hash"
    ],
    name
  );

  const {
    coreSemanticsVersion,
    revision,
    logicalTick,
    nextSequence,
    nextEventOrder,
    state,
    rng,
    scheduler,
    hash
  } = value;
  if (coreSemanticsVersion !== 2)
    fail(`${name} has unsupported core semantics`);
  safe(revision, `${name}.revision`);
  safe(logicalTick, `${name}.logicalTick`);
  safe(nextSequence, `${name}.nextSequence`);
  safe(nextEventOrder, `${name}.nextEventOrder`);
  validateJson(state, `${name}.state`);
  text(hash, `${name}.hash`, 256);
  validateRngState(rng);
  validateSchedulerState(scheduler);

  // Every Snapshot field has been independently proven above at this hostile
  // JSON boundary; keep the typed witness local to the core invariant check.
  const provenSnapshot: Snapshot = {
    coreSemanticsVersion,
    revision,
    logicalTick,
    nextSequence,
    nextEventOrder,
    state,
    rng,
    scheduler,
    hash
  };
  validateSnapshot(provenSnapshot);
}

function validateApproval(value: unknown): asserts value is RulesApprovalEntry {
  const approval = object(value, "rulesApproval");
  exact(
    approval,
    [
      "rulesPackageDigest",
      "rulesContract",
      "apiVersion",
      "coreSemanticsVersion",
      "implementationId",
      "implementationDigest",
      "schemas"
    ],
    "rulesApproval"
  );
  digest(approval.rulesPackageDigest, "rulesApproval.rulesPackageDigest");
  text(approval.rulesContract, "rulesApproval.rulesContract");
  if (approval.apiVersion !== 1 || approval.coreSemanticsVersion !== 2)
    fail("Unsupported rules approval version");
  text(approval.implementationId, "rulesApproval.implementationId");
  digest(approval.implementationDigest, "rulesApproval.implementationDigest");
  const schemas = object(approval.schemas, "rulesApproval.schemas");
  const allowed = ["command", "config", "state", "event", "schedulerPayload"];
  if (
    Object.keys(schemas).some(key => !allowed.includes(key)) ||
    !["command", "config", "state", "event"].every(key => key in schemas)
  )
    fail("rulesApproval.schemas contains unknown or missing fields");
  for (const [key, item] of Object.entries(schemas))
    text(item, `rulesApproval.schemas.${key}`);
}

function validateLock(value: unknown): asserts value is ExactLock {
  const lock = object(value, "lock");
  exact(
    lock,
    [
      "lockVersion",
      "rootPackageDigest",
      "platformApiVersion",
      "coreSemanticsVersion",
      "nodes",
      "rulesApproval"
    ],
    "lock"
  );
  if (
    lock.lockVersion !== 1 ||
    lock.platformApiVersion !== 1 ||
    lock.coreSemanticsVersion !== 2
  )
    fail("Unsupported lock version");
  digest(lock.rootPackageDigest, "lock.rootPackageDigest");
  validateApproval(lock.rulesApproval);
  const nodes = denseArray(lock.nodes, "lock.nodes", MAX_RECORD_ITEMS);
  const identities = new Set<string>();
  for (const [index, raw] of nodes.entries()) {
    const node = object(raw, `lock.nodes[${index}]`);
    exact(
      node,
      [
        "id",
        "version",
        "kind",
        "packageDigest",
        "archiveDigest",
        "dependencies"
      ],
      `lock.nodes[${index}]`
    );
    text(node.id, "node.id");
    text(node.version, "node.version");
    if (
      node.kind !== "game" &&
      node.kind !== "rules" &&
      node.kind !== "resource"
    )
      fail("Invalid lock node kind");
    digest(node.packageDigest, "node.packageDigest");
    digest(node.archiveDigest, "node.archiveDigest");
    const identity = `${node.id}\0${node.version}\0${node.packageDigest}\0${node.archiveDigest}`;
    if (identities.has(identity)) fail("Duplicate lock node");
    identities.add(identity);
    for (const dependencyRaw of denseArray(
      node.dependencies,
      "node.dependencies",
      MAX_RECORD_ITEMS
    )) {
      const dependency = object(dependencyRaw, "lock dependency");
      exact(dependency, ["role", "id", "packageDigest"], "lock dependency");
      if (dependency.role !== "rules" && dependency.role !== "resource")
        fail("Invalid dependency role");
      text(dependency.id, "dependency.id");
      digest(dependency.packageDigest, "dependency.packageDigest");
    }
  }
}

function validateInput(value: unknown): void {
  const input = object(value, "transcript input");
  if (input.kind === "command") {
    exact(input, ["kind", "sequence", "command"], "command input");
    safe(input.sequence, "input.sequence");
    validateJson(input.command, "input.command");
  } else if (input.kind === "tick") {
    exact(input, ["kind", "sequence", "tick"], "tick input");
    safe(input.sequence, "input.sequence");
    safe(input.tick, "input.tick", true);
  } else fail("Unknown transcript input kind");
}
function validateEvents(value: unknown): void {
  for (const raw of denseArray(value, "record.events", MAX_RECORD_ITEMS)) {
    const event = object(raw, "domain event");
    exact(event, ["order", "revision", "tick", "event"], "domain event");
    safe(event.order, "event.order");
    safe(event.revision, "event.revision");
    safe(event.tick, "event.tick");
    validateJson(event.event, "event.event");
  }
}
function validateTranscript(value: unknown): asserts value is ReplayTranscript {
  const transcript = object(value, "transcript");
  exact(
    transcript,
    ["coreSemanticsVersion", "initialSnapshot", "records", "finalSnapshot"],
    "transcript"
  );
  if (transcript.coreSemanticsVersion !== 2)
    fail("Unsupported transcript semantics");
  try {
    validateRecordSnapshot(
      transcript.initialSnapshot,
      "transcript.initialSnapshot"
    );
    validateRecordSnapshot(
      transcript.finalSnapshot,
      "transcript.finalSnapshot"
    );
  } catch (cause) {
    throw new SessionRecordError(
      "invalid-schema",
      "schema",
      "Invalid transcript snapshot",
      { cause }
    );
  }
  const records = denseArray(
    transcript.records,
    "transcript.records",
    MAX_TRANSCRIPT_RECORDS
  );
  for (const [index, raw] of records.entries()) {
    const record = object(raw, `transcript.records[${index}]`);
    exact(
      record,
      ["input", "accepted", "reason", "details", "revisionHash", "events"],
      `transcript.records[${index}]`
    );
    validateInput(record.input);
    text(record.revisionHash, "record.revisionHash", 256);
    if (record.accepted === true) {
      if (record.reason !== null || record.details !== null)
        fail("Accepted record has rejection fields");
      validateEvents(record.events);
    } else if (record.accepted === false) {
      text(record.reason, "record.reason", 1024);
      validateJson(record.details, "record.details");
      if (denseArray(record.events, "rejected record events", 0).length !== 0)
        fail("Rejected record has events");
    } else fail("Invalid record acceptance variant");
  }
}
function validateCheckpoint(
  value: unknown,
  index: number
): asserts value is SessionRecordCheckpoint {
  const checkpoint = object(value, `claimedCheckpoints[${index}]`);
  exact(checkpoint, ["recordIndex", "snapshot"], "checkpoint");
  safe(checkpoint.recordIndex, "checkpoint.recordIndex");
  try {
    validateRecordSnapshot(checkpoint.snapshot, "checkpoint.snapshot");
  } catch (cause) {
    throw new SessionRecordError(
      "invalid-schema",
      "schema",
      "Invalid checkpoint snapshot",
      { cause }
    );
  }
}

export function computeSessionRecordDigest(
  body: SessionRecordBody
): Sha256Digest {
  return `sha256:${canonicalHash({ domain: SESSION_RECORD_DOMAIN, record: body })}`;
}
export function encodeSessionRecord(record: SessionRecord): Uint8Array {
  const bytes = encoder.encode(canonicalSerialize(record));
  if (bytes.byteLength > MAX_RECORD_BYTES)
    throw new SessionRecordError(
      "record-too-large",
      "decode",
      "Encoded record exceeds 8 MiB"
    );
  return bytes;
}
export function decodeSessionRecord(bytes: Uint8Array): SessionRecord {
  let parsed: JsonValue;
  try {
    parsed = parseStrictJson(bytes, {
      maxBytes: MAX_RECORD_BYTES,
      maxDepth: MAX_RECORD_DEPTH,
      maxItems: MAX_RECORD_ITEMS
    });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Invalid JSON";
    throw new SessionRecordError(
      bytes.byteLength > MAX_RECORD_BYTES ? "record-too-large" : "invalid-json",
      "decode",
      message,
      { cause }
    );
  }
  return validateSessionRecord(parsed);
}
export function validateSessionRecord(value: unknown): SessionRecord {
  const record = object(value, "record");
  const bodyKeys = [
    "recordFormatVersion",
    "id",
    "title",
    "kind",
    "gameId",
    "gamePackageDigest",
    "lockDigest",
    "lock",
    "rulesApproval",
    "selectedResourcePackageDigest",
    "trustedInitialDefinitionDigest",
    "initialSeed",
    "transcript",
    "claimedCheckpoints",
    "resumeSnapshot"
  ] as const;
  exact(record, [...bodyKeys, "recordDigest"], "record");
  if (record.recordFormatVersion !== 1) fail("Unsupported record format");
  text(record.id, "record.id");
  text(record.title, "record.title");
  if (record.id.length === 0) fail("record.id must not be empty");
  if (record.kind !== "save" && record.kind !== "replay")
    fail("Invalid record kind");
  try {
    validateGameId(record.gameId, "record.gameId");
  } catch {
    fail("Invalid game ID");
  }
  digest(record.gamePackageDigest, "record.gamePackageDigest");
  digest(record.lockDigest, "record.lockDigest");
  validateLock(record.lock);
  validateApproval(record.rulesApproval);
  if (record.selectedResourcePackageDigest !== null)
    digest(
      record.selectedResourcePackageDigest,
      "selectedResourcePackageDigest"
    );
  digest(
    record.trustedInitialDefinitionDigest,
    "trustedInitialDefinitionDigest"
  );
  if (
    typeof record.initialSeed !== "number" ||
    !Number.isInteger(record.initialSeed) ||
    record.initialSeed < 0 ||
    record.initialSeed > 0xffff_ffff
  )
    fail("initialSeed must be uint32");
  validateTranscript(record.transcript);
  const checkpoints = denseArray(
    record.claimedCheckpoints,
    "claimedCheckpoints",
    MAX_CHECKPOINTS
  );
  checkpoints.forEach(validateCheckpoint);
  if (record.kind === "replay") {
    if (record.resumeSnapshot !== null)
      fail("Replay record cannot contain resumeSnapshot");
  } else {
    if (record.resumeSnapshot === null)
      fail("Save record requires resumeSnapshot");
    try {
      validateRecordSnapshot(record.resumeSnapshot, "record.resumeSnapshot");
    } catch (cause) {
      throw new SessionRecordError(
        "invalid-schema",
        "schema",
        "Invalid resume snapshot",
        { cause }
      );
    }
  }
  digest(record.recordDigest, "record.recordDigest");
  return record as unknown as SessionRecord;
}
export function recordBody(record: SessionRecord): SessionRecordBody {
  const { recordDigest: _recordDigest, ...body } = record;
  return body;
}
