import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { neighborCell } from "../src/features/play/scene-controls";
import {
  boardArea,
  drawCells,
  sceneAnimates
} from "../src/features/play/scene-presentation";
import {
  PLAY_HEADER_HEIGHT,
  liveStageOrientation,
  playStageAspect
} from "../src/features/play/stage-geometry";
import type { ImageRef } from "../src/runtime/platform";

describe("scene board presentation", () => {
  test("validates board geometry before allocating a cell for every slot", () => {
    expect(boardArea({ width: 128, height: 32 })).toBe(4096);
    expect(boardArea({ width: 0, height: 3 })).toBe(0);
    expect(boardArea({ width: 1.5, height: 3 })).toBe(0);
    expect(boardArea({ width: 128, height: 33 })).toBe(0);
    expect(boardArea({ width: 2, height: Infinity })).toBe(0);
  });

  test("only a valid board with frames animates, so the dispatcher never waits for frames nobody plays", () => {
    const frames = [{ duration: 40, cells: [] }];
    expect(sceneAnimates({ width: 2, height: 2, frames })).toBe(true);
    expect(sceneAnimates({ width: 2, height: 2, frames: [] })).toBe(false);
    expect(sceneAnimates({ width: 2, height: 2 })).toBe(false);
    expect(sceneAnimates({ width: 0, height: 2, frames })).toBe(false);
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

  test("an image setting reference reaches the session's asset resolver unchanged", () => {
    const face = { package: "@meshwork/disk-flipping", setting: "lightFace" };
    const requested: ImageRef[] = [];
    const result = drawCells([{ x: 0, y: 0, image: face }], 1, 1, ref => {
      requested.push(ref);
      return "blob:setting-image";
    });
    expect(requested).toEqual([face]);
    expect(result.tiles[0]?.src).toBe("blob:setting-image");
  });
});

test("the editor rotates the safe viewport before reserving the immersive header", () => {
  const portrait = { width: 390, height: 844, insetX: 10, insetY: 34 };
  const landscape = { width: 844, height: 390, insetX: 34, insetY: 10 };
  for (const viewport of [portrait, landscape]) {
    expect(playStageAspect(viewport, "portrait")).toBeCloseTo(
      380 / (810 - PLAY_HEADER_HEIGHT)
    );
    expect(playStageAspect(viewport, "landscape")).toBeCloseTo(
      810 / (380 - PLAY_HEADER_HEIGHT)
    );
  }
});

test("a short portrait viewport previews the landscape controls actually used by play", () => {
  const viewport = { width: 390, height: 450, insetX: 0, insetY: 0 };
  expect(liveStageOrientation(viewport)).toBe("landscape");
  expect(playStageAspect(viewport, "landscape")).toBeCloseTo(
    390 / (450 - PLAY_HEADER_HEIGHT)
  );
});

test("roving cell navigation does not wrap to another row or past the board", () => {
  expect(neighborCell("ArrowLeft", 3, 3, 2)).toBe(3);
  expect(neighborCell("ArrowRight", 3, 3, 2)).toBe(4);
  expect(neighborCell("ArrowDown", 1, 3, 2)).toBe(4);
  expect(neighborCell("ArrowDown", 4, 3, 2)).toBe(4);
  expect(neighborCell("Enter", 1, 3, 2)).toBeUndefined();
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
      new URL("../src/features/play/SceneGrid.vue", import.meta.url),
      "utf8"
    )
  ]);
  expect(view).toContain(':interactive="!replay"');
  expect(controls).toMatch(/<progress\b/);
  expect(controls).toMatch(/<q-btn-toggle\b[^>]*\bv-model="speed"/);
  expect(board).toContain('v-if="interactive"');
  expect(board).not.toContain("v-html");
});

test("on-screen action buttons hold while pressed and send one press and release per keyboard activation", async () => {
  const board = await readFile(
    new URL("../src/features/play/SceneBoard.vue", import.meta.url),
    "utf8"
  );
  expect(board).toContain('@pointerdown="holdAction(action.id, $event)"');
  // A pointer holds its button until it lifts anywhere, even after the button left the scene.
  for (const event of [
    '"pointerup"',
    '"pointercancel"',
    '"lostpointercapture"'
  ])
    expect(board).toContain(event);
  expect(board).toContain("pointerlessClick($event)");
  // ABI 1 inputs and the fixed keyboard and gamepad mapping are gone.
  expect(board).not.toMatch(/type: ["']action["']/);
  expect(board).not.toContain("getGamepads");
});
