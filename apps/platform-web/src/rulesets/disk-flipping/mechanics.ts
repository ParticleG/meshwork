import type {
  DiskFlippingCell,
  DiskFlippingCoordinate,
  DiskFlippingDirection,
  DiskFlippingPlayer,
  DiskFlippingResult
} from "./types";

export const DISK_FLIPPING_BOARD_SIZE = 8;

const DIRECTIONS: readonly Readonly<{
  name: DiskFlippingDirection;
  dx: number;
  dy: number;
}>[] = Object.freeze([
  Object.freeze({ name: "N", dx: 0, dy: -1 }),
  Object.freeze({ name: "E", dx: 1, dy: 0 }),
  Object.freeze({ name: "S", dx: 0, dy: 1 }),
  Object.freeze({ name: "W", dx: -1, dy: 0 }),
  Object.freeze({ name: "NE", dx: 1, dy: -1 }),
  Object.freeze({ name: "SE", dx: 1, dy: 1 }),
  Object.freeze({ name: "SW", dx: -1, dy: 1 }),
  Object.freeze({ name: "NW", dx: -1, dy: -1 })
]);

export interface DiskFlippingCapture {
  readonly direction: DiskFlippingDirection;
  readonly cells: DiskFlippingCoordinate[];
}

export function opponentOf(player: DiskFlippingPlayer): DiskFlippingPlayer {
  return player === "dark" ? "light" : "dark";
}

function capturesInDirection(
  board: readonly (readonly DiskFlippingCell[])[],
  player: DiskFlippingPlayer,
  x: number,
  y: number,
  dx: number,
  dy: number
): DiskFlippingCoordinate[] {
  const captured: DiskFlippingCoordinate[] = [];
  const other = opponentOf(player);
  let cursorX = x + dx;
  let cursorY = y + dy;
  while (
    cursorX >= 0 &&
    cursorX < DISK_FLIPPING_BOARD_SIZE &&
    cursorY >= 0 &&
    cursorY < DISK_FLIPPING_BOARD_SIZE &&
    board[cursorY]?.[cursorX] === other
  ) {
    captured.push({ x: cursorX, y: cursorY });
    cursorX += dx;
    cursorY += dy;
  }
  if (
    captured.length === 0 ||
    cursorX < 0 ||
    cursorX >= DISK_FLIPPING_BOARD_SIZE ||
    cursorY < 0 ||
    cursorY >= DISK_FLIPPING_BOARD_SIZE ||
    board[cursorY]?.[cursorX] !== player
  ) {
    return [];
  }
  return captured;
}

export function capturesForMove(
  board: readonly (readonly DiskFlippingCell[])[],
  player: DiskFlippingPlayer,
  x: number,
  y: number
): readonly DiskFlippingCapture[] {
  if (board[y]?.[x] !== null) return [];
  const captures: DiskFlippingCapture[] = [];
  for (const direction of DIRECTIONS) {
    const cells = capturesInDirection(
      board,
      player,
      x,
      y,
      direction.dx,
      direction.dy
    );
    if (cells.length > 0) captures.push({ direction: direction.name, cells });
  }
  return captures;
}

export function legalMovesFor(
  board: readonly (readonly DiskFlippingCell[])[],
  player: DiskFlippingPlayer
): DiskFlippingCoordinate[] {
  const moves: DiskFlippingCoordinate[] = [];
  for (let y = 0; y < DISK_FLIPPING_BOARD_SIZE; y += 1) {
    for (let x = 0; x < DISK_FLIPPING_BOARD_SIZE; x += 1) {
      if (capturesForMove(board, player, x, y).length > 0) moves.push({ x, y });
    }
  }
  return moves;
}

export function isBoardFull(
  board: readonly (readonly DiskFlippingCell[])[]
): boolean {
  return board.every(row => row.every(cell => cell !== null));
}

export function winnerForScore(
  dark: number,
  light: number
): DiskFlippingResult["winner"] {
  return dark === light ? "draw" : dark > light ? "dark" : "light";
}

export function resultForBoard(
  board: readonly (readonly DiskFlippingCell[])[]
): DiskFlippingResult {
  let dark = 0;
  let light = 0;
  for (const row of board) {
    for (const cell of row) {
      if (cell === "dark") dark += 1;
      else if (cell === "light") light += 1;
    }
  }
  return {
    dark,
    light,
    winner: winnerForScore(dark, light)
  };
}
