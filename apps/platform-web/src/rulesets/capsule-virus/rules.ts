import {
  createSchedulerState,
  freezeJson,
  type RuleDecision
} from "@meshwork/core";
import {
  CAPSULE_VIRUS_CHAIN_DEPTH_CAP,
  CAPSULE_VIRUS_EVENT_CAP,
  CAPSULE_VIRUS_GRAVITY_ID,
  CAPSULE_VIRUS_GRAVITY_INTERVAL,
  CAPSULE_VIRUS_GRAVITY_WAVE_CAP,
  CAPSULE_VIRUS_LOCK_DELAY,
  CAPSULE_VIRUS_MAX_BAG_GENERATION,
  CAPSULE_VIRUS_LOCK_ID,
  CAPSULE_VIRUS_SPAWN_ORIGIN,
  applyCapsuleVirusGravityWave,
  canPlaceCapsuleVirusActive,
  capsuleVirusCellSnapshot,
  cellsForCapsuleVirusActive,
  clearCapsuleVirusCells,
  createEmptyCapsuleVirusBoard,
  findCapsuleVirusMatchUnion,
  findCapsuleVirusRotation,
  getCapsuleVirusDropDistance,
  severCapsuleVirusLinks,
  translateCapsuleVirusActive
} from "./mechanics";
import type {
  CapsuleVirusActiveCapsule,
  CapsuleVirusCommand,
  CapsuleVirusConfig,
  CapsuleVirusEvent,
  CapsuleVirusPair,
  CapsuleVirusRules,
  CapsuleVirusSchedulerPayload,
  CapsuleVirusSchedulerState,
  CapsuleVirusSettledCell,
  CapsuleVirusState
} from "./types";
import {
  freezeCapsuleVirusEvents,
  snapshotCapsuleVirusCommand,
  snapshotCapsuleVirusConfig,
  snapshotCapsuleVirusSchedulerPayload,
  snapshotCapsuleVirusSchedulerState,
  snapshotCapsuleVirusState,
  validateCapsuleVirusEvent,
  validateCapsuleVirusState
} from "./validation";

export const CAPSULE_VIRUS_PAIR_CATALOG: readonly CapsuleVirusPair[] =
  freezeJson([
    ["red", "red"],
    ["red", "yellow"],
    ["red", "blue"],
    ["yellow", "red"],
    ["yellow", "yellow"],
    ["yellow", "blue"],
    ["blue", "red"],
    ["blue", "yellow"],
    ["blue", "blue"]
  ]);

export const CAPSULE_VIRUS_INITIAL_VIRUSES = freezeJson([
  { id: "virus:0", color: "red", x: 1, y: 10 },
  { id: "virus:1", color: "yellow", x: 4, y: 10 },
  { id: "virus:2", color: "blue", x: 2, y: 11 },
  { id: "virus:3", color: "red", x: 6, y: 11 },
  { id: "virus:4", color: "yellow", x: 0, y: 12 },
  { id: "virus:5", color: "blue", x: 3, y: 12 },
  { id: "virus:6", color: "red", x: 7, y: 12 },
  { id: "virus:7", color: "blue", x: 1, y: 13 },
  { id: "virus:8", color: "yellow", x: 5, y: 13 },
  { id: "virus:9", color: "red", x: 2, y: 14 },
  { id: "virus:10", color: "blue", x: 6, y: 14 },
  { id: "virus:11", color: "yellow", x: 4, y: 15 }
] as const);

export const CAPSULE_VIRUS_DEFAULT_CONFIG: CapsuleVirusConfig = freezeJson({
  schemaVersion: 1,
  initialViruses: CAPSULE_VIRUS_INITIAL_VIRUSES
});

const GRAVITY_PAYLOAD: CapsuleVirusSchedulerPayload = Object.freeze({
  schemaVersion: 1,
  kind: "gravity"
});
const LOCK_PAYLOAD: CapsuleVirusSchedulerPayload = Object.freeze({
  schemaVersion: 1,
  kind: "lock"
});

type TransitionContext = Parameters<CapsuleVirusRules["transition"]>[0];
type Failure =
  | "bag-generation-overflow"
  | "capsule-index-overflow"
  | "chain-depth-cap-exhausted"
  | "event-cap-exhausted"
  | "gravity-wave-cap-exhausted"
  | "lock-deadline-overflow"
  | "rng-overflow"
  | "scheduler-overflow";

function reject(
  reason: string
): RuleDecision<CapsuleVirusState, CapsuleVirusEvent> {
  return Object.freeze({ accepted: false as const, reason, details: null });
}
function accept(
  state: CapsuleVirusState,
  events: CapsuleVirusEvent[]
): RuleDecision<CapsuleVirusState, CapsuleVirusEvent> {
  validateCapsuleVirusState(state);
  for (const event of events) validateCapsuleVirusEvent(event);
  return Object.freeze({
    accepted: true as const,
    state: snapshotCapsuleVirusState(state),
    events: freezeCapsuleVirusEvents(events)
  });
}
function appendEvent(
  events: CapsuleVirusEvent[],
  event: CapsuleVirusEvent
): Failure | null {
  if (events.length >= CAPSULE_VIRUS_EVENT_CAP) return "event-cap-exhausted";
  events.push(event);
  return null;
}

export function createInitialCapsuleVirusState(
  config: CapsuleVirusConfig = CAPSULE_VIRUS_DEFAULT_CONFIG
): CapsuleVirusState {
  const captured = snapshotCapsuleVirusConfig(config);
  const board = createEmptyCapsuleVirusBoard();
  for (const virus of captured.initialViruses)
    board[virus.y]![virus.x] = {
      id: virus.id,
      kind: "virus",
      color: virus.color,
      partnerId: null
    };
  return snapshotCapsuleVirusState({
    schemaVersion: 1,
    board,
    active: null,
    bag: { generation: 0, remaining: [] },
    nextCapsuleIndex: 0,
    virusCount: captured.initialViruses.length,
    groundedSinceTick: null,
    status: "playing"
  });
}

export function createInitialCapsuleVirusScheduler(): CapsuleVirusSchedulerState {
  return createSchedulerState<CapsuleVirusSchedulerPayload>({
    nextSequence: 1,
    items: [
      {
        id: CAPSULE_VIRUS_GRAVITY_ID,
        dueTick: 1,
        priority: 10,
        sequence: 0,
        payload: GRAVITY_PAYLOAD
      }
    ]
  });
}

export function createMoveCommand(deltaX: -1 | 1): CapsuleVirusCommand {
  return snapshotCapsuleVirusCommand({
    schemaVersion: 1,
    kind: "move",
    deltaX
  });
}
export function createRotateCommand(
  direction: "clockwise" | "counterclockwise"
): CapsuleVirusCommand {
  return snapshotCapsuleVirusCommand({
    schemaVersion: 1,
    kind: "rotate",
    direction
  });
}
export function createSoftDropCommand(): CapsuleVirusCommand {
  return snapshotCapsuleVirusCommand({ schemaVersion: 1, kind: "soft-drop" });
}
export function createHardDropCommand(): CapsuleVirusCommand {
  return snapshotCapsuleVirusCommand({ schemaVersion: 1, kind: "hard-drop" });
}

export function canApplyCapsuleVirusCommand(
  state: CapsuleVirusState,
  command: CapsuleVirusCommand
): boolean {
  let capturedState: CapsuleVirusState;
  let capturedCommand: CapsuleVirusCommand;
  try {
    capturedState = snapshotCapsuleVirusState(state);
    capturedCommand = snapshotCapsuleVirusCommand(command);
  } catch {
    return false;
  }
  if (capturedState.status !== "playing" || capturedState.active === null)
    return false;
  if (capturedCommand.kind === "move")
    return canPlaceCapsuleVirusActive(
      translateCapsuleVirusActive(
        capturedState.active,
        capturedCommand.deltaX,
        0
      ),
      capturedState.board
    );
  if (capturedCommand.kind === "rotate")
    return (
      findCapsuleVirusRotation(
        capturedState.active,
        capturedCommand.direction,
        capturedState.board
      ) !== null
    );
  if (capturedCommand.kind === "soft-drop")
    return canPlaceCapsuleVirusActive(
      translateCapsuleVirusActive(capturedState.active, 0, 1),
      capturedState.board
    );
  return true;
}

function scheduleAt(
  context: TransitionContext,
  id: typeof CAPSULE_VIRUS_GRAVITY_ID | typeof CAPSULE_VIRUS_LOCK_ID,
  dueTick: number,
  priority: 0 | 10,
  payload: CapsuleVirusSchedulerPayload
): Failure | null {
  if (!Number.isSafeInteger(dueTick) || dueTick <= context.tick)
    return "lock-deadline-overflow";
  context.scheduler.cancel(id);
  if (context.scheduler.state.nextSequence === Number.MAX_SAFE_INTEGER)
    return "scheduler-overflow";
  context.scheduler.schedule(id, dueTick, priority, payload);
  return null;
}
function scheduleGravity(context: TransitionContext): Failure | null {
  const dueTick = context.tick + CAPSULE_VIRUS_GRAVITY_INTERVAL;
  return scheduleAt(
    context,
    CAPSULE_VIRUS_GRAVITY_ID,
    dueTick,
    10,
    GRAVITY_PAYLOAD
  );
}
function scheduleLock(
  context: TransitionContext,
  groundedSinceTick: number
): Failure | null {
  const dueTick = groundedSinceTick + CAPSULE_VIRUS_LOCK_DELAY;
  return scheduleAt(context, CAPSULE_VIRUS_LOCK_ID, dueTick, 0, LOCK_PAYLOAD);
}
type CapturedSchedulerItem = Readonly<{
  id: string;
  dueTick: number;
  priority: number;
  payload: CapsuleVirusSchedulerPayload;
}>;

function groundedLockInvariant(
  state: CapsuleVirusState,
  tick: number,
  future: CapsuleVirusSchedulerState,
  due: readonly CapturedSchedulerItem[]
): string | null {
  const futureLocks = future.items.filter(item => item.payload.kind === "lock");
  const dueLocks = due.filter(item => item.payload.kind === "lock");
  if (state.groundedSinceTick === null)
    return futureLocks.length === 0 && dueLocks.length === 0
      ? null
      : "grounded-lock-invariant";
  if (state.groundedSinceTick > tick) return "future-grounding-tick";
  const deadline = state.groundedSinceTick + CAPSULE_VIRUS_LOCK_DELAY;
  if (!Number.isSafeInteger(deadline)) return "lock-deadline-overflow";
  if (deadline < tick) return "grounded-lock-invariant";
  if (deadline === tick)
    return futureLocks.length === 0 &&
      dueLocks.length === 1 &&
      dueLocks[0]!.dueTick === deadline
      ? null
      : "grounded-lock-invariant";
  return dueLocks.length === 0 &&
    futureLocks.length === 1 &&
    futureLocks[0]!.dueTick === deadline
    ? null
    : "grounded-lock-invariant";
}

function takeNextPair(
  state: CapsuleVirusState,
  context: TransitionContext
):
  | {
      readonly pair: CapsuleVirusPair;
      readonly bag: CapsuleVirusState["bag"];
      readonly capsuleIndex: number;
      readonly nextCapsuleIndex: number;
    }
  | Failure {
  if (state.nextCapsuleIndex === Number.MAX_SAFE_INTEGER)
    return "capsule-index-overflow";
  let remaining = state.bag.remaining;
  let generation = state.bag.generation;
  if (remaining.length === 0) {
    if (generation >= CAPSULE_VIRUS_MAX_BAG_GENERATION)
      return "bag-generation-overflow";
    try {
      remaining = context.rng.shuffle(CAPSULE_VIRUS_PAIR_CATALOG);
    } catch (error) {
      if (error instanceof RangeError) return "rng-overflow";
      throw error;
    }
    generation += 1;
  }
  return {
    pair: remaining[0]!,
    bag: { generation, remaining: remaining.slice(1) },
    capsuleIndex: state.nextCapsuleIndex,
    nextCapsuleIndex: state.nextCapsuleIndex + 1
  };
}

function spawnCapsule(
  state: CapsuleVirusState,
  context: TransitionContext,
  events: CapsuleVirusEvent[]
): CapsuleVirusState | Failure {
  const next = takeNextPair(state, context);
  if (typeof next === "string") return next;
  const active: CapsuleVirusActiveCapsule = {
    capsuleIndex: next.capsuleIndex,
    orientation: 0,
    origin: { ...CAPSULE_VIRUS_SPAWN_ORIGIN },
    colors: [next.pair[0], next.pair[1]]
  };
  if (!canPlaceCapsuleVirusActive(active, state.board)) {
    const failure = appendEvent(events, {
      schemaVersion: 1,
      kind: "game-lost",
      reason: "blocked-spawn",
      virusCount: state.virusCount
    });
    if (failure !== null) return failure;
    return {
      ...state,
      active: null,
      bag: next.bag,
      nextCapsuleIndex: next.nextCapsuleIndex,
      groundedSinceTick: null,
      status: "lost"
    };
  }
  const failure = appendEvent(events, {
    schemaVersion: 1,
    kind: "capsule-spawned",
    capsuleIndex: active.capsuleIndex,
    orientation: 0,
    origin: { ...active.origin },
    colors: [...active.colors],
    cells: cellsForCapsuleVirusActive(active)
  });
  if (failure !== null) return failure;
  return {
    ...state,
    active,
    bag: next.bag,
    nextCapsuleIndex: next.nextCapsuleIndex,
    groundedSinceTick: null
  };
}

function lockAndResolve(
  state: CapsuleVirusState,
  context: TransitionContext,
  events: CapsuleVirusEvent[]
): CapsuleVirusState | Failure {
  const active = state.active!;
  const activeCells = cellsForCapsuleVirusActive(active);
  const board = state.board.map(row => [...row]);
  const a: CapsuleVirusSettledCell = {
    id: activeCells[0].id,
    kind: "capsule",
    color: activeCells[0].color,
    partnerId: activeCells[1].id
  };
  const b: CapsuleVirusSettledCell = {
    id: activeCells[1].id,
    kind: "capsule",
    color: activeCells[1].color,
    partnerId: activeCells[0].id
  };
  board[activeCells[0].y]![activeCells[0].x] = a;
  board[activeCells[1].y]![activeCells[1].x] = b;
  let failure = appendEvent(events, {
    schemaVersion: 1,
    kind: "capsule-locked",
    capsuleIndex: active.capsuleIndex,
    cells: [
      capsuleVirusCellSnapshot(a, activeCells[0].x, activeCells[0].y),
      capsuleVirusCellSnapshot(b, activeCells[1].x, activeCells[1].y)
    ]
  });
  if (failure !== null) return failure;
  let next: CapsuleVirusState = {
    ...state,
    board,
    active: null,
    groundedSinceTick: null
  };
  let matches = findCapsuleVirusMatchUnion(next.board);
  let depth = 0;
  while (matches.length > 0) {
    depth += 1;
    if (depth > CAPSULE_VIRUS_CHAIN_DEPTH_CAP)
      return "chain-depth-cap-exhausted";
    failure = appendEvent(events, {
      schemaVersion: 1,
      kind: "resolution-started",
      depth
    });
    if (failure !== null) return failure;
    const severed = severCapsuleVirusLinks(next.board, matches);
    if (severed.links.length > 0) {
      failure = appendEvent(events, {
        schemaVersion: 1,
        kind: "links-severed",
        depth,
        links: severed.links
      });
      if (failure !== null) return failure;
    }
    const virusesCleared = matches.filter(cell => cell.kind === "virus").length;
    const virusCount = next.virusCount - virusesCleared;
    next = {
      ...next,
      board: clearCapsuleVirusCells(severed.board, matches),
      virusCount
    };
    failure = appendEvent(events, {
      schemaVersion: 1,
      kind: "cells-cleared",
      depth,
      cells: matches,
      virusesCleared,
      virusesRemaining: virusCount
    });
    if (failure !== null) return failure;
    let wave = 0;
    while (true) {
      const gravity = applyCapsuleVirusGravityWave(next.board);
      if (gravity.movements.length === 0) break;
      wave += 1;
      if (wave > CAPSULE_VIRUS_GRAVITY_WAVE_CAP)
        return "gravity-wave-cap-exhausted";
      next = { ...next, board: gravity.board };
      failure = appendEvent(events, {
        schemaVersion: 1,
        kind: "gravity-applied",
        depth,
        wave,
        movements: gravity.movements
      });
      if (failure !== null) return failure;
    }
    failure = appendEvent(events, {
      schemaVersion: 1,
      kind: "chain-completed",
      depth,
      virusCount: next.virusCount
    });
    if (failure !== null) return failure;
    matches = findCapsuleVirusMatchUnion(next.board);
  }
  failure = appendEvent(events, {
    schemaVersion: 1,
    kind: "board-stabilized",
    virusCount: next.virusCount
  });
  if (failure !== null) return failure;
  context.scheduler.cancel(CAPSULE_VIRUS_LOCK_ID);
  context.scheduler.cancel(CAPSULE_VIRUS_GRAVITY_ID);
  if (next.virusCount === 0) {
    failure = appendEvent(events, {
      schemaVersion: 1,
      kind: "game-won",
      virusCount: 0
    });
    if (failure !== null) return failure;
    return { ...next, status: "won" };
  }
  const spawned = spawnCapsule(next, context, events);
  if (typeof spawned === "string") return spawned;
  if (spawned.status === "lost") return spawned;
  failure = scheduleGravity(context);
  return failure ?? spawned;
}

function applyGroundingAfterAdjustment(
  state: CapsuleVirusState,
  active: CapsuleVirusActiveCapsule,
  context: TransitionContext,
  events: CapsuleVirusEvent[]
): CapsuleVirusState | Failure {
  if (
    canPlaceCapsuleVirusActive(
      translateCapsuleVirusActive(active, 0, 1),
      state.board
    )
  ) {
    context.scheduler.cancel(CAPSULE_VIRUS_LOCK_ID);
    return { ...state, active, groundedSinceTick: null };
  }
  if (state.groundedSinceTick !== null)
    return { ...state, active, groundedSinceTick: state.groundedSinceTick };
  const failure = scheduleLock(context, context.tick);
  if (failure !== null) return failure;
  const eventFailure = appendEvent(events, {
    schemaVersion: 1,
    kind: "capsule-grounded",
    capsuleIndex: active.capsuleIndex,
    tick: context.tick,
    cells: cellsForCapsuleVirusActive(active)
  });
  if (eventFailure !== null) return eventFailure;
  return { ...state, active, groundedSinceTick: context.tick };
}

function moveActiveDown(
  state: CapsuleVirusState,
  context: TransitionContext,
  cause: "gravity" | "soft-drop",
  events: CapsuleVirusEvent[]
): CapsuleVirusState | Failure | "blocked-soft-drop" {
  const active = state.active!;
  const moved = translateCapsuleVirusActive(active, 0, 1);
  if (!canPlaceCapsuleVirusActive(moved, state.board)) {
    if (cause === "soft-drop") return "blocked-soft-drop";
    if (state.groundedSinceTick !== null) return state;
    const failure = scheduleLock(context, context.tick);
    if (failure !== null) return failure;
    const eventFailure = appendEvent(events, {
      schemaVersion: 1,
      kind: "capsule-grounded",
      capsuleIndex: active.capsuleIndex,
      tick: context.tick,
      cells: cellsForCapsuleVirusActive(active)
    });
    if (eventFailure !== null) return eventFailure;
    return { ...state, groundedSinceTick: context.tick };
  }
  context.scheduler.cancel(CAPSULE_VIRUS_LOCK_ID);
  const failure = appendEvent(events, {
    schemaVersion: 1,
    kind: "capsule-moved",
    capsuleIndex: active.capsuleIndex,
    cause,
    fromOrigin: { ...active.origin },
    toOrigin: { ...moved.origin },
    fromCells: cellsForCapsuleVirusActive(active),
    toCells: cellsForCapsuleVirusActive(moved)
  });
  if (failure !== null) return failure;
  return applyGroundingAfterAdjustment(state, moved, context, events);
}

const rules: CapsuleVirusRules = {
  transition(context) {
    let state: CapsuleVirusState;
    try {
      state = snapshotCapsuleVirusState(context.state);
    } catch {
      return reject("malformed-state");
    }
    let futureScheduler: CapsuleVirusSchedulerState;
    let dueScheduler: readonly CapturedSchedulerItem[];
    try {
      futureScheduler = snapshotCapsuleVirusSchedulerState(
        context.scheduler.state
      );
      dueScheduler = context.scheduler.due.map(item => {
        const payload = snapshotCapsuleVirusSchedulerPayload(item.payload);
        const expectedId =
          payload.kind === "gravity"
            ? CAPSULE_VIRUS_GRAVITY_ID
            : CAPSULE_VIRUS_LOCK_ID;
        const expectedPriority = payload.kind === "gravity" ? 10 : 0;
        if (item.id !== expectedId || item.priority !== expectedPriority)
          throw new TypeError(
            "Capsule-virus due scheduler item has inconsistent ID or priority"
          );
        return {
          id: expectedId,
          dueTick: item.dueTick,
          priority: expectedPriority,
          payload
        };
      });
    } catch {
      return reject("malformed-scheduler-payload");
    }
    const lockFailure = groundedLockInvariant(
      state,
      context.tick,
      futureScheduler,
      dueScheduler
    );
    if (lockFailure !== null) return reject(lockFailure);
    let command: CapsuleVirusCommand | null = null;
    if (context.input.kind === "command") {
      try {
        command = snapshotCapsuleVirusCommand(context.input.command);
      } catch {
        return reject("malformed-command");
      }
    }
    const events: CapsuleVirusEvent[] = [];
    if (state.status !== "playing") {
      if (command !== null) return reject("game-finished");
      context.scheduler.cancel(CAPSULE_VIRUS_GRAVITY_ID);
      context.scheduler.cancel(CAPSULE_VIRUS_LOCK_ID);
      return accept(state, events);
    }

    if (context.input.kind === "tick") {
      let next = state;
      if (dueScheduler.length === 0) return accept(next, events);
      for (const item of dueScheduler) {
        if (item.payload.kind === "lock") {
          if (
            next.active === null ||
            next.groundedSinceTick === null ||
            canPlaceCapsuleVirusActive(
              translateCapsuleVirusActive(next.active, 0, 1),
              next.board
            )
          )
            continue;
          if (next.groundedSinceTick > context.tick)
            return reject("future-grounding-tick");
          const elapsed = context.tick - next.groundedSinceTick;
          if (elapsed < CAPSULE_VIRUS_LOCK_DELAY) {
            const failure = scheduleLock(context, next.groundedSinceTick);
            if (failure !== null) return reject(failure);
            continue;
          }
          const locked = lockAndResolve(next, context, events);
          if (typeof locked === "string") return reject(locked);
          next = locked;
          break;
        }
        if (next.active === null) {
          const spawned = spawnCapsule(next, context, events);
          if (typeof spawned === "string") return reject(spawned);
          next = spawned;
        } else {
          const moved = moveActiveDown(next, context, "gravity", events);
          if (typeof moved === "string") return reject(moved);
          next = moved;
        }
        if (next.status === "playing") {
          const failure = scheduleGravity(context);
          if (failure !== null) return reject(failure);
        }
      }
      return accept(next, events);
    }

    if (state.active === null) return reject("capsule-not-spawned");
    if (command!.kind === "move") {
      const moved = translateCapsuleVirusActive(
        state.active,
        command!.deltaX,
        0
      );
      if (!canPlaceCapsuleVirusActive(moved, state.board))
        return reject("blocked-move");
      let failure = appendEvent(events, {
        schemaVersion: 1,
        kind: "capsule-moved",
        capsuleIndex: state.active.capsuleIndex,
        cause: "move",
        fromOrigin: { ...state.active.origin },
        toOrigin: { ...moved.origin },
        fromCells: cellsForCapsuleVirusActive(state.active),
        toCells: cellsForCapsuleVirusActive(moved)
      });
      if (failure !== null) return reject(failure);
      const next = applyGroundingAfterAdjustment(state, moved, context, events);
      if (typeof next === "string") return reject(next);
      return accept(next, events);
    }
    if (command!.kind === "rotate") {
      const rotated = findCapsuleVirusRotation(
        state.active,
        command!.direction,
        state.board
      );
      if (rotated === null) return reject("blocked-rotation");
      let failure = appendEvent(events, {
        schemaVersion: 1,
        kind: "capsule-rotated",
        capsuleIndex: state.active.capsuleIndex,
        direction: command!.direction,
        fromOrientation: state.active.orientation,
        toOrientation: rotated.active.orientation,
        fromOrigin: { ...state.active.origin },
        toOrigin: { ...rotated.active.origin },
        kick: { ...rotated.kick },
        fromCells: cellsForCapsuleVirusActive(state.active),
        toCells: cellsForCapsuleVirusActive(rotated.active)
      });
      if (failure !== null) return reject(failure);
      const next = applyGroundingAfterAdjustment(
        state,
        rotated.active,
        context,
        events
      );
      if (typeof next === "string") return reject(next);
      return accept(next, events);
    }
    if (command!.kind === "soft-drop") {
      const next = moveActiveDown(state, context, "soft-drop", events);
      if (next === "blocked-soft-drop") return reject(next);
      if (typeof next === "string") return reject(next);
      return accept(next, events);
    }

    const distance = getCapsuleVirusDropDistance(state.active, state.board);
    const landed = translateCapsuleVirusActive(state.active, 0, distance);
    if (distance > 0) {
      const failure = appendEvent(events, {
        schemaVersion: 1,
        kind: "capsule-moved",
        capsuleIndex: state.active.capsuleIndex,
        cause: "hard-drop",
        fromOrigin: { ...state.active.origin },
        toOrigin: { ...landed.origin },
        fromCells: cellsForCapsuleVirusActive(state.active),
        toCells: cellsForCapsuleVirusActive(landed)
      });
      if (failure !== null) return reject(failure);
    }
    const locked = lockAndResolve(
      { ...state, active: landed, groundedSinceTick: context.tick },
      context,
      events
    );
    if (typeof locked === "string") return reject(locked);
    return accept(locked, events);
  }
};

export const capsuleVirusRules: CapsuleVirusRules = Object.freeze(rules);
