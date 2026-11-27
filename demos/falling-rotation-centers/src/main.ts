export const PIECES = Object.freeze([
  "bar",
  "square",
  "tee",
  "skew-left",
  "skew-right",
  "hook-left",
  "hook-right"
] as const);

export type Piece = (typeof PIECES)[number];
export type Rotation = 0 | 1 | 2 | 3;
export type Point = Readonly<{ x: number; y: number }>;

type Shape = readonly Point[];
type Orientations = readonly [Shape, Shape, Shape, Shape];
const c = (x: number, y: number): Point => Object.freeze({ x, y });
const cells = (...values: Point[]): Shape => Object.freeze(values);
const spawnShapes: Readonly<Record<Piece, Shape>> = {
  bar: cells(c(0, 1), c(1, 1), c(2, 1), c(3, 1)),
  square: cells(c(1, 0), c(2, 0), c(1, 1), c(2, 1)),
  tee: cells(c(1, 0), c(0, 1), c(1, 1), c(2, 1)),
  "skew-left": cells(c(1, 0), c(2, 0), c(0, 1), c(1, 1)),
  "skew-right": cells(c(0, 0), c(1, 0), c(1, 1), c(2, 1)),
  "hook-left": cells(c(0, 0), c(0, 1), c(1, 1), c(2, 1)),
  "hook-right": cells(c(2, 0), c(0, 1), c(1, 1), c(2, 1))
};

export function rotates(piece: Piece): boolean {
  return piece !== "square";
}

function orientations(piece: Piece): Orientations {
  const spawn = spawnShapes[piece];
  if (!rotates(piece)) return [spawn, spawn, spawn, spawn];
  // Board Y increases downward. The bar pivots at (1.5, 1.5), the others at (1, 1).
  const twicePivot = piece === "bar" ? 3 : 2;
  const turn = (shape: Shape): Shape =>
    Object.freeze(shape.map(cell => c(twicePivot - cell.y, cell.x)));
  const right = turn(spawn);
  const reversed = turn(right);
  return [spawn, right, reversed, turn(reversed)];
}

const shapes = Object.fromEntries(
  PIECES.map(piece => [piece, orientations(piece)])
) as Record<Piece, Orientations>;

export function pieceCells(piece: Piece, rotation: Rotation): Shape {
  return shapes[piece][rotation];
}
