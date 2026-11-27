import { freezeJson, type RngCursor } from "@meshwork/core";
import type {
  MatchThreeBoard,
  MatchThreeColor,
  MatchThreeCoordinate,
  MatchThreeGravityResult,
  MatchThreeMovement,
  MatchThreeNullableBoard,
  MatchThreeShuffleResult,
  MatchThreeSwap
} from "./types";

export const MATCH_THREE_WIDTH = 8;
export const MATCH_THREE_HEIGHT = 8;
export const MATCH_THREE_CASCADE_LIMIT = 64;
export const MATCH_THREE_SHUFFLE_LIMIT = 64;
export const MATCH_THREE_POINTS_PER_CELL = 10;

function inside(cell: MatchThreeCoordinate): boolean {
  return (
    cell.x >= 0 &&
    cell.x < MATCH_THREE_WIDTH &&
    cell.y >= 0 &&
    cell.y < MATCH_THREE_HEIGHT
  );
}
function adjacent(
  from: MatchThreeCoordinate,
  to: MatchThreeCoordinate
): boolean {
  const horizontal = from.x >= to.x ? from.x - to.x : to.x - from.x;
  const vertical = from.y >= to.y ? from.y - to.y : to.y - from.y;
  return horizontal + vertical === 1;
}
function cloneBoard<T>(board: readonly (readonly T[])[]): T[][] {
  return board.map(row => [...row]);
}
function colorAfterSwap(
  board: MatchThreeBoard,
  x: number,
  y: number,
  from: MatchThreeCoordinate,
  to: MatchThreeCoordinate
): MatchThreeColor {
  if (x === from.x && y === from.y) return board[to.y]![to.x]!;
  if (x === to.x && y === to.y) return board[from.y]![from.x]!;
  return board[y]![x]!;
}
function matchAtAfterSwap(
  board: MatchThreeBoard,
  cell: MatchThreeCoordinate,
  from: MatchThreeCoordinate,
  to: MatchThreeCoordinate
): boolean {
  const color = colorAfterSwap(board, cell.x, cell.y, from, to);
  let count = 1;
  for (
    let x = cell.x - 1;
    x >= 0 && colorAfterSwap(board, x, cell.y, from, to) === color;
    x -= 1
  )
    count += 1;
  for (
    let x = cell.x + 1;
    x < MATCH_THREE_WIDTH &&
    colorAfterSwap(board, x, cell.y, from, to) === color;
    x += 1
  )
    count += 1;
  if (count >= 3) return true;
  count = 1;
  for (
    let y = cell.y - 1;
    y >= 0 && colorAfterSwap(board, cell.x, y, from, to) === color;
    y -= 1
  )
    count += 1;
  for (
    let y = cell.y + 1;
    y < MATCH_THREE_HEIGHT &&
    colorAfterSwap(board, cell.x, y, from, to) === color;
    y += 1
  )
    count += 1;
  return count >= 3;
}

export function findMatchUnion(
  board: MatchThreeBoard
): readonly MatchThreeCoordinate[] {
  const matched = new Uint8Array(MATCH_THREE_WIDTH * MATCH_THREE_HEIGHT);
  for (let y = 0; y < MATCH_THREE_HEIGHT; y += 1) {
    let start = 0;
    while (start < MATCH_THREE_WIDTH) {
      const color = board[y]![start]!;
      let end = start + 1;
      while (end < MATCH_THREE_WIDTH && board[y]![end] === color) end += 1;
      if (end - start >= 3)
        for (let x = start; x < end; x += 1)
          matched[y * MATCH_THREE_WIDTH + x] = 1;
      start = end;
    }
  }
  for (let x = 0; x < MATCH_THREE_WIDTH; x += 1) {
    let start = 0;
    while (start < MATCH_THREE_HEIGHT) {
      const color = board[start]![x]!;
      let end = start + 1;
      while (end < MATCH_THREE_HEIGHT && board[end]![x] === color) end += 1;
      if (end - start >= 3)
        for (let y = start; y < end; y += 1)
          matched[y * MATCH_THREE_WIDTH + x] = 1;
      start = end;
    }
  }
  const result: MatchThreeCoordinate[] = [];
  for (let index = 0; index < matched.length; index += 1)
    if (matched[index] !== 0)
      result.push({
        x: index % MATCH_THREE_WIDTH,
        y: (index - (index % MATCH_THREE_WIDTH)) / MATCH_THREE_WIDTH
      });
  return freezeJson(result);
}

export function swapCreatesMatch(
  board: MatchThreeBoard,
  from: MatchThreeCoordinate,
  to: MatchThreeCoordinate
): boolean {
  if (!inside(from) || !inside(to) || !adjacent(from, to)) return false;
  if (board[from.y]![from.x] === board[to.y]![to.x]) return false;
  return (
    matchAtAfterSwap(board, from, from, to) ||
    matchAtAfterSwap(board, to, from, to)
  );
}

export function listLegalSwaps(
  board: MatchThreeBoard
): readonly MatchThreeSwap[] {
  const swaps: MatchThreeSwap[] = [];
  for (let y = 0; y < MATCH_THREE_HEIGHT; y += 1)
    for (let x = 0; x < MATCH_THREE_WIDTH; x += 1) {
      const from = { x, y };
      if (
        x + 1 < MATCH_THREE_WIDTH &&
        swapCreatesMatch(board, from, { x: x + 1, y })
      )
        swaps.push({ from, to: { x: x + 1, y } });
      if (
        y + 1 < MATCH_THREE_HEIGHT &&
        swapCreatesMatch(board, from, { x, y: y + 1 })
      )
        swaps.push({ from, to: { x, y: y + 1 } });
    }
  return freezeJson(swaps);
}

export function hasLegalSwap(board: MatchThreeBoard): boolean {
  for (let y = 0; y < MATCH_THREE_HEIGHT; y += 1)
    for (let x = 0; x < MATCH_THREE_WIDTH; x += 1) {
      const from = { x, y };
      if (
        x + 1 < MATCH_THREE_WIDTH &&
        swapCreatesMatch(board, from, { x: x + 1, y })
      )
        return true;
      if (
        y + 1 < MATCH_THREE_HEIGHT &&
        swapCreatesMatch(board, from, { x, y: y + 1 })
      )
        return true;
    }
  return false;
}

export function applyGravity(
  board: MatchThreeNullableBoard
): MatchThreeGravityResult {
  const compacted = cloneBoard(board);
  const movements: MatchThreeMovement[] = [];
  for (let x = 0; x < MATCH_THREE_WIDTH; x += 1) {
    let destination = MATCH_THREE_HEIGHT - 1;
    for (let y = MATCH_THREE_HEIGHT - 1; y >= 0; y -= 1) {
      const color = compacted[y]![x];
      if (color == null) continue;
      if (y !== destination) {
        compacted[destination]![x] = color;
        compacted[y]![x] = null;
        movements.push({ color, from: { x, y }, to: { x, y: destination } });
      }
      destination -= 1;
    }
    while (destination >= 0) compacted[destination--]![x] = null;
  }
  movements.sort(
    (left, right) =>
      left.to.y - right.to.y ||
      left.to.x - right.to.x ||
      left.from.y - right.from.y
  );
  return freezeJson({ board: compacted, movements });
}

export function boardFromRowMajor(
  colors: readonly MatchThreeColor[]
): MatchThreeBoard {
  if (colors.length !== MATCH_THREE_WIDTH * MATCH_THREE_HEIGHT)
    throw new TypeError("Match-three board requires 64 colors");
  const board = Array.from({ length: MATCH_THREE_HEIGHT }, (_, y) =>
    colors.slice(y * MATCH_THREE_WIDTH, (y + 1) * MATCH_THREE_WIDTH)
  );
  return freezeJson(board);
}

export function shuffleStableBoard(
  board: MatchThreeBoard,
  rng: Pick<RngCursor, "shuffle">
): MatchThreeShuffleResult | null {
  const colors: MatchThreeColor[] = [];
  for (let y = 0; y < MATCH_THREE_HEIGHT; y += 1)
    for (let x = 0; x < MATCH_THREE_WIDTH; x += 1) colors.push(board[y]![x]!);

  for (let attempts = 1; attempts <= MATCH_THREE_SHUFFLE_LIMIT; attempts += 1) {
    const candidate = boardFromRowMajor(rng.shuffle(colors));
    if (findMatchUnion(candidate).length === 0 && hasLegalSwap(candidate))
      return freezeJson({ board: candidate, attempts });
  }
  return null;
}
