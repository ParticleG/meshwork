import {
  DISK_FLIPPING_BOARD_SIZE,
  isBoardFull,
  legalMovesFor,
  resultForBoard,
  winnerForScore
} from "./mechanics";
import type {
  DiskFlippingCell,
  DiskFlippingCommand,
  DiskFlippingCoordinate,
  DiskFlippingEvent,
  DiskFlippingPlayer,
  DiskFlippingResult,
  DiskFlippingState
} from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

function isPlayer(value: unknown): value is DiskFlippingPlayer {
  return value === "dark" || value === "light";
}

function isBoardCell(value: unknown): value is DiskFlippingCell {
  return value === null || isPlayer(value);
}

function isCoordinate(value: unknown): value is DiskFlippingCoordinate {
  return (
    isRecord(value) &&
    hasExactKeys(value, ["x", "y"]) &&
    Number.isInteger(value.x) &&
    Number.isInteger(value.y) &&
    (value.x as number) >= 0 &&
    (value.x as number) < DISK_FLIPPING_BOARD_SIZE &&
    (value.y as number) >= 0 &&
    (value.y as number) < DISK_FLIPPING_BOARD_SIZE
  );
}

function isResult(value: unknown): value is DiskFlippingResult {
  if (!isRecord(value) || !hasExactKeys(value, ["dark", "light", "winner"]))
    return false;
  if (
    !Number.isInteger(value.dark) ||
    !Number.isInteger(value.light) ||
    (value.dark as number) < 0 ||
    (value.light as number) < 0 ||
    (value.dark as number) + (value.light as number) >
      DISK_FLIPPING_BOARD_SIZE * DISK_FLIPPING_BOARD_SIZE
  ) {
    return false;
  }
  return (
    value.winner === winnerForScore(value.dark as number, value.light as number)
  );
}

export function isDiskFlippingState(
  value: unknown
): value is DiskFlippingState {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "schemaVersion",
      "board",
      "activePlayer",
      "status",
      "result"
    ]) ||
    value.schemaVersion !== 1 ||
    !Array.isArray(value.board) ||
    value.board.length !== DISK_FLIPPING_BOARD_SIZE ||
    !value.board.every(
      row =>
        Array.isArray(row) &&
        row.length === DISK_FLIPPING_BOARD_SIZE &&
        row.every(isBoardCell)
    )
  ) {
    return false;
  }

  const board = value.board as readonly (readonly DiskFlippingCell[])[];
  if (value.status === "playing") {
    return (
      isPlayer(value.activePlayer) &&
      value.result === null &&
      !isBoardFull(board) &&
      legalMovesFor(board, value.activePlayer).length > 0
    );
  }
  if (
    value.status !== "finished" ||
    value.activePlayer !== null ||
    !isResult(value.result) ||
    legalMovesFor(board, "dark").length > 0 ||
    legalMovesFor(board, "light").length > 0
  ) {
    return false;
  }
  const result = resultForBoard(board);
  return (
    value.result.dark === result.dark &&
    value.result.light === result.light &&
    value.result.winner === result.winner
  );
}

export function isDiskFlippingCommand(
  value: unknown
): value is DiskFlippingCommand {
  return (
    isRecord(value) &&
    hasExactKeys(value, ["schemaVersion", "kind", "player", "x", "y"]) &&
    value.schemaVersion === 1 &&
    value.kind === "place" &&
    isPlayer(value.player) &&
    Number.isInteger(value.x) &&
    Number.isInteger(value.y) &&
    (value.x as number) >= 0 &&
    (value.x as number) < DISK_FLIPPING_BOARD_SIZE &&
    (value.y as number) >= 0 &&
    (value.y as number) < DISK_FLIPPING_BOARD_SIZE
  );
}

export function isDiskFlippingEvent(
  value: unknown
): value is DiskFlippingEvent {
  if (
    !isRecord(value) ||
    value.schemaVersion !== 1 ||
    typeof value.kind !== "string"
  )
    return false;
  if (value.kind === "placed") {
    return (
      hasExactKeys(value, ["schemaVersion", "kind", "player", "x", "y"]) &&
      isPlayer(value.player) &&
      isCoordinate({ x: value.x, y: value.y })
    );
  }
  if (value.kind === "flipped") {
    return (
      hasExactKeys(value, [
        "schemaVersion",
        "kind",
        "player",
        "direction",
        "cells"
      ]) &&
      isPlayer(value.player) &&
      ["N", "E", "S", "W", "NE", "SE", "SW", "NW"].includes(
        value.direction as string
      ) &&
      Array.isArray(value.cells) &&
      value.cells.length > 0 &&
      value.cells.every(isCoordinate)
    );
  }
  if (value.kind === "passed") {
    return (
      hasExactKeys(value, ["schemaVersion", "kind", "player"]) &&
      isPlayer(value.player)
    );
  }
  if (value.kind === "finished") {
    return (
      hasExactKeys(value, ["schemaVersion", "kind", "result"]) &&
      isResult(value.result)
    );
  }
  return false;
}

export function assertDiskFlippingState(
  value: unknown
): asserts value is DiskFlippingState {
  if (!isDiskFlippingState(value))
    throw new TypeError("Invalid disk-flipping state schema");
}

export function freezeDiskFlippingState(
  state: DiskFlippingState
): DiskFlippingState {
  for (const row of state.board) Object.freeze(row);
  Object.freeze(state.board);
  if (state.result !== null) Object.freeze(state.result);
  return Object.freeze(state);
}

export function freezeDiskFlippingCommand(
  command: DiskFlippingCommand
): DiskFlippingCommand {
  return Object.freeze(command);
}

export function freezeDiskFlippingEvents(
  events: DiskFlippingEvent[]
): readonly DiskFlippingEvent[] {
  for (const event of events) {
    if (event.kind === "flipped") {
      for (const cell of event.cells) Object.freeze(cell);
      Object.freeze(event.cells);
    } else if (event.kind === "finished") {
      Object.freeze(event.result);
    }
    Object.freeze(event);
  }
  return Object.freeze(events);
}
