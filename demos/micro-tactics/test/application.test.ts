import { expect, test } from "bun:test";
import type { BoardApplicationState } from "@meshwork/template-board-controls";
import { initial, update, view, type TacticsGame } from "../src/main";

type Game = BoardApplicationState<TacticsGame>;

const press = (game: Game, id: string) => update(game, { type: "action", id });
const pick = (game: Game, x: number, y: number) =>
  update(game, { type: "cell", x, y });
const cell = (game: Game, x: number, y: number) =>
  view(game).cells.find(point => point.x === x && point.y === y);

test("plays the authored hex map through select, move, strike and end turn", () => {
  const start = initial(17);
  expect(view(start)).toMatchObject({ width: 9, height: 5 });
  expect(view(start).cells).toHaveLength(19);
  expect(view(start).status).toContain("Turn 1: Alpha");
  expect(pick(start, 8, 2)).toBe(start);
  expect(press(start, "skip-move")).toBe(start);

  const selected = pick(start, 0, 2);
  expect(selected.game.position.phase).toBe("move");
  expect(cell(selected, 2, 2)?.label).toContain(
    "Move cost 2 via hex:-2,0 → hex:-1,0"
  );
  const moved = pick(selected, 2, 2);
  expect(moved.game.position.phase).toBe("act");
  expect(cell(moved, 2, 2)).toMatchObject({
    key: "unit:alpha-scout",
    fromX: 0,
    fromY: 2
  });
  expect(cell(moved, 8, 2)?.label).toContain("strike targets beta-guard");
  const struck = pick(moved, 8, 2);
  expect(struck.game.position.phase).toBe("end-turn");
  expect(cell(struck, 8, 2)?.label).toContain("beta-guard, 3/5 HP");
  const ended = press(struck, "end-turn");
  expect(view(ended).status).toContain("Turn 2: Beta");
  expect(ended.game.position.phase).toBe("select");

  let replayed = initial(17);
  for (const input of [
    { type: "cell", x: 0, y: 2 },
    { type: "cell", x: 2, y: 2 },
    { type: "cell", x: 8, y: 2 },
    { type: "action", id: "end-turn" }
  ] as const)
    replayed = update(JSON.parse(JSON.stringify(replayed)), input);
  expect(replayed).toEqual(ended);
  expect(view(replayed)).toEqual(view(ended));
});

test("projects square cells without changing positions, paths or turn authority", () => {
  const square = press(initial(0), "scenario-square");
  const selected = pick(square, 0, 1);
  expect(view(selected)).toMatchObject({ width: 4, height: 3 });
  expect(cell(selected, 2, 1)?.label).toContain(
    "wall, movement cost 1; blocked"
  );
  const iso = press(selected, "toggle-projection");
  expect(iso.game.position).toBe(selected.game.position);
  expect(view(iso)).toMatchObject({ width: 6, height: 6 });
  expect(view(iso).status).toContain("Isometric");
  expect(cell(iso, 2, 2)?.label).toBe(cell(selected, 1, 1)?.label);
  const moved = pick(iso, 2, 2);
  expect(moved.game.position.occupancy).toContainEqual({
    locationId: "square:1,1",
    unitId: "alpha-square"
  });
  const contrast = press(moved, "toggle-theme");
  expect(contrast.game).toBe(moved.game);
  expect(view(contrast).cells).not.toEqual(view(moved).cells);
  const restarted = press(press(contrast, "skip-act"), "restart");
  expect(restarted.game.position).toEqual(square.game.position);
  expect(restarted.game.projection).toBe("isometric");
  expect(restarted.theme).toBe("contrast");
});

test("uses graph links, effect selection and ordered area damage in barrage practice", () => {
  const graph = press(initial(0), "scenario-graph");
  expect(cell(graph, 2, 1)?.label).toBe("Link: a-origin to b-center");
  expect(pick(graph, 2, 1)).toBe(graph);
  const caster = pick(graph, 2, 0);
  expect(view(caster).status).toContain("Move: no reachable destination");
  const aim = press(caster, "skip-move");
  expect(cell(aim, 2, 2)?.label).toContain(
    "barrage targets beta-center, beta-east, beta-west"
  );
  const single = press(aim, "effect:strike");
  expect(single.game.position).toBe(aim.game.position);
  expect(cell(single, 2, 2)?.label).not.toContain("beta-east");
  const won = pick(press(single, "effect:barrage"), 2, 2);
  expect(view(won).status).toContain("Alpha wins");
  expect(won.game.position.occupancy).toEqual([
    { locationId: "a-origin", unitId: "alpha-caster" }
  ]);
  expect(view(won).actions.map(action => action.id)).not.toContain("end-turn");
  expect(press(won, "end-turn")).toBe(won);
});
