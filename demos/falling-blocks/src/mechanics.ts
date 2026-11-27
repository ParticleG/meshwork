import {
  pieceCells,
  rotates,
  type Point,
  type Rotation
} from "@meshwork/falling-rotation-centers";
import { rotationKicks } from "@meshwork/falling-srs-kicks";
import type { Active, Board, Cell } from "./types";

export const WIDTH = 10;
export const HEIGHT = 20;

function canPlace(
  shape: readonly Point[],
  board: Board,
  x: number,
  y: number
): boolean {
  for (const offset of shape) {
    const col = x + offset.x;
    const row = y + offset.y;
    if (col < 0 || col >= WIDTH || row < 0 || row >= HEIGHT) return false;
    if (board[row]![col] !== null) return false;
  }
  return true;
}

export function canPlaceActive(
  active: Active,
  board: Board,
  dx = 0,
  dy = 0
): boolean {
  return canPlace(
    pieceCells(active.piece, active.rotation),
    board,
    active.origin.x + dx,
    active.origin.y + dy
  );
}

export function translated(active: Active, dx: number, dy: number): Active {
  return {
    ...active,
    origin: { x: active.origin.x + dx, y: active.origin.y + dy }
  };
}

export function rotated(
  active: Active,
  turn: 1 | 3,
  board: Board
): Active | null {
  if (!rotates(active.piece)) return active;
  const rotation = ((active.rotation + turn) % 4) as Rotation;
  const shape = pieceCells(active.piece, rotation);
  for (const kick of rotationKicks(active.piece, active.rotation, rotation)) {
    const x = active.origin.x + kick.x;
    const y = active.origin.y + kick.y;
    if (canPlace(shape, board, x, y))
      return { piece: active.piece, rotation, origin: { x, y } };
  }
  return null;
}

export function dropDistance(active: Active, board: Board): number {
  const shape = pieceCells(active.piece, active.rotation);
  const { x, y } = active.origin;
  let distance = 0;
  while (canPlace(shape, board, x, y + distance + 1)) distance++;
  return distance;
}

export function settle(
  board: Board,
  active: Active
): { board: Board; rows: number[] } {
  const placed = [...board];
  const shape = pieceCells(active.piece, active.rotation);
  let top = HEIGHT;
  let bottom = -1;
  for (const block of shape) {
    const y = active.origin.y + block.y;
    const row = placed[y]!;
    // A row is shared with the input until the first block written to it.
    const writable =
      row === board[y] ? (placed[y] = [...row]) : (row as Cell[]);
    writable[active.origin.x + block.x] = active.piece;
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  const rows: number[] = [];
  for (let y = top; y <= bottom; y++) {
    if (placed[y]!.every(cell => cell !== null)) rows.push(y);
  }
  if (rows.length) {
    let write = HEIGHT - 1;
    let clear = rows.length - 1;
    for (let y = write; y >= 0; y--) {
      if (rows[clear] === y) clear--;
      else placed[write--] = placed[y]!;
    }
    while (write >= 0) placed[write--] = Array<Cell>(WIDTH).fill(null);
  }
  return { board: placed, rows };
}
