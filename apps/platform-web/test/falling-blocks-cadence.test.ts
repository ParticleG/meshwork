import { describe, expect, test } from "bun:test";
import {
  canonicalHash,
  command,
  createRngState,
  createSession,
  logicalTick,
  replay,
  restoreSession,
  type DomainEvent,
  type ReplayRecord,
  type ReplayTranscript,
  type SimulationInput,
  type Snapshot
} from "@meshwork/core";
import {
  FALLING_BLOCKS_APPROVAL,
  createHardDropCommand,
  createInitialFallingBlocksScheduler,
  createInitialFallingBlocksState,
  createMoveCommand,
  createRotateCommand,
  createSoftDropCommand,
  resolveFallingBlocksRules,
  type FallingBlocksCommand,
  type FallingBlocksEvent,
  type FallingBlocksSchedulerPayload,
  type FallingBlocksState
} from "../src/rulesets/falling-blocks";

const SEED = 0x5eed_c0de;
const AUTHORITY_STEP_MS = 19;
const SUSPEND_FROM_STEP = 14;
const REMOUNT_AT_STEP = 32;
const MID_RUN_STEP = 27;

function createCorpus(): readonly SimulationInput<FallingBlocksCommand>[] {
  const inputs: SimulationInput<FallingBlocksCommand>[] = [];
  let sequence = 0;
  let tick = 0;
  const pushCommand = (value: FallingBlocksCommand) =>
    inputs.push(command(sequence++, value));
  const pushTick = () => inputs.push(logicalTick(sequence++, ++tick));

  pushTick();
  const horizontalPlacements = [
    [-1, -1, -1, -1, -1],
    [1, 1, 1],
    [-1, -1],
    [1, 1],
    [-1],
    [1],
    [],
    [-1, -1, -1]
  ] as const;

  horizontalPlacements.forEach((moves, pieceIndex) => {
    pushCommand(
      createRotateCommand(
        pieceIndex % 2 === 0 ? "clockwise" : "counterclockwise"
      )
    );
    for (const deltaX of moves) pushCommand(createMoveCommand(deltaX));
    pushCommand(createSoftDropCommand());
    pushCommand(createHardDropCommand());
    pushTick();
  });

  return Object.freeze(inputs);
}

const CORPUS = createCorpus();
const RULES = resolveFallingBlocksRules(FALLING_BLOCKS_APPROVAL);
const INITIAL_SNAPSHOT = createSession({
  initialState: createInitialFallingBlocksState(),
  rng: createRngState(SEED),
  scheduler: createInitialFallingBlocksScheduler(),
  rules: RULES
}).snapshot();

type GameSnapshot = Snapshot<FallingBlocksState, FallingBlocksSchedulerPayload>;
type GameRecord = ReplayRecord<FallingBlocksCommand, FallingBlocksEvent>;
type GameTranscript = ReplayTranscript<
  FallingBlocksState,
  FallingBlocksCommand,
  FallingBlocksEvent,
  FallingBlocksSchedulerPayload
>;

interface Observation {
  readonly step: number;
  readonly snapshotHash: string;
  readonly eventOrders: readonly number[];
}

interface RunResult {
  readonly records: readonly GameRecord[];
  readonly revisionHashes: readonly string[];
  readonly events: readonly DomainEvent<FallingBlocksEvent>[];
  readonly snapshot: GameSnapshot;
  readonly transcript: GameTranscript;
  readonly transcriptHash: string;
  readonly observations: readonly Observation[];
  readonly pinnedSnapshot: GameSnapshot;
}

function regularFrames(hz: number): readonly number[] {
  const end = CORPUS.length * AUTHORITY_STEP_MS + 100;
  const interval = 1_000 / hz;
  return Object.freeze(
    Array.from(
      { length: Math.ceil(end / interval) },
      (_, index) => Math.round((index + 1) * interval * 1_000) / 1_000
    )
  );
}

function irregularFrames(): readonly number[] {
  const intervals = [7, 41, 13, 67, 5, 29, 83, 11] as const;
  const end = CORPUS.length * AUTHORITY_STEP_MS + 100;
  const frames: number[] = [];
  let elapsed = 0;
  let cursor = 0;
  while (elapsed <= end) {
    elapsed += intervals[cursor++ % intervals.length]!;
    frames.push(elapsed);
  }
  return Object.freeze(frames);
}

const CADENCES = Object.freeze([
  { name: "headless", frames: Object.freeze([] as number[]) },
  { name: "30Hz", frames: regularFrames(30) },
  { name: "60Hz", frames: regularFrames(60) },
  { name: "120Hz", frames: regularFrames(120) },
  { name: "irregular", frames: irregularFrames() }
]);

function execute(frames: readonly number[]): RunResult {
  const session = restoreSession(INITIAL_SNAPSHOT, RULES);
  const observations: Observation[] = [];
  let frameCursor = 0;
  let lastObservedEventOrder = -1;
  let pinnedSnapshot: GameSnapshot | undefined;

  const observe = (step: number) => {
    const snapshot = session.snapshot();
    const eventOrders = session
      .transcript()
      .records.flatMap(record => record.events)
      .filter(event => event.order > lastObservedEventOrder)
      .map(event => event.order);
    if (eventOrders.length > 0) lastObservedEventOrder = eventOrders.at(-1)!;
    observations.push(
      Object.freeze({
        step,
        snapshotHash: snapshot.hash,
        eventOrders: Object.freeze(eventOrders)
      })
    );
  };

  CORPUS.forEach((input, step) => {
    session.transition(input);
    if (step === MID_RUN_STEP) pinnedSnapshot = session.snapshot();

    const authorityTime = (step + 1) * AUTHORITY_STEP_MS;
    while (
      frames[frameCursor] !== undefined &&
      frames[frameCursor]! <= authorityTime
    ) {
      if (step < SUSPEND_FROM_STEP || step >= REMOUNT_AT_STEP) observe(step);
      frameCursor += 1;
    }
  });

  while (frames[frameCursor] !== undefined) {
    observe(CORPUS.length);
    frameCursor += 1;
  }

  const transcript = session.transcript();
  const records = transcript.records as readonly GameRecord[];
  return Object.freeze({
    records,
    revisionHashes: Object.freeze(records.map(record => record.revisionHash)),
    events: Object.freeze(records.flatMap(record => record.events)),
    snapshot: session.snapshot(),
    transcript,
    transcriptHash: canonicalHash(transcript),
    observations: Object.freeze(observations),
    pinnedSnapshot: pinnedSnapshot!
  });
}

const GOLDEN = Object.freeze({
  decisionsHash:
    "aaf2d70a798dea497919de77025dd387bb0df6c3e0eba32ff04b1ec63d6d1ee3",
  revisionHashesHash:
    "49adaf78f4a9a7d28f2bfd913a48735a5b034484237964416b926ec4f9e9ceb7",
  eventsHash:
    "1680629e950d66d507ec09675aa455d932b586b42846847294e46a3862cbeb15",
  finalSnapshotHash:
    "3f49e83af66699ff0052fc7dd50236c5cf17d4c260d90f90bd274b65ed482a29",
  transcriptHash:
    "08bf2f2fe7a98ede2d08706740ed71e36946b48360e634d70053dde0ffee92ec",
  finalRng: Object.freeze({
    algorithm: "xorshift32" as const,
    value: 3302598295,
    draws: 12
  }),
  finalBagGeneration: 2,
  finalBagRemaining: Object.freeze([
    "hook-right",
    "hook-left",
    "skew-right",
    "skew-left",
    "tee"
  ]),
  finalScore: 220,
  finalLines: 0,
  finalStatus: "playing" as const
});

function decisions(records: readonly GameRecord[]) {
  return records.map(record => ({
    accepted: record.accepted,
    reason: record.reason,
    details: record.details
  }));
}

function reorderFirstDropBeforeMovement(): readonly SimulationInput<FallingBlocksCommand>[] {
  const reordered = [...CORPUS];
  const movementIndex = reordered.findIndex(
    input => input.kind === "command" && input.command.kind === "move"
  );
  const dropIndex = reordered.findIndex(
    input => input.kind === "command" && input.command.kind === "hard-drop"
  );
  const movement = reordered[movementIndex]!;
  const drop = reordered[dropIndex]!;
  if (movement.kind !== "command" || drop.kind !== "command")
    throw new Error("Corpus commands missing");
  reordered[movementIndex] = command(movement.sequence, drop.command);
  reordered[dropIndex] = command(drop.sequence, movement.command);
  return Object.freeze(reordered);
}

describe("falling-blocks authoritative cadence corpus", () => {
  test("is invariant across presentation cadence, suspension, restore, and replay", () => {
    const runs = CADENCES.map(cadence => ({
      cadence,
      result: execute(cadence.frames)
    }));
    const baseline = runs[0]!.result;

    expect(Object.isFrozen(CORPUS)).toBe(true);
    expect(baseline.snapshot.state.bag.generation).toBeGreaterThanOrEqual(2);
    expect(baseline.events.some(event => event.event.kind === "moved")).toBe(
      true
    );
    expect(baseline.events.some(event => event.event.kind === "rotated")).toBe(
      true
    );
    expect(baseline.events.some(event => event.event.kind === "locked")).toBe(
      true
    );
    expect(baseline.records.some(record => !record.accepted)).toBe(true);

    for (const { cadence, result } of runs) {
      expect(decisions(result.records), cadence.name).toEqual(
        decisions(baseline.records)
      );
      expect(result.revisionHashes, cadence.name).toEqual(
        baseline.revisionHashes
      );
      expect(result.events, cadence.name).toEqual(baseline.events);
      expect(result.snapshot.rng, cadence.name).toEqual(baseline.snapshot.rng);
      expect(result.snapshot.state.bag, cadence.name).toEqual(
        baseline.snapshot.state.bag
      );
      expect(result.snapshot.state.score, cadence.name).toBe(
        baseline.snapshot.state.score
      );
      expect(result.snapshot.state.lines, cadence.name).toBe(
        baseline.snapshot.state.lines
      );
      expect(result.snapshot.state.status, cadence.name).toBe(
        baseline.snapshot.state.status
      );
      expect(result.snapshot.hash, cadence.name).toBe(baseline.snapshot.hash);
      expect(result.transcriptHash, cadence.name).toBe(baseline.transcriptHash);
    }

    for (const { cadence, result } of runs.slice(1)) {
      expect(
        result.observations.some(
          observation => observation.step < SUSPEND_FROM_STEP
        ),
        cadence.name
      ).toBe(true);
      expect(
        result.observations.some(
          observation => observation.step >= REMOUNT_AT_STEP
        ),
        cadence.name
      ).toBe(true);
      expect(
        result.observations.some(
          observation => observation.eventOrders.length > 0
        ),
        cadence.name
      ).toBe(true);
    }

    expect(canonicalHash(decisions(baseline.records))).toBe(
      GOLDEN.decisionsHash
    );
    expect(canonicalHash(baseline.revisionHashes)).toBe(
      GOLDEN.revisionHashesHash
    );
    expect(canonicalHash(baseline.events)).toBe(GOLDEN.eventsHash);
    expect(baseline.snapshot.hash).toBe(GOLDEN.finalSnapshotHash);
    expect(baseline.transcriptHash).toBe(GOLDEN.transcriptHash);
    expect(baseline.snapshot.rng).toEqual(GOLDEN.finalRng);
    expect(baseline.snapshot.state.bag.generation).toBe(
      GOLDEN.finalBagGeneration
    );
    expect(canonicalHash(baseline.snapshot.state.bag.remaining)).toBe(
      canonicalHash(GOLDEN.finalBagRemaining)
    );
    expect(baseline.snapshot.state.score).toBe(GOLDEN.finalScore);
    expect(baseline.snapshot.state.lines).toBe(GOLDEN.finalLines);
    expect(baseline.snapshot.state.status).toBe(GOLDEN.finalStatus);

    const restored = restoreSession(baseline.pinnedSnapshot, RULES);
    for (const input of CORPUS.slice(MID_RUN_STEP + 1))
      restored.transition(input);
    expect(restored.snapshot()).toEqual(baseline.snapshot);

    expect(replay(baseline.transcript, RULES).snapshot()).toEqual(
      baseline.snapshot
    );
  });

  test("diverges when command order changes without changing sequence authority", () => {
    const baseline = execute([]);
    const reordered = restoreSession(INITIAL_SNAPSHOT, RULES);
    for (const input of reorderFirstDropBeforeMovement())
      reordered.transition(input);

    expect(canonicalHash(reordered.transcript().records)).not.toBe(
      canonicalHash(baseline.records)
    );
    expect(reordered.snapshot().hash).not.toBe(baseline.snapshot.hash);
  });
});
