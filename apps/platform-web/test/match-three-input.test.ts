import { describe, expect, test } from "bun:test";
import {
  areMatchThreeCellsAdjacent,
  createMatchThreeInputState,
  isMatchThreeCoordinate,
  moveMatchThreeFocus,
  reduceMatchThreeInput
} from "../src/input/match-three";

describe("Match Three semantic input", () => {
  test("accepts only bounded orthogonal swaps", () => {
    expect(areMatchThreeCellsAdjacent({ x: 4, y: 0 }, { x: 5, y: 0 })).toBe(
      true
    );
    expect(areMatchThreeCellsAdjacent({ x: 4, y: 0 }, { x: 5, y: 1 })).toBe(
      false
    );
    expect(areMatchThreeCellsAdjacent({ x: 4, y: 0 }, { x: 4, y: 0 })).toBe(
      false
    );
    expect(isMatchThreeCoordinate({ x: 8, y: 0 })).toBe(false);
    expect(isMatchThreeCoordinate({ x: 0.5, y: 0 })).toBe(false);
  });

  test("click-click produces one semantic swap and clears selection", () => {
    const initial = createMatchThreeInputState({ x: 4, y: 0 });
    const selected = reduceMatchThreeInput(initial, {
      kind: "activate",
      coordinate: { x: 4, y: 0 }
    });
    expect(selected.swap).toBeNull();
    const swapped = reduceMatchThreeInput(selected.state, {
      kind: "activate",
      coordinate: { x: 5, y: 0 }
    });
    expect(swapped.swap).toEqual({ from: { x: 4, y: 0 }, to: { x: 5, y: 0 } });
    expect(swapped.state.selected).toBeNull();
    expect(Object.isFrozen(swapped.swap)).toBe(true);
    expect(
      reduceMatchThreeInput(swapped.state, {
        kind: "activate",
        coordinate: { x: 5, y: 0 }
      }).swap
    ).toBeNull();
  });

  test("diagonal, same, outside, cancel, and bounded arrows never submit", () => {
    const selected = reduceMatchThreeInput(createMatchThreeInputState(), {
      kind: "activate",
      coordinate: { x: 0, y: 0 }
    }).state;
    expect(
      reduceMatchThreeInput(selected, {
        kind: "activate",
        coordinate: { x: 1, y: 1 }
      }).swap
    ).toBeNull();
    expect(
      reduceMatchThreeInput(selected, {
        kind: "activate",
        coordinate: { x: 0, y: 0 }
      }).swap
    ).toBeNull();
    expect(
      reduceMatchThreeInput(selected, {
        kind: "activate",
        coordinate: { x: -1, y: 0 }
      }).swap
    ).toBeNull();
    expect(
      reduceMatchThreeInput(selected, { kind: "cancel" }).state.selected
    ).toBeNull();
    expect(moveMatchThreeFocus({ x: 0, y: 0 }, "ArrowLeft")).toEqual({
      x: 0,
      y: 0
    });
    expect(moveMatchThreeFocus({ x: 7, y: 7 }, "ArrowDown")).toEqual({
      x: 7,
      y: 7
    });
    expect(moveMatchThreeFocus({ x: 3, y: 3 }, "KeyA")).toBeNull();
  });
});
