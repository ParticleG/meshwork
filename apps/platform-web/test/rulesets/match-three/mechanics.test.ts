import { describe, expect, test } from "bun:test";
import { canonicalHash, createRngCursor, createRngState } from "@meshwork/core";
import {
  applyGravity,
  findMatchUnion,
  hasLegalSwap,
  listLegalSwaps,
  MATCH_THREE_INITIAL_BOARD,
  shuffleStableBoard
} from "../../../src/rulesets/match-three";
import {
  CROSS_UNION,
  EXPECTED_INITIAL_LEGAL_SWAPS,
  crossBoard,
  deadBoard
} from "./fixtures";

describe("match-three mechanics", () => {
  test("returns an overlapping cross as one canonical row-major union", () => {
    expect(findMatchUnion(crossBoard())).toEqual(CROSS_UNION);
  });

  test("recognizes the stable literal dead-board fixture", () => {
    const board = deadBoard();
    expect(findMatchUnion(board)).toEqual([]);
    expect(hasLegalSwap(board)).toBe(false);
    expect(listLegalSwaps(board)).toEqual([]);
  });

  test("uses bounded seeded Fisher-Yates attempts to recover a dead board", () => {
    const rng = createRngCursor(createRngState(1));
    const result = shuffleStableBoard(deadBoard(), rng);
    expect(result?.attempts).toBe(4);
    expect(canonicalHash(result?.board ?? null)).toBe(
      "376a29ee4daa8fd38649ffea50273518ffd7639a6dd0ff3ae42c87165824ef9a"
    );
    expect(
      result === null ? true : findMatchUnion(result.board).length === 0
    ).toBe(true);
    expect(result === null ? false : hasLegalSwap(result.board)).toBe(true);
    expect(rng.state).toEqual({
      algorithm: "xorshift32",
      value: 2754955879,
      draws: 252
    });
  });

  test("stops a dead-board shuffle after exactly 64 failed attempts", () => {
    let attempts = 0;
    const result = shuffleStableBoard(deadBoard(), {
      shuffle(values) {
        attempts += 1;
        return Object.freeze([...values]);
      }
    });
    expect(result).toBeNull();
    expect(attempts).toBe(64);
  });

  test("lists every initial legal swap source-row-major, right before down", () => {
    expect(
      listLegalSwaps(MATCH_THREE_INITIAL_BOARD).map(swap => [
        [swap.from.x, swap.from.y],
        [swap.to.x, swap.to.y]
      ])
    ).toEqual(
      EXPECTED_INITIAL_LEGAL_SWAPS.map(swap =>
        swap.map(coordinate => [...coordinate])
      )
    );
  });

  test("applies deterministic column gravity and reports destination-row-major movements", () => {
    const board = MATCH_THREE_INITIAL_BOARD.map(row => [...row]) as (
      | (typeof MATCH_THREE_INITIAL_BOARD)[number][number]
      | null
    )[][];
    board[7]![0] = null;
    board[5]![0] = null;
    const result = applyGravity(board);
    expect(result.board.map(row => row[0])).toEqual([
      null,
      null,
      "yellow",
      "blue",
      "purple",
      "green",
      "blue",
      "orange"
    ]);
    expect(result.movements.filter(move => move.from.x === 0)).toEqual([
      { color: "yellow", from: { x: 0, y: 0 }, to: { x: 0, y: 2 } },
      { color: "blue", from: { x: 0, y: 1 }, to: { x: 0, y: 3 } },
      { color: "purple", from: { x: 0, y: 2 }, to: { x: 0, y: 4 } },
      { color: "green", from: { x: 0, y: 3 }, to: { x: 0, y: 5 } },
      { color: "blue", from: { x: 0, y: 4 }, to: { x: 0, y: 6 } },
      { color: "orange", from: { x: 0, y: 6 }, to: { x: 0, y: 7 } }
    ]);
  });
});
