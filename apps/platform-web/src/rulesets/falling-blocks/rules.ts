import {
  createSchedulerState,
  type GridCell,
  type RuleDecision
} from "@meshwork/core";
import {
  FALLING_BLOCKS_HEIGHT,
  FALLING_BLOCKS_PIECES,
  FALLING_BLOCKS_SPAWN_ORIGIN,
  FALLING_BLOCKS_WIDTH,
  canPlaceActive,
  cellsForActive,
  clearScore,
  compactRows,
  dropDistance,
  findRotation,
  translatedActive
} from "./mechanics";
import type {
  FallingBlocksActivePiece,
  FallingBlocksCell,
  FallingBlocksCommand,
  FallingBlocksEvent,
  FallingBlocksPiece,
  FallingBlocksRules,
  FallingBlocksSchedulerPayload,
  FallingBlocksSchedulerState,
  FallingBlocksState
} from "./types";
import {
  assertFallingBlocksState,
  freezeFallingBlocksCommand,
  freezeFallingBlocksEvents,
  freezeFallingBlocksState,
  isFallingBlocksCommand,
  isFallingBlocksSchedulerPayload
} from "./validation";

const GRAVITY_ID = "falling-blocks:gravity";
const LOCK_ID = "falling-blocks:lock";
const GRAVITY_PAYLOAD: FallingBlocksSchedulerPayload = Object.freeze({
  schemaVersion: 1,
  kind: "gravity"
});
const LOCK_PAYLOAD: FallingBlocksSchedulerPayload = Object.freeze({
  schemaVersion: 1,
  kind: "lock"
});

type TransitionContext = Parameters<FallingBlocksRules["transition"]>[0];

function reject(
  reason: string
): RuleDecision<FallingBlocksState, FallingBlocksEvent> {
  return Object.freeze({ accepted: false as const, reason, details: null });
}

export function createInitialFallingBlocksState(): FallingBlocksState {
  const board = Array.from({ length: FALLING_BLOCKS_HEIGHT }, () =>
    Array<FallingBlocksCell>(FALLING_BLOCKS_WIDTH).fill(null)
  );
  return freezeFallingBlocksState({
    schemaVersion: 1,
    board,
    active: null,
    bag: { remaining: [], generation: 0 },
    score: 0,
    lines: 0,
    groundedSinceTick: null,
    status: "playing"
  });
}

export function createInitialFallingBlocksScheduler(): FallingBlocksSchedulerState {
  return createSchedulerState<FallingBlocksSchedulerPayload>({
    nextSequence: 1,
    items: [
      {
        id: GRAVITY_ID,
        dueTick: 1,
        priority: 10,
        sequence: 0,
        payload: GRAVITY_PAYLOAD
      }
    ]
  });
}

export function createMoveCommand(deltaX: -1 | 1): FallingBlocksCommand {
  if (deltaX !== -1 && deltaX !== 1)
    throw new TypeError("Falling-blocks movement must be -1 or 1");
  return freezeFallingBlocksCommand({ schemaVersion: 1, kind: "move", deltaX });
}
export function createRotateCommand(
  direction: "clockwise" | "counterclockwise"
): FallingBlocksCommand {
  if (direction !== "clockwise" && direction !== "counterclockwise")
    throw new TypeError("Invalid falling-blocks rotation direction");
  return freezeFallingBlocksCommand({
    schemaVersion: 1,
    kind: "rotate",
    direction
  });
}
export function createSoftDropCommand(): FallingBlocksCommand {
  return freezeFallingBlocksCommand({ schemaVersion: 1, kind: "soft-drop" });
}
export function createHardDropCommand(): FallingBlocksCommand {
  return freezeFallingBlocksCommand({ schemaVersion: 1, kind: "hard-drop" });
}

export function getActivePieceCells(
  state: FallingBlocksState
): readonly GridCell[] {
  assertFallingBlocksState(state);
  return state.active === null
    ? Object.freeze([])
    : cellsForActive(state.active);
}

export function getHardDropDistance(state: FallingBlocksState): number {
  assertFallingBlocksState(state);
  return state.active === null ? 0 : dropDistance(state.active, state.board);
}

function scheduleGravity(context: TransitionContext): void {
  context.scheduler.cancel(GRAVITY_ID);
  context.scheduler.schedule(GRAVITY_ID, context.tick + 1, 10, GRAVITY_PAYLOAD);
}

function scheduleLock(context: TransitionContext): void {
  context.scheduler.cancel(LOCK_ID);
  context.scheduler.schedule(LOCK_ID, context.tick + 2, 0, LOCK_PAYLOAD);
}

function scheduleLockAt(context: TransitionContext, dueTick: number): void {
  context.scheduler.cancel(LOCK_ID);
  context.scheduler.schedule(LOCK_ID, dueTick, 0, LOCK_PAYLOAD);
}

function canIncrementBagGeneration(state: FallingBlocksState): boolean {
  return (
    state.bag.remaining.length > 0 ||
    state.bag.generation < Number.MAX_SAFE_INTEGER
  );
}

function safeSum(left: number, right: number): number | null {
  const sum = left + right;
  return Number.isSafeInteger(sum) && sum >= 0 ? sum : null;
}

function withGroundingAfterAdjustment(
  state: FallingBlocksState,
  active: FallingBlocksActivePiece,
  context: TransitionContext
): FallingBlocksState {
  const grounded = !canPlaceActive(translatedActive(active, 0, 1), state.board);
  if (!grounded) {
    context.scheduler.cancel(LOCK_ID);
    return { ...state, active, groundedSinceTick: null };
  }
  scheduleLock(context);
  return { ...state, active, groundedSinceTick: context.tick };
}

function takeNextPiece(
  state: FallingBlocksState,
  context: TransitionContext
): {
  piece: FallingBlocksPiece;
  bag: FallingBlocksState["bag"];
} | null {
  let remaining = state.bag.remaining;
  let generation = state.bag.generation;
  if (remaining.length === 0) {
    if (!canIncrementBagGeneration(state)) return null;
    remaining = context.rng.shuffle(FALLING_BLOCKS_PIECES);
    generation += 1;
  }
  return {
    piece: remaining[0]!,
    bag: { remaining: remaining.slice(1), generation }
  };
}

function spawn(
  state: FallingBlocksState,
  context: TransitionContext,
  events: FallingBlocksEvent[]
): FallingBlocksState | "bag-generation-overflow" {
  const next = takeNextPiece(state, context);
  if (next === null) return "bag-generation-overflow";
  const active: FallingBlocksActivePiece = {
    piece: next.piece,
    rotation: 0,
    origin: { ...FALLING_BLOCKS_SPAWN_ORIGIN }
  };
  if (!canPlaceActive(active, state.board)) {
    events.push({
      schemaVersion: 1,
      kind: "game-over",
      score: state.score,
      lines: state.lines
    });
    return {
      ...state,
      active: null,
      bag: next.bag,
      groundedSinceTick: null,
      status: "game-over"
    };
  }
  events.push({
    schemaVersion: 1,
    kind: "spawned",
    piece: active.piece,
    rotation: 0,
    origin: { ...active.origin }
  });
  return { ...state, active, bag: next.bag, groundedSinceTick: null };
}

function lockAndSpawn(
  state: FallingBlocksState,
  context: TransitionContext,
  events: FallingBlocksEvent[]
): FallingBlocksState | "bag-generation-overflow" | "counter-overflow" {
  if (!canIncrementBagGeneration(state)) return "bag-generation-overflow";
  const active = state.active!;
  const cells = cellsForActive(active);
  const board = state.board.map(row => [...row]);
  for (const cell of cells) board[cell.y]![cell.x] = active.piece;
  const compacted = compactRows(board);
  const lineDelta = compacted.rows.length;
  const scoreDelta = clearScore(lineDelta);
  const score = safeSum(state.score, scoreDelta);
  const lines = safeSum(state.lines, lineDelta);
  if (score === null || lines === null) return "counter-overflow";

  events.push({
    schemaVersion: 1,
    kind: "locked",
    piece: active.piece,
    cells: cells.map(cell => ({ ...cell }))
  });
  let next: FallingBlocksState = {
    ...state,
    board: compacted.board,
    active: null,
    score,
    lines,
    groundedSinceTick: null
  };
  if (lineDelta > 0) {
    events.push({
      schemaVersion: 1,
      kind: "rows-cleared",
      rows: compacted.rows
    });
    events.push({
      schemaVersion: 1,
      kind: "scored",
      delta: scoreDelta,
      total: next.score
    });
  }
  context.scheduler.cancel(LOCK_ID);
  const spawned = spawn(next, context, events);
  if (typeof spawned === "string") return spawned;
  next = spawned;
  return next;
}

function moveDown(
  state: FallingBlocksState,
  context: TransitionContext,
  cause: "gravity" | "soft-drop",
  events: FallingBlocksEvent[]
): FallingBlocksState {
  const active = state.active!;
  const moved = translatedActive(active, 0, 1);
  if (canPlaceActive(moved, state.board)) {
    context.scheduler.cancel(LOCK_ID);
    events.push({
      schemaVersion: 1,
      kind: "moved",
      piece: active.piece,
      from: { ...active.origin },
      to: { ...moved.origin },
      cause
    });
    const scoreDelta = cause === "soft-drop" ? 1 : 0;
    if (scoreDelta > 0)
      events.push({
        schemaVersion: 1,
        kind: "scored",
        delta: scoreDelta,
        total: state.score + scoreDelta
      });
    return {
      ...state,
      active: moved,
      score: state.score + scoreDelta,
      groundedSinceTick: null
    };
  }
  if (state.groundedSinceTick === null) scheduleLock(context);
  return {
    ...state,
    groundedSinceTick: state.groundedSinceTick ?? context.tick
  };
}

function accept(state: FallingBlocksState, events: FallingBlocksEvent[]) {
  return Object.freeze({
    accepted: true as const,
    state: freezeFallingBlocksState(state),
    events: freezeFallingBlocksEvents(events)
  });
}

const rules: FallingBlocksRules = {
  transition(context) {
    assertFallingBlocksState(context.state);
    if (
      context.input.kind === "command" &&
      !isFallingBlocksCommand(context.input.command)
    )
      return reject("malformed-command");
    if (
      context.input.kind === "tick" &&
      context.scheduler.due.some(
        item => !isFallingBlocksSchedulerPayload(item.payload)
      )
    )
      return reject("malformed-scheduler-payload");

    const state = context.state;
    const events: FallingBlocksEvent[] = [];
    if (state.status === "game-over") {
      if (context.input.kind === "command") return reject("game-over");
      context.scheduler.cancel(GRAVITY_ID);
      context.scheduler.cancel(LOCK_ID);
      return accept(state, events);
    }

    if (context.input.kind === "tick") {
      if (context.scheduler.due.length === 0) return accept(state, events);
      let next = state;
      for (const item of context.scheduler.due) {
        if (next.status === "game-over") continue;
        if (item.payload.kind === "lock") {
          if (
            next.active !== null &&
            next.groundedSinceTick !== null &&
            !canPlaceActive(translatedActive(next.active, 0, 1), next.board)
          ) {
            const elapsed = context.tick - next.groundedSinceTick;
            if (elapsed < 2) {
              const deadline = next.groundedSinceTick + 2;
              if (!Number.isSafeInteger(deadline))
                return reject("lock-deadline-overflow");
              scheduleLockAt(context, deadline);
              continue;
            }
            const locked = lockAndSpawn(next, context, events);
            if (typeof locked === "string") return reject(locked);
            next = locked;
          }
          continue;
        }

        if (next.active === null) {
          const spawned = spawn(next, context, events);
          if (typeof spawned === "string") return reject(spawned);
          next = spawned;
        } else next = moveDown(next, context, "gravity", events);
        if (next.status === "playing") scheduleGravity(context);
      }
      return accept(next, events);
    }

    if (state.active === null) return reject("piece-not-spawned");
    const command = context.input.command;
    if (command.kind === "move") {
      const moved = translatedActive(state.active, command.deltaX, 0);
      if (!canPlaceActive(moved, state.board)) return reject("blocked-move");
      events.push({
        schemaVersion: 1,
        kind: "moved",
        piece: state.active.piece,
        from: { ...state.active.origin },
        to: { ...moved.origin },
        cause: "move"
      });
      return accept(
        withGroundingAfterAdjustment(state, moved, context),
        events
      );
    }
    if (command.kind === "rotate") {
      const rotated = findRotation(
        state.active,
        command.direction,
        state.board
      );
      if (rotated === null) return reject("blocked-rotation");
      events.push({
        schemaVersion: 1,
        kind: "rotated",
        piece: state.active.piece,
        fromRotation: state.active.rotation,
        toRotation: rotated.rotation,
        fromOrigin: { ...state.active.origin },
        toOrigin: { ...rotated.origin }
      });
      return accept(
        withGroundingAfterAdjustment(state, rotated, context),
        events
      );
    }
    if (command.kind === "soft-drop") {
      const moved = translatedActive(state.active, 0, 1);
      if (
        canPlaceActive(moved, state.board) &&
        safeSum(state.score, 1) === null
      )
        return reject("counter-overflow");
      return accept(moveDown(state, context, "soft-drop", events), events);
    }

    const distance = dropDistance(state.active, state.board);
    const scoreDelta = distance * 2;
    const score = safeSum(state.score, scoreDelta);
    if (score === null) return reject("counter-overflow");
    const landed = translatedActive(state.active, 0, distance);
    if (distance > 0)
      events.push({
        schemaVersion: 1,
        kind: "moved",
        piece: state.active.piece,
        from: { ...state.active.origin },
        to: { ...landed.origin },
        cause: "hard-drop"
      });
    let dropped: FallingBlocksState = {
      ...state,
      active: landed,
      score,
      groundedSinceTick: context.tick
    };
    if (distance > 0)
      events.push({
        schemaVersion: 1,
        kind: "scored",
        delta: scoreDelta,
        total: dropped.score
      });
    const locked = lockAndSpawn(dropped, context, events);
    if (typeof locked === "string") return reject(locked);
    dropped = locked;
    return accept(dropped, events);
  }
};

export const fallingBlocksRules: FallingBlocksRules = Object.freeze(rules);
