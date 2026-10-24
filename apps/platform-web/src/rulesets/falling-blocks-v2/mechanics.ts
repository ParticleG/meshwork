import { transformGridCells, type GridCell } from "@meshwork/core";
import type {
  FallingBlocksActivePiece,
  FallingBlocksCell,
  FallingBlocksPiece,
  FallingBlocksRotation
} from "./types";

export const FALLING_BLOCKS_WIDTH = 10;
export const FALLING_BLOCKS_HEIGHT = 20;
export const FALLING_BLOCKS_SPAWN_ORIGIN = Object.freeze({ x: 3, y: 0 });
export const FALLING_BLOCKS_PIECES: readonly FallingBlocksPiece[] =
  Object.freeze([
    "bar",
    "square",
    "tee",
    "skew-left",
    "skew-right",
    "hook-left",
    "hook-right"
  ]);
export const FALLING_BLOCKS_PREVIEW_COUNT = 5;

const c = (x: number, y: number): GridCell => Object.freeze({ x, y });
const cells = (...values: GridCell[]): readonly GridCell[] =>
  Object.freeze(values);
const SPAWN_CELLS: Readonly<Record<FallingBlocksPiece, readonly GridCell[]>> =
  Object.freeze({
    bar: cells(c(0, 1), c(1, 1), c(2, 1), c(3, 1)),
    square: cells(c(1, 0), c(2, 0), c(1, 1), c(2, 1)),
    tee: cells(c(1, 0), c(0, 1), c(1, 1), c(2, 1)),
    "skew-left": cells(c(1, 0), c(2, 0), c(0, 1), c(1, 1)),
    "skew-right": cells(c(0, 0), c(1, 0), c(1, 1), c(2, 1)),
    "hook-left": cells(c(0, 0), c(0, 1), c(1, 1), c(2, 1)),
    "hook-right": cells(c(2, 0), c(0, 1), c(1, 1), c(2, 1))
  });

// SRS rotates JLSTZ around a cell center and I around the 4x4 grid intersection.
// Board coordinates increase downwards; (dx, dy) -> (-dy, dx) is clockwise.
export const PIECE_ROTATIONS: Readonly<
  Record<FallingBlocksPiece, readonly (readonly GridCell[])[]>
> = Object.freeze(
  Object.fromEntries(
    FALLING_BLOCKS_PIECES.map(piece => {
      const rotations: (readonly GridCell[])[] = [SPAWN_CELLS[piece]];
      const twicePivot = piece === "bar" ? 3 : 2;
      for (let orientation = 1; orientation < 4; orientation += 1) {
        rotations.push(
          piece === "square"
            ? SPAWN_CELLS.square
            : Object.freeze(
                rotations[orientation - 1]!.map(cell =>
                  c(twicePivot - cell.y, cell.x)
                )
              )
        );
      }
      return [piece, Object.freeze(rotations)];
    })
  ) as Record<FallingBlocksPiece, readonly (readonly GridCell[])[]>
);

type Transition = "0>1" | "1>0" | "1>2" | "2>1" | "2>3" | "3>2" | "3>0" | "0>3";
// Guideline SRS test order, converted from reference y-up to board y-down.
export const JLSTZ_KICKS: Readonly<Record<Transition, readonly GridCell[]>> =
  Object.freeze({
    "0>1": cells(c(0, 0), c(-1, 0), c(-1, -1), c(0, 2), c(-1, 2)),
    "1>0": cells(c(0, 0), c(1, 0), c(1, 1), c(0, -2), c(1, -2)),
    "1>2": cells(c(0, 0), c(1, 0), c(1, 1), c(0, -2), c(1, -2)),
    "2>1": cells(c(0, 0), c(-1, 0), c(-1, -1), c(0, 2), c(-1, 2)),
    "2>3": cells(c(0, 0), c(1, 0), c(1, -1), c(0, 2), c(1, 2)),
    "3>2": cells(c(0, 0), c(-1, 0), c(-1, 1), c(0, -2), c(-1, -2)),
    "3>0": cells(c(0, 0), c(-1, 0), c(-1, 1), c(0, -2), c(-1, -2)),
    "0>3": cells(c(0, 0), c(1, 0), c(1, -1), c(0, 2), c(1, 2))
  });
export const I_KICKS: Readonly<Record<Transition, readonly GridCell[]>> =
  Object.freeze({
    "0>1": cells(c(0, 0), c(-2, 0), c(1, 0), c(-2, 1), c(1, -2)),
    "1>0": cells(c(0, 0), c(2, 0), c(-1, 0), c(2, -1), c(-1, 2)),
    "1>2": cells(c(0, 0), c(-1, 0), c(2, 0), c(-1, -2), c(2, 1)),
    "2>1": cells(c(0, 0), c(1, 0), c(-2, 0), c(1, 2), c(-2, -1)),
    "2>3": cells(c(0, 0), c(2, 0), c(-1, 0), c(2, -1), c(-1, 2)),
    "3>2": cells(c(0, 0), c(-2, 0), c(1, 0), c(-2, 1), c(1, -2)),
    "3>0": cells(c(0, 0), c(1, 0), c(-2, 0), c(1, 2), c(-2, -1)),
    "0>3": cells(c(0, 0), c(-1, 0), c(2, 0), c(-1, -2), c(2, 1))
  });

export function cellsForActive(
  active: FallingBlocksActivePiece
): readonly GridCell[] {
  return transformGridCells(PIECE_ROTATIONS[active.piece][active.rotation]!, {
    quarterTurns: 0,
    translation: active.origin
  });
}
export function canPlaceActive(
  active: FallingBlocksActivePiece,
  board: readonly (readonly FallingBlocksCell[])[]
): boolean {
  return cellsForActive(active).every(
    cell =>
      cell.x >= 0 &&
      cell.x < FALLING_BLOCKS_WIDTH &&
      cell.y >= 0 &&
      cell.y < FALLING_BLOCKS_HEIGHT &&
      board[cell.y]?.[cell.x] === null
  );
}
export function translatedActive(
  active: FallingBlocksActivePiece,
  deltaX: number,
  deltaY: number
): FallingBlocksActivePiece {
  return {
    ...active,
    origin: { x: active.origin.x + deltaX, y: active.origin.y + deltaY }
  };
}
export function findRotation(
  active: FallingBlocksActivePiece,
  direction: "clockwise" | "counterclockwise",
  board: readonly (readonly FallingBlocksCell[])[]
): FallingBlocksActivePiece | null {
  if (active.piece === "square") return active;
  const rotation = ((active.rotation + (direction === "clockwise" ? 1 : 3)) %
    4) as FallingBlocksRotation;
  const transition = `${active.rotation}>${rotation}` as Transition;
  for (const kick of (active.piece === "bar" ? I_KICKS : JLSTZ_KICKS)[
    transition
  ]) {
    const candidate = {
      piece: active.piece,
      rotation,
      origin: { x: active.origin.x + kick.x, y: active.origin.y + kick.y }
    };
    if (canPlaceActive(candidate, board)) return candidate;
  }
  return null;
}
export function dropDistance(
  active: FallingBlocksActivePiece,
  board: readonly (readonly FallingBlocksCell[])[]
): number {
  let distance = 0;
  while (canPlaceActive(translatedActive(active, 0, distance + 1), board))
    distance += 1;
  return distance;
}
export function compactRows(board: FallingBlocksCell[][]): {
  board: FallingBlocksCell[][];
  rows: number[];
} {
  const rows: number[] = [];
  const kept: FallingBlocksCell[][] = [];
  for (let y = 0; y < FALLING_BLOCKS_HEIGHT; y += 1) {
    const row = board[y]!;
    if (row.every(cell => cell !== null)) rows.push(y);
    else kept.push(row);
  }
  while (kept.length < FALLING_BLOCKS_HEIGHT)
    kept.unshift(Array<FallingBlocksCell>(FALLING_BLOCKS_WIDTH).fill(null));
  return { board: kept, rows };
}
export function clearScore(count: number): number {
  return [0, 100, 300, 500, 800][count] ?? 0;
}
