import { describe, expect, test } from "bun:test";
import {
  command,
  createRngState,
  createSession,
  logicalTick,
  replay,
  restoreSession
} from "@meshwork/core";
import {
  FALLING_BLOCKS_APPROVAL,
  createHardDropCommand,
  createHoldCommand,
  createInitialFallingBlocksScheduler,
  createInitialFallingBlocksState,
  createMoveCommand,
  createRotateCommand,
  getActivePieceCells,
  isFallingBlocksState,
  resolveFallingBlocksRules,
  type FallingBlocksActivePiece,
  type FallingBlocksCell,
  type FallingBlocksCommand,
  type FallingBlocksPiece,
  type FallingBlocksState
} from "../../src/rulesets/falling-blocks-v2";

const RULES = resolveFallingBlocksRules(FALLING_BLOCKS_APPROVAL);
function fixture(
  active: FallingBlocksActivePiece,
  changes: Partial<FallingBlocksState> = {}
): FallingBlocksState {
  return {
    ...createInitialFallingBlocksState(),
    active,
    bag: { remaining: ["hook-right", "skew-left"], generation: 1 },
    next: ["tee", "square", "bar", "hook-left", "skew-right"],
    ...changes
  };
}
function sessionFixture(state = createInitialFallingBlocksState(), seed = 19) {
  return createSession({
    initialState: state,
    rng: createRngState(seed),
    scheduler: createInitialFallingBlocksScheduler(),
    rules: RULES
  });
}
function submit(
  session: ReturnType<typeof sessionFixture>,
  value: FallingBlocksCommand
) {
  return session.transition(command(session.snapshot().nextSequence, value));
}
function spawned(seed = 19) {
  const session = sessionFixture(createInitialFallingBlocksState(), seed);
  session.transition(logicalTick(0, 1));
  return session;
}
function boardFixture(): FallingBlocksCell[][] {
  return Array.from({ length: 20 }, () =>
    Array<FallingBlocksCell>(10).fill(null)
  );
}

describe("Falling Blocks v2 authoritative lookahead and Hold", () => {
  test("stores five upcoming pieces and a reproducible seeded seven-bag", () => {
    const left = spawned(0x12345678);
    const right = spawned(0x12345678);
    const state = left.snapshot().state;
    expect(state.next).toHaveLength(5);
    expect(
      new Set([state.active!.piece, ...state.next, ...state.bag.remaining]).size
    ).toBe(7);
    expect(left.snapshot()).toEqual(right.snapshot());
    expect(Object.isFrozen(state.next)).toBe(true);
    expect(Object.isFrozen(state.bag.remaining)).toBe(true);
  });

  test("ends an initial blocked spawn with a complete deterministic preview", () => {
    const board = boardFixture();
    for (const row of [0, 1])
      for (let x = 3; x <= 6; x += 1) board[row]![x] = "square";
    const session = sessionFixture({
      ...createInitialFallingBlocksState(),
      board
    });
    const result = session.transition(logicalTick(0, 1));
    expect(result.accepted).toBe(true);
    expect(session.snapshot().state.status).toBe("game-over");
    expect(session.snapshot().state.active).toBeNull();
    expect(session.snapshot().state.next).toHaveLength(5);
    expect(session.snapshot().scheduler.items).toEqual([]);
  });

  test("retains two logical ticks of continuous grounding before lock", () => {
    const session = sessionFixture(
      fixture({ piece: "square", rotation: 0, origin: { x: 3, y: 18 } })
    );
    session.transition(logicalTick(0, 1));
    expect(session.snapshot().state.groundedSinceTick).toBe(1);
    const second = session.transition(logicalTick(1, 2));
    expect(second.events.some(event => event.event.kind === "locked")).toBe(
      false
    );
    const third = session.transition(logicalTick(2, 3));
    expect(third.events.some(event => event.event.kind === "locked")).toBe(
      true
    );
    expect(session.snapshot().state.holdUsed).toBe(false);
  });

  test("empty Hold advances exactly once, rejects repeats atomically, and unlocks after lock", () => {
    const session = spawned();
    const before = session.snapshot();
    expect(submit(session, createHoldCommand()).accepted).toBe(true);
    const held = session.snapshot();
    expect(held.state.held).toBe(before.state.active!.piece);
    expect(held.state.active).toEqual({
      piece: before.state.next[0],
      rotation: 0,
      origin: { x: 3, y: 0 }
    });
    expect(held.state.next.slice(0, 4)).toEqual(before.state.next.slice(1));
    expect(held.state.next[4]).toBe(before.state.bag.remaining[0]);
    expect(held.state.bag.remaining).toEqual(
      before.state.bag.remaining.slice(1)
    );
    expect(held.rng).toEqual(before.rng);
    expect(held.state.holdUsed).toBe(true);
    const rejected = submit(session, createHoldCommand());
    expect(rejected).toMatchObject({
      accepted: false,
      reason: "hold-already-used",
      events: []
    });
    expect(session.snapshot().state).toEqual(held.state);
    expect(session.snapshot().rng).toEqual(held.rng);
    expect(session.snapshot().scheduler).toEqual(held.scheduler);
    expect(submit(session, createHardDropCommand()).accepted).toBe(true);
    expect(session.snapshot().state.holdUsed).toBe(false);
    expect(submit(session, createHoldCommand()).accepted).toBe(true);
  });

  test("nonempty Hold resets orientation/spawn and consumes no queue, bag, or RNG", () => {
    const session = sessionFixture(
      fixture(
        { piece: "bar", rotation: 2, origin: { x: 1, y: 10 } },
        { held: "tee" }
      )
    );
    const before = session.snapshot();
    expect(submit(session, createHoldCommand()).accepted).toBe(true);
    const after = session.snapshot();
    expect(after.state.active).toEqual({
      piece: "tee",
      rotation: 0,
      origin: { x: 3, y: 0 }
    });
    expect(after.state.held).toBe("bar");
    expect(after.state.holdUsed).toBe(true);
    expect(after.state.next).toEqual(before.state.next);
    expect(after.state.bag).toEqual(before.state.bag);
    expect(after.rng).toEqual(before.rng);
  });

  test("both empty and swapped blocked spawns end play without leaving a lock timer", () => {
    for (const held of [null, "bar"] as const) {
      const board = boardFixture();
      board[held === null ? 0 : 1]![held === null ? 4 : 3] = "hook-right";
      const session = sessionFixture(
        fixture(
          { piece: "square", rotation: 0, origin: { x: 0, y: 10 } },
          { board, held }
        )
      );
      const before = session.snapshot();
      const result = submit(session, createHoldCommand());
      expect(result.accepted).toBe(true);
      expect(result.events.map(event => event.event.kind)).toEqual([
        "held",
        "game-over"
      ]);
      expect(session.snapshot().state.status).toBe("game-over");
      expect(session.snapshot().state.active).toBeNull();
      expect(session.snapshot().state.held).toBe("square");
      expect(session.snapshot().scheduler.items).toEqual([]);
      if (held !== null) {
        expect(session.snapshot().state.next).toEqual(before.state.next);
        expect(session.snapshot().rng).toEqual(before.rng);
      }
    }
  });

  test("refills preview across a bag boundary and converges after save/restore/replay", () => {
    const original = spawned(47);
    submit(original, createHoldCommand());
    submit(original, createMoveCommand(-1));
    submit(original, createRotateCommand("counterclockwise"));
    const restored = restoreSession(original.snapshot(), RULES);
    for (const value of [
      createHardDropCommand(),
      createHoldCommand(),
      createHardDropCommand()
    ]) {
      const sequence = original.snapshot().nextSequence;
      original.transition(command(sequence, value));
      restored.transition(command(sequence, value));
    }
    expect(original.snapshot().state.next).toHaveLength(5);
    expect(original.snapshot().state.bag.generation).toBeGreaterThan(1);
    expect(restored.snapshot()).toEqual(original.snapshot());
    expect(replay(original.transcript(), RULES).snapshot()).toEqual(
      original.snapshot()
    );
    expect(isFallingBlocksState(original.snapshot().state)).toBe(true);
  });
});

describe("Falling Blocks v2 Guideline SRS", () => {
  test("uses distinct I 180/left orientations and correct clockwise pivots for all pieces", () => {
    const bar = sessionFixture(
      fixture({ piece: "bar", rotation: 0, origin: { x: 3, y: 5 } })
    );
    submit(bar, createRotateCommand("clockwise"));
    submit(bar, createRotateCommand("clockwise"));
    expect(getActivePieceCells(bar.snapshot().state)).toEqual([
      { x: 6, y: 7 },
      { x: 5, y: 7 },
      { x: 4, y: 7 },
      { x: 3, y: 7 }
    ]);
    submit(bar, createRotateCommand("clockwise"));
    expect(getActivePieceCells(bar.snapshot().state)).toEqual([
      { x: 4, y: 8 },
      { x: 4, y: 7 },
      { x: 4, y: 6 },
      { x: 4, y: 5 }
    ]);
    for (const piece of [
      "bar",
      "tee",
      "skew-left",
      "skew-right",
      "hook-left",
      "hook-right"
    ] as const) {
      const session = sessionFixture(
        fixture({ piece, rotation: 0, origin: { x: 3, y: 5 } })
      );
      const initial = session.snapshot().state.active;
      for (const rotation of [1, 2, 3, 0] as const) {
        expect(submit(session, createRotateCommand("clockwise")).accepted).toBe(
          true
        );
        expect(session.snapshot().state.active?.rotation).toBe(rotation);
      }
      expect(session.snapshot().state.active).toEqual(initial);
      submit(session, createRotateCommand("counterclockwise"));
      expect(session.snapshot().state.active?.rotation).toBe(3);
      submit(session, createRotateCommand("clockwise"));
      expect(session.snapshot().state.active).toEqual(initial);
    }
  });

  test("performs transition-specific wall and floor kicks including I two-cell offsets", () => {
    const cases: readonly {
      piece: FallingBlocksPiece;
      from: 0 | 1 | 2 | 3;
      x: number;
      y: number;
      direction: "clockwise" | "counterclockwise";
      to: 0 | 1 | 2 | 3;
      expectedX: number;
      expectedY: number;
    }[] = [
      {
        piece: "tee",
        from: 1,
        x: -1,
        y: 5,
        direction: "clockwise",
        to: 2,
        expectedX: 0,
        expectedY: 5
      },
      {
        piece: "tee",
        from: 3,
        x: 8,
        y: 5,
        direction: "counterclockwise",
        to: 2,
        expectedX: 7,
        expectedY: 5
      },
      {
        piece: "bar",
        from: 1,
        x: -2,
        y: 5,
        direction: "clockwise",
        to: 2,
        expectedX: 0,
        expectedY: 5
      },
      {
        piece: "bar",
        from: 3,
        x: 8,
        y: 5,
        direction: "counterclockwise",
        to: 2,
        expectedX: 6,
        expectedY: 5
      },
      {
        piece: "tee",
        from: 1,
        x: -1,
        y: 5,
        direction: "counterclockwise",
        to: 0,
        expectedX: 0,
        expectedY: 5
      },
      {
        piece: "tee",
        from: 3,
        x: 8,
        y: 5,
        direction: "clockwise",
        to: 0,
        expectedX: 7,
        expectedY: 5
      },
      {
        piece: "tee",
        from: 0,
        x: 3,
        y: 18,
        direction: "clockwise",
        to: 1,
        expectedX: 2,
        expectedY: 17
      },
      {
        piece: "tee",
        from: 0,
        x: 3,
        y: 18,
        direction: "counterclockwise",
        to: 3,
        expectedX: 4,
        expectedY: 17
      },
      {
        piece: "bar",
        from: 1,
        x: -2,
        y: 5,
        direction: "counterclockwise",
        to: 0,
        expectedX: 0,
        expectedY: 5
      },
      {
        piece: "bar",
        from: 3,
        x: 8,
        y: 5,
        direction: "clockwise",
        to: 0,
        expectedX: 6,
        expectedY: 5
      },
      {
        piece: "bar",
        from: 0,
        x: 3,
        y: 18,
        direction: "clockwise",
        to: 1,
        expectedX: 4,
        expectedY: 16
      },
      {
        piece: "bar",
        from: 0,
        x: 3,
        y: 18,
        direction: "counterclockwise",
        to: 3,
        expectedX: 2,
        expectedY: 16
      },
      {
        piece: "bar",
        from: 2,
        x: 3,
        y: 17,
        direction: "clockwise",
        to: 3,
        expectedX: 5,
        expectedY: 16
      },
      {
        piece: "bar",
        from: 2,
        x: 3,
        y: 17,
        direction: "counterclockwise",
        to: 1,
        expectedX: 1,
        expectedY: 16
      }
    ];
    for (const entry of cases) {
      const session = sessionFixture(
        fixture({
          piece: entry.piece,
          rotation: entry.from,
          origin: { x: entry.x, y: entry.y }
        })
      );
      const result = submit(session, createRotateCommand(entry.direction));
      expect(result.accepted).toBe(true);
      expect(session.snapshot().state.active).toEqual({
        piece: entry.piece,
        rotation: entry.to,
        origin: { x: entry.expectedX, y: entry.expectedY }
      });
      expect(isFallingBlocksState(session.snapshot().state)).toBe(true);
    }
  });

  test("tests stack collisions in order, leaves O occupancy unchanged, and atomically fails blocked rotations", () => {
    const stack = boardFixture();
    stack[7]![4] = "bar";
    const kicked = sessionFixture(
      fixture(
        { piece: "tee", rotation: 0, origin: { x: 3, y: 5 } },
        { board: stack }
      )
    );
    submit(kicked, createRotateCommand("clockwise"));
    expect(kicked.snapshot().state.active?.origin).toEqual({ x: 2, y: 5 });
    const square = sessionFixture(
      fixture({ piece: "square", rotation: 0, origin: { x: -1, y: 18 } })
    );
    const occupied = getActivePieceCells(square.snapshot().state);
    submit(square, createRotateCommand("clockwise"));
    submit(square, createRotateCommand("counterclockwise"));
    expect(getActivePieceCells(square.snapshot().state)).toEqual(occupied);
    expect(square.snapshot().state.active?.origin).toEqual({ x: -1, y: 18 });

    const board = boardFixture();
    for (const row of board) row.fill("bar", 0, 9);
    const active = {
      piece: "tee" as const,
      rotation: 0 as const,
      origin: { x: 3, y: 5 }
    };
    for (const cell of getActivePieceCells(fixture(active)))
      board[cell.y]![cell.x] = null;
    const blocked = sessionFixture(fixture(active, { board }));
    const before = blocked.snapshot();
    expect(submit(blocked, createRotateCommand("clockwise"))).toMatchObject({
      accepted: false,
      reason: "blocked-rotation",
      events: []
    });
    const after = blocked.snapshot();
    expect(after.state).toEqual(before.state);
    expect(after.rng).toEqual(before.rng);
    expect(after.scheduler).toEqual(before.scheduler);
    expect(after.revision).toBe(before.revision);
  });
});
