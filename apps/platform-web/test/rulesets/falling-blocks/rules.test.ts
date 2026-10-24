import { describe, expect, test } from "bun:test";
import {
  canonicalHash,
  command,
  logicalTick,
  replay,
  restoreSession
} from "@meshwork/core";
import * as fallingBlocksPublic from "../../../src/rulesets/falling-blocks";
import {
  FALLING_BLOCKS_APPROVAL,
  createHardDropCommand,
  createMoveCommand,
  createRotateCommand,
  createSoftDropCommand,
  resolveFallingBlocksRules,
  type FallingBlocksApproval
} from "../../../src/rulesets/falling-blocks";
import {
  createDeterministicTerminalFixture,
  emptyBoard,
  sessionFixture,
  spawnFixture,
  stateFixture
} from "./fixtures";

function eventKinds(result: {
  readonly events: readonly { readonly event: { readonly kind: string } }[];
}) {
  return result.events.map(event => event.event.kind);
}

function approvalClone(): FallingBlocksApproval {
  return {
    ...FALLING_BLOCKS_APPROVAL,
    schemas: { ...FALLING_BLOCKS_APPROVAL.schemas },
    metadata: {
      ...FALLING_BLOCKS_APPROVAL.metadata,
      closureFiles: [...FALLING_BLOCKS_APPROVAL.metadata.closureFiles]
    }
  };
}

describe("falling-blocks approval and public surface", () => {
  test("exports the complete ruleset surface and exact source closure", () => {
    expect(Object.keys(fallingBlocksPublic).sort()).toEqual(
      [
        "FALLING_BLOCKS_APPROVAL",
        "createHardDropCommand",
        "createInitialFallingBlocksScheduler",
        "createInitialFallingBlocksState",
        "createMoveCommand",
        "createRotateCommand",
        "createSoftDropCommand",
        "getActivePieceCells",
        "getHardDropDistance",
        "isFallingBlocksState",
        "resolveFallingBlocksRules"
      ].sort()
    );
    expect(FALLING_BLOCKS_APPROVAL.metadata.closureFiles).toEqual([
      "apps/platform-web/src/rulesets/falling-blocks/approval.ts",
      "apps/platform-web/src/rulesets/falling-blocks/index.ts",
      "apps/platform-web/src/rulesets/falling-blocks/mechanics.ts",
      "apps/platform-web/src/rulesets/falling-blocks/rules.ts",
      "apps/platform-web/src/rulesets/falling-blocks/types.ts",
      "apps/platform-web/src/rulesets/falling-blocks/validation.ts"
    ]);
    const wrong = approvalClone();
    (wrong.metadata.closureFiles as string[])[0] = "wrong";
    expect(() => resolveFallingBlocksRules(wrong)).toThrow("approval mismatch");
  });

  test("creates frozen JSON command, state, scheduler, and approval values", () => {
    const state = fallingBlocksPublic.createInitialFallingBlocksState();
    const scheduler = fallingBlocksPublic.createInitialFallingBlocksScheduler();
    expect(Object.isFrozen(state)).toBe(true);
    expect(Object.isFrozen(state.board[0])).toBe(true);
    expect(Object.isFrozen(scheduler)).toBe(true);
    expect(Object.isFrozen(createMoveCommand(-1))).toBe(true);
    expect(JSON.parse(JSON.stringify({ state, scheduler }))).toEqual({
      state,
      scheduler
    });
  });
});

describe("falling-blocks spawn, movement, collision, and rotation", () => {
  test("spawns at (3,0) and ends immediately on spawn collision", () => {
    const spawned = spawnFixture(17);
    expect(spawned.revision.state.active?.origin).toEqual({ x: 3, y: 0 });
    expect(spawned.revision.state.bag.remaining).toHaveLength(6);

    const board = emptyBoard();
    for (let y = 0; y < 4; y += 1)
      for (let x = 3; x < 7; x += 1) board[y]![x] = "tee";
    const blocked = sessionFixture(stateFixture({ board }), 17);
    const result = blocked.transition(logicalTick(0, 1));
    expect(result.accepted).toBe(true);
    expect(blocked.revision.state.status).toBe("game-over");
    expect(eventKinds(result)).toEqual(["game-over"]);
  });

  test("accepts legal translations and atomically rejects wall and stack collisions", () => {
    const session = spawnFixture(29);
    const legal = session.transition(command(1, createMoveCommand(-1)));
    expect(legal.accepted).toBe(true);
    let sequence = 2;
    while (
      session.transition(command(sequence++, createMoveCommand(-1))).accepted
    ) {}
    const beforeRevisionHash = session.revision.hash;
    const rejected = session.transition(
      command(sequence, createMoveCommand(-1))
    );
    expect(rejected).toMatchObject({ accepted: false, reason: "blocked-move" });
    expect(session.revision.hash).toBe(beforeRevisionHash);
  });

  test("uses the first later wall kick and rejects when every bounded kick fails", () => {
    const active = {
      piece: "bar" as const,
      rotation: 1 as const,
      origin: { x: 7, y: 0 }
    };
    const kicked = sessionFixture(stateFixture({ active, bag: ["tee"] }));
    const success = kicked.transition(
      command(0, createRotateCommand("counterclockwise"))
    );
    expect(success.accepted).toBe(true);
    expect(kicked.revision.state.active).toMatchObject({
      rotation: 0,
      origin: { x: 6, y: 0 }
    });

    const board = emptyBoard();
    board[1]![6] = "tee";
    board[1]![5] = "tee";
    const blocked = sessionFixture(
      stateFixture({ board, active, bag: ["tee"] })
    );
    const failure = blocked.transition(
      command(0, createRotateCommand("counterclockwise"))
    );
    expect(failure).toMatchObject({
      accepted: false,
      reason: "blocked-rotation"
    });
  });

  test("never crosses the floor or a settled stack", () => {
    const board = emptyBoard();
    board[19]![4] = "hook-left";
    const active = {
      piece: "square" as const,
      rotation: 0 as const,
      origin: { x: 3, y: 16 }
    };
    const session = sessionFixture(
      stateFixture({ board, active, bag: ["tee"] })
    );
    const result = session.transition(command(0, createHardDropCommand()));
    expect(result.accepted).toBe(true);
    const locked = result.events
      .map(event => event.event)
      .find(event => event.kind === "locked");
    expect(
      locked?.kind === "locked" &&
        locked.cells.some(cell => cell.y >= 19 && cell.x === 4)
    ).toBe(false);
  });
});

describe("falling-blocks gravity and locking", () => {
  test("locks only after two logical ticks of continuous grounding", () => {
    const active = {
      piece: "square" as const,
      rotation: 0 as const,
      origin: { x: 3, y: 18 }
    };
    const session = sessionFixture(stateFixture({ active, bag: ["tee"] }));
    const first = session.transition(logicalTick(0, 1));
    expect(first.accepted).toBe(true);
    expect(session.revision.state.groundedSinceTick).toBe(1);
    const second = session.transition(logicalTick(1, 2));
    expect(eventKinds(second)).not.toContain("locked");
    const third = session.transition(logicalTick(2, 3));
    expect(eventKinds(third)).toContain("locked");
  });

  test("resets lock after a grounded adjustment and cancels it after leaving support", () => {
    const board = emptyBoard();
    board[19]![1] = "bar";
    board[19]![2] = "bar";
    const active = {
      piece: "square" as const,
      rotation: 0 as const,
      origin: { x: 0, y: 17 }
    };
    const session = sessionFixture(
      stateFixture({ board, active, bag: ["tee"] })
    );
    session.transition(logicalTick(0, 1));
    session.transition(command(1, createMoveCommand(1)));
    expect(session.revision.state.groundedSinceTick).toBe(1);
    session.transition(logicalTick(2, 2));
    session.transition(command(3, createMoveCommand(1)));
    expect(session.revision.state.groundedSinceTick).toBeNull();
    expect(
      session
        .snapshot()
        .scheduler.items.some(item => item.payload.kind === "lock")
    ).toBe(false);
  });

  test("soft drop scores movement and starts lock delay when blocked", () => {
    const active = {
      piece: "square" as const,
      rotation: 0 as const,
      origin: { x: 3, y: 17 }
    };
    const session = sessionFixture(stateFixture({ active, bag: ["bar"] }));
    const moved = session.transition(command(0, createSoftDropCommand()));
    expect(moved.accepted).toBe(true);
    expect(session.revision.state.score).toBe(1);
    const blocked = session.transition(command(1, createSoftDropCommand()));
    expect(blocked.accepted).toBe(true);
    expect(session.revision.state.groundedSinceTick).toBe(0);
  });
});

describe("falling-blocks locking, compaction, and scoring", () => {
  function clearFixture(fullRows: number) {
    const board = emptyBoard();
    for (let y = 20 - fullRows; y < 20; y += 1)
      for (let x = 0; x < 10; x += 1)
        if (x !== 4 && x !== 5) board[y]![x] = "bar";
    return sessionFixture(
      stateFixture({
        board,
        active: { piece: "square", rotation: 0, origin: { x: 3, y: 18 } },
        bag: ["tee"]
      })
    );
  }

  test("compacts zero, one, and multiple rows in stable order", () => {
    const zero = clearFixture(0);
    const zeroResult = zero.transition(command(0, createHardDropCommand()));
    expect(eventKinds(zeroResult)).not.toContain("rows-cleared");

    const single = clearFixture(1);
    const singleResult = single.transition(command(0, createHardDropCommand()));
    expect(single.revision.state.lines).toBe(1);
    expect(single.revision.state.score).toBe(100);
    expect(eventKinds(singleResult)).toContain("rows-cleared");

    const multiple = clearFixture(2);
    multiple.transition(command(0, createHardDropCommand()));
    expect(multiple.revision.state.lines).toBe(2);
    expect(multiple.revision.state.score).toBe(300);
    expect(multiple.revision.state.board).toHaveLength(20);
  });

  test("hard drop lands, scores distance, locks, and spawns atomically", () => {
    const session = sessionFixture(
      stateFixture({
        active: { piece: "square", rotation: 0, origin: { x: 3, y: 0 } },
        bag: ["tee"]
      })
    );
    const result = session.transition(command(0, createHardDropCommand()));
    expect(result.accepted).toBe(true);
    expect(eventKinds(result)).toEqual([
      "moved",
      "scored",
      "locked",
      "spawned"
    ]);
    expect(session.revision.state.score).toBe(36);
    expect(session.revision.state.active?.piece).toBe("tee");
  });
});

describe("falling-blocks bag determinism and atomic rejection", () => {
  test("produces seeded seven-piece permutations and refills deterministically", () => {
    const left = spawnFixture(0x1234_5678);
    const right = spawnFixture(0x1234_5678);
    expect(left.revision.state.active).toEqual(right.revision.state.active);
    expect(left.revision.state.bag).toEqual(right.revision.state.bag);
    const firstBag = [
      left.revision.state.active!.piece,
      ...left.revision.state.bag.remaining
    ];
    expect(new Set(firstBag).size).toBe(7);

    const refillState = stateFixture({
      active: { piece: "square", rotation: 0, origin: { x: 3, y: 18 } },
      bag: [],
      generation: 1
    });
    const refillLeft = sessionFixture(refillState, 99);
    const refillRight = sessionFixture(refillState, 99);
    refillLeft.transition(command(0, createHardDropCommand()));
    refillRight.transition(command(0, createHardDropCommand()));
    expect(refillLeft.revision.state.bag).toEqual(
      refillRight.revision.state.bag
    );
    expect(refillLeft.revision.state.bag.generation).toBe(2);
  });

  test("malformed and blocked commands consume neither RNG nor scheduler authority", () => {
    const session = spawnFixture(71);
    let sequence = 1;
    while (
      session.transition(command(sequence++, createMoveCommand(-1))).accepted
    ) {}
    const before = session.snapshot();
    const malformed = session.transition(
      command(sequence++, {
        schemaVersion: 1,
        kind: "move",
        deltaX: 0
      } as never)
    );
    expect(malformed).toMatchObject({
      accepted: false,
      reason: "malformed-command"
    });
    const afterMalformed = session.snapshot();
    expect(afterMalformed.rng).toEqual(before.rng);
    expect(afterMalformed.scheduler).toEqual(before.scheduler);
    const blocked = session.transition(
      command(sequence, createMoveCommand(-1))
    );
    expect(blocked.accepted).toBe(false);
    expect(session.snapshot().rng).toEqual(before.rng);
    expect(session.snapshot().scheduler).toEqual(before.scheduler);
  });
});

describe("falling-blocks authority convergence and terminal game", () => {
  test("snapshot restore and transcript replay converge", () => {
    const original = spawnFixture(0xcafe_babe);
    original.transition(command(1, createMoveCommand(1)));
    original.transition(command(2, createRotateCommand("clockwise")));
    const restored = restoreSession(
      original.snapshot(),
      resolveFallingBlocksRules(FALLING_BLOCKS_APPROVAL)
    );
    const next = createHardDropCommand();
    original.transition(command(3, next));
    restored.transition(command(3, next));
    expect(restored.snapshot()).toEqual(original.snapshot());
    const replayed = replay(
      original.transcript(),
      resolveFallingBlocksRules(FALLING_BLOCKS_APPROVAL)
    );
    expect(replayed.snapshot()).toEqual(original.snapshot());
  });

  test("runs a complete deterministic game through terminal game-over", () => {
    const left = createDeterministicTerminalFixture();
    const right = createDeterministicTerminalFixture();
    expect(left.session.revision.state.status).toBe("game-over");
    expect(left.commands.length).toBeGreaterThan(0);
    const nextSequence = left.commands.length + 1;
    const leftTerminalTick = left.session.transition(
      logicalTick(nextSequence, 2)
    );
    const rightTerminalTick = right.session.transition(
      logicalTick(nextSequence, 2)
    );
    expect(leftTerminalTick.accepted).toBe(true);
    expect(rightTerminalTick.accepted).toBe(true);
    expect(eventKinds(leftTerminalTick)).toEqual([]);
    expect(canonicalHash(left.session.snapshot())).toBe(
      canonicalHash(right.session.snapshot())
    );
    expect(left.session.transcript()).toEqual(right.session.transcript());
  });
});
