import type { RuleDecision } from "@meshwork/core";
import type {
  DiskFlippingCell,
  DiskFlippingCommand,
  DiskFlippingCoordinate,
  DiskFlippingEvent,
  DiskFlippingPlayer,
  DiskFlippingRules,
  DiskFlippingState
} from "./types";
import {
  DISK_FLIPPING_BOARD_SIZE,
  capturesForMove,
  isBoardFull,
  legalMovesFor,
  opponentOf,
  resultForBoard
} from "./mechanics";
import {
  assertDiskFlippingState,
  freezeDiskFlippingCommand,
  freezeDiskFlippingEvents,
  freezeDiskFlippingState,
  isDiskFlippingCommand
} from "./validation";

function reject(
  reason: string
): RuleDecision<DiskFlippingState, DiskFlippingEvent> {
  return Object.freeze({ accepted: false as const, reason, details: null });
}

export function createInitialDiskFlippingState(): DiskFlippingState {
  const board: DiskFlippingCell[][] = Array.from(
    { length: DISK_FLIPPING_BOARD_SIZE },
    () => Array<DiskFlippingCell>(DISK_FLIPPING_BOARD_SIZE).fill(null)
  );
  board[3]![3] = "light";
  board[3]![4] = "dark";
  board[4]![3] = "dark";
  board[4]![4] = "light";
  return freezeDiskFlippingState({
    schemaVersion: 1,
    board,
    activePlayer: "dark",
    status: "playing",
    result: null
  });
}

export function listLegalMoves(
  state: DiskFlippingState
): readonly DiskFlippingCoordinate[] {
  assertDiskFlippingState(state);
  if (state.status === "finished" || state.activePlayer === null)
    return Object.freeze([]);
  const moves = legalMovesFor(state.board, state.activePlayer);
  for (const move of moves) Object.freeze(move);
  return Object.freeze(moves);
}

export function createPlacementCommand(
  player: DiskFlippingPlayer,
  x: number,
  y: number
): DiskFlippingCommand {
  const candidate: DiskFlippingCommand = {
    schemaVersion: 1,
    kind: "place",
    player,
    x,
    y
  };
  if (!isDiskFlippingCommand(candidate))
    throw new TypeError("Invalid disk-flipping placement command");
  return freezeDiskFlippingCommand(candidate);
}

const rules: DiskFlippingRules = {
  transition(context) {
    assertDiskFlippingState(context.state);
    if (context.input.kind !== "command")
      return reject("logical-ticks-not-supported");
    if (!isDiskFlippingCommand(context.input.command))
      return reject("malformed-command");

    const command = context.input.command;
    const state = context.state;
    if (state.status !== "playing" || state.activePlayer === null)
      return reject("game-finished");
    if (command.player !== state.activePlayer) return reject("stale-player");
    if (state.board[command.y]?.[command.x] !== null)
      return reject("occupied-cell");

    const captures = capturesForMove(
      state.board,
      command.player,
      command.x,
      command.y
    );
    if (captures.length === 0) return reject("non-capturing-move");

    const board = state.board.map(row => [...row]);
    board[command.y]![command.x] = command.player;
    const events: DiskFlippingEvent[] = [
      {
        schemaVersion: 1,
        kind: "placed",
        player: command.player,
        x: command.x,
        y: command.y
      }
    ];
    for (const capture of captures) {
      for (const cell of capture.cells) board[cell.y]![cell.x] = command.player;
      events.push({
        schemaVersion: 1,
        kind: "flipped",
        player: command.player,
        direction: capture.direction,
        cells: capture.cells
      });
    }

    const nextPlayer = opponentOf(command.player);
    const boardIsFull = isBoardFull(board);
    let nextState: DiskFlippingState;
    if (boardIsFull) {
      const result = resultForBoard(board);
      events.push({ schemaVersion: 1, kind: "finished", result });
      nextState = {
        schemaVersion: 1,
        board,
        activePlayer: null,
        status: "finished",
        result
      };
    } else if (legalMovesFor(board, nextPlayer).length > 0) {
      nextState = {
        schemaVersion: 1,
        board,
        activePlayer: nextPlayer,
        status: "playing",
        result: null
      };
    } else {
      events.push({ schemaVersion: 1, kind: "passed", player: nextPlayer });
      if (legalMovesFor(board, command.player).length > 0) {
        nextState = {
          schemaVersion: 1,
          board,
          activePlayer: command.player,
          status: "playing",
          result: null
        };
      } else {
        const result = resultForBoard(board);
        events.push({ schemaVersion: 1, kind: "finished", result });
        nextState = {
          schemaVersion: 1,
          board,
          activePlayer: null,
          status: "finished",
          result
        };
      }
    }

    const frozenEvents = freezeDiskFlippingEvents(events);
    return Object.freeze({
      accepted: true as const,
      state: freezeDiskFlippingState(nextState),
      events: frozenEvents
    });
  }
};

export const diskFlippingRules: DiskFlippingRules = Object.freeze(rules);
