import { describe, expect, test } from "bun:test";
import { createRngState, shuffle } from "@meshwork/core/rng";
import {
  PIECES,
  pieceCells,
  type Piece,
  type Rotation
} from "@meshwork/falling-rotation-centers";
import { initial, update, view } from "../src/main";
import type { Active, Cell, Input, State } from "../src/types";

const TICK = { type: "tick" } as const;

function boardFixture(): Cell[][] {
  return Array.from({ length: 20 }, () => Array<Cell>(10).fill(null));
}

function fixture(active: Active, changes: Partial<State> = {}): State {
  return {
    ...initial(19),
    active,
    bag: { remaining: ["hook-right", "skew-left"], generation: 1 },
    next: ["tee", "square", "bar", "hook-left", "skew-right"],
    spawnCount: 1,
    ...changes
  };
}

function press(state: State, id: string): State {
  return update(state, { type: "action", id });
}

function activeCells(state: State) {
  return view(state)
    .cells.filter(cell => cell.key.startsWith("active:"))
    .map(({ x, y }) => ({ x, y }));
}

function spawned(seed = 19): State {
  return update(initial(seed), TICK);
}

const LETTERS = {
  bar: "I",
  square: "O",
  tee: "T",
  "skew-left": "S",
  "skew-right": "Z",
  "hook-left": "J",
  "hook-right": "L"
} as const;

describe("Falling Blocks opening, lookahead, and Hold", () => {
  test("spawns on tick one, using five preview items from the seeded seven-bag", () => {
    const seed = 0x12345678;
    const start = initial(seed);
    expect(start.active).toBeNull();
    expect(view(start).tickMs).toBe(500);
    expect(view(start).actions).toEqual([]);
    expect(press(start, "hold")).toBe(start);
    const state = update(start, TICK);
    const first = shuffle(createRngState(seed), PIECES);
    expect(state.tick).toBe(1);
    expect(state.next).toHaveLength(5);
    expect(first.value).toEqual([
      state.active!.piece,
      ...state.next,
      ...state.bag.remaining
    ]);
    expect(state.rng).toEqual(first.state);
    expect(state).toEqual(spawned(seed));
    expect(start.next).toEqual([]);
    expect(start.bag.generation).toBe(0);
  });

  test("an initial blocked spawn still fills preview and ends the schedule", () => {
    const board = boardFixture();
    for (const row of [0, 1])
      for (let x = 3; x <= 6; x++) board[row]![x] = "square";
    const state = update({ ...initial(19), board }, TICK);
    expect(state.status).toBe("game-over");
    expect(state.active).toBeNull();
    expect(state.next).toHaveLength(5);
    expect(view(state).status.startsWith("Game over")).toBe(true);
    expect(view(state).tickMs).toBeUndefined();
    expect(view(state).actions).toEqual([]);
    expect(update(state, TICK)).toBe(state);
  });

  test("empty Hold draws exactly once, repeat is a no-op, and a lock resets Hold", () => {
    const first = spawned();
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

  test("a nonempty swap resets rotation, spawn and grounding without advancing preview or RNG", () => {
    const before = fixture(
      { piece: "bar", rotation: 2, origin: { x: 1, y: 17 } },
      { held: "tee", tick: 8, groundedSinceTick: 7 }
    );
    const after = press(before, "hold");
    expect(after.active).toEqual({
      piece: "tee",
      rotation: 0,
      origin: { x: 3, y: 0 }
    });
    expect(after.held).toBe("bar");
    expect(after.holdUsed).toBe(true);
    expect(after.groundedSinceTick).toBeNull();
    expect(after.tick).toBe(before.tick);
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
        { board, held, tick: 5, groundedSinceTick: 4 }
      );
      const after = press(before, "hold");
      expect(after.status).toBe("game-over");
      expect(after.active).toBeNull();
      expect(after.held).toBe("square");
      expect(after.groundedSinceTick).toBeNull();
      expect(view(after).tickMs).toBeUndefined();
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
      TICK,
      { type: "action", id: "hold" },
      { type: "action", id: "move-left" },
      { type: "action", id: "rotate-counterclockwise" }
    ];
    const rest: Input[] = [
      { type: "action", id: "hard-drop" },
      { type: "action", id: "hold" },
      { type: "action", id: "hard-drop" },
      TICK,
      TICK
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

describe("Falling Blocks gravity, lock delay, and score", () => {
  test("waits two continuous grounded ticks, then locks before that tick's gravity", () => {
    const active = {
      piece: "square",
      rotation: 0,
      origin: { x: 3, y: 18 }
    } as const;
    const start = fixture(active, { held: "bar", holdUsed: true });
    const first = update(start, TICK);
    expect(first.groundedSinceTick).toBe(1);
    const second = update(first, TICK);
    expect(second.lastLock).toBeNull();
    expect(second.active).toEqual(active);
    const third = update(second, TICK);
    expect(third.lastLock?.landed).toEqual(active);
    expect(third.board[19]!.slice(4, 6)).toEqual(["square", "square"]);
    expect(third.active).toEqual({
      piece: start.next[0]!,
      rotation: 0,
      origin: { x: 3, y: 1 }
    });
    expect(third.holdUsed).toBe(false);
    expect(third.groundedSinceTick).toBeNull();
  });

  test("a grounded adjustment resets lock; moving off a support cancels it", () => {
    const start = fixture({
      piece: "square",
      rotation: 0,
      origin: { x: 3, y: 18 }
    });
    const second = update(update(start, TICK), TICK);
    const shifted = press(second, "move-left");
    expect(shifted.groundedSinceTick).toBe(2);
    const third = update(shifted, TICK);
    expect(third.lastLock).toBeNull();
    expect(update(third, TICK).lastLock?.landed.origin).toEqual({
      x: 2,
      y: 18
    });

    const board = boardFixture();
    board[7]![5] = "bar";
    const grounded = fixture(
      { piece: "square", rotation: 0, origin: { x: 3, y: 5 } },
      { board, groundedSinceTick: 4, tick: 5 }
    );
    const airborne = press(grounded, "move-left");
    expect(airborne.groundedSinceTick).toBeNull();
    const falling = update(airborne, TICK);
    expect(falling.lastLock).toBeNull();
    expect(falling.active?.origin).toEqual({ x: 2, y: 6 });
  });

  test("soft drop scores one, gravity scores zero, and hard drop scores two per cell", () => {
    const start = fixture({
      piece: "tee",
      rotation: 0,
      origin: { x: 3, y: 0 }
    });
    const soft = press(start, "soft-drop");
    expect(soft.active?.origin.y).toBe(1);
    expect(soft.score).toBe(1);
    const gravity = update(soft, TICK);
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
    expect(view(update(hard, TICK)).frames).toBeUndefined();
  });

  test("blocked soft drop only grounds the piece; a zero-distance hard drop locks without bonus", () => {
    const start = fixture({
      piece: "square",
      rotation: 0,
      origin: { x: 3, y: 18 }
    });
    const soft = press(start, "soft-drop");
    expect(soft.score).toBe(0);
    expect(soft.active).toBe(start.active);
    expect(soft.groundedSinceTick).toBe(0);
    expect(press(soft, "soft-drop")).toBe(soft);
    const hard = press(soft, "hard-drop");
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
    expect(press(atLimit, "soft-drop")).toBe(atLimit);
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
    expect(activeCells(still)).toEqual(activeCells(square));

    const board = boardFixture();
    for (const row of board) row.fill("bar", 0, 9);
    for (const cell of activeCells(fixture(active)))
      board[cell.y]![cell.x] = null;
    const blocked = fixture(active, { board });
    expect(press(blocked, "rotate-clockwise")).toBe(blocked);
  });
});

describe("Falling Blocks portable scene", () => {
  test("retains semantic actions, keyboard aliases, and standard gamepad bindings", () => {
    const start = spawned();
    const actions = view(start).actions.map(({ id, key, keys, buttons }) => ({
      id,
      key,
      keys,
      buttons
    }));
    expect(actions).toEqual([
      { id: "move-left", key: "ArrowLeft", keys: undefined, buttons: [14] },
      { id: "move-right", key: "ArrowRight", keys: undefined, buttons: [15] },
      { id: "soft-drop", key: "ArrowDown", keys: undefined, buttons: [13] },
      {
        id: "rotate-clockwise",
        key: "ArrowUp",
        keys: ["KeyX"],
        buttons: [12, 0]
      },
      {
        id: "rotate-counterclockwise",
        key: "KeyZ",
        keys: undefined,
        buttons: [2]
      },
      { id: "hard-drop", key: "Space", keys: undefined, buttons: [1] },
      {
        id: "hold",
        key: "KeyC",
        keys: ["ShiftLeft", "ShiftRight"],
        buttons: undefined
      }
    ]);
    expect(press(start, "move-right").active?.origin.x).toBe(4);
    expect(press(start, "move-left").active?.origin.x).toBe(2);
    const atWall = fixture({
      piece: "bar",
      rotation: 0,
      origin: { x: 0, y: 5 }
    });
    expect(press(atWall, "move-left")).toBe(atWall);
    expect(press(start, "unknown")).toBe(start);
    expect(update(start, { type: "cell", x: 0, y: 0 })).toBe(start);
  });

  test("shows every upcoming and held piece with the correct spawn shape, color, and label", () => {
    const start = spawned();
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
    expect(
      scene.cells.filter(cell => cell.key.startsWith("ghost:"))
    ).toHaveLength(2);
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
