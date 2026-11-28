import { beforeEach, expect, test } from "bun:test";
import { setSettings } from "../../test-support/meshwork-settings";

// The application imports `meshwork:settings`, which only resolves once the
// mock above is registered, so it must load afterwards.
const { initial, update, view } = await import("../src/main");

const PACKAGE_ID = "@meshwork/game-disk-flipping";
const DARK = {
  sha256: `sha256:${"a".repeat(64)}`,
  mediaType: "image/png",
  width: 64,
  height: 64
};
const LIGHT = {
  sha256: `sha256:${"b".repeat(64)}`,
  mediaType: "image/webp",
  width: 32,
  height: 32
};

beforeEach(() => setSettings({}));

test("draws the opening from disk rules and translates cells to placements", () => {
  const start = initial(123);
  const scene = view(start);
  expect(scene).toMatchObject({ width: 8, height: 8 });
  expect(scene.cells).toHaveLength(64);
  expect(scene.status).toContain("Dark to move");
  expect(
    scene.cells.filter(cell => cell.label?.endsWith("Legal move"))
  ).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ x: 3, y: 2 }),
      expect.objectContaining({ x: 2, y: 3 }),
      expect.objectContaining({ x: 5, y: 4 }),
      expect.objectContaining({ x: 4, y: 5 })
    ])
  );
  expect(update(start, { type: "cell", x: 0, y: 0, at: 0 })).toBe(start);
  expect(update(start, { type: "cell", x: -1, y: 2, at: 0 })).toBe(start);

  const moved = update(start, { type: "cell", x: 3, y: 2, at: 10 });
  const after = view(moved);
  expect(after.status).toContain("Light to move");
  expect(after.status).toContain("Dark 4 · Light 1");
  expect(after.cells.find(cell => cell.x === 3 && cell.y === 3)?.label).toBe(
    "4, 4: Dark disk"
  );
  expect(after.frames?.[0]?.cells[3 * 8 + 3]?.text).toBe("◐");
  expect(start.game.position.board[3]?.[3]).toBe("light");
});

test("keeps the same turn after a pass and restarts the current practice scenario", () => {
  const practice = update(initial(9), {
    type: "press",
    id: "scenario-forced-pass",
    at: 0
  });
  const passed = update(practice, { type: "cell", x: 0, y: 0, at: 10 });
  expect(view(passed).status).toContain("Light passes");
  expect(view(passed).status).toContain("Dark to move");
  const contrast = update(passed, {
    type: "press",
    id: "toggle-theme",
    at: 20
  });
  expect(contrast.game).toBe(passed.game);
  expect(
    view(contrast).cells.find(cell => cell.x === 7 && cell.y === 7)?.color
  ).toBe("#000000");
  const terminal = update(contrast, { type: "cell", x: 0, y: 2, at: 30 });
  expect(view(terminal).status).toContain("Dark wins");
  expect(view(terminal).status).toContain("Dark 64 · Light 0");
  expect(update(terminal, { type: "cell", x: 0, y: 0, at: 40 })).toBe(terminal);
  const restarted = update(terminal, { type: "press", id: "restart", at: 50 });
  expect(restarted.game).toEqual(practice.game);
  expect(restarted.theme).toBe("contrast");
  expect(restarted.seed).toBe(9);
});

test("declares keyboard and gamepad defaults and acts on presses only", () => {
  const start = initial(1);
  expect(view(start).actions).toEqual([
    {
      id: "scenario-forced-pass",
      label: "Forced-pass practice",
      bindings: [
        [{ device: "key", code: "KeyP" }],
        [{ device: "pad", button: 2 }]
      ]
    },
    {
      id: "restart",
      label: "Restart scenario",
      bindings: [
        [{ device: "key", code: "KeyR" }],
        [{ device: "pad", button: 8 }]
      ]
    },
    {
      id: "toggle-theme",
      label: "High contrast",
      bindings: [
        [{ device: "key", code: "KeyT" }],
        [{ device: "pad", button: 3 }]
      ]
    }
  ]);
  for (const id of ["scenario-forced-pass", "restart", "toggle-theme"])
    expect(update(start, { type: "release", id, at: 5 })).toBe(start);
  expect(update(start, { type: "tick", at: 5 })).toBe(start);
});

test("draws disk faces through this package's image settings", () => {
  const start = initial(5, { darkDisk: DARK, lightDisk: null });
  expect(start.game.faces).toEqual({ dark: DARK.sha256, light: null });
  const scene = view(start);
  expect(scene.cells.find(cell => cell.x === 4 && cell.y === 3)).toEqual({
    x: 4,
    y: 3,
    key: "square:4,3",
    label: "5, 4: Dark disk",
    image: { package: PACKAGE_ID, setting: "darkDisk" },
    color: "#477a55"
  });
  const light = scene.cells.find(cell => cell.x === 3 && cell.y === 3);
  expect(light).toMatchObject({ text: "○", color: "#f4f1e8" });
  expect(light?.image).toBeUndefined();

  const moved = update(start, { type: "cell", x: 3, y: 2, at: 10 });
  expect(view(moved).cells[3 * 8 + 3]?.image).toEqual({
    package: PACKAGE_ID,
    setting: "darkDisk"
  });
  expect(view(moved).frames?.[0]?.cells[3 * 8 + 3]).toEqual({
    x: 3,
    y: 3,
    key: "square:3,3",
    label: "4, 4: Dark disk",
    color: "#a8c7ae",
    text: "◐"
  });

  setSettings({ darkDisk: null, lightDisk: LIGHT });
  const swapped = update(moved, {
    type: "settings",
    at: 20,
    changes: {
      [`${PACKAGE_ID}@3.0.0`]: { darkDisk: null, lightDisk: LIGHT }
    }
  });
  expect(swapped.game.faces).toEqual({ dark: null, light: LIGHT.sha256 });
  expect(swapped.game.position).toBe(moved.game.position);
  const cells = view(swapped).cells;
  expect(cells.find(cell => cell.x === 4 && cell.y === 4)?.image).toEqual({
    package: PACKAGE_ID,
    setting: "lightDisk"
  });
  expect(cells.find(cell => cell.x === 4 && cell.y === 3)).toMatchObject({
    text: "●",
    color: "#263238"
  });

  const restarted = update(swapped, { type: "press", id: "restart", at: 30 });
  expect(restarted.game.faces).toBe(swapped.game.faces);
  const practice = update(restarted, {
    type: "press",
    id: "scenario-forced-pass",
    at: 40
  });
  expect(practice.game.faces).toBe(swapped.game.faces);
  expect(update(practice, { type: "settings", at: 50, changes: {} })).toBe(
    practice
  );
});
