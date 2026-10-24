import {
  canPlaceGridCells,
  findFirstPlaceableGridTransform,
  transformGridCells,
  type GridBounds,
  type GridCell,
  type GridTransform
} from "@meshwork/core";
import type {
  FallingBlocksActivePiece,
  FallingBlocksCell,
  FallingBlocksPiece,
  FallingBlocksRotation
} from "./types";

export const FALLING_BLOCKS_WIDTH = 10;
export const FALLING_BLOCKS_HEIGHT = 20;
export const FALLING_BLOCKS_SPAWN_ORIGIN = Object.freeze({ x: 3, y: 0 });
export const FALLING_BLOCKS_BOUNDS: GridBounds = Object.freeze({
  width: FALLING_BLOCKS_WIDTH,
  height: FALLING_BLOCKS_HEIGHT
});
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

const c = (x: number, y: number): GridCell => Object.freeze({ x, y });
const rotation = (...cells: GridCell[]): readonly GridCell[] =>
  Object.freeze(cells);

export const PIECE_ROTATIONS: Readonly<
  Record<FallingBlocksPiece, readonly (readonly GridCell[])[]>
> = Object.freeze({
  bar: Object.freeze([
    rotation(c(0, 1), c(1, 1), c(2, 1), c(3, 1)),
    rotation(c(2, 0), c(2, 1), c(2, 2), c(2, 3)),
    rotation(c(0, 1), c(1, 1), c(2, 1), c(3, 1)),
    rotation(c(2, 0), c(2, 1), c(2, 2), c(2, 3))
  ]),
  square: Object.freeze(
    Array.from({ length: 4 }, () =>
      rotation(c(1, 0), c(2, 0), c(1, 1), c(2, 1))
    )
  ),
  tee: Object.freeze([
    rotation(c(0, 1), c(1, 1), c(2, 1), c(1, 0)),
    rotation(c(1, 0), c(1, 1), c(1, 2), c(2, 1)),
    rotation(c(0, 1), c(1, 1), c(2, 1), c(1, 2)),
    rotation(c(1, 0), c(1, 1), c(1, 2), c(0, 1))
  ]),
  "skew-left": Object.freeze([
    rotation(c(1, 0), c(2, 0), c(0, 1), c(1, 1)),
    rotation(c(1, 0), c(1, 1), c(2, 1), c(2, 2)),
    rotation(c(1, 1), c(2, 1), c(0, 2), c(1, 2)),
    rotation(c(0, 0), c(0, 1), c(1, 1), c(1, 2))
  ]),
  "skew-right": Object.freeze([
    rotation(c(0, 0), c(1, 0), c(1, 1), c(2, 1)),
    rotation(c(2, 0), c(1, 1), c(2, 1), c(1, 2)),
    rotation(c(0, 1), c(1, 1), c(1, 2), c(2, 2)),
    rotation(c(1, 0), c(0, 1), c(1, 1), c(0, 2))
  ]),
  "hook-left": Object.freeze([
    rotation(c(0, 0), c(0, 1), c(1, 1), c(2, 1)),
    rotation(c(1, 0), c(2, 0), c(1, 1), c(1, 2)),
    rotation(c(0, 1), c(1, 1), c(2, 1), c(2, 2)),
    rotation(c(1, 0), c(1, 1), c(0, 2), c(1, 2))
  ]),
  "hook-right": Object.freeze([
    rotation(c(2, 0), c(0, 1), c(1, 1), c(2, 1)),
    rotation(c(1, 0), c(1, 1), c(1, 2), c(2, 2)),
    rotation(c(0, 1), c(1, 1), c(2, 1), c(0, 2)),
    rotation(c(0, 0), c(1, 0), c(1, 1), c(1, 2))
  ])
});

const KICKS = Object.freeze([
  c(0, 0),
  c(-1, 0),
  c(1, 0),
  c(0, -1),
  c(-2, 0),
  c(2, 0)
]);

export function occupiedCells(
  board: readonly (readonly FallingBlocksCell[])[]
): readonly GridCell[] {
  const cells: GridCell[] = [];
  for (let y = 0; y < board.length; y += 1)
    for (let x = 0; x < (board[y]?.length ?? 0); x += 1)
      if (board[y]![x] !== null) cells.push({ x, y });
  return cells;
}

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
  return canPlaceGridCells(
    cellsForActive(active),
    FALLING_BLOCKS_BOUNDS,
    occupiedCells(board)
  );
}

export function translatedActive(
  active: FallingBlocksActivePiece,
  deltaX: number,
  deltaY: number
): FallingBlocksActivePiece {
  return {
    piece: active.piece,
    rotation: active.rotation,
    origin: { x: active.origin.x + deltaX, y: active.origin.y + deltaY }
  };
}

export function findRotation(
  active: FallingBlocksActivePiece,
  direction: "clockwise" | "counterclockwise",
  board: readonly (readonly FallingBlocksCell[])[]
): FallingBlocksActivePiece | null {
  const rotation = ((active.rotation + (direction === "clockwise" ? 1 : 3)) %
    4) as FallingBlocksRotation;
  const candidates: GridTransform[] = KICKS.map(kick => ({
    quarterTurns: 0,
    translation: { x: active.origin.x + kick.x, y: active.origin.y + kick.y }
  }));
  const selected = findFirstPlaceableGridTransform(
    PIECE_ROTATIONS[active.piece][rotation]!,
    candidates,
    FALLING_BLOCKS_BOUNDS,
    occupiedCells(board)
  );
  return selected === null
    ? null
    : {
        piece: active.piece,
        rotation,
        origin: selected.translation
      };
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
