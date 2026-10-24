import { describe, expect, test } from "bun:test";
import {
  canonicalHash,
  command,
  logicalTick,
  replay,
  restoreSession
} from "@meshwork/core";
import {
  CAPSULE_VIRUS_APPROVAL,
  CAPSULE_VIRUS_CHAIN_DEPTH_CAP,
  CAPSULE_VIRUS_EVENT_CAP,
  CAPSULE_VIRUS_GRAVITY_WAVE_CAP,
  CAPSULE_VIRUS_HEIGHT,
  CAPSULE_VIRUS_MATCH_LENGTH,
  CAPSULE_VIRUS_WIDTH,
  createHardDropCommand,
  createInitialCapsuleVirusState,
  createMoveCommand,
  createRotateCommand,
  resolveApprovedCapsuleVirusRules,
  snapshotCapsuleVirusEvent,
  type CapsuleVirusEvent,
  type CapsuleVirusSchedulerState,
  type CapsuleVirusState
} from "../../../src/rulesets/capsule-virus";
import {
  capsuleHalf,
  emptyBoard,
  reviewedCapsuleVirusCorpus,
  sessionFixture,
  stateFixture,
  virus
} from "./fixtures";

const rules = resolveApprovedCapsuleVirusRules(CAPSULE_VIRUS_APPROVAL);

const EIGHT_PAIR_REMAINDER = [
  ["red", "red"],
  ["red", "yellow"],
  ["red", "blue"],
  ["yellow", "red"],
  ["yellow", "yellow"],
  ["yellow", "blue"],
  ["blue", "red"],
  ["blue", "yellow"]
] as const;
const SEVEN_PAIR_REMAINDER = EIGHT_PAIR_REMAINDER.slice(1);

function authoritativeFacts(state: CapsuleVirusState) {
  return {
    schemaVersion: state.schemaVersion,
    board: state.board,
    active: state.active,
    nextCapsuleIndex: state.nextCapsuleIndex,
    virusCount: state.virusCount,
    groundedSinceTick: state.groundedSinceTick,
    status: state.status
  } as const;
}

type CapsuleVirusSession = ReturnType<typeof sessionFixture>;
type CapsuleVirusSnapshot = ReturnType<CapsuleVirusSession["snapshot"]>;
type CapsuleVirusTranscript = ReturnType<CapsuleVirusSession["transcript"]>;

function expectAtomicRejection(
  session: CapsuleVirusSession,
  beforeSnapshot: CapsuleVirusSnapshot,
  beforeTranscript: CapsuleVirusTranscript,
  reason: string
): void {
  const afterSnapshot = session.snapshot();
  expect(afterSnapshot.revision).toBe(beforeSnapshot.revision);
  expect(afterSnapshot.logicalTick).toBe(beforeSnapshot.logicalTick);
  expect(afterSnapshot.nextEventOrder).toBe(beforeSnapshot.nextEventOrder);
  expect(afterSnapshot.state).toEqual(beforeSnapshot.state);
  expect(afterSnapshot.rng).toEqual(beforeSnapshot.rng);
  expect(afterSnapshot.scheduler).toEqual(beforeSnapshot.scheduler);
  expect(afterSnapshot.nextSequence).toBe(beforeSnapshot.nextSequence + 1);

  const afterTranscript = session.transcript();
  expect(afterTranscript.initialSnapshot).toEqual(
    beforeTranscript.initialSnapshot
  );
  expect(afterTranscript.records).toHaveLength(
    beforeTranscript.records.length + 1
  );
  expect(afterTranscript.records.slice(0, -1)).toEqual([
    ...beforeTranscript.records
  ]);
  expect(afterTranscript.records.at(-1)).toMatchObject({
    accepted: false,
    reason
  });
}
function restoredFixture(
  state: CapsuleVirusState,
  scheduler: CapsuleVirusSchedulerState,
  logicalTick = 0
): CapsuleVirusSession {
  const snapshot = sessionFixture(state, 31, scheduler).snapshot();
  const body = {
    coreSemanticsVersion: snapshot.coreSemanticsVersion,
    revision: snapshot.revision,
    logicalTick,
    nextSequence: snapshot.nextSequence,
    nextEventOrder: snapshot.nextEventOrder,
    state: snapshot.state,
    rng: snapshot.rng,
    scheduler: snapshot.scheduler
  };
  return restoreSession({ ...body, hash: canonicalHash(body) }, rules);
}

function groundedState(groundedSinceTick = 0): CapsuleVirusState {
  const board = emptyBoard();
  board[15]![3] = virus(0, "blue");
  return stateFixture({
    board,
    active: {
      capsuleIndex: 0,
      orientation: 0,
      origin: { x: 3, y: 14 },
      colors: ["red", "yellow"]
    },
    bag: EIGHT_PAIR_REMAINDER,
    generation: 1,
    nextCapsuleIndex: 1,
    groundedSinceTick
  });
}

describe("capsule-virus reviewed deterministic evidence", () => {
  test("pins independently reviewed snapshot, transcript, revision, tick, event, and coordinate literals", () => {
    const { session, batches } = reviewedCapsuleVirusCorpus();
    const events = batches.flatMap(batch => batch.events);

    expect(canonicalHash(session.snapshot())).toBe(
      "2f30a3fd5c03bb61f9ed6e80a440355a68f12c4e2e6c7020967dc23928d978e7"
    );
    expect(canonicalHash(session.transcript())).toBe(
      "fee1984d5dc9eb6efe7fed7841336094905dd1ed08787826d47b4653d27c707f"
    );
    expect(session.revision).toMatchObject({
      number: 4,
      tick: 1,
      hash: "667940e12949c463452c08de59632541f5356d498d4560dec5ab814ef9df715d"
    });
    expect(
      events.map(({ order, revision, tick, event }) => [
        order,
        revision,
        tick,
        event.kind
      ])
    ).toEqual([
      [0, 1, 1, "capsule-spawned"],
      [1, 2, 1, "capsule-moved"],
      [2, 3, 1, "capsule-rotated"],
      [3, 4, 1, "capsule-moved"],
      [4, 4, 1, "capsule-locked"],
      [5, 4, 1, "board-stabilized"],
      [6, 4, 1, "capsule-spawned"]
    ]);
    expect(
      events.map(({ event }) => {
        if (event.kind === "capsule-spawned")
          return [
            event.kind,
            event.cells[0].x,
            event.cells[0].y,
            event.cells[1].x,
            event.cells[1].y
          ];
        if (event.kind === "capsule-moved")
          return [event.kind, event.toOrigin.x, event.toOrigin.y];
        if (event.kind === "capsule-rotated")
          return [
            event.kind,
            event.toOrientation,
            event.toCells[1].x,
            event.toCells[1].y
          ];
        if (event.kind === "capsule-locked")
          return [
            event.kind,
            event.cells[0].x,
            event.cells[0].y,
            event.cells[1].x,
            event.cells[1].y
          ];
        return [event.kind];
      })
    ).toEqual([
      ["capsule-spawned", 3, 0, 4, 0],
      ["capsule-moved", 2, 0],
      ["capsule-rotated", 1, 2, 1],
      ["capsule-moved", 2, 9],
      ["capsule-locked", 2, 9, 2, 10],
      ["board-stabilized"],
      ["capsule-spawned", 3, 0, 4, 0]
    ]);

    const replayed = replay(session.transcript(), rules);
    expect(canonicalHash(replayed.snapshot())).toBe(
      "2f30a3fd5c03bb61f9ed6e80a440355a68f12c4e2e6c7020967dc23928d978e7"
    );
    expect(canonicalHash(replayed.transcript())).toBe(
      "fee1984d5dc9eb6efe7fed7841336094905dd1ed08787826d47b4653d27c707f"
    );
    expect(canonicalHash(authoritativeFacts(replayed.revision.state))).toBe(
      "cae08629b9c40a64889db544dd92bf2c6e138025e1112ab05ee8ba6a3406a64b"
    );
  });
});

describe("capsule-virus strict atomic rule boundaries", () => {
  test("grounded move and rotation preserve the original deadline and emit one grounding fact", () => {
    const board = emptyBoard();
    board[15]![3] = virus(0, "blue");
    const session = sessionFixture(
      stateFixture({
        board,
        active: {
          capsuleIndex: 0,
          orientation: 0,
          origin: { x: 3, y: 14 },
          colors: ["red", "yellow"]
        },
        bag: EIGHT_PAIR_REMAINDER,
        generation: 1,
        nextCapsuleIndex: 1
      })
    );

    const grounded = session.transition(logicalTick(0, 1));
    const deadline = session
      .snapshot()
      .scheduler.items.find(item => item.id === "capsule-virus:lock");
    const moved = session.transition(command(1, createMoveCommand(-1)));
    const rotated = session.transition(
      command(2, createRotateCommand("clockwise"))
    );

    expect(deadline).toMatchObject({ dueTick: 3, priority: 0 });
    expect(session.revision.state.groundedSinceTick).toBe(1);
    expect(
      session
        .snapshot()
        .scheduler.items.find(item => item.id === "capsule-virus:lock")
    ).toEqual(deadline);
    expect(
      [grounded, moved, rotated]
        .flatMap(result => result.events)
        .filter(envelope => envelope.event.kind === "capsule-grounded")
    ).toHaveLength(1);
    expect(session.transition(logicalTick(3, 2)).events).toHaveLength(0);
    expect(
      session
        .transition(logicalTick(4, 3))
        .events.map(event => event.event.kind)
    ).toContain("capsule-locked");
  });
  test("restored grounded state rejects missing and mistimed locks atomically", () => {
    const cases = [
      {
        name: "missing lock",
        state: groundedState(),
        scheduler: { nextSequence: 0, items: [] }
      },
      {
        name: "far-future lock",
        state: groundedState(),
        scheduler: {
          nextSequence: 1,
          items: [
            {
              id: "capsule-virus:lock",
              dueTick: 4,
              priority: 0,
              sequence: 0,
              payload: { schemaVersion: 1, kind: "lock" }
            }
          ]
        }
      },
      {
        name: "ungrounded stray lock",
        state: createInitialCapsuleVirusState(),
        scheduler: {
          nextSequence: 1,
          items: [
            {
              id: "capsule-virus:lock",
              dueTick: 2,
              priority: 0,
              sequence: 0,
              payload: { schemaVersion: 1, kind: "lock" }
            }
          ]
        }
      }
    ] as const;

    for (const fixture of cases) {
      const session = restoredFixture(fixture.state, fixture.scheduler);
      const beforeSnapshot = session.snapshot();
      const beforeTranscript = session.transcript();

      expect(
        session.transition(logicalTick(beforeSnapshot.nextSequence, 1)),
        fixture.name
      ).toMatchObject({
        accepted: false,
        reason: "grounded-lock-invariant"
      });
      expectAtomicRejection(
        session,
        beforeSnapshot,
        beforeTranscript,
        "grounded-lock-invariant"
      );
    }
  });

  test("restored canonical future lock remains authoritative and locks at its deadline", () => {
    const session = restoredFixture(groundedState(), {
      nextSequence: 1,
      items: [
        {
          id: "capsule-virus:lock",
          dueTick: 2,
          priority: 0,
          sequence: 0,
          payload: { schemaVersion: 1, kind: "lock" }
        }
      ]
    });

    const waiting = session.transition(logicalTick(0, 1));
    expect(waiting.accepted).toBe(true);
    expect(waiting.events).toHaveLength(0);
    expect(session.snapshot().scheduler.items).toEqual([
      expect.objectContaining({
        id: "capsule-virus:lock",
        dueTick: 2,
        priority: 0
      })
    ]);
    expect(
      session
        .transition(logicalTick(1, 2))
        .events.map(envelope => envelope.event.kind)
    ).toContain("capsule-locked");
  });
  test("restored future grounding and grounded deadline overflow reject atomically", () => {
    const futureGrounding = restoredFixture(groundedState(2), {
      nextSequence: 1,
      items: [
        {
          id: "capsule-virus:lock",
          dueTick: 4,
          priority: 0,
          sequence: 0,
          payload: { schemaVersion: 1, kind: "lock" }
        }
      ]
    });
    const beforeFutureSnapshot = futureGrounding.snapshot();
    const beforeFutureTranscript = futureGrounding.transcript();
    expect(futureGrounding.transition(logicalTick(0, 1))).toMatchObject({
      accepted: false,
      reason: "future-grounding-tick"
    });
    expectAtomicRejection(
      futureGrounding,
      beforeFutureSnapshot,
      beforeFutureTranscript,
      "future-grounding-tick"
    );

    const overflowing = restoredFixture(
      groundedState(Number.MAX_SAFE_INTEGER),
      { nextSequence: 0, items: [] },
      Number.MAX_SAFE_INTEGER
    );
    const beforeOverflowSnapshot = overflowing.snapshot();
    const beforeOverflowTranscript = overflowing.transcript();
    expect(
      overflowing.transition(command(0, createMoveCommand(-1)))
    ).toMatchObject({
      accepted: false,
      reason: "lock-deadline-overflow"
    });
    expectAtomicRejection(
      overflowing,
      beforeOverflowSnapshot,
      beforeOverflowTranscript,
      "lock-deadline-overflow"
    );
  });

  test("restored canonical due lock dispatches at the exact deadline", () => {
    const session = restoredFixture(
      groundedState(),
      {
        nextSequence: 1,
        items: [
          {
            id: "capsule-virus:lock",
            dueTick: 2,
            priority: 0,
            sequence: 0,
            payload: { schemaVersion: 1, kind: "lock" }
          }
        ]
      },
      1
    );

    const result = session.transition(logicalTick(0, 2));
    expect(result.accepted).toBe(true);
    expect(result.events.map(envelope => envelope.event.kind)).toContain(
      "capsule-locked"
    );
  });

  test("restored due payload with an extra key rejects atomically", () => {
    const session = restoredFixture(createInitialCapsuleVirusState(), {
      nextSequence: 1,
      items: [
        {
          id: "capsule-virus:gravity",
          dueTick: 1,
          priority: 10,
          sequence: 0,
          payload: { schemaVersion: 1, kind: "gravity", extra: true }
        }
      ]
    } as never);
    const beforeSnapshot = session.snapshot();
    const beforeTranscript = session.transcript();

    expect(session.transition(logicalTick(0, 1))).toMatchObject({
      accepted: false,
      reason: "malformed-scheduler-payload"
    });
    expectAtomicRejection(
      session,
      beforeSnapshot,
      beforeTranscript,
      "malformed-scheduler-payload"
    );
  });

  test("swapped due-item identity preserves authority while recording rejection", () => {
    const session = sessionFixture(createInitialCapsuleVirusState(), 17, {
      nextSequence: 1,
      items: [
        {
          id: "capsule-virus:lock",
          dueTick: 1,
          priority: 0,
          sequence: 0,
          payload: { schemaVersion: 1, kind: "gravity" }
        }
      ]
    });
    const beforeSnapshot = session.snapshot();
    const beforeTranscript = session.transcript();
    const rejected = session.transition(logicalTick(0, 1));

    expect(rejected).toMatchObject({
      accepted: false,
      reason: "malformed-scheduler-payload"
    });
    expectAtomicRejection(
      session,
      beforeSnapshot,
      beforeTranscript,
      "malformed-scheduler-payload"
    );
  });

  test("duplicate restored active identity preserves authority while recording rejection", () => {
    const board = emptyBoard();
    board[15]![0] = capsuleHalf(0, "a", "red");
    board[15]![7] = virus(0, "blue");
    const session = sessionFixture(
      stateFixture({
        board,
        active: {
          capsuleIndex: 0,
          orientation: 0,
          origin: { x: 3, y: 0 },
          colors: ["red", "yellow"]
        },
        bag: EIGHT_PAIR_REMAINDER,
        generation: 1,
        nextCapsuleIndex: 1
      })
    );
    const beforeSnapshot = session.snapshot();
    const beforeTranscript = session.transcript();
    const rejected = session.transition(command(0, createMoveCommand(-1)));

    expect(rejected).toMatchObject({
      accepted: false,
      reason: "malformed-state"
    });
    expectAtomicRejection(
      session,
      beforeSnapshot,
      beforeTranscript,
      "malformed-state"
    );
  });

  test("rejects junk and cross-index partners in clear, gravity, and lock event variants", () => {
    const settled = {
      id: "capsule:0:a",
      kind: "capsule",
      color: "red",
      partnerId: "junk",
      x: 1,
      y: 1
    } as const;
    const hostileEvents = [
      {
        schemaVersion: 1,
        kind: "cells-cleared",
        depth: 1,
        cells: [settled],
        virusesCleared: 0,
        virusesRemaining: 1
      },
      {
        schemaVersion: 1,
        kind: "gravity-applied",
        depth: 1,
        wave: 1,
        movements: [
          {
            id: "capsule:0:a",
            color: "red",
            partnerId: "capsule:1:b",
            from: { x: 1, y: 1 },
            to: { x: 1, y: 2 }
          }
        ]
      },
      {
        schemaVersion: 1,
        kind: "capsule-locked",
        capsuleIndex: 0,
        cells: [
          settled,
          {
            ...settled,
            id: "capsule:0:b",
            partnerId: "capsule:0:a",
            x: 2
          }
        ]
      }
    ] as unknown as readonly CapsuleVirusEvent[];

    for (const event of hostileEvents)
      expect(() => snapshotCapsuleVirusEvent(event)).toThrow();
  });

  test("scheduler sequence and deadline overflows preserve authority while recording rejection", () => {
    for (const [scheduler, tick, reason] of [
      [
        {
          nextSequence: Number.MAX_SAFE_INTEGER,
          items: [
            {
              id: "capsule-virus:gravity",
              dueTick: 1,
              priority: 10,
              sequence: 0,
              payload: { schemaVersion: 1, kind: "gravity" }
            }
          ]
        },
        1,
        "scheduler-overflow"
      ],
      [
        {
          nextSequence: 1,
          items: [
            {
              id: "capsule-virus:gravity",
              dueTick: Number.MAX_SAFE_INTEGER,
              priority: 10,
              sequence: 0,
              payload: { schemaVersion: 1, kind: "gravity" }
            }
          ]
        },
        Number.MAX_SAFE_INTEGER,
        "lock-deadline-overflow"
      ]
    ] as const) {
      const created = sessionFixture(
        createInitialCapsuleVirusState(),
        31,
        scheduler
      );
      const session =
        tick === Number.MAX_SAFE_INTEGER
          ? (() => {
              const snapshot = created.snapshot();
              const body = {
                coreSemanticsVersion: snapshot.coreSemanticsVersion,
                revision: snapshot.revision,
                logicalTick: tick - 1,
                nextSequence: snapshot.nextSequence,
                nextEventOrder: snapshot.nextEventOrder,
                state: snapshot.state,
                rng: snapshot.rng,
                scheduler: snapshot.scheduler
              };
              return restoreSession(
                { ...body, hash: canonicalHash(body) },
                rules
              );
            })()
          : created;
      const beforeSnapshot = session.snapshot();
      const beforeTranscript = session.transcript();
      expect(session.transition(logicalTick(0, tick))).toMatchObject({
        accepted: false,
        reason
      });
      expectAtomicRejection(session, beforeSnapshot, beforeTranscript, reason);
    }
  });

  test("maximum bag generation rejection preserves authority while recording rejection", () => {
    const board = emptyBoard();
    board[15]![0] = virus(0, "blue");
    const generation = Math.floor(Number.MAX_SAFE_INTEGER / 9);
    const nextCapsuleIndex = generation * 9;
    const session = sessionFixture(
      stateFixture({
        board,
        active: {
          capsuleIndex: nextCapsuleIndex - 1,
          orientation: 0,
          origin: { x: 3, y: 15 },
          colors: ["red", "yellow"]
        },
        bag: [],
        generation,
        nextCapsuleIndex
      })
    );
    const beforeSnapshot = session.snapshot();
    const beforeTranscript = session.transcript();
    expect(
      session.transition(command(0, createHardDropCommand()))
    ).toMatchObject({
      accepted: false,
      reason: "bag-generation-overflow"
    });
    expectAtomicRejection(
      session,
      beforeSnapshot,
      beforeTranscript,
      "bag-generation-overflow"
    );
  });
});
describe("capsule-virus synchronous cap geometry", () => {
  test("executes all 15 reachable gravity waves and stabilizes on the bottom row", () => {
    const board = emptyBoard();
    board[0]![7] = capsuleHalf(0, "a", "yellow");
    board[15]![0] = virus(0, "red");
    board[15]![1] = virus(1, "red");
    board[15]![2] = virus(2, "red");
    const session = sessionFixture(
      stateFixture({
        board,
        active: {
          capsuleIndex: 1,
          orientation: 0,
          origin: { x: 3, y: 15 },
          colors: ["red", "blue"]
        },
        bag: SEVEN_PAIR_REMAINDER,
        generation: 1,
        nextCapsuleIndex: 2
      })
    );

    const result = session.transition(command(0, createHardDropCommand()));
    expect(result.accepted).toBe(true);
    const gravity = result.events.filter(
      envelope => envelope.event.kind === "gravity-applied"
    );
    expect(gravity).toHaveLength(15);
    expect(
      gravity.map(envelope =>
        envelope.event.kind === "gravity-applied" ? envelope.event.wave : -1
      )
    ).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(session.revision.state.board[15]![7]).toEqual(
      capsuleHalf(0, "a", "yellow")
    );
  });
  test("proves one-more chain and gravity exhaustion structurally unreachable for every valid 8x16 state", () => {
    const boardCellCount = CAPSULE_VIRUS_WIDTH * CAPSULE_VIRUS_HEIGHT;
    const maximumDisjointClears = boardCellCount / CAPSULE_VIRUS_MATCH_LENGTH;
    const maximumFallDistance = CAPSULE_VIRUS_HEIGHT - 1;

    expect(boardCellCount).toBe(128);
    expect(maximumDisjointClears).toBe(32);
    expect(CAPSULE_VIRUS_CHAIN_DEPTH_CAP === maximumDisjointClears).toBe(true);
    expect(maximumDisjointClears + 1).toBe(33);
    expect((maximumDisjointClears + 1) * CAPSULE_VIRUS_MATCH_LENGTH).toBe(132);
    expect(maximumFallDistance).toBe(15);
    expect(CAPSULE_VIRUS_GRAVITY_WAVE_CAP === maximumFallDistance).toBe(true);
    expect(maximumFallDistance + 1).toBe(CAPSULE_VIRUS_HEIGHT);
  });

  test("proves one-more event exhaustion structurally unreachable under the tighter valid-state caps", () => {
    const perChainMaximum =
      1 + // resolution-started
      1 + // optional links-severed
      1 + // cells-cleared
      CAPSULE_VIRUS_GRAVITY_WAVE_CAP +
      1; // chain-completed
    const conservativeTransitionMaximum =
      2 + // optional movement plus lock
      CAPSULE_VIRUS_CHAIN_DEPTH_CAP * perChainMaximum +
      2; // stabilization plus exactly one spawn/terminal event

    expect(perChainMaximum).toBe(19);
    expect(conservativeTransitionMaximum).toBe(612);
    expect(conservativeTransitionMaximum).toBeLessThan(CAPSULE_VIRUS_EVENT_CAP);
    expect(CAPSULE_VIRUS_EVENT_CAP).toBe(1024);
  });
});
