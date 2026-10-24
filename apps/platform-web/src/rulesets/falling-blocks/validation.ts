import type { GridCell } from "@meshwork/core";
import {
  FALLING_BLOCKS_HEIGHT,
  FALLING_BLOCKS_PIECES,
  FALLING_BLOCKS_WIDTH,
  canPlaceActive,
  translatedActive
} from "./mechanics";
import type {
  FallingBlocksActivePiece,
  FallingBlocksCell,
  FallingBlocksCommand,
  FallingBlocksEvent,
  FallingBlocksPiece,
  FallingBlocksSchedulerPayload,
  FallingBlocksState
} from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isDenseArray(value: readonly unknown[]): boolean {
  for (let index = 0; index < value.length; index += 1)
    if (!Object.hasOwn(value, index)) return false;
  return true;
}
function hasExactKeys(
  value: Record<string, unknown>,
  keys: readonly string[]
): boolean {
  const actual = Object.keys(value);
  return (
    actual.length === keys.length && keys.every(key => actual.includes(key))
  );
}
function isSafeNonNegative(value: unknown): value is number {
  return (
    Number.isSafeInteger(value) &&
    (value as number) >= 0 &&
    !Object.is(value, -0)
  );
}
function isPiece(value: unknown): value is FallingBlocksPiece {
  return FALLING_BLOCKS_PIECES.includes(value as FallingBlocksPiece);
}
function isCell(value: unknown): value is GridCell {
  return (
    isRecord(value) &&
    hasExactKeys(value, ["x", "y"]) &&
    Number.isSafeInteger(value.x) &&
    Number.isSafeInteger(value.y) &&
    !Object.is(value.x, -0) &&
    !Object.is(value.y, -0)
  );
}
function isActive(value: unknown): value is FallingBlocksActivePiece {
  return (
    isRecord(value) &&
    hasExactKeys(value, ["piece", "rotation", "origin"]) &&
    isPiece(value.piece) &&
    [0, 1, 2, 3].includes(value.rotation as number) &&
    isCell(value.origin)
  );
}

export function isFallingBlocksState(
  value: unknown
): value is FallingBlocksState {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "schemaVersion",
      "board",
      "active",
      "bag",
      "score",
      "lines",
      "groundedSinceTick",
      "status"
    ]) ||
    value.schemaVersion !== 1 ||
    !Array.isArray(value.board) ||
    value.board.length !== FALLING_BLOCKS_HEIGHT ||
    !isDenseArray(value.board) ||
    !value.board.every(
      row =>
        Array.isArray(row) &&
        row.length === FALLING_BLOCKS_WIDTH &&
        isDenseArray(row) &&
        row.every(cell => cell === null || isPiece(cell)) &&
        row.some(cell => cell === null)
    ) ||
    !isRecord(value.bag) ||
    !hasExactKeys(value.bag, ["remaining", "generation"]) ||
    !Array.isArray(value.bag.remaining) ||
    !isDenseArray(value.bag.remaining) ||
    !value.bag.remaining.every(isPiece) ||
    new Set(value.bag.remaining).size !== value.bag.remaining.length ||
    !isSafeNonNegative(value.bag.generation) ||
    (value.bag.generation === 0 && value.bag.remaining.length !== 0) ||
    (value.bag.generation > 0 &&
      value.bag.remaining.length >= FALLING_BLOCKS_PIECES.length) ||
    !isSafeNonNegative(value.score) ||
    !isSafeNonNegative(value.lines) ||
    (value.groundedSinceTick !== null &&
      !isSafeNonNegative(value.groundedSinceTick))
  )
    return false;

  const board = value.board as readonly (readonly FallingBlocksCell[])[];
  if (value.status === "game-over")
    return value.active === null && value.groundedSinceTick === null;
  if (value.status !== "playing") return false;
  if (value.active === null) return value.groundedSinceTick === null;
  if (!isActive(value.active) || !canPlaceActive(value.active, board))
    return false;
  return (
    value.groundedSinceTick === null ||
    !canPlaceActive(translatedActive(value.active, 0, 1), board)
  );
}

export function assertFallingBlocksState(
  value: unknown
): asserts value is FallingBlocksState {
  if (!isFallingBlocksState(value))
    throw new TypeError("Invalid falling-blocks state schema");
}

export function isFallingBlocksCommand(
  value: unknown
): value is FallingBlocksCommand {
  if (
    !isRecord(value) ||
    value.schemaVersion !== 1 ||
    typeof value.kind !== "string"
  )
    return false;
  if (value.kind === "move")
    return (
      hasExactKeys(value, ["schemaVersion", "kind", "deltaX"]) &&
      (value.deltaX === -1 || value.deltaX === 1)
    );
  if (value.kind === "rotate")
    return (
      hasExactKeys(value, ["schemaVersion", "kind", "direction"]) &&
      (value.direction === "clockwise" ||
        value.direction === "counterclockwise")
    );
  return (
    (value.kind === "soft-drop" || value.kind === "hard-drop") &&
    hasExactKeys(value, ["schemaVersion", "kind"])
  );
}

export function isFallingBlocksSchedulerPayload(
  value: unknown
): value is FallingBlocksSchedulerPayload {
  return (
    isRecord(value) &&
    hasExactKeys(value, ["schemaVersion", "kind"]) &&
    value.schemaVersion === 1 &&
    (value.kind === "gravity" || value.kind === "lock")
  );
}

export function isFallingBlocksEvent(
  value: unknown
): value is FallingBlocksEvent {
  if (
    !isRecord(value) ||
    value.schemaVersion !== 1 ||
    typeof value.kind !== "string"
  )
    return false;
  switch (value.kind) {
    case "spawned":
      return (
        hasExactKeys(value, [
          "schemaVersion",
          "kind",
          "piece",
          "rotation",
          "origin"
        ]) &&
        isPiece(value.piece) &&
        value.rotation === 0 &&
        isCell(value.origin)
      );
    case "moved":
      return (
        hasExactKeys(value, [
          "schemaVersion",
          "kind",
          "piece",
          "from",
          "to",
          "cause"
        ]) &&
        isPiece(value.piece) &&
        isCell(value.from) &&
        isCell(value.to) &&
        ["move", "gravity", "soft-drop", "hard-drop"].includes(
          value.cause as string
        )
      );
    case "rotated":
      return (
        hasExactKeys(value, [
          "schemaVersion",
          "kind",
          "piece",
          "fromRotation",
          "toRotation",
          "fromOrigin",
          "toOrigin"
        ]) &&
        isPiece(value.piece) &&
        [0, 1, 2, 3].includes(value.fromRotation as number) &&
        [0, 1, 2, 3].includes(value.toRotation as number) &&
        isCell(value.fromOrigin) &&
        isCell(value.toOrigin)
      );
    case "locked":
      return (
        hasExactKeys(value, ["schemaVersion", "kind", "piece", "cells"]) &&
        isPiece(value.piece) &&
        Array.isArray(value.cells) &&
        value.cells.length === 4 &&
        value.cells.every(
          cell =>
            isCell(cell) &&
            cell.x >= 0 &&
            cell.x < FALLING_BLOCKS_WIDTH &&
            cell.y >= 0 &&
            cell.y < FALLING_BLOCKS_HEIGHT
        )
      );
    case "rows-cleared":
      return (
        hasExactKeys(value, ["schemaVersion", "kind", "rows"]) &&
        Array.isArray(value.rows) &&
        value.rows.length > 0 &&
        value.rows.length <= 4 &&
        value.rows.every(
          (row, index, rows) =>
            Number.isInteger(row) &&
            row >= 0 &&
            row < FALLING_BLOCKS_HEIGHT &&
            (index === 0 || row > rows[index - 1]!)
        )
      );
    case "scored":
      return (
        hasExactKeys(value, ["schemaVersion", "kind", "delta", "total"]) &&
        isSafeNonNegative(value.delta) &&
        isSafeNonNegative(value.total) &&
        value.delta <= value.total
      );
    case "game-over":
      return (
        hasExactKeys(value, ["schemaVersion", "kind", "score", "lines"]) &&
        isSafeNonNegative(value.score) &&
        isSafeNonNegative(value.lines)
      );
    default:
      return false;
  }
}

export function freezeFallingBlocksState(
  state: FallingBlocksState
): FallingBlocksState {
  for (const row of state.board) Object.freeze(row);
  Object.freeze(state.board);
  if (state.active !== null) {
    Object.freeze(state.active.origin);
    Object.freeze(state.active);
  }
  Object.freeze(state.bag.remaining);
  Object.freeze(state.bag);
  return Object.freeze(state);
}

export function freezeFallingBlocksCommand(
  command: FallingBlocksCommand
): FallingBlocksCommand {
  return Object.freeze(command);
}

export function freezeFallingBlocksEvents(
  events: FallingBlocksEvent[]
): readonly FallingBlocksEvent[] {
  for (const event of events) {
    if (event.kind === "spawned") Object.freeze(event.origin);
    else if (event.kind === "moved") {
      Object.freeze(event.from);
      Object.freeze(event.to);
    } else if (event.kind === "rotated") {
      Object.freeze(event.fromOrigin);
      Object.freeze(event.toOrigin);
    } else if (event.kind === "locked") {
      for (const cell of event.cells) Object.freeze(cell);
      Object.freeze(event.cells);
    } else if (event.kind === "rows-cleared") Object.freeze(event.rows);
    Object.freeze(event);
  }
  return Object.freeze(events);
}
