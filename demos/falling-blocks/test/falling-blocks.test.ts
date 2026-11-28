import { beforeEach, describe, expect, test } from "bun:test";
import type { JsonValue } from "@meshwork/core/json";
import { createRngState, shuffle } from "@meshwork/core/rng";
import {
  PIECES,
  pieceCells,
  type Piece,
  type Rotation
} from "@meshwork/falling-rotation-centers";
import { setSettings } from "../../test-support/meshwork-settings";
import { canPlaceActive } from "../src/mechanics";
import type { Active, Cell, Control, Input, Scene, State } from "../src/types";

// The game imports `meshwork:settings`, which only resolves once the mock
// above is registered, so it must load afterwards.
const { initial, update, view } = await import("../src/main");

const COORDINATE = "@meshwork/game-falling-blocks@3.0.0";
const LETTERS = {
  bar: "I",
  square: "O",
  tee: "T",
  "skew-left": "S",
  "skew-right": "Z",
  "hook-left": "J",
  "hook-right": "L"
} as const;

beforeEach(() => setSettings({}));

function boardFixture(): Cell[][] {
  return Array.from({ length: 20 }, () => Array<Cell>(10).fill(null));
}

function fixture(active: Active, changes: Partial<State> = {}): State {
  const start = initial(19);
  const board = changes.board ?? start.board;
  return {
    ...start,
    active,
    bag: { remaining: ["hook-right", "skew-left"], generation: 1 },
    next: ["tee", "square", "bar", "hook-left", "skew-right"],
    spawnCount: 1,
    // A piece that already rests on something has been grounded since time 0.
    lockAt: canPlaceActive(active, board, 0, 1) ? null : 500,
    ...changes
  };
}

function press(state: State, id: string, at = state.now): State {
  return update(state, { type: "press", id, at });
}

function release(state: State, id: string, at = state.now): State {
  return update(state, { type: "release", id, at });
}

function tick(state: State, at: number): State {
  return update(state, { type: "tick", at });
}

function changeSettings(
  state: State,
  at: number,
  values: Record<string, JsonValue>
): State {
  setSettings(values);
  return update(state, {
    type: "settings",
    at,
    changes: { [COORDINATE]: values }
  });
}

function activeCells(state: State) {
  return view(state)
    .cells.filter(cell => cell.key.startsWith("active:"))
    .map(({ x, y }) => ({ x, y }));
}

function ghosts(scene: Scene) {
  return scene.cells.filter(cell => cell.key.startsWith("ghost:"));
}

describe("Falling Blocks opening, preview, and Hold", () => {
  test("spawns at once from the seeded seven-bag and keeps five previews", () => {
    const seed = 0x12345678;
    const start = initial(seed);
    const first = shuffle(createRngState(seed), PIECES);
    expect(start.active).toEqual({
      piece: first.value[0]!,
      rotation: 0,
      origin: { x: 3, y: 0 }
    });
    expect(start.next).toEqual(first.value.slice(1, 6));
    expect(start.bag).toEqual({
      remaining: first.value.slice(6),
      generation: 1
    });
    expect(start.rng).toEqual(first.state);
    const scene = view(start);
    expect(scene.wakeMs).toBe(500);
    expect(scene.actions.map(action => action.id)).toContain("hold");
    expect(scene.status).toBe(
      `Score: 0 · Lines: 0 · Next: ${start.next.map(piece => LETTERS[piece]).join(" ")} · Hold: empty (ready)`
    );
  });

  test("keeps and shows exactly the configured number of previews", () => {
    for (const count of [1, 3, 6]) {
      setSettings({ previewCount: count });
      const start = initial(7);
      expect(start.next).toHaveLength(count);
      const scene = view(start);
      expect(
        scene.cells.filter(cell => cell.key.startsWith("next-label:"))
      ).toHaveLength(count);
      expect(scene.status).toContain(
        `Next: ${start.next.map(piece => LETTERS[piece]).join(" ")} ·`
      );
      expect(scene.height).toBe(Math.max(20, 5 + 3 * count));
      expect(press(start, "hard-drop").next).toHaveLength(count);
    }
    setSettings({ previewCount: 9 });
    expect(initial(7).next).toHaveLength(5);
  });

  test("a blocked spawn ends the game and stops waking", () => {
    const board = boardFixture();
    for (const row of [0, 1])
      for (let x = 3; x <= 6; x++) board[row]![x] = "square";
    const state = press(
      fixture(
        { piece: "bar", rotation: 1, origin: { x: -2, y: 5 } },
        { board }
      ),
      "hard-drop"
    );
    expect(state.status).toBe("game-over");
    expect(state.active).toBeNull();
    expect(state.next).toHaveLength(5);
    const scene = view(state);
    expect(scene.status.startsWith("Game over")).toBe(true);
    expect(scene.wakeMs).toBeUndefined();
    expect(scene.actions).toEqual([]);
    expect(tick(state, 5000)).toBe(state);
  });

  test("empty Hold draws exactly once, repeat is a no-op, and a lock resets Hold", () => {
    const first = initial(19);
    const held = press(first, "hold");
    expect(held.held).toBe(first.active!.piece);
    expect(held.active).toEqual({
      piece: first.next[0]!,
      rotation: 0,
      origin: { x: 3, y: 0 }
    });
    expect(held.next.slice(0, 4)).toEqual(first.next.slice(1));
    expect(held.next[4]).toBe(first.bag.remaining[0]!);
    expect(held.bag.remaining).toEqual(first.bag.remaining.slice(1));
    expect(held.rng).toBe(first.rng);
    expect(held.holdUsed).toBe(true);
    expect(press(held, "hold")).toBe(held);
    expect(view(held).actions.some(action => action.id === "hold")).toBe(false);

    const locked = press(held, "hard-drop");
    expect(locked.holdUsed).toBe(false);
    expect(view(locked).actions.some(action => action.id === "hold")).toBe(
      true
    );
    expect(press(locked, "hold").active?.piece).toBe(held.held!);
  });

  test("a nonempty swap resets rotation, spawn, gravity and lock without advancing preview or RNG", () => {
    const before = fixture(
      { piece: "bar", rotation: 2, origin: { x: 1, y: 17 } },
      { held: "tee", now: 4000, gravityAt: 4100, lockAt: 4300 }
    );
    const after = press(before, "hold");
    expect(after.active).toEqual({
      piece: "tee",
      rotation: 0,
      origin: { x: 3, y: 0 }
    });
    expect(after.held).toBe("bar");
    expect(after.holdUsed).toBe(true);
    expect(after.gravityAt).toBe(4500);
    expect(after.lockAt).toBeNull();
    expect(after.next).toBe(before.next);
    expect(after.bag).toBe(before.bag);
    expect(after.rng).toBe(before.rng);
  });

  test("empty and nonempty Hold top out on a blocked spawn without a remaining lock timer", () => {
    for (const held of [null, "bar"] as const) {
      const board = boardFixture();
      board[held === null ? 0 : 1]![held === null ? 4 : 3] = "hook-right";
      const before = fixture(
        { piece: "square", rotation: 0, origin: { x: 0, y: 18 } },
        { board, held }
      );
      expect(before.lockAt).toBe(500);
      const after = press(before, "hold");
      expect(after.status).toBe("game-over");
      expect(after.active).toBeNull();
      expect(after.held).toBe("square");
      expect(after.lockAt).toBeNull();
      expect(view(after).wakeMs).toBeUndefined();
      if (held !== null) {
        expect(after.next).toBe(before.next);
        expect(after.bag).toBe(before.bag);
        expect(after.rng).toBe(before.rng);
      } else {
        expect(after.next.slice(0, 4)).toEqual(before.next.slice(1));
      }
    }
  });

  test("refills across a bag boundary and converges after JSON restore and replay", () => {
    const opening: Input[] = [
      { type: "press", id: "hold", at: 100 },
      { type: "release", id: "hold", at: 150 },
      { type: "press", id: "move-left", at: 200 },
      { type: "tick", at: 370 },
      { type: "release", id: "move-left", at: 380 },
      { type: "press", id: "rotate-counterclockwise", at: 400 },
      { type: "release", id: "rotate-counterclockwise", at: 450 }
    ];
    const rest: Input[] = [
      { type: "press", id: "hard-drop", at: 600 },
      { type: "release", id: "hard-drop", at: 650 },
      { type: "press", id: "hold", at: 700 },
      { type: "release", id: "hold", at: 720 },
      { type: "press", id: "hard-drop", at: 800 },
      { type: "release", id: "hard-drop", at: 820 },
      { type: "tick", at: 1300 },
      { type: "tick", at: 2500 }
    ];
    const checkpoint = opening.reduce(update, initial(47));
    const restored = JSON.parse(JSON.stringify(checkpoint)) as State;
    const original = rest.reduce(update, checkpoint);
    expect(original.next).toHaveLength(5);
    expect(original.bag.generation).toBeGreaterThan(1);
    expect(rest.reduce(update, restored)).toEqual(original);
    const replayed = [...opening, ...rest].reduce((state, input) => {
      view(state);
      const next = update(state, input);
      view(next);
      return next;
    }, initial(47));
    expect(replayed).toEqual(original);
    expect(view(rest.reduce(update, restored))).toEqual(view(original));
  });
});

describe("Falling Blocks gravity and lock delay", () => {
  test("gravity drops one row per interval from the spawn and catches up a late wake", () => {
    const start = initial(19);
    expect(view(start).wakeMs).toBe(500);
    const first = tick(start, 500);
    expect(first.active?.origin.y).toBe(1);
    expect(first.gravityAt).toBe(1000);
    expect(view(first).wakeMs).toBe(500);
    const late = tick(first, 1730);
    expect(late.active?.origin.y).toBe(3);
    expect(late.gravityAt).toBe(2000);
    expect(view(late).wakeMs).toBe(270);
    expect(tick(tick(tick(first, 1000), 1500), 1730)).toEqual(late);
  });

  test("a landed piece locks after the lock delay and the next piece spawns at that moment", () => {
    const active = {
      piece: "square",
      rotation: 0,
      origin: { x: 3, y: 17 }
    } as const;
    const start = fixture(active, { held: "bar", holdUsed: true });
    expect(start.lockAt).toBeNull();
    const landed = tick(start, 500);
    expect(landed.active?.origin).toEqual({ x: 3, y: 18 });
    expect(landed.lockAt).toBe(1000);
    expect(view(landed).wakeMs).toBe(500);
    const locked = tick(landed, 1000);
    expect(locked.lastLock?.landed).toEqual({
      ...active,
      origin: { x: 3, y: 18 }
    });
    expect(locked.board[18]!.slice(4, 6)).toEqual(["square", "square"]);
    expect(locked.board[19]!.slice(4, 6)).toEqual(["square", "square"]);
    expect(locked.active).toEqual({
      piece: start.next[0]!,
      rotation: 0,
      origin: { x: 3, y: 0 }
    });
    expect(locked.holdUsed).toBe(false);
    expect(locked.lockAt).toBeNull();
    expect(locked.gravityAt).toBe(1500);
    expect(view(locked).frames?.[0]?.duration).toBe(140);
    expect(view(tick(locked, 1500)).frames).toBeUndefined();
  });

  test("moving a grounded piece restarts the lock delay; sliding off a ledge cancels it", () => {
    const start = fixture({
      piece: "square",
      rotation: 0,
      origin: { x: 3, y: 18 }
    });
    expect(start.lockAt).toBe(500);
    const shifted = release(press(start, "move-left", 300), "move-left", 300);
    expect(shifted.active?.origin).toEqual({ x: 2, y: 18 });
    expect(shifted.lockAt).toBe(800);
    const resting = tick(shifted, 500);
    expect(resting.lastLock).toBeNull();
    expect(resting.active?.origin).toEqual({ x: 2, y: 18 });
    expect(tick(resting, 800).lastLock?.landed.origin).toEqual({
      x: 2,
      y: 18
    });

    const board = boardFixture();
    board[7]![5] = "bar";
    const grounded = fixture(
      { piece: "square", rotation: 0, origin: { x: 3, y: 5 } },
      { board, now: 1000, gravityAt: 1200, lockAt: 1300 }
    );
    const airborne = press(grounded, "move-left", 1100);
    expect(airborne.lockAt).toBeNull();
    const falling = tick(release(airborne, "move-left", 1100), 1200);
    expect(falling.lastLock).toBeNull();
    expect(falling.active?.origin).toEqual({ x: 2, y: 6 });
  });

  test("a lock the state cannot represent ends the game instead of applying partly", () => {
    const grounded = fixture(
      { piece: "square", rotation: 0, origin: { x: 3, y: 18 } },
      { bag: { remaining: [], generation: Number.MAX_SAFE_INTEGER } }
    );
    const ended = tick(grounded, 500);
    expect(ended.status).toBe("game-over");
    expect(ended.board).toBe(grounded.board);
    expect(view(ended).wakeMs).toBeUndefined();
  });
});

describe("Falling Blocks auto-repeat", () => {
  const tee = { piece: "tee", rotation: 0, origin: { x: 3, y: 5 } } as const;

  test("a held move repeats after the delay, catches up late wakes, and stops on release", () => {
    const start = fixture(tee, { now: 1000, gravityAt: 1400 });
    const pressed = press(start, "move-right", 1000);
    expect(pressed.active?.origin.x).toBe(4);
    expect(pressed.repeats).toEqual({ "move-right": 1170 });
    expect(view(pressed).wakeMs).toBe(170);
    const first = tick(pressed, 1170);
    expect(first.active?.origin.x).toBe(5);
    expect(view(first).wakeMs).toBe(50);
    const late = tick(first, 1290);
    expect(late.active?.origin.x).toBe(7);
    expect(late.repeats).toEqual({ "move-right": 1320 });
    expect(view(late).wakeMs).toBe(30);
    const wall = tick(late, 1320);
    expect(wall.active).toEqual(late.active);
    expect(wall.repeats).toEqual({ "move-right": 1370 });
    const released = release(wall, "move-right", 1330);
    expect(released.repeats).toEqual({});
    expect(view(released).wakeMs).toBe(70);
    expect(tick(released, 1400).active?.origin).toEqual({ x: 7, y: 6 });
  });

  test("the latest direction overrides the held opposite one", () => {
    const start = fixture(tee, { now: 1000, gravityAt: 1400 });
    const left = press(start, "move-left", 1000);
    const right = press(left, "move-right", 1100);
    expect(right.active?.origin.x).toBe(3);
    expect(right.repeats).toEqual({ "move-right": 1270 });
    expect(release(right, "move-left", 1200).repeats).toEqual({
      "move-right": 1270
    });
    expect(tick(right, 1270).active?.origin.x).toBe(4);
  });

  test("soft drop repeats at its interval from the press and scores each row", () => {
    const start = fixture(
      { ...tee, origin: { x: 3, y: 0 } },
      { now: 1000, gravityAt: 1400 }
    );
    const pressed = press(start, "soft-drop", 1000);
    expect(pressed.active?.origin.y).toBe(1);
    expect(pressed.score).toBe(1);
    expect(view(pressed).wakeMs).toBe(50);
    const later = tick(pressed, 1210);
    expect(later.active?.origin.y).toBe(5);
    expect(later.score).toBe(5);
    expect(release(later, "soft-drop", 1220).repeats).toEqual({});
  });

  test("a held soft drop lands, waits out the lock delay, and carries over to the next piece", () => {
    const start = fixture(
      { ...tee, origin: { x: 3, y: 16 } },
      { now: 1000, gravityAt: 1400 }
    );
    const pressed = press(start, "soft-drop", 1000);
    expect(pressed.active?.origin.y).toBe(17);
    const landed = tick(pressed, 1050);
    expect(landed.active?.origin.y).toBe(18);
    expect(landed.lockAt).toBe(1550);
    // The lock resolves before the repeat due at the same time, which then
    // moves the next piece.
    const locked = tick(landed, 1560);
    expect(locked.lastLock?.landed.origin).toEqual({ x: 3, y: 18 });
    expect(locked.active).toEqual({
      piece: "tee",
      rotation: 0,
      origin: { x: 3, y: 1 }
    });
    expect(locked.score).toBe(3);
    expect(locked.gravityAt).toBe(2050);
    expect(locked.repeats).toEqual({ "soft-drop": 1600 });
  });
});

describe("Falling Blocks score", () => {
  test("soft drop scores one, gravity scores zero, and hard drop scores two per cell", () => {
    const start = fixture({
      piece: "tee",
      rotation: 0,
      origin: { x: 3, y: 0 }
    });
    const soft = release(press(start, "soft-drop"), "soft-drop");
    expect(soft.active?.origin.y).toBe(1);
    expect(soft.score).toBe(1);
    const gravity = tick(soft, 500);
    expect(gravity.active?.origin.y).toBe(2);
    expect(gravity.score).toBe(1);
    const hard = press(gravity, "hard-drop");
    expect(hard.score).toBe(33);
    expect(hard.lines).toBe(0);
    expect(hard.board[18]![4]).toBe("tee");
    expect(hard.board[19]!.slice(3, 6)).toEqual(["tee", "tee", "tee"]);
    expect(hard.lastLock?.landed.origin.y).toBe(18);
    expect(hard.active?.origin.y).toBe(0);
    expect(view(hard).status).toContain("Score: 33 · Lines: 0");
    expect(view(hard).frames?.[0]?.duration).toBe(140);
    expect(view(tick(hard, 1000)).frames).toBeUndefined();
  });

  test("a blocked soft drop keeps the lock delay; a zero-distance hard drop locks without bonus", () => {
    const start = fixture({
      piece: "square",
      rotation: 0,
      origin: { x: 3, y: 18 }
    });
    const soft = press(start, "soft-drop");
    expect(soft.score).toBe(0);
    expect(soft.active).toBe(start.active);
    expect(soft.lockAt).toBe(500);
    const hard = press(release(soft, "soft-drop"), "hard-drop");
    expect(hard.score).toBe(0);
    expect(hard.lastLock?.landed).toBe(start.active!);
  });

  test("compacts one through four rows without mutating the input and awards 100/300/500/800", () => {
    for (const [index, clearScore] of [100, 300, 500, 800].entries()) {
      const count = index + 1;
      const board = boardFixture();
      board[10]![0] = "skew-left";
      const rows = Array.from({ length: count }, (_, row) => 20 - count + row);
      for (const row of rows) {
        board[row]!.fill("hook-left");
        board[row]![4] = null;
      }
      const start = fixture(
        { piece: "bar", rotation: 1, origin: { x: 2, y: 2 } },
        { board }
      );
      const cleared = press(start, "hard-drop");
      expect(cleared.lines).toBe(count);
      expect(cleared.score).toBe(clearScore + 28);
      expect(cleared.lastLock?.rows).toEqual(rows);
      expect(cleared.board[10 + count]![0]).toBe("skew-left");
      expect(cleared.board.slice(0, count)).toEqual(
        boardFixture().slice(0, count)
      );
      for (const row of rows) expect(start.board[row]![4]).toBeNull();
      const frame = view(cleared).frames?.[0];
      expect(frame?.duration).toBe(240);
      expect(
        frame?.cells.filter(cell => cell.label?.startsWith("Cleared row"))
      ).toHaveLength(count * 10);
    }
  });

  test("score or bag generation overflow cannot partly apply a drop", () => {
    const active = {
      piece: "bar",
      rotation: 0,
      origin: { x: 3, y: 0 }
    } as const;
    const atLimit = fixture(active, { score: Number.MAX_SAFE_INTEGER });
    expect(press(atLimit, "soft-drop").active).toBe(atLimit.active);
    expect(press(atLimit, "hard-drop")).toBe(atLimit);
    const emptyBag = fixture(active, {
      bag: { remaining: [], generation: Number.MAX_SAFE_INTEGER }
    });
    expect(press(emptyBag, "hard-drop")).toBe(emptyBag);
    expect(press(emptyBag, "hold")).toBe(emptyBag);
  });
});

describe("Falling Blocks Guideline SRS", () => {
  test("uses distinct I 180/left states and clockwise/counterclockwise pivots", () => {
    const bar = fixture({ piece: "bar", rotation: 0, origin: { x: 3, y: 5 } });
    const half = press(press(bar, "rotate-clockwise"), "rotate-clockwise");
    expect(activeCells(half)).toEqual([
      { x: 6, y: 7 },
      { x: 5, y: 7 },
      { x: 4, y: 7 },
      { x: 3, y: 7 }
    ]);
    expect(activeCells(press(half, "rotate-clockwise"))).toEqual([
      { x: 4, y: 8 },
      { x: 4, y: 7 },
      { x: 4, y: 6 },
      { x: 4, y: 5 }
    ]);
    for (const piece of PIECES) {
      if (piece === "square") continue;
      const start = fixture({ piece, rotation: 0, origin: { x: 3, y: 5 } });
      let state = start;
      for (const rotation of [1, 2, 3, 0] as const) {
        state = press(state, "rotate-clockwise");
        expect(state.active?.rotation).toBe(rotation);
      }
      expect(state.active).toEqual(start.active);
      const left = press(start, "rotate-counterclockwise");
      expect(left.active?.rotation).toBe(3);
      expect(press(left, "rotate-clockwise").active).toEqual(start.active);
    }
  });

  test("uses transition-specific wall and floor offsets, including two-cell I kicks", () => {
    type Kick = readonly [
      Piece,
      Rotation,
      number,
      number,
      "cw" | "ccw",
      Rotation,
      number,
      number
    ];
    const cases: readonly Kick[] = [
      ["tee", 1, -1, 5, "cw", 2, 0, 5],
      ["tee", 3, 8, 5, "ccw", 2, 7, 5],
      ["bar", 1, -2, 5, "cw", 2, 0, 5],
      ["bar", 3, 8, 5, "ccw", 2, 6, 5],
      ["tee", 1, -1, 5, "ccw", 0, 0, 5],
      ["tee", 3, 8, 5, "cw", 0, 7, 5],
      ["tee", 0, 3, 18, "cw", 1, 2, 17],
      ["tee", 0, 3, 18, "ccw", 3, 4, 17],
      ["bar", 1, -2, 5, "ccw", 0, 0, 5],
      ["bar", 3, 8, 5, "cw", 0, 6, 5],
      ["bar", 0, 3, 18, "cw", 1, 4, 16],
      ["bar", 0, 3, 18, "ccw", 3, 2, 16],
      ["bar", 2, 3, 17, "cw", 3, 5, 16],
      ["bar", 2, 3, 17, "ccw", 1, 1, 16]
    ];
    for (const [piece, from, x, y, direction, to, nextX, nextY] of cases) {
      const state = fixture({ piece, rotation: from, origin: { x, y } });
      const turned = press(
        state,
        direction === "cw" ? "rotate-clockwise" : "rotate-counterclockwise"
      );
      expect(turned.active).toEqual({
        piece,
        rotation: to,
        origin: { x: nextX, y: nextY }
      });
    }
  });

  test("tests stack collisions in order, keeps O fixed, and rejects blocked rotations atomically", () => {
    const stack = boardFixture();
    stack[7]![4] = "bar";
    const active = {
      piece: "tee",
      rotation: 0,
      origin: { x: 3, y: 5 }
    } as const;
    const kicked = press(fixture(active, { board: stack }), "rotate-clockwise");
    expect(kicked.active?.origin).toEqual({ x: 2, y: 5 });

    const square = fixture({
      piece: "square",
      rotation: 0,
      origin: { x: -1, y: 18 }
    });
    const still = press(
      press(square, "rotate-clockwise"),
      "rotate-counterclockwise"
    );
    expect(still.active).toBe(square.active);
    expect(still.lockAt).toBe(square.lockAt);
    expect(activeCells(still)).toEqual(activeCells(square));

    const board = boardFixture();
    for (const row of board) row.fill("bar", 0, 9);
    for (const cell of activeCells(fixture(active)))
      board[cell.y]![cell.x] = null;
    const blocked = fixture(active, { board });
    expect(press(blocked, "rotate-clockwise")).toBe(blocked);
  });
});

describe("Falling Blocks settings", () => {
  test("toggles the ghost piece live and reads it at launch", () => {
    const state = fixture({
      piece: "bar",
      rotation: 1,
      origin: { x: 3, y: 14 }
    });
    expect(ghosts(view(state))).toHaveLength(2);
    const hidden = changeSettings(state, 100, { ghost: false });
    expect(hidden.settings.ghost).toBe(false);
    expect(hidden.active).toBe(state.active);
    expect(ghosts(view(hidden))).toHaveLength(0);
    expect(
      ghosts(view(changeSettings(hidden, 200, { ghost: true })))
    ).toHaveLength(2);
    setSettings({});
    expect(initial(19, { ghost: false }).settings.ghost).toBe(false);
  });

  test("applies repeat timing changed mid-game from the pending repeat on", () => {
    const start = fixture(
      { piece: "tee", rotation: 0, origin: { x: 3, y: 5 } },
      { now: 1000, gravityAt: 1400 }
    );
    const pressed = press(start, "move-right", 1000);
    const retimed = changeSettings(pressed, 1100, {
      repeatDelay: 300,
      repeatInterval: 100
    });
    expect(retimed.settings).toEqual({
      repeatDelay: 300,
      repeatInterval: 100,
      softDropInterval: 50,
      ghost: true
    });
    expect(retimed.repeats).toEqual({ "move-right": 1170 });
    const later = tick(retimed, 1270);
    expect(later.active?.origin.x).toBe(6);
    expect(later.repeats).toEqual({ "move-right": 1370 });
    const again = press(release(later, "move-right", 1280), "move-left", 1290);
    expect(again.active?.origin.x).toBe(5);
    expect(again.repeats).toEqual({ "move-left": 1590 });
    expect(view(again).wakeMs).toBe(110);
  });

  test("starts with the launch timing and keeps valid values when a change is unusable", () => {
    const start = initial(19, { repeatDelay: 250, softDropInterval: 20 });
    expect(start.settings).toEqual({
      repeatDelay: 250,
      repeatInterval: 50,
      softDropInterval: 20,
      ghost: true
    });
    expect(press(start, "move-left").repeats).toEqual({ "move-left": 250 });
    expect(press(start, "soft-drop").repeats).toEqual({ "soft-drop": 20 });
    const kept = changeSettings(start, 10, { repeatDelay: -1, ghost: false });
    expect(kept.settings).toEqual({ ...start.settings, ghost: false });
  });
});

describe("Falling Blocks portable scene", () => {
  const key = (code: string): Control[] => [{ device: "key", code }];
  const pad = (button: number): Control[] => [{ device: "pad", button }];
  const gesture = (
    name: Extract<Control, { device: "gesture" }>["gesture"]
  ): Control[] => [{ device: "gesture", gesture: name }];

  test("declares semantic actions with keyboard, gamepad, stick, and touch defaults", () => {
    const start = initial(19);
    expect(view(start).actions).toEqual([
      {
        id: "move-left",
        label: "Move left",
        bindings: [
          key("ArrowLeft"),
          pad(14),
          [{ device: "axis", axis: 0, direction: -1 }],
          gesture("swipe-left")
        ]
      },
      {
        id: "move-right",
        label: "Move right",
        bindings: [
          key("ArrowRight"),
          pad(15),
          [{ device: "axis", axis: 0, direction: 1 }],
          gesture("swipe-right")
        ]
      },
      {
        id: "soft-drop",
        label: "Soft drop",
        bindings: [
          key("ArrowDown"),
          pad(13),
          [{ device: "axis", axis: 1, direction: 1 }],
          gesture("long-press")
        ]
      },
      {
        id: "rotate-clockwise",
        label: "Rotate clockwise",
        bindings: [key("ArrowUp"), key("KeyX"), pad(12), pad(0), gesture("tap")]
      },
      {
        id: "rotate-counterclockwise",
        label: "Rotate counterclockwise",
        bindings: [key("KeyZ"), pad(2), gesture("two-finger-tap")]
      },
      {
        id: "hard-drop",
        label: "Hard drop",
        bindings: [key("Space"), pad(1), gesture("swipe-down")]
      },
      {
        id: "hold",
        label: "Hold",
        bindings: [
          key("KeyC"),
          key("ShiftLeft"),
          key("ShiftRight"),
          pad(4),
          pad(5),
          gesture("swipe-up")
        ]
      }
    ]);
    expect(press(start, "move-right").active?.origin.x).toBe(4);
    expect(press(start, "move-left").active?.origin.x).toBe(2);
    const atWall = fixture({
      piece: "bar",
      rotation: 0,
      origin: { x: 0, y: 5 }
    });
    expect(press(atWall, "move-left").active).toBe(atWall.active);
    expect(press(start, "unknown")).toBe(start);
    expect(update(start, { type: "cell", x: 0, y: 0, at: 0 })).toBe(start);
  });

  test("shows every upcoming and held piece with the correct spawn shape, color, and label", () => {
    const start = initial(19);
    const open = view(start);
    const first = start.active!.piece;
    expect(open.status).toContain("Hold: empty (ready)");
    expect(open.cells.some(cell => cell.label === "Hold: empty")).toBe(true);
    const held = press(start, "hold");
    const scene = view(held);
    expect(scene.status).toContain(
      `Next: ${held.next.map(piece => LETTERS[piece]).join(" ")}`
    );
    expect(scene.status).toContain(`Hold: ${LETTERS[first]} (used)`);
    const heldCells = scene.cells.filter(cell => cell.key.startsWith("held:"));
    expect(heldCells).toHaveLength(4);
    expect(
      heldCells.every(cell => cell.label === `Hold: ${LETTERS[first]} piece`)
    ).toBe(true);
    expect(heldCells[0]?.color).toBe(
      open.cells.find(cell => cell.key.startsWith("active:"))?.color
    );
    for (const [index, piece] of held.next.entries()) {
      const upcoming = scene.cells.filter(cell =>
        cell.key.startsWith(`next:${index}:`)
      );
      const shape = pieceCells(piece, 0);
      expect(upcoming).toHaveLength(4);
      const firstBlock = upcoming[0]!;
      expect(
        upcoming.map(cell => ({
          x: cell.x - firstBlock.x,
          y: cell.y - firstBlock.y
        }))
      ).toEqual(
        shape.map(cell => ({
          x: cell.x - shape[0]!.x,
          y: cell.y - shape[0]!.y
        }))
      );
      expect(
        upcoming.every(
          cell => cell.label === `Next ${index + 1}: ${LETTERS[piece]} piece`
        )
      ).toBe(true);
    }
  });

  test("keeps moving blocks stable and shows only non-overlapping landing cells", () => {
    const state = fixture({
      piece: "bar",
      rotation: 1,
      origin: { x: 3, y: 14 }
    });
    const scene = view(state);
    expect(ghosts(scene)).toHaveLength(2);
    expect(new Set(scene.cells.map(cell => `${cell.x}:${cell.y}`)).size).toBe(
      scene.cells.length
    );
    const keys = scene.cells
      .filter(cell => cell.key.startsWith("active:"))
      .map(cell => cell.key);
    expect(
      view(press(state, "move-left"))
        .cells.filter(cell => cell.key.startsWith("active:"))
        .map(cell => cell.key)
    ).toEqual(keys);
  });
});
