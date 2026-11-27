import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import {
  gamepadAction,
  keyboardAction,
  neighborCell,
  sampleGamepadButtons
} from "../src/features/play/scene-controls";
import { boardArea, drawCells } from "../src/features/play/scene-presentation";
import type { Action } from "../src/runtime/platform";

describe("scene board presentation", () => {
  test("validates board geometry before allocating a cell for every slot", () => {
    expect(boardArea({ width: 128, height: 32 })).toBe(4096);
    expect(boardArea({ width: 0, height: 3 })).toBe(0);
    expect(boardArea({ width: 1.5, height: 3 })).toBe(0);
    expect(boardArea({ width: 128, height: 33 })).toBe(0);
    expect(boardArea({ width: 2, height: Infinity })).toBe(0);
  });

  test("preserves keyed identity through a swap and accepts an off-board entry position", () => {
    const noImage = () => undefined;
    const before = drawCells(
      [
        { x: 0, y: 0, key: "a", text: "A" },
        { x: 1, y: 0, key: "b", text: "B" }
      ],
      2,
      2,
      noImage
    );
    const after = drawCells(
      [
        { x: 0, y: 0, key: "b", text: "B" },
        { x: 1, y: 0, key: "a", text: "A", fromX: 0 },
        { x: 1, y: 1, fromY: -8, key: "refill", label: "New tile" }
      ],
      2,
      2,
      noImage,
      before
    );
    expect(after.tiles.map(tile => tile.id)).toEqual([
      before.tiles[1]?.id,
      before.tiles[0]?.id,
      "item:refill:0"
    ]);
    expect(after.tiles[1]?.entering).toBe(false);
    expect(after.tiles[1]?.style["--tile-x"]).toBe(1);
    expect(after.tiles[2]?.entering).toBe(true);
    expect(after.tiles[2]?.style["--tile-entry-y"]).toBe(-8);
    expect(after.labels.get(3)).toBe("New tile");
  });

  test("disambiguates static overlays and accepts only literal colors and resolved blob images", () => {
    const image = { package: "@external/art", path: "piece.png" };
    const result = drawCells(
      [
        { x: 0, y: 0, color: "rebeccapurple" },
        { x: 0, y: 0, color: "rgb(255 0 0)", image, label: "Safe alt" },
        { x: -1, y: 0, color: "#1234", label: "Off-screen" }
      ],
      1,
      1,
      ref => (ref === image ? "blob:application-asset" : undefined)
    );
    expect(new Set(result.tiles.map(tile => tile.id)).size).toBe(3);
    expect(result.tiles[0]?.style["--tile-color"]).toBe("rebeccapurple");
    expect(result.tiles[1]?.style["--tile-color"]).toBeUndefined();
    expect(result.tiles[1]?.src).toBe("blob:application-asset");
    expect(result.tiles[1]?.label).toBe("Safe alt");
    expect(result.tiles[2]?.style["--tile-color"]).toBe("#1234");
    expect([...result.labels.values()]).toEqual(["Safe alt"]);
    expect(
      drawCells(
        [{ x: 0, y: 0, image }],
        1,
        1,
        () => "https://example.invalid/image"
      ).tiles[0]?.src
    ).toBeUndefined();
  });
});

describe("scene controls", () => {
  const actions = [
    { id: "left", label: "Move left", key: "ArrowLeft", buttons: [14] },
    { id: "rotate", label: "Rotate", key: "KeyZ", keys: ["x"], buttons: [0] },
    { id: "drop", label: "Drop", key: " ", buttons: [1] },
    { id: "tab", label: "Tab", key: "Tab" }
  ] satisfies Action[];
  const plain = {
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    isComposing: false
  };

  test("supports keys and code aliases without capturing browser shortcuts or Tab", () => {
    expect(
      keyboardAction(actions, { ...plain, key: "ArrowLeft", code: "ArrowLeft" })
        ?.id
    ).toBe("left");
    expect(
      keyboardAction(actions, { ...plain, key: "y", code: "KeyZ" })?.id
    ).toBe("rotate");
    expect(
      keyboardAction(actions, { ...plain, key: "X", code: "KeyX" })?.id
    ).toBe("rotate");
    expect(
      keyboardAction(actions, { ...plain, key: " ", code: "Space" })?.id
    ).toBe("drop");
    expect(
      keyboardAction(actions, {
        ...plain,
        key: "x",
        code: "KeyX",
        ctrlKey: true
      })
    ).toBeUndefined();
    expect(
      keyboardAction(actions, { ...plain, key: "Tab", code: "Tab" })
    ).toBeUndefined();
  });

  test("roving cell navigation does not wrap to another row or past the board", () => {
    expect(neighborCell("ArrowLeft", 3, 3, 2)).toBe(3);
    expect(neighborCell("ArrowRight", 3, 3, 2)).toBe(4);
    expect(neighborCell("ArrowDown", 1, 3, 2)).toBe(4);
    expect(neighborCell("ArrowDown", 4, 3, 2)).toBe(4);
    expect(neighborCell("Enter", 1, 3, 2)).toBeUndefined();
  });

  test("deduplicates held gamepad buttons and maps a standard left stick to the d-pad", () => {
    const current = new Set<number>();
    const previous = new Set<number>();
    sampleGamepadButtons(
      [
        null,
        {
          mapping: "standard",
          axes: [-0.5, 0.49],
          buttons: [{ pressed: false, touched: false, value: 0 }]
        }
      ],
      current
    );
    expect(gamepadAction(actions, current, previous)?.id).toBe("left");
    previous.add(14);
    expect(gamepadAction(actions, current, previous)).toBeUndefined();
    sampleGamepadButtons(
      [
        {
          mapping: "",
          axes: [-1, 0],
          buttons: [{ pressed: true, touched: true, value: 1 }]
        }
      ],
      current
    );
    expect(current).toEqual(new Set([0]));
    expect(gamepadAction(actions, current, previous)?.id).toBe("rotate");
  });
});

test("the replay view uses a visible progress control and does not enable scene input", async () => {
  const [view, controls, board] = await Promise.all([
    readFile(
      new URL("../src/features/play/GameSessionView.vue", import.meta.url),
      "utf8"
    ),
    readFile(
      new URL("../src/features/records/ReplayControls.vue", import.meta.url),
      "utf8"
    ),
    readFile(
      new URL("../src/features/play/SceneBoard.vue", import.meta.url),
      "utf8"
    )
  ]);
  expect(view).toContain(':interactive="!replay"');
  expect(controls).toMatch(/<progress\b/);
  expect(board).toContain('v-if="interactive"');
  expect(board).not.toContain("v-html");
});
