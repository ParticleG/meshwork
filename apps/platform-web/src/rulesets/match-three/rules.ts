import { freezeJson, type RuleDecision } from "@meshwork/core";
import {
  applyGravity,
  findMatchUnion,
  hasLegalSwap,
  MATCH_THREE_CASCADE_LIMIT,
  MATCH_THREE_HEIGHT,
  MATCH_THREE_POINTS_PER_CELL,
  MATCH_THREE_WIDTH,
  shuffleStableBoard,
  swapCreatesMatch
} from "./mechanics";
import {
  MATCH_THREE_COLORS,
  type MatchThreeBoard,
  type MatchThreeColor,
  type MatchThreeCommand,
  type MatchThreeConfig,
  type MatchThreeEvent,
  type MatchThreeRules,
  type MatchThreeState
} from "./types";
import {
  freezeMatchThreeEvents,
  snapshotMatchThreeCommand,
  snapshotMatchThreeConfig,
  snapshotMatchThreeState,
  validateMatchThreeEvent,
  validateMatchThreeState
} from "./validation";

type TransitionContext = Parameters<MatchThreeRules["transition"]>[0];

function reject(
  reason: string
): RuleDecision<MatchThreeState, MatchThreeEvent> {
  return Object.freeze({ accepted: false as const, reason, details: null });
}
function accept(
  state: MatchThreeState,
  events: MatchThreeEvent[]
): RuleDecision<MatchThreeState, MatchThreeEvent> {
  validateMatchThreeState(state);
  for (const event of events) validateMatchThreeEvent(event);
  return Object.freeze({
    accepted: true as const,
    state: snapshotMatchThreeState(state),
    events: freezeMatchThreeEvents(events)
  });
}
function copyBoard(board: MatchThreeBoard): MatchThreeColor[][] {
  return board.map(row => [...row]);
}
function rowMajorCells(board: MatchThreeBoard) {
  const cells: { x: number; y: number; color: MatchThreeColor }[] = [];
  for (let y = 0; y < MATCH_THREE_HEIGHT; y += 1)
    for (let x = 0; x < MATCH_THREE_WIDTH; x += 1)
      cells.push({ x, y, color: board[y]![x]! });
  return cells;
}
export const MATCH_THREE_INITIAL_BOARD: MatchThreeBoard = freezeJson([
  ["yellow", "green", "purple", "green", "blue", "red", "blue", "blue"],
  ["blue", "orange", "purple", "purple", "red", "red", "purple", "red"],
  ["purple", "purple", "yellow", "yellow", "red", "blue", "green", "blue"],
  ["green", "orange", "blue", "yellow", "yellow", "green", "blue", "green"],
  ["blue", "purple", "orange", "blue", "green", "purple", "green", "purple"],
  ["yellow", "blue", "purple", "blue", "purple", "orange", "red", "yellow"],
  ["orange", "blue", "blue", "red", "yellow", "red", "yellow", "purple"],
  ["yellow", "orange", "purple", "green", "yellow", "orange", "purple", "blue"]
]);
export const MATCH_THREE_DEFAULT_CONFIG: MatchThreeConfig = freezeJson({
  schemaVersion: 1,
  initialBoard: MATCH_THREE_INITIAL_BOARD,
  moveLimit: 20,
  targetScore: 1000
});

export function createInitialMatchThreeState(
  config: MatchThreeConfig
): MatchThreeState {
  const captured = snapshotMatchThreeConfig(config);
  return snapshotMatchThreeState({
    schemaVersion: 1,
    board: captured.initialBoard,
    score: 0,
    movesRemaining: captured.moveLimit,
    targetScore: captured.targetScore,
    status: "playing",
    result: null
  });
}

export function createSwapCommand(
  from: { readonly x: number; readonly y: number },
  to: { readonly x: number; readonly y: number }
): MatchThreeCommand {
  return snapshotMatchThreeCommand({
    schemaVersion: 1,
    kind: "swap",
    from,
    to
  });
}

function refill(
  board: readonly (readonly (MatchThreeColor | null)[])[],
  context: TransitionContext
) {
  const result = board.map(row => [...row]);
  const cells: { x: number; y: number; color: MatchThreeColor }[] = [];
  for (let y = 0; y < MATCH_THREE_HEIGHT; y += 1)
    for (let x = 0; x < MATCH_THREE_WIDTH; x += 1)
      if (result[y]![x] === null) {
        const color =
          MATCH_THREE_COLORS[context.rng.drawInt(MATCH_THREE_COLORS.length)]!;
        result[y]![x] = color;
        cells.push({ x, y, color });
      }
  return { board: result as MatchThreeColor[][], cells };
}

function resolveSwap(
  state: MatchThreeState,
  command: MatchThreeCommand,
  context: TransitionContext
): RuleDecision<MatchThreeState, MatchThreeEvent> {
  if (!swapCreatesMatch(state.board, command.from, command.to))
    return reject("swap-does-not-create-match");
  let board = copyBoard(state.board);
  const fromColor = board[command.from.y]![command.from.x]!;
  const toColor = board[command.to.y]![command.to.x]!;
  board[command.from.y]![command.from.x] = toColor;
  board[command.to.y]![command.to.x] = fromColor;
  const events: MatchThreeEvent[] = [
    {
      schemaVersion: 1,
      kind: "swap-committed",
      from: { ...command.from, color: fromColor },
      to: { ...command.to, color: toColor }
    }
  ];
  let score = state.score;
  let depth = 1;
  while (true) {
    const matches = findMatchUnion(board);
    if (matches.length === 0) break;
    if (depth > MATCH_THREE_CASCADE_LIMIT)
      return reject("cascade-limit-exhausted");
    const cleared = matches.map(cell => ({
      ...cell,
      color: board[cell.y]![cell.x]!
    }));
    const nullable: (MatchThreeColor | null)[][] = board.map(row => [...row]);
    for (const cell of matches) nullable[cell.y]![cell.x] = null;
    events.push({ schemaVersion: 1, kind: "cascade-started", depth });
    events.push({
      schemaVersion: 1,
      kind: "cells-cleared",
      depth,
      cells: cleared
    });
    const gravity = applyGravity(nullable);
    events.push({
      schemaVersion: 1,
      kind: "pieces-fallen",
      depth,
      movements: gravity.movements
    });
    const refilled = refill(gravity.board, context);
    board = refilled.board;
    events.push({
      schemaVersion: 1,
      kind: "pieces-refilled",
      depth,
      cells: refilled.cells
    });
    const delta = MATCH_THREE_POINTS_PER_CELL * cleared.length * depth;
    if (!Number.isSafeInteger(delta) || score > Number.MAX_SAFE_INTEGER - delta)
      return reject("score-overflow");
    score += delta;
    events.push({
      schemaVersion: 1,
      kind: "score-changed",
      depth,
      delta,
      total: score
    });
    events.push({ schemaVersion: 1, kind: "cascade-completed", depth, board });
    depth += 1;
  }

  const movesRemaining = state.movesRemaining - 1;
  const result =
    score >= state.targetScore
      ? ("won" as const)
      : movesRemaining === 0
        ? ("lost" as const)
        : null;
  if (result === null && !hasLegalSwap(board)) {
    const shuffled = shuffleStableBoard(board, context.rng);
    if (shuffled === null) return reject("shuffle-limit-exhausted");
    board = copyBoard(shuffled.board);
    events.push({
      schemaVersion: 1,
      kind: "board-shuffled",
      attempts: shuffled.attempts,
      cells: rowMajorCells(board)
    });
  }
  events.push({
    schemaVersion: 1,
    kind: "board-stabilized",
    board,
    score,
    movesRemaining
  });
  if (result !== null)
    events.push({ schemaVersion: 1, kind: "game-finished", result, score });
  return accept(
    {
      schemaVersion: 1,
      board,
      score,
      movesRemaining,
      targetScore: state.targetScore,
      status: result === null ? "playing" : "finished",
      result
    },
    events
  );
}

const rules: MatchThreeRules = {
  transition(context) {
    let state: MatchThreeState;
    try {
      state = snapshotMatchThreeState(context.state);
    } catch {
      return reject("malformed-state");
    }
    if (context.input.kind !== "command")
      return reject("logical-ticks-not-supported");
    let command: MatchThreeCommand;
    try {
      command = snapshotMatchThreeCommand(context.input.command);
    } catch {
      return reject("malformed-command");
    }
    if (state.status !== "playing") return reject("game-finished");
    return resolveSwap(state, command, context);
  }
};

export const matchThreeRules: MatchThreeRules = Object.freeze(rules);
export const MATCH_THREE_RULES = matchThreeRules;
