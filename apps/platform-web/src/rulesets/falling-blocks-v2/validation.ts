import type { GridCell } from "@meshwork/core";
import {
  FALLING_BLOCKS_HEIGHT,
  FALLING_BLOCKS_PIECES,
  FALLING_BLOCKS_PREVIEW_COUNT,
  FALLING_BLOCKS_WIDTH,
  canPlaceActive,
  translatedActive
} from "./mechanics";
import type {
  FallingBlocksActivePiece,
  FallingBlocksCell,
  FallingBlocksCommand,
  FallingBlocksPiece,
  FallingBlocksSchedulerPayload,
  FallingBlocksState
} from "./types";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function exact(
  value: Record<string, unknown>,
  keys: readonly string[]
): boolean {
  const actual = Object.keys(value);
  return (
    actual.length === keys.length && keys.every(key => actual.includes(key))
  );
}
function dense(value: readonly unknown[]): boolean {
  for (let index = 0; index < value.length; index += 1)
    if (!Object.hasOwn(value, index)) return false;
  return true;
}
function nonNegative(value: unknown): value is number {
  return (
    Number.isSafeInteger(value) &&
    (value as number) >= 0 &&
    !Object.is(value, -0)
  );
}
function piece(value: unknown): value is FallingBlocksPiece {
  return FALLING_BLOCKS_PIECES.includes(value as FallingBlocksPiece);
}
function cell(value: unknown): value is GridCell {
  return (
    record(value) &&
    exact(value, ["x", "y"]) &&
    Number.isSafeInteger(value.x) &&
    Number.isSafeInteger(value.y) &&
    !Object.is(value.x, -0) &&
    !Object.is(value.y, -0)
  );
}
function active(value: unknown): value is FallingBlocksActivePiece {
  return (
    record(value) &&
    exact(value, ["piece", "rotation", "origin"]) &&
    piece(value.piece) &&
    [0, 1, 2, 3].includes(value.rotation as number) &&
    cell(value.origin)
  );
}

export function isFallingBlocksState(
  value: unknown
): value is FallingBlocksState {
  if (
    !record(value) ||
    !exact(value, [
      "schemaVersion",
      "board",
      "active",
      "bag",
      "next",
      "held",
      "holdUsed",
      "score",
      "lines",
      "groundedSinceTick",
      "status"
    ]) ||
    value.schemaVersion !== 2 ||
    !Array.isArray(value.board) ||
    value.board.length !== FALLING_BLOCKS_HEIGHT ||
    !dense(value.board) ||
    !value.board.every(
      row =>
        Array.isArray(row) &&
        row.length === FALLING_BLOCKS_WIDTH &&
        dense(row) &&
        row.every(value => value === null || piece(value)) &&
        row.some(value => value === null)
    ) ||
    !record(value.bag) ||
    !exact(value.bag, ["remaining", "generation"]) ||
    !Array.isArray(value.bag.remaining) ||
    !dense(value.bag.remaining) ||
    !value.bag.remaining.every(piece) ||
    new Set(value.bag.remaining).size !== value.bag.remaining.length ||
    value.bag.remaining.length >= FALLING_BLOCKS_PIECES.length ||
    !nonNegative(value.bag.generation) ||
    !Array.isArray(value.next) ||
    !dense(value.next) ||
    !value.next.every(piece) ||
    (value.held !== null && !piece(value.held)) ||
    typeof value.holdUsed !== "boolean" ||
    !nonNegative(value.score) ||
    !nonNegative(value.lines) ||
    (value.groundedSinceTick !== null && !nonNegative(value.groundedSinceTick))
  )
    return false;
  if (value.bag.generation === 0) {
    if (
      value.bag.remaining.length !== 0 ||
      value.next.length !== 0 ||
      value.active !== null ||
      value.held !== null ||
      value.holdUsed
    )
      return false;
  } else if (value.next.length !== FALLING_BLOCKS_PREVIEW_COUNT) return false;
  if (value.holdUsed && value.held === null) return false;
  if (value.status === "game-over")
    return value.active === null && value.groundedSinceTick === null;
  if (value.status !== "playing") return false;
  if (value.active === null)
    return value.bag.generation === 0 && value.groundedSinceTick === null;
  const board = value.board as readonly (readonly FallingBlocksCell[])[];
  return (
    active(value.active) &&
    canPlaceActive(value.active, board) &&
    (value.groundedSinceTick === null ||
      !canPlaceActive(translatedActive(value.active, 0, 1), board))
  );
}
export function assertFallingBlocksState(
  value: unknown
): asserts value is FallingBlocksState {
  if (!isFallingBlocksState(value))
    throw new TypeError("Invalid falling-blocks v2 state schema");
}
export function isFallingBlocksCommand(
  value: unknown
): value is FallingBlocksCommand {
  if (!record(value) || value.schemaVersion !== 2) return false;
  if (value.kind === "move")
    return (
      exact(value, ["schemaVersion", "kind", "deltaX"]) &&
      (value.deltaX === -1 || value.deltaX === 1)
    );
  if (value.kind === "rotate")
    return (
      exact(value, ["schemaVersion", "kind", "direction"]) &&
      (value.direction === "clockwise" ||
        value.direction === "counterclockwise")
    );
  return (
    ["soft-drop", "hard-drop", "hold"].includes(value.kind as string) &&
    exact(value, ["schemaVersion", "kind"])
  );
}
export function isFallingBlocksSchedulerPayload(
  value: unknown
): value is FallingBlocksSchedulerPayload {
  return (
    record(value) &&
    exact(value, ["schemaVersion", "kind"]) &&
    value.schemaVersion === 1 &&
    (value.kind === "gravity" || value.kind === "lock")
  );
}
