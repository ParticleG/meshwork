import type { RuleDecision } from "@meshwork/core";

export const DISK_FLIPPING_BOARD_SIZE = 8;

export type DiskFlippingPlayer = "dark" | "light";
export type DiskFlippingCell = DiskFlippingPlayer | null;
export type DiskFlippingCoordinate = { readonly x: number; readonly y: number };

const DIRECTIONS = [
  ["N", 0, -1],
  ["E", 1, 0],
  ["S", 0, 1],
  ["W", -1, 0],
  ["NE", 1, -1],
  ["SE", 1, 1],
  ["SW", -1, 1],
  ["NW", -1, -1]
] as const;

export type DiskFlippingDirection = (typeof DIRECTIONS)[number][0];
export type DiskFlippingBoard = readonly (readonly DiskFlippingCell[])[];
export type DiskFlippingResult = {
  readonly dark: number;
  readonly light: number;
  readonly winner: DiskFlippingPlayer | "draw";
};

export type DiskFlippingState = {
  readonly schemaVersion: 1;
  readonly board: DiskFlippingBoard;
  readonly activePlayer: DiskFlippingPlayer | null;
  readonly status: "playing" | "finished";
  readonly result: DiskFlippingResult | null;
};

export type DiskFlippingCommand = {
  readonly schemaVersion: 1;
  readonly kind: "place";
  readonly player: DiskFlippingPlayer;
} & DiskFlippingCoordinate;

export type DiskFlippingEvent = { readonly schemaVersion: 1 } & (
  | ({
      readonly kind: "placed";
      readonly player: DiskFlippingPlayer;
    } & DiskFlippingCoordinate)
  | {
      readonly kind: "flipped";
      readonly player: DiskFlippingPlayer;
      readonly direction: DiskFlippingDirection;
      readonly cells: readonly DiskFlippingCoordinate[];
    }
  | { readonly kind: "passed"; readonly player: DiskFlippingPlayer }
  | { readonly kind: "finished"; readonly result: DiskFlippingResult }
);

function opponentOf(player: DiskFlippingPlayer): DiskFlippingPlayer {
  return player === "dark" ? "light" : "dark";
}

function captureLength(
  board: DiskFlippingBoard,
  player: DiskFlippingPlayer,
  x: number,
  y: number,
  dx: number,
  dy: number
): number {
  const other = opponentOf(player);
  let count = 0;
  let cursorX = x + dx;
  let cursorY = y + dy;
  while (board[cursorY]?.[cursorX] === other) {
    count += 1;
    cursorX += dx;
    cursorY += dy;
  }
  return board[cursorY]?.[cursorX] === player ? count : 0;
}

function canPlace(
  board: DiskFlippingBoard,
  player: DiskFlippingPlayer,
  x: number,
  y: number
): boolean {
  if (board[y]?.[x] !== null) return false;
  for (const [, dx, dy] of DIRECTIONS)
    if (captureLength(board, player, x, y, dx, dy) > 0) return true;
  return false;
}

function hasLegalMove(
  board: DiskFlippingBoard,
  player: DiskFlippingPlayer
): boolean {
  for (let y = 0; y < DISK_FLIPPING_BOARD_SIZE; y += 1)
    for (let x = 0; x < DISK_FLIPPING_BOARD_SIZE; x += 1)
      if (canPlace(board, player, x, y)) return true;
  return false;
}

export function scoreDiskFlipping(
  board: DiskFlippingBoard
): DiskFlippingResult {
  let dark = 0;
  let light = 0;
  for (const row of board)
    for (const cell of row) {
      if (cell === "dark") dark += 1;
      else if (cell === "light") light += 1;
    }
  return {
    dark,
    light,
    winner: dark === light ? "draw" : dark > light ? "dark" : "light"
  };
}

function isPlayer(value: unknown): value is DiskFlippingPlayer {
  return value === "dark" || value === "light";
}

function isBoard(value: unknown): value is DiskFlippingBoard {
  if (!Array.isArray(value) || value.length !== DISK_FLIPPING_BOARD_SIZE)
    return false;
  for (const row of value) {
    if (!Array.isArray(row) || row.length !== DISK_FLIPPING_BOARD_SIZE)
      return false;
    for (const cell of row) if (cell !== null && !isPlayer(cell)) return false;
  }
  return true;
}

function assertState(value: unknown): asserts value is DiskFlippingState {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== 5
  )
    throw new TypeError("Invalid disk-flipping state");
  const state = value as Partial<DiskFlippingState>;
  if (state.schemaVersion === 1 && isBoard(state.board)) {
    if (
      state.status === "playing" &&
      state.result === null &&
      isPlayer(state.activePlayer) &&
      hasLegalMove(state.board, state.activePlayer)
    )
      return;
    if (
      state.status === "finished" &&
      state.activePlayer === null &&
      state.result !== null &&
      typeof state.result === "object" &&
      Object.keys(state.result).length === 3 &&
      !hasLegalMove(state.board, "dark") &&
      !hasLegalMove(state.board, "light")
    ) {
      const expected = scoreDiskFlipping(state.board);
      if (
        state.result.dark === expected.dark &&
        state.result.light === expected.light &&
        state.result.winner === expected.winner
      )
        return;
    }
  }
  throw new TypeError("Invalid disk-flipping state");
}

function playing(
  board: DiskFlippingBoard,
  activePlayer: DiskFlippingPlayer
): DiskFlippingState {
  return Object.freeze({
    schemaVersion: 1,
    board,
    activePlayer,
    status: "playing",
    result: null
  });
}

function freezeBoard(board: DiskFlippingCell[][]): DiskFlippingBoard {
  for (const row of board) Object.freeze(row);
  return Object.freeze(board);
}

export function createDiskFlippingPosition(
  board: DiskFlippingBoard,
  activePlayer: DiskFlippingPlayer
): DiskFlippingState {
  if (
    !isBoard(board) ||
    !isPlayer(activePlayer) ||
    !hasLegalMove(board, activePlayer)
  )
    throw new TypeError(
      "A disk-flipping position requires a legal active player"
    );
  return playing(freezeBoard(board.map(row => [...row])), activePlayer);
}

export function createInitialDiskFlippingState(): DiskFlippingState {
  const board = Array.from({ length: DISK_FLIPPING_BOARD_SIZE }, () =>
    Array<DiskFlippingCell>(DISK_FLIPPING_BOARD_SIZE).fill(null)
  );
  board[3]![3] = "light";
  board[3]![4] = "dark";
  board[4]![3] = "dark";
  board[4]![4] = "light";
  return playing(freezeBoard(board), "dark");
}

export function listLegalMoves(
  state: DiskFlippingState
): readonly DiskFlippingCoordinate[] {
  assertState(state);
  const moves: DiskFlippingCoordinate[] = [];
  if (state.activePlayer !== null)
    for (let y = 0; y < DISK_FLIPPING_BOARD_SIZE; y += 1)
      for (let x = 0; x < DISK_FLIPPING_BOARD_SIZE; x += 1)
        if (canPlace(state.board, state.activePlayer, x, y))
          moves.push(Object.freeze({ x, y }));
  return Object.freeze(moves);
}

function isAxis(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value < DISK_FLIPPING_BOARD_SIZE
  );
}

function isCommand(value: unknown): value is DiskFlippingCommand {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    Object.keys(value).length !== 5
  )
    return false;
  const command = value as Partial<DiskFlippingCommand>;
  return (
    command.schemaVersion === 1 &&
    command.kind === "place" &&
    isPlayer(command.player) &&
    isAxis(command.x) &&
    isAxis(command.y)
  );
}

export function createPlacementCommand(
  player: DiskFlippingPlayer,
  x: number,
  y: number
): DiskFlippingCommand {
  if (!isPlayer(player) || !isAxis(x) || !isAxis(y))
    throw new TypeError("Invalid disk-flipping placement command");
  return Object.freeze({ schemaVersion: 1, kind: "place", player, x, y });
}

function reject(
  reason: string
): RuleDecision<DiskFlippingState, DiskFlippingEvent> {
  return Object.freeze({ accepted: false, reason, details: null });
}

export function placeDisk(
  state: DiskFlippingState,
  command: unknown
): RuleDecision<DiskFlippingState, DiskFlippingEvent> {
  assertState(state);
  if (!isCommand(command)) return reject("malformed-command");
  if (state.activePlayer === null) return reject("game-finished");
  const { player, x, y } = command;
  if (state.activePlayer !== player) return reject("stale-player");
  if (state.board[y]![x] !== null) return reject("occupied-cell");

  let board: DiskFlippingCell[][] | undefined;
  const events: DiskFlippingEvent[] = [];
  for (const [direction, dx, dy] of DIRECTIONS) {
    const count = captureLength(state.board, player, x, y, dx, dy);
    if (count === 0) continue;
    board ??= state.board.map(row => [...row]);
    const cells: DiskFlippingCoordinate[] = [];
    for (let step = 1; step <= count; step += 1) {
      const cell = Object.freeze({ x: x + step * dx, y: y + step * dy });
      board[cell.y]![cell.x] = player;
      cells.push(cell);
    }
    events.push(
      Object.freeze({
        schemaVersion: 1,
        kind: "flipped",
        player,
        direction,
        cells: Object.freeze(cells)
      })
    );
  }
  if (board === undefined) return reject("non-capturing-move");
  board[y]![x] = player;
  events.unshift(
    Object.freeze({ schemaVersion: 1, kind: "placed", player, x, y })
  );

  const nextBoard = freezeBoard(board);
  const opponent = opponentOf(player);
  let next: DiskFlippingState;
  if (hasLegalMove(nextBoard, opponent)) {
    next = playing(nextBoard, opponent);
  } else {
    const full = nextBoard.every(row => row.every(cell => cell !== null));
    if (!full)
      events.push(
        Object.freeze({ schemaVersion: 1, kind: "passed", player: opponent })
      );
    if (!full && hasLegalMove(nextBoard, player)) {
      next = playing(nextBoard, player);
    } else {
      const result = Object.freeze(scoreDiskFlipping(nextBoard));
      events.push(
        Object.freeze({ schemaVersion: 1, kind: "finished", result })
      );
      next = Object.freeze({
        schemaVersion: 1,
        board: nextBoard,
        activePlayer: null,
        status: "finished",
        result
      });
    }
  }
  return Object.freeze({
    accepted: true,
    state: next,
    events: Object.freeze(events)
  });
}
