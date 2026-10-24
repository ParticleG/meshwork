import {
  assertJsonValue,
  canonicalHash,
  canonicalSerialize,
  type JsonValue,
  type ReplayRecord,
  type SimulationInput,
  type Snapshot,
  type TransitionResult
} from "@meshwork/core";
import {
  findFirstPartyGameImplementation,
  type FirstPartyGameEntry,
  type TrustedGameDefinitions
} from "../first-party-games";
import { computeLockDigest } from "../packages/lock";
import {
  isNmeshGameManifest,
  isNmeshResourceManifest,
  isNmeshRulesManifest,
  type Sha256Digest
} from "@meshwork/package-format";
import type {
  ExactLock,
  InstalledNmeshPackage,
  PackageReference,
  RulesApprovalEntry
} from "../packages/types";
import {
  computeSessionRecordDigest,
  recordBody,
  validateSessionRecord
} from "./schema";
import {
  CHECKPOINT_INTERVAL,
  MAX_CHECKPOINTS,
  RECORD_FORMAT_VERSION,
  TRUSTED_INITIAL_DEFINITION_DOMAIN,
  SessionRecordError,
  type CreateSessionRecordOptions,
  type SessionRecord,
  type SessionGameId,
  type SessionRecordBody,
  type SessionRecordCheckpoint,
  type SessionRecordEnvironment,
  type TrustedGameSession,
  type VerifiedSessionRecord
} from "./types";

function equal(left: unknown, right: unknown): boolean {
  try {
    assertJsonValue(left);
    assertJsonValue(right);
    return canonicalSerialize(left) === canonicalSerialize(right);
  } catch {
    return false;
  }
}

function identity(message: string): never {
  throw new SessionRecordError("identity-mismatch", "identity", message);
}

function trustedImplementation(record: SessionRecord): FirstPartyGameEntry {
  const entry = findFirstPartyGameImplementation(
    record.gameId,
    record.rulesApproval.rulesContract,
    record.rulesApproval.implementationId
  );
  if (entry === undefined)
    identity(
      `No trusted first-party implementation is registered for ${record.gameId}`
    );
  return entry;
}

export function computeTrustedInitialDefinitionDigest(
  gameConfig: JsonValue,
  rulesDefaults: JsonValue
): Sha256Digest {
  return `sha256:${canonicalHash({
    domain: TRUSTED_INITIAL_DEFINITION_DOMAIN,
    gameConfig,
    rulesDefaults
  })}`;
}

function packageKey(
  packageDigest: Sha256Digest,
  archiveDigest: Sha256Digest
): string {
  return `${packageDigest}\0${archiveDigest}`;
}

interface PinnedSessionInputs {
  readonly definitions: TrustedGameDefinitions;
  readonly packageReferences: readonly PackageReference[];
}

function resolvePinnedSessionInputs(
  lock: ExactLock,
  gameId: SessionGameId,
  selectedResourcePackageDigest: Sha256Digest | null,
  approval: RulesApprovalEntry,
  installed: readonly InstalledNmeshPackage[]
): PinnedSessionInputs {
  const packages = new Map<string, InstalledNmeshPackage>();
  for (const pkg of installed) {
    const key = packageKey(pkg.packageDigest, pkg.archiveDigest);
    if (packages.has(key))
      identity(`Duplicate installed exact package ${pkg.packageDigest}`);
    packages.set(key, pkg);
  }

  const references: PackageReference[] = [];
  for (const node of lock.nodes) {
    const pkg = packages.get(
      packageKey(node.packageDigest, node.archiveDigest)
    );
    if (pkg === undefined)
      throw new SessionRecordError(
        "missing-package",
        "identity",
        `Missing exact package ${node.packageDigest}/${node.archiveDigest}`
      );
    if (
      pkg.manifest.package.id !== node.id ||
      pkg.manifest.package.version !== node.version ||
      pkg.manifest.package.kind !== node.kind
    )
      identity(`Installed package metadata mismatch for ${node.id}`);
    references.push(
      Object.freeze({
        packageDigest: node.packageDigest,
        archiveDigest: node.archiveDigest
      })
    );
  }

  const gameNodes = lock.nodes.filter(
    node =>
      node.kind === "game" && node.packageDigest === lock.rootPackageDigest
  );
  if (gameNodes.length !== 1) identity("Lock root game identity is ambiguous");
  const gameNode = gameNodes[0]!;
  const gamePackage = packages.get(
    packageKey(gameNode.packageDigest, gameNode.archiveDigest)
  )!;
  const gameManifest = gamePackage.manifest;
  if (!isNmeshGameManifest(gameManifest) || gameManifest.game.gameId !== gameId)
    identity("Game identity mismatch");

  const rulesDependencies = gameNode.dependencies.filter(
    dependency => dependency.role === "rules"
  );
  if (rulesDependencies.length !== 1)
    identity("Game must select exactly one pinned rules package");
  const rulesDependency = rulesDependencies[0]!;
  const rulesNodes = lock.nodes.filter(
    node =>
      node.kind === "rules" &&
      node.id === rulesDependency.id &&
      node.packageDigest === rulesDependency.packageDigest
  );
  if (rulesNodes.length !== 1)
    identity("Pinned rules package identity is ambiguous");
  const rulesNode = rulesNodes[0]!;
  const rulesPackage = packages.get(
    packageKey(rulesNode.packageDigest, rulesNode.archiveDigest)
  )!;
  const rulesManifest = rulesPackage.manifest;
  if (
    !isNmeshRulesManifest(rulesManifest) ||
    gameManifest.game.rules !== rulesNode.id ||
    approval.rulesPackageDigest !== rulesNode.packageDigest ||
    approval.rulesContract !== rulesManifest.rules.contract
  )
    identity("Pinned rules package does not match the record approval");

  if (selectedResourcePackageDigest !== null) {
    const resourceDependencies = gameNode.dependencies.filter(
      dependency =>
        dependency.role === "resource" &&
        dependency.packageDigest === selectedResourcePackageDigest
    );
    const resourceNodes = lock.nodes.filter(
      node =>
        node.kind === "resource" &&
        node.packageDigest === selectedResourcePackageDigest &&
        resourceDependencies.some(dependency => dependency.id === node.id)
    );
    if (resourceNodes.length !== 1)
      identity("Recorded resource skin is not an exact pinned dependency");
    const resourceNode = resourceNodes[0]!;
    const resourcePackage = packages.get(
      packageKey(resourceNode.packageDigest, resourceNode.archiveDigest)
    );
    if (
      resourcePackage === undefined ||
      !isNmeshResourceManifest(resourcePackage.manifest)
    )
      identity("Recorded resource skin identity mismatch");
  }

  const gameConfig = gamePackage.payloads[gameManifest.game.config];
  const rulesDefaults = rulesPackage.payloads[rulesManifest.rules.defaults];
  if (gameConfig === undefined || rulesDefaults === undefined)
    identity("Pinned trusted definition payload is missing");
  return Object.freeze({
    definitions: Object.freeze({ gameConfig, rulesDefaults }),
    packageReferences: Object.freeze(references)
  });
}

function verifyIdentities(
  record: SessionRecord,
  environment: SessionRecordEnvironment
): PinnedSessionInputs {
  const activation = environment.activation;
  if (record.lockDigest !== computeLockDigest(record.lock))
    identity("Record lock digest does not match its lock");
  if (
    record.lockDigest !== activation.lockDigest ||
    !equal(record.lock, activation.lock)
  )
    identity("Activation lock mismatch");
  if (
    !equal(record.rulesApproval, record.lock.rulesApproval) ||
    !equal(record.rulesApproval, activation.lock.rulesApproval)
  )
    identity("Rules approval mismatch");
  if (record.gamePackageDigest !== record.lock.rootPackageDigest)
    identity("Game package is not the lock root");
  const pinned = resolvePinnedSessionInputs(
    record.lock,
    record.gameId,
    record.selectedResourcePackageDigest,
    record.rulesApproval,
    environment.packages
  );
  const definitions = computeTrustedInitialDefinitionDigest(
    pinned.definitions.gameConfig,
    pinned.definitions.rulesDefaults
  );
  if (record.trustedInitialDefinitionDigest !== definitions)
    identity("Trusted initial definitions mismatch");
  return pinned;
}

function checkpointIndexes(record: SessionRecord): ReadonlySet<number> {
  const result = new Set<number>();
  let previous = 0;
  for (const checkpoint of record.claimedCheckpoints) {
    if (
      checkpoint.recordIndex <= previous ||
      checkpoint.recordIndex > record.transcript.records.length
    )
      throw new SessionRecordError(
        "checkpoint-diverged",
        "semantics",
        "Checkpoint indices must be unique, strictly increasing, and in range"
      );
    result.add(checkpoint.recordIndex);
    previous = checkpoint.recordIndex;
  }
  return result;
}

function replayRecordFromTransition(
  result: TransitionResult<JsonValue, JsonValue, JsonValue, JsonValue>
): ReplayRecord<JsonValue, JsonValue> {
  return result.accepted
    ? {
        input: result.input,
        accepted: true,
        reason: null,
        details: null,
        revisionHash: result.current.hash,
        events: result.events
      }
    : {
        input: result.input,
        accepted: false,
        reason: result.reason,
        details: result.details,
        revisionHash: result.revision.hash,
        events: result.events
      };
}

interface ReplayResult {
  readonly session: TrustedGameSession;
  readonly snapshots: ReadonlyMap<number, Snapshot>;
}

function replayFully(
  record: SessionRecord,
  entry: FirstPartyGameEntry,
  definitions: TrustedGameDefinitions,
  retainedIndexes: ReadonlySet<number>
): ReplayResult {
  try {
    entry.validateApproval(record.rulesApproval);
  } catch (cause) {
    throw new SessionRecordError(
      "identity-mismatch",
      "identity",
      `Record identity does not match the pinned ${record.gameId} implementation`,
      { cause }
    );
  }
  try {
    entry.validateDefinitions(definitions);
  } catch (cause) {
    throw new SessionRecordError(
      "identity-mismatch",
      "identity",
      `Pinned ${record.gameId} definitions are not supported by the approved implementation`,
      { cause }
    );
  }
  const session = entry.createTrustedSession(record.initialSeed, definitions);
  const initial = session.snapshot();
  if (!equal(initial, record.transcript.initialSnapshot))
    throw new SessionRecordError(
      "replay-diverged",
      "semantics",
      "Trusted initial snapshot diverged"
    );
  const snapshots = new Map<number, Snapshot>();
  for (const [index, expected] of record.transcript.records.entries()) {
    if (expected.input.sequence !== index)
      throw new SessionRecordError(
        "replay-diverged",
        "semantics",
        `Transcript sequence gap at record ${index}`
      );
    let input: SimulationInput<JsonValue>;
    if (expected.input.kind === "command") {
      const command = expected.input.command;
      try {
        entry.validateCommand(command);
      } catch (cause) {
        throw new SessionRecordError(
          "invalid-command",
          "semantics",
          `Invalid ${record.gameId} command payload`,
          { cause }
        );
      }
      input = { kind: "command", sequence: expected.input.sequence, command };
    } else {
      input = expected.input;
    }
    let actual: ReplayRecord<JsonValue, JsonValue>;
    try {
      actual = replayRecordFromTransition(session.transition(input));
    } catch (cause) {
      throw new SessionRecordError(
        "replay-diverged",
        "semantics",
        `Illegal input at record ${index}`,
        { cause }
      );
    }
    if (!equal(actual, expected))
      throw new SessionRecordError(
        "replay-diverged",
        "semantics",
        `Claimed transition diverged at record ${index}`
      );
    const recordIndex = index + 1;
    if (retainedIndexes.has(recordIndex))
      snapshots.set(recordIndex, session.snapshot());
  }
  const finalSnapshot = session.snapshot();
  if (!equal(finalSnapshot, record.transcript.finalSnapshot))
    throw new SessionRecordError(
      "replay-diverged",
      "semantics",
      "Final snapshot diverged"
    );
  return { session, snapshots };
}

function preferredCheckpointIndexes(length: number): readonly number[] {
  const result: number[] = [];
  for (
    let index = CHECKPOINT_INTERVAL;
    index <= length;
    index += CHECKPOINT_INTERVAL
  )
    result.push(index);
  if (length > 0 && result.at(-1) !== length) result.push(length);
  if (result.length > MAX_CHECKPOINTS)
    throw new SessionRecordError(
      "invalid-schema",
      "schema",
      "Too many preferred checkpoints"
    );
  return result;
}

function verifyCheckpoints(
  record: SessionRecord,
  snapshots: ReadonlyMap<number, Snapshot>
): void {
  for (const [index, claimed] of record.claimedCheckpoints.entries())
    if (!equal(claimed.snapshot, snapshots.get(claimed.recordIndex)))
      throw new SessionRecordError(
        "checkpoint-diverged",
        "semantics",
        `Checkpoint ${index} diverged`
      );
}

export function verifySessionRecord(
  recordValue: SessionRecord,
  environment: SessionRecordEnvironment
): VerifiedSessionRecord {
  const record = validateSessionRecord(recordValue);
  if (record.recordDigest !== computeSessionRecordDigest(recordBody(record)))
    throw new SessionRecordError(
      "invalid-record-digest",
      "identity",
      "Record digest mismatch"
    );
  const entry = trustedImplementation(record);
  const pinned = verifyIdentities(record, environment);
  const indexes = checkpointIndexes(record);
  const replayed = replayFully(record, entry, pinned.definitions, indexes);
  verifyCheckpoints(record, replayed.snapshots);
  if (
    record.kind === "save" &&
    !equal(record.resumeSnapshot, replayed.session.snapshot())
  )
    throw new SessionRecordError(
      "resume-diverged",
      "semantics",
      "Resume snapshot diverged from reconstructed history"
    );
  return Object.freeze({
    record,
    session: replayed.session,
    createReplaySession: () =>
      entry.createTrustedSession(record.initialSeed, pinned.definitions),
    packageReferences: pinned.packageReferences
  });
}

export function createSessionRecord(
  options: CreateSessionRecordOptions
): SessionRecord {
  const activation = options.environment.activation;
  const pinned = resolvePinnedSessionInputs(
    activation.lock,
    options.gameId,
    activation.selectedResourcePackageDigest,
    activation.lock.rulesApproval,
    options.environment.packages
  );
  const provisionalBody: SessionRecordBody = {
    recordFormatVersion: RECORD_FORMAT_VERSION,
    id: options.id,
    title: options.title,
    kind: options.kind,
    gameId: options.gameId,
    gamePackageDigest: activation.lock.rootPackageDigest,
    lockDigest: activation.lockDigest,
    lock: activation.lock,
    rulesApproval: activation.lock.rulesApproval,
    selectedResourcePackageDigest: activation.selectedResourcePackageDigest,
    trustedInitialDefinitionDigest: computeTrustedInitialDefinitionDigest(
      pinned.definitions.gameConfig,
      pinned.definitions.rulesDefaults
    ),
    initialSeed: options.initialSeed,
    transcript: options.transcript,
    claimedCheckpoints: [],
    resumeSnapshot:
      options.kind === "save" ? options.transcript.finalSnapshot : null
  };
  const provisional = validateSessionRecord({
    ...provisionalBody,
    recordDigest: computeSessionRecordDigest(provisionalBody)
  });
  const entry = trustedImplementation(provisional);
  verifyIdentities(provisional, options.environment);
  const preferredIndexes = preferredCheckpointIndexes(
    options.transcript.records.length
  );
  const replayed = replayFully(
    provisional,
    entry,
    pinned.definitions,
    new Set(preferredIndexes)
  );
  const checkpoints: SessionRecordCheckpoint[] = preferredIndexes.map(
    recordIndex =>
      Object.freeze({
        recordIndex,
        snapshot: replayed.snapshots.get(recordIndex)!
      })
  );
  const body: SessionRecordBody = {
    ...provisionalBody,
    claimedCheckpoints: Object.freeze(checkpoints)
  };
  const record = validateSessionRecord({
    ...body,
    recordDigest: computeSessionRecordDigest(body)
  });
  verifySessionRecord(record, options.environment);
  return Object.freeze(record);
}
