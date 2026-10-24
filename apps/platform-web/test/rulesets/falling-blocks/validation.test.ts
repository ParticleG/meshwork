import { describe, expect, test } from "bun:test";
import {
  createInitialFallingBlocksState,
  isFallingBlocksState,
  type FallingBlocksCell,
  type FallingBlocksPiece
} from "../../../src/rulesets/falling-blocks";
import { emptyBoard, stateFixture } from "./fixtures";

const PIECES: readonly FallingBlocksPiece[] = [
  "bar",
  "square",
  "tee",
  "skew-left",
  "skew-right",
  "hook-left",
  "hook-right"
];

const ACTIVE = {
  piece: "bar" as const,
  rotation: 0 as const,
  origin: { x: 3, y: 0 }
};

describe("falling-blocks state collection validation", () => {
  test("rejects a canonical-length board with a missing row", () => {
    const board: unknown[] = [];
    board.length = 20;

    expect(isFallingBlocksState({ ...stateFixture(), board })).toBe(false);
  });

  test("rejects a canonical-length row with a missing cell", () => {
    const board = emptyBoard();
    const row: FallingBlocksCell[] = [];
    row.length = 10;
    board[7] = row;

    expect(isFallingBlocksState({ ...stateFixture(), board })).toBe(false);
  });

  test("rejects a canonical-looking bag with a missing piece", () => {
    const remaining = Array<FallingBlocksPiece>(1);
    const state = stateFixture({ active: ACTIVE, generation: 1 });

    expect(
      isFallingBlocksState({
        ...state,
        bag: { remaining, generation: 1 }
      })
    ).toBe(false);
  });

  test("rejects settled boards containing a completed row", () => {
    const board = emptyBoard();
    board[19] = Array<FallingBlocksCell>(10).fill("square");

    expect(isFallingBlocksState(stateFixture({ board }))).toBe(false);
  });

  test("rejects duplicate pieces in a remaining bag", () => {
    expect(
      isFallingBlocksState(
        stateFixture({
          active: ACTIVE,
          bag: ["square", "square"],
          generation: 1
        })
      )
    ).toBe(false);
  });

  test("rejects nonempty generation-zero bags", () => {
    expect(
      isFallingBlocksState(
        stateFixture({ active: ACTIVE, bag: ["square"], generation: 0 })
      )
    ).toBe(false);
  });

  test("rejects seven remaining pieces after the first refill", () => {
    expect(
      isFallingBlocksState(
        stateFixture({ active: ACTIVE, bag: PIECES, generation: 1 })
      )
    ).toBe(false);
  });
});

describe("falling-blocks reachable bag boundaries", () => {
  test("accepts the initial generation-zero empty bag", () => {
    expect(isFallingBlocksState(createInitialFallingBlocksState())).toBe(true);
    expect(isFallingBlocksState(stateFixture())).toBe(true);
  });

  test("accepts every reachable generation-positive remaining count", () => {
    const remainingPieces = PIECES.filter(piece => piece !== ACTIVE.piece);

    for (let count = 0; count <= 6; count += 1) {
      const state = stateFixture({
        active: ACTIVE,
        bag: remainingPieces.slice(0, count),
        generation: 1
      });
      expect(isFallingBlocksState(state)).toBe(true);
    }
  });

  test("accepts an empty later-generation bag before the next refill", () => {
    expect(
      isFallingBlocksState(
        stateFixture({ active: ACTIVE, bag: [], generation: 37 })
      )
    ).toBe(true);
  });
});
