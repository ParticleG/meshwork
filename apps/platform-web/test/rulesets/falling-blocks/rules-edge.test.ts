import { describe, expect, test } from "bun:test";
import { command, logicalTick, type Snapshot } from "@meshwork/core";
import {
  createHardDropCommand,
  createSoftDropCommand,
  type FallingBlocksSchedulerPayload,
  type FallingBlocksState
} from "../../../src/rulesets/falling-blocks";
import {
  emptyBoard,
  groundedScheduler,
  sessionFixture,
  stateFixture
} from "./fixtures";

function eventKinds(result: {
  readonly events: readonly { readonly event: { readonly kind: string } }[];
}) {
  return result.events.map(event => event.event.kind);
}

function expectAuthorityUnchanged(
  before: Snapshot<FallingBlocksState, FallingBlocksSchedulerPayload>,
  after: Snapshot<FallingBlocksState, FallingBlocksSchedulerPayload>
) {
  expect(after.rng).toEqual(before.rng);
  expect(after.scheduler).toEqual(before.scheduler);
  expect(after.revision).toEqual(before.revision);
}

function oneRowClearBoard() {
  const board = emptyBoard();
  for (let x = 0; x < 10; x += 1) if (x !== 4 && x !== 5) board[19]![x] = "bar";
  return board;
}

describe("falling-blocks ordered due-item dispatch", () => {
  test("locks at priority zero, spawns, then applies simultaneous gravity", () => {
    const session = sessionFixture(
      stateFixture({
        active: { piece: "square", rotation: 0, origin: { x: 3, y: 18 } },
        bag: ["tee"],
        generation: 1,
        groundedSinceTick: 0
      }),
      17,
      groundedScheduler(2)
    );

    expect(session.transition(logicalTick(0, 1)).accepted).toBe(true);
    const result = session.transition(logicalTick(1, 2));

    expect(result.accepted).toBe(true);
    expect(eventKinds(result)).toEqual(["locked", "spawned", "moved"]);
    expect(session.revision.state.active).toMatchObject({
      piece: "tee",
      origin: { x: 3, y: 1 }
    });
    expect(session.snapshot().scheduler.items).toEqual([
      expect.objectContaining({
        id: "falling-blocks:gravity",
        dueTick: 3,
        priority: 10
      })
    ]);
  });

  test("reschedules an early restored lock for the remaining deadline", () => {
    const session = sessionFixture(
      stateFixture({
        active: { piece: "square", rotation: 0, origin: { x: 3, y: 18 } },
        bag: ["tee"],
        generation: 1,
        groundedSinceTick: 0
      }),
      23,
      groundedScheduler(1)
    );

    const early = session.transition(logicalTick(0, 1));

    expect(early.accepted).toBe(true);
    expect(eventKinds(early)).toEqual([]);
    expect(session.revision.state.active?.piece).toBe("square");
    expect(session.snapshot().scheduler.items).toEqual([
      expect.objectContaining({
        id: "falling-blocks:lock",
        dueTick: 2,
        priority: 0
      }),
      expect.objectContaining({
        id: "falling-blocks:gravity",
        dueTick: 2,
        priority: 10
      })
    ]);

    const exact = session.transition(logicalTick(1, 2));
    expect(exact.accepted).toBe(true);
    expect(eventKinds(exact)).toEqual(["locked", "spawned", "moved"]);
    expect(session.revision.state.active).toMatchObject({
      piece: "tee",
      origin: { x: 3, y: 1 }
    });
  });
});

describe("falling-blocks safe counter preflights", () => {
  test("rejects an empty-bag refill at the maximum generation without consuming RNG", () => {
    const session = sessionFixture(
      stateFixture({
        active: { piece: "square", rotation: 0, origin: { x: 3, y: 18 } },
        generation: Number.MAX_SAFE_INTEGER,
        groundedSinceTick: 0
      }),
      31
    );
    const before = session.snapshot();

    const result = session.transition(command(0, createHardDropCommand()));

    expect(result).toMatchObject({
      accepted: false,
      reason: "bag-generation-overflow"
    });
    expectAuthorityUnchanged(before, session.snapshot());
  });

  test("rejects soft- and hard-drop score overflow atomically", () => {
    const soft = sessionFixture(
      stateFixture({
        active: { piece: "square", rotation: 0, origin: { x: 3, y: 0 } },
        bag: ["tee"],
        generation: 1,
        score: Number.MAX_SAFE_INTEGER
      }),
      37
    );
    const beforeSoft = soft.snapshot();
    expect(soft.transition(command(0, createSoftDropCommand()))).toMatchObject({
      accepted: false,
      reason: "counter-overflow"
    });
    expectAuthorityUnchanged(beforeSoft, soft.snapshot());

    const hard = sessionFixture(
      stateFixture({
        active: { piece: "square", rotation: 0, origin: { x: 3, y: 0 } },
        bag: ["tee"],
        generation: 1,
        score: Number.MAX_SAFE_INTEGER
      }),
      41
    );
    const beforeHard = hard.snapshot();
    expect(hard.transition(command(0, createHardDropCommand()))).toMatchObject({
      accepted: false,
      reason: "counter-overflow"
    });
    expectAuthorityUnchanged(beforeHard, hard.snapshot());
  });

  test("rejects clear-score and cleared-line overflow before lock authority mutates", () => {
    const score = sessionFixture(
      stateFixture({
        board: oneRowClearBoard(),
        active: { piece: "square", rotation: 0, origin: { x: 3, y: 18 } },
        bag: ["tee"],
        generation: 1,
        score: Number.MAX_SAFE_INTEGER - 99,
        groundedSinceTick: 0
      }),
      43
    );
    const beforeScore = score.snapshot();
    expect(score.transition(command(0, createHardDropCommand()))).toMatchObject(
      {
        accepted: false,
        reason: "counter-overflow"
      }
    );
    expectAuthorityUnchanged(beforeScore, score.snapshot());

    const lines = sessionFixture(
      stateFixture({
        board: oneRowClearBoard(),
        active: { piece: "square", rotation: 0, origin: { x: 3, y: 18 } },
        bag: ["tee"],
        generation: 1,
        lines: Number.MAX_SAFE_INTEGER,
        groundedSinceTick: 0
      }),
      47
    );
    const beforeLines = lines.snapshot();
    expect(lines.transition(command(0, createHardDropCommand()))).toMatchObject(
      {
        accepted: false,
        reason: "counter-overflow"
      }
    );
    expectAuthorityUnchanged(beforeLines, lines.snapshot());
  });
});
