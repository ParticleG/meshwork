import type { DomainEvent } from "@meshwork/core";
import type {
  MatchThreeBoard,
  MatchThreeColor,
  MatchThreeColoredCell,
  MatchThreeCoordinate,
  MatchThreeEvent,
  MatchThreeMovement,
  MatchThreeResult
} from "../../rulesets/match-three";
import type { MatchThreeAnimationMode } from "./types";

export const MATCH_THREE_STAGE_DURATION_MS = Object.freeze({
  swap: 140,
  clear: 180,
  fall: 180,
  refill: 160,
  shuffle: 260,
  finish: 220
});
interface StageBase {
  readonly durationMs: number;
  readonly eventOrder: number;
}
export type MatchThreePresentationStage =
  | (StageBase &
      Readonly<{
        kind: "swap";
        from: MatchThreeColoredCell;
        to: MatchThreeColoredCell;
      }>)
  | (StageBase &
      Readonly<{
        kind: "clear";
        cascadeDepth: number;
        cells: readonly MatchThreeColoredCell[];
      }>)
  | (StageBase &
      Readonly<{
        kind: "fall";
        cascadeDepth: number;
        movements: readonly MatchThreeMovement[];
      }>)
  | (StageBase &
      Readonly<{
        kind: "refill";
        cascadeDepth: number;
        cells: readonly MatchThreeColoredCell[];
      }>)
  | (StageBase &
      Readonly<{
        kind: "shuffle";
        attempts: number;
        cells: readonly MatchThreeColoredCell[];
      }>)
  | (StageBase &
      Readonly<{ kind: "finish"; result: MatchThreeResult; score: number }>);
export interface MatchThreeStagedEvents {
  readonly lastEventOrder: number;
  readonly stages: readonly MatchThreePresentationStage[];
  readonly stabilizedBoard: MatchThreeBoard | null;
}
export interface MatchThreePresentation {
  readonly visualBoard: readonly (readonly (MatchThreeColor | null)[])[];
  readonly queue: readonly MatchThreePresentationStage[];
  readonly elapsedMs: number;
  readonly lastEventOrder: number | null;
}
/** Cell-space position; refill pieces start at negative rows above the board. */
export interface MatchThreePiecePosition {
  readonly x: number;
  readonly y: number;
  readonly color: MatchThreeColor;
}
export interface MatchThreePieceFrame {
  readonly stationary: readonly MatchThreePiecePosition[];
  readonly moving: readonly MatchThreePiecePosition[];
}
const coordinate = (value: MatchThreeCoordinate): MatchThreeCoordinate =>
  Object.freeze({ x: value.x, y: value.y });
const coloredCell = (value: MatchThreeColoredCell): MatchThreeColoredCell =>
  Object.freeze({ ...coordinate(value), color: value.color });
const movement = (value: MatchThreeMovement): MatchThreeMovement =>
  Object.freeze({
    color: value.color,
    from: coordinate(value.from),
    to: coordinate(value.to)
  });
export function copyMatchThreeBoard(
  board: readonly (readonly (MatchThreeColor | null)[])[]
): readonly (readonly (MatchThreeColor | null)[])[] {
  return Object.freeze(board.map(row => Object.freeze([...row])));
}
export function createMatchThreePresentation(
  board: MatchThreeBoard,
  lastEventOrder: number | null = null
): MatchThreePresentation {
  return Object.freeze({
    visualBoard: copyMatchThreeBoard(board),
    queue: Object.freeze([]),
    elapsedMs: 0,
    lastEventOrder
  });
}
export function sampleMatchThreePieces(
  presentation: MatchThreePresentation
): MatchThreePieceFrame {
  const stationary: MatchThreePiecePosition[] = [];
  const moving: MatchThreePiecePosition[] = [];
  const hidden = new Set<number>();
  const width = presentation.visualBoard[0]?.length ?? 0;
  const stage = presentation.queue[0];
  const progress = stage
    ? stage.durationMs === 0
      ? 1
      : Math.min(1, Math.max(0, presentation.elapsedMs / stage.durationMs))
    : 0;
  const eased = progress * progress * (3 - 2 * progress);
  const move = (
    color: MatchThreeColor,
    from: MatchThreeCoordinate,
    to: MatchThreeCoordinate
  ): void => {
    hidden.add(from.y * width + from.x);
    hidden.add(to.y * width + to.x);
    moving.push({
      color,
      x: from.x + (to.x - from.x) * eased,
      y: from.y + (to.y - from.y) * eased
    });
  };
  if (stage?.kind === "swap") {
    move(stage.from.color, stage.from, stage.to);
    move(stage.to.color, stage.to, stage.from);
  } else if (stage?.kind === "fall") {
    for (const item of stage.movements) move(item.color, item.from, item.to);
  } else if (stage?.kind === "refill") {
    const columnCounts = new Map<number, number>();
    for (const cell of stage.cells)
      columnCounts.set(cell.x, (columnCounts.get(cell.x) ?? 0) + 1);
    for (const cell of stage.cells) {
      // Gravity leaves top-aligned holes. Shift each incoming column above
      // the board as one stack so its pieces keep their spacing and order.
      move(
        cell.color,
        { x: cell.x, y: cell.y - columnCounts.get(cell.x)! },
        cell
      );
    }
  }
  for (let y = 0; y < presentation.visualBoard.length; y += 1)
    for (let x = 0; x < presentation.visualBoard[y]!.length; x += 1) {
      const color = presentation.visualBoard[y]![x];
      if (color && !hidden.has(y * width + x)) stationary.push({ x, y, color });
    }
  return { stationary, moving };
}
export function stageMatchThreeEvents(
  events: readonly DomainEvent<MatchThreeEvent>[],
  lastEventOrder: number | null
): MatchThreeStagedEvents {
  if (events.length === 0)
    throw new Error("Cannot stage an empty event sequence");
  let expected =
    lastEventOrder === null ? events[0]!.order : lastEventOrder + 1;
  let activeCascade: number | null = null;
  let stabilizedBoard: MatchThreeBoard | null = null;
  const stages: MatchThreePresentationStage[] = [];
  for (const envelope of events) {
    if (!Number.isSafeInteger(envelope.order) || envelope.order !== expected)
      throw new Error("Renderer received events out of order");
    expected += 1;
    const event = envelope.event;
    switch (event.kind) {
      case "swap-committed":
        stages.push(
          Object.freeze({
            kind: "swap",
            eventOrder: envelope.order,
            durationMs: MATCH_THREE_STAGE_DURATION_MS.swap,
            from: coloredCell(event.from),
            to: coloredCell(event.to)
          })
        );
        break;
      case "cascade-started":
        if (activeCascade !== null)
          throw new Error("Renderer received an invalid cascade boundary");
        activeCascade = event.depth;
        break;
      case "cells-cleared":
        requireCascade(activeCascade, event.depth);
        stages.push(
          Object.freeze({
            kind: "clear",
            eventOrder: envelope.order,
            durationMs: MATCH_THREE_STAGE_DURATION_MS.clear,
            cascadeDepth: event.depth,
            cells: Object.freeze(event.cells.map(coloredCell))
          })
        );
        break;
      case "pieces-fallen":
        requireCascade(activeCascade, event.depth);
        stages.push(
          Object.freeze({
            kind: "fall",
            eventOrder: envelope.order,
            durationMs: MATCH_THREE_STAGE_DURATION_MS.fall,
            cascadeDepth: event.depth,
            movements: Object.freeze(event.movements.map(movement))
          })
        );
        break;
      case "pieces-refilled":
        requireCascade(activeCascade, event.depth);
        stages.push(
          Object.freeze({
            kind: "refill",
            eventOrder: envelope.order,
            durationMs: MATCH_THREE_STAGE_DURATION_MS.refill,
            cascadeDepth: event.depth,
            cells: Object.freeze(event.cells.map(coloredCell))
          })
        );
        break;
      case "score-changed":
        requireCascade(activeCascade, event.depth);
        break;
      case "cascade-completed":
        requireCascade(activeCascade, event.depth);
        activeCascade = null;
        break;
      case "board-shuffled":
        stages.push(
          Object.freeze({
            kind: "shuffle",
            eventOrder: envelope.order,
            durationMs: MATCH_THREE_STAGE_DURATION_MS.shuffle,
            attempts: event.attempts,
            cells: Object.freeze(event.cells.map(coloredCell))
          })
        );
        break;
      case "board-stabilized":
        stabilizedBoard = copyMatchThreeBoard(event.board) as MatchThreeBoard;
        break;
      case "game-finished":
        stages.push(
          Object.freeze({
            kind: "finish",
            eventOrder: envelope.order,
            durationMs: MATCH_THREE_STAGE_DURATION_MS.finish,
            result: event.result,
            score: event.score
          })
        );
        break;
    }
  }
  return Object.freeze({
    lastEventOrder: expected - 1,
    stages: Object.freeze(stages),
    stabilizedBoard
  });
}
function requireCascade(active: number | null, actual: number): void {
  if (active !== actual)
    throw new Error("Renderer received an invalid cascade boundary");
}
export function enqueueMatchThreeStages(
  presentation: MatchThreePresentation,
  staged: MatchThreeStagedEvents
): MatchThreePresentation {
  return Object.freeze({
    visualBoard: presentation.visualBoard,
    queue: Object.freeze([...presentation.queue, ...staged.stages]),
    elapsedMs: presentation.elapsedMs,
    lastEventOrder: staged.lastEventOrder
  });
}
export function advanceMatchThreePresentation(
  presentation: MatchThreePresentation,
  elapsedMs: number,
  mode: MatchThreeAnimationMode
): MatchThreePresentation {
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  if (presentation.queue.length === 0 || (elapsed === 0 && mode !== "skipped"))
    return presentation;
  let remaining =
    mode === "skipped" ? Infinity : elapsed * (mode === "accelerated" ? 4 : 1);
  let board = presentation.visualBoard;
  let queue = presentation.queue;
  let stageElapsed = presentation.elapsedMs;
  while (queue.length > 0) {
    const stage = queue[0]!;
    const needed = Math.max(0, stage.durationMs - stageElapsed);
    if (remaining < needed) {
      stageElapsed += remaining;
      remaining = 0;
      break;
    }
    remaining -= needed;
    board = applyMatchThreeStage(board, stage);
    queue = Object.freeze(queue.slice(1));
    stageElapsed = 0;
    if (remaining === 0) break;
  }
  return Object.freeze({
    visualBoard: board,
    queue,
    elapsedMs: stageElapsed,
    lastEventOrder: presentation.lastEventOrder
  });
}
export function convergeMatchThreePresentation(
  presentation: MatchThreePresentation,
  authoritativeBoard: MatchThreeBoard
): MatchThreePresentation {
  return Object.freeze({
    visualBoard: copyMatchThreeBoard(authoritativeBoard),
    queue: Object.freeze([]),
    elapsedMs: 0,
    lastEventOrder: presentation.lastEventOrder
  });
}
export function applyMatchThreeStage(
  source: readonly (readonly (MatchThreeColor | null)[])[],
  stage: MatchThreePresentationStage
): readonly (readonly (MatchThreeColor | null)[])[] {
  const board = source.map(row => [...row]);
  switch (stage.kind) {
    case "swap":
      board[stage.from.y]![stage.from.x] = stage.to.color;
      board[stage.to.y]![stage.to.x] = stage.from.color;
      break;
    case "clear":
      for (const cell of stage.cells) board[cell.y]![cell.x] = null;
      break;
    case "fall":
      for (const item of stage.movements)
        board[item.from.y]![item.from.x] = null;
      for (const item of stage.movements)
        board[item.to.y]![item.to.x] = item.color;
      break;
    case "refill":
    case "shuffle":
      for (const cell of stage.cells) board[cell.y]![cell.x] = cell.color;
      break;
    case "finish":
      break;
  }
  return copyMatchThreeBoard(board);
}
