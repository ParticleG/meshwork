import { describe, expect, test } from "bun:test";
import { canonicalHash } from "@meshwork/core";
import graphics from "@meshwork/match-three-assets";
import {
  createSwapCommand,
  listLegalSwaps,
  stepMatchThreeGame,
  type MatchThreeEvent
} from "@meshwork/match-three-rules";
import { initial, update, view } from "../src/main";
import { buildMatchThreeFrames } from "../src/presentation";

const select = (x: number, y: number) =>
  ({ type: "cell", x, y, at: 0 }) as const;

function at<T extends { x: number; y: number }>(
  cells: readonly T[],
  x: number,
  y: number
) {
  return cells.find(cell => cell.x === x && cell.y === y)!;
}

describe("external Match Three application", () => {
  test("handles selection, invalid targets, cancel, and rejected swaps without spending moves", () => {
    const game = initial(8);
    const selected = update(game, select(0, 0));
    expect(at(view(selected).cells, 0, 0)).toMatchObject({
      color: graphics.selection,
      label: "yellow, selected"
    });
    expect(view(selected).actions).toEqual([
      {
        id: "cancel-selection",
        label: "Cancel selection",
        bindings: [
          [{ device: "key", code: "Escape" }],
          [{ device: "pad", button: 1 }]
        ]
      }
    ]);
    expect(update(selected, select(-1, 0))).toBe(selected);
    const retargeted = update(selected, select(1, 1));
    expect(retargeted.selected).toEqual({ x: 1, y: 1 });
    expect(retargeted.game).toBe(game.game);
    expect(
      update(retargeted, { type: "release", id: "cancel-selection", at: 0 })
    ).toBe(retargeted);
    const canceled = update(retargeted, {
      type: "press",
      id: "cancel-selection",
      at: 0
    });
    expect(canceled.selected).toBeNull();
    expect(canceled.game).toBe(game.game);

    const rejected = update(selected, select(1, 0));
    expect(rejected.selected).toBeNull();
    expect(rejected.game).toBe(game.game);
    expect(view(rejected).status).toContain("Swap must make a match.");
    expect(view(rejected).frames).toBeUndefined();
  });

  test("exchanges piece identities across cells, then clears, falls, and enters ordered refill stacks", () => {
    const game = initial(8);
    const before = view(game).cells;
    const after = update(update(game, select(4, 0)), select(5, 0));
    const scene = view(after);
    expect(scene.status).toContain("Score 160 / 1000 · 19 moves left");
    expect(canonicalHash(after.game.state)).toBe(
      "89738df8203f6b2c40b3ef0b1e9609e7e5f661acb6203cc420dffd0eda6d3008"
    );
    expect(after.game.rng).toMatchObject({ value: 502002592, draws: 11 });

    const frames = scene.frames!;
    expect(frames.map(frame => frame.duration)).toEqual([
      140, 180, 160, 180, 180, 160
    ]);
    const [swapped, cleared, refilled, clearedAgain, fallen, done] = frames;
    expect(at(swapped!.cells, 4, 0).key).toBe(at(before, 5, 0).key);
    expect(at(swapped!.cells, 5, 0).key).toBe(at(before, 4, 0).key);
    expect(at(cleared!.cells, 4, 0)).toBeUndefined();
    const entries = refilled!.cells.filter(
      cell => cell.x === 4 && cell.fromY !== undefined
    );
    expect(entries.map(({ fromX, fromY, y }) => [fromX, fromY, y])).toEqual([
      [4, -3, 0],
      [4, -2, 1],
      [4, -1, 2]
    ]);
    expect(at(fallen!.cells, 2, 1).key).toBe(at(clearedAgain!.cells, 2, 0).key);
    expect(at(fallen!.cells, 3, 1).key).toBe(at(clearedAgain!.cells, 3, 0).key);
    expect(at(fallen!.cells, 2, 0)).toBeUndefined();
    for (const { cells } of frames) {
      expect(new Set(cells.map(cell => cell.key)).size).toBe(cells.length);
      expect(new Set(cells.map(({ x, y }) => `${x},${y}`)).size).toBe(
        cells.length
      );
    }
    expect(
      done!.cells.map(({ x, y, key, color }) => ({ x, y, key, color }))
    ).toEqual(
      scene.cells.map(({ x, y, key, color }) => ({ x, y, key, color }))
    );
  });

  test("restores the next swap entirely from JSON state and keeps prior piece identities", () => {
    const after = update(update(initial(8), select(4, 0)), select(5, 0));
    const { from, to } = listLegalSwaps(after.game.state.board)[0]!;
    const first = select(from.x, from.y);
    const second = select(to.x, to.y);
    const next = update(update(after, first), second);
    const restored = JSON.parse(JSON.stringify(after)) as typeof after;
    expect(update(update(restored, first), second)).toEqual(next);
    expect(next.game.revision).toBe(2);
    expect(at(next.frames[0]!.cells, to.x, to.y).key).toBe(
      at(view(after).cells, from.x, from.y).key
    );
  });

  test("drops oversized animation without losing final piece identities", () => {
    const start = initial(8);
    const result = stepMatchThreeGame(
      start.game,
      createSwapCommand({ x: 4, y: 0 }, { x: 5, y: 0 })
    );
    if (!result.accepted) throw new Error(result.reason);
    const cleared = result.events.find(
      event => event.kind === "cells-cleared"
    )!;
    const events: MatchThreeEvent[] = [result.events[0]!];
    // Keep throwing the same matched pieces back into the board before
    // resolving the original two cascades.
    for (let depth = 1; depth <= 25; depth++) {
      events.push(
        { ...cleared, depth },
        { ...cleared, depth, kind: "pieces-refilled" }
      );
    }
    events.push(...result.events.slice(1));
    const motion = buildMatchThreeFrames(
      start.game.state.board,
      start.keys,
      start.nextKey,
      events
    );
    expect(motion.frames).toEqual([]);
    expect(motion.nextKey).toBe(start.nextKey + 25 * cleared.cells.length + 11);
    expect(new Set(motion.keys).size).toBe(64);
    const scene = view({ ...start, ...motion, game: result.game });
    expect(scene.status).toContain("Score 160 / 1000 · 19 moves left");
    expect(scene.frames).toBeUndefined();
  });

  test("starts with the launch move limit and target score", () => {
    const custom = initial(8, { moveLimit: 5, targetScore: 200 });
    expect(view(custom).status).toContain("Score 0 / 200 · 5 moves left");
    expect(custom.game.state.board).toEqual(initial(8).game.state.board);
    const swapped = update(update(custom, select(4, 0)), select(5, 0));
    expect(view(swapped).status).toContain(
      "Score 160 / 200 · 4 moves left · Select two adjacent pieces to swap."
    );
    expect(initial(8, { moveLimit: 0 }).game.state.movesRemaining).toBe(20);
  });
});
