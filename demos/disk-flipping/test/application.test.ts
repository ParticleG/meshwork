import { expect, test } from "bun:test";
import { initial, update, view } from "../src/main";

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
  expect(update(start, { type: "cell", x: 0, y: 0 })).toBe(start);
  expect(update(start, { type: "cell", x: -1, y: 2 })).toBe(start);

  const moved = update(start, { type: "cell", x: 3, y: 2 });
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
    type: "action",
    id: "scenario-forced-pass"
  });
  const passed = update(practice, { type: "cell", x: 0, y: 0 });
  expect(view(passed).status).toContain("Light passes");
  expect(view(passed).status).toContain("Dark to move");
  const contrast = update(passed, { type: "action", id: "toggle-theme" });
  expect(contrast.game).toBe(passed.game);
  expect(
    view(contrast).cells.find(cell => cell.x === 7 && cell.y === 7)?.color
  ).toBe("#000000");
  const terminal = update(contrast, { type: "cell", x: 0, y: 2 });
  expect(view(terminal).status).toContain("Dark wins");
  expect(view(terminal).status).toContain("Dark 64 · Light 0");
  expect(update(terminal, { type: "cell", x: 0, y: 0 })).toBe(terminal);
  const restarted = update(terminal, { type: "action", id: "restart" });
  expect(restarted.game).toEqual(practice.game);
  expect(restarted.theme).toBe("contrast");
  expect(restarted.seed).toBe(9);
});
