import { describe, expect, test } from "bun:test";
import {
  assertJsonValue,
  canonicalHash,
  canonicalSerialize,
  command,
  createRngState,
  createSession,
  logicalTick,
  replay,
  restoreSession,
  validateSnapshot,
  type AcceptedReplayRecord,
  type DeterministicRules,
  type ReferenceSession,
  type RejectedReplayRecord,
  type ReplayRecord,
  type Snapshot,
  type SnapshotBody
} from "../src/index";

type FixtureState = {
  count: number;
  ticks: number;
  samples: number[];
};

type FixtureCommand =
  | { op: "add"; amount: number }
  | { op: "reject-after-draw" };

type FixtureEvent =
  | { type: "added"; amount: number }
  | { type: "sampled"; value: number }
  | { type: "ticked"; tick: number };

const FIXTURE_SNAPSHOT_HASH =
  "5d7c8d5ba53499f7ed340cd45f7930dafb8de7048a6ae087042513d86fb542f6";
const FIXTURE_REVISION_HASH =
  "758644946ff521dc15734be5ddf3b43982432b5bc00107e3f9988ed39788fd54";

const rules: DeterministicRules<FixtureState, FixtureCommand, FixtureEvent> = {
  transition({ state, input, rng }) {
    if (input.kind === "tick") {
      return {
        accepted: true,
        state: {
          ...state,
          ticks: state.ticks + 1,
          samples: [...state.samples]
        },
        events: [{ type: "ticked", tick: input.tick }]
      };
    }
    if (input.command.op === "reject-after-draw") {
      rng.drawUint32();
      return {
        accepted: false,
        reason: "fixture rejection",
        details: { code: "draw-rejected", attemptedDraws: 1 }
      };
    }
    if (
      !Number.isSafeInteger(input.command.amount) ||
      input.command.amount <= 0
    ) {
      return {
        accepted: false,
        reason: "amount must be positive",
        details: input.command.amount
      };
    }
    const sample = rng.drawInt(100);
    return {
      accepted: true,
      state: {
        count: state.count + input.command.amount,
        ticks: state.ticks,
        samples: [...state.samples, sample]
      },
      events: [
        { type: "added", amount: input.command.amount },
        { type: "sampled", value: sample }
      ]
    };
  }
};

function runFixture() {
  const session = createSession({
    initialState: { count: 0, ticks: 0, samples: [] },
    rng: createRngState(0x12345678),
    rules
  });
  session.transition(command(0, { op: "add", amount: 2 }));
  session.transition(logicalTick(1, 1));
  session.transition(command(2, { op: "reject-after-draw" }));
  session.transition(command(3, { op: "add", amount: 1 }));
  return session;
}

type AtomicCommand =
  | { mode: "invalid-state" }
  | { mode: "invalid-event" }
  | { mode: "invalid-details" }
  | { mode: "accept" }
  | { mode: "accept-two" }
  | { mode: "reject" };

type AtomicEvent = { type: "accepted"; sample: number };

const atomicRules: DeterministicRules<
  FixtureState,
  AtomicCommand,
  AtomicEvent
> = {
  transition({ state, input, rng }) {
    if (input.kind === "tick") return { accepted: true, state, events: [] };

    const sample = rng.drawInt(100);
    switch (input.command.mode) {
      case "invalid-state":
        return {
          accepted: true,
          state: { ...state, count: undefined },
          events: []
        } as never;
      case "invalid-event":
        return {
          accepted: true,
          state,
          events: [{ type: "accepted", sample: undefined }]
        } as never;
      case "invalid-details":
        return {
          accepted: false,
          reason: "invalid details",
          details: undefined
        } as never;
      case "reject":
        return { accepted: false, reason: "fixture rejection", details: null };
      case "accept":
      case "accept-two":
        return {
          accepted: true,
          state: {
            ...state,
            count: state.count + 1,
            samples: [...state.samples, sample]
          },
          events: Array.from(
            { length: input.command.mode === "accept-two" ? 2 : 1 },
            () => ({ type: "accepted" as const, sample })
          )
        };
    }
  }
};

function createAtomicSession() {
  return createSession({
    initialState: { count: 0, ticks: 0, samples: [] },
    rng: createRngState(19),
    rules: atomicRules
  });
}

function snapshotWithCounters(
  session: ReturnType<typeof createAtomicSession>,
  counters: Partial<
    Pick<
      SnapshotBody<FixtureState>,
      "revision" | "logicalTick" | "nextSequence" | "nextEventOrder"
    >
  >
): Snapshot<FixtureState> {
  const current = session.snapshot();
  const body: SnapshotBody<FixtureState> = {
    coreSemanticsVersion: current.coreSemanticsVersion,
    revision: counters.revision ?? current.revision,
    logicalTick: counters.logicalTick ?? current.logicalTick,
    nextSequence: counters.nextSequence ?? current.nextSequence,
    nextEventOrder: counters.nextEventOrder ?? current.nextEventOrder,
    state: current.state,
    rng: current.rng,
    scheduler: current.scheduler
  };
  return { ...body, hash: canonicalHash(body) };
}
type ReentrantCommand = { outcome: "accept" | "reject" | "throw" };
type ReentrantEvent = { type: "accepted" };
type ReentrantState = { count: number };

describe("deterministic reference session", () => {
  test("keeps rejection atomic and does not consume RNG", () => {
    const session = createSession({
      initialState: { count: 0, ticks: 0, samples: [] },
      rng: createRngState(7),
      rules
    });
    const prior = session.revision;
    const result = session.transition(command(0, { op: "reject-after-draw" }));
    expect(result.accepted).toBe(false);
    expect(session.revision).toBe(prior);
    expect(session.revision.rng.draws).toBe(0);
    expect(session.revision.state).toEqual({ count: 0, ticks: 0, samples: [] });
  });
  test("rejects nested transitions before rules and clears the guard on every outer exit", () => {
    for (const outcome of ["accept", "reject", "throw"] as const) {
      let ruleCalls = 0;
      const nestedErrors: Error[] = [];
      let value!: ReferenceSession<
        ReentrantState,
        ReentrantCommand,
        ReentrantEvent
      >;
      const reentrantRules: DeterministicRules<
        ReentrantState,
        ReentrantCommand,
        ReentrantEvent
      > = {
        transition({ state, input }) {
          ruleCalls += 1;
          try {
            value.transition(command(input.sequence, { outcome: "accept" }));
          } catch (error) {
            nestedErrors.push(error as Error);
          }
          if (input.kind === "tick") {
            return { accepted: true, state, events: [] };
          }
          if (input.command.outcome === "throw")
            throw new Error("outer fixture throw");
          if (input.command.outcome === "reject") {
            return {
              accepted: false,
              reason: "outer fixture rejection",
              details: { outcome: "reject" }
            };
          }
          return {
            accepted: true,
            state: { count: state.count + 1 },
            events: [{ type: "accepted" }]
          };
        }
      };
      value = createSession({
        initialState: { count: 0 },
        rng: createRngState(7),
        rules: reentrantRules
      });
      const beforeSnapshot = value.snapshot();
      const beforeTranscript = value.transcript();

      if (outcome === "throw") {
        expect(() => value.transition(command(0, { outcome }))).toThrow(
          "outer fixture throw"
        );
        expect(value.snapshot()).toEqual(beforeSnapshot);
        expect(value.transcript()).toEqual(beforeTranscript);
      } else {
        const result = value.transition(command(0, { outcome }));
        expect(result.accepted).toBe(outcome === "accept");
        expect(value.transcript().records).toHaveLength(1);
        expect(value.revision.state.count).toBe(outcome === "accept" ? 1 : 0);
      }
      expect(ruleCalls).toBe(1);
      expect(nestedErrors).toHaveLength(1);
      expect(nestedErrors[0]?.message).toBe(
        "Session transition is already in progress"
      );

      const sequence = value.snapshot().nextSequence;
      const recovery = value.transition(
        command(sequence, { outcome: "accept" })
      );
      expect(recovery.accepted).toBe(true);
      expect(ruleCalls).toBe(2);
      expect(value.transcript().records).toHaveLength(
        outcome === "throw" ? 1 : 2
      );
      expect(
        value
          .transcript()
          .records.flatMap(record => record.events)
          .map(event => event.order)
      ).toEqual(outcome === "accept" ? [0, 1] : [0]);
    }
  });

  test("keeps long mixed histories append-only internally and detached at the transcript boundary", () => {
    type HistoryState = { accepted: number };
    type HistoryCommand = { accept: boolean };
    type HistoryEvent = { sequence: number };

    let operations = 0;
    const historyRules: DeterministicRules<
      HistoryState,
      HistoryCommand,
      HistoryEvent
    > = {
      transition({ state, input }) {
        operations += 1;
        if (input.kind === "tick") return { accepted: true, state, events: [] };
        if (!input.command.accept) {
          return {
            accepted: false,
            reason: "deterministic rejection",
            details: { sequence: input.sequence }
          };
        }
        return {
          accepted: true,
          state: { accepted: state.accepted + 1 },
          events: [{ sequence: input.sequence }]
        };
      }
    };
    const value = createSession({
      initialState: { accepted: 0 },
      rng: createRngState(41),
      rules: historyRules
    });
    const transitionCount = 1_024;
    let accepted = 0;

    for (let sequence = 0; sequence < transitionCount; sequence += 1) {
      const prior = value.revision;
      const shouldAccept = sequence % 3 !== 0;
      const result = value.transition(
        command(sequence, { accept: shouldAccept })
      );
      expect(result.accepted).toBe(shouldAccept);
      if (result.accepted) {
        accepted += 1;
        expect(result.previous).toBe(prior);
        expect(value.revision).toBe(result.current);
      } else {
        expect(result.revision).toBe(prior);
        expect(value.revision).toBe(prior);
      }
    }

    expect(operations).toBe(transitionCount);
    expect(value.revision.state.accepted).toBe(accepted);
    const firstTranscript = value.transcript();
    const firstEncoding = canonicalSerialize(firstTranscript);
    const secondTranscript = value.transcript();
    expect(firstTranscript).not.toBe(secondTranscript);
    expect(firstTranscript.records).not.toBe(secondTranscript.records);
    expect(firstTranscript.initialSnapshot).not.toBe(
      secondTranscript.initialSnapshot
    );
    expect(firstTranscript.finalSnapshot).not.toBe(
      secondTranscript.finalSnapshot
    );
    expect(firstTranscript.records[0]).not.toBe(secondTranscript.records[0]);
    expect(Object.isFrozen(firstTranscript)).toBe(true);
    expect(Object.isFrozen(firstTranscript.records)).toBe(true);
    expect(Object.isFrozen(firstTranscript.initialSnapshot)).toBe(true);
    expect(Object.isFrozen(firstTranscript.initialSnapshot.state)).toBe(true);
    expect(Object.isFrozen(firstTranscript.finalSnapshot)).toBe(true);
    expect(Object.isFrozen(firstTranscript.records[0])).toBe(true);
    expect(Object.isFrozen(firstTranscript.records[0]?.input)).toBe(true);
    expect(Object.isFrozen(firstTranscript.records[0]?.details)).toBe(true);
    expect(Object.isFrozen(firstTranscript.records[1]?.events)).toBe(true);
    expect(Object.isFrozen(firstTranscript.records[1]?.events[0])).toBe(true);
    expect(() =>
      Object.defineProperty(firstTranscript.records, "0", { value: null })
    ).toThrow();

    const finalResult = value.transition(
      command(transitionCount, { accept: true })
    );
    expect(finalResult.accepted).toBe(true);
    expect(firstTranscript.records).toHaveLength(transitionCount);
    expect(canonicalSerialize(firstTranscript)).toBe(firstEncoding);

    const currentTranscript = value.transcript();
    const replayed = replay(currentTranscript, historyRules);
    expect(operations).toBe((transitionCount + 1) * 2);
    expect(canonicalSerialize(replayed.transcript())).toBe(
      canonicalSerialize(currentTranscript)
    );
    expect(replayed.revision.hash).toBe(value.revision.hash);
    expect(
      replayed
        .transcript()
        .records.filter(record => record.accepted)
        .map(record => record.revisionHash)
    ).toEqual(
      currentTranscript.records
        .filter(record => record.accepted)
        .map(record => record.revisionHash)
    );
  });

  test("preserves prior external revisions and emits globally ordered events", () => {
    const session = createSession({
      initialState: { count: 0, ticks: 0, samples: [] },
      rng: createRngState(11),
      rules
    });
    const prior = session.revision;
    const result = session.transition(command(0, { op: "add", amount: 3 }));
    expect(result.accepted).toBe(true);
    if (!result.accepted)
      throw new Error("expected accepted fixture transition");
    expect(result.events.map(event => event.order)).toEqual([0, 1]);
    expect(result.events.map(event => event.event.type)).toEqual([
      "added",
      "sampled"
    ]);
    expect(prior.state).toEqual({ count: 0, ticks: 0, samples: [] });
    expect(Object.isFrozen(prior.state)).toBe(true);
    expect(Object.isFrozen(prior.state.samples)).toBe(true);
    expect(() => prior.state.samples.push(1)).toThrow();
  });

  test("round-trips snapshot hash and explicit RNG state", () => {
    const session = runFixture();
    const snapshot = session.snapshot();
    assertJsonValue(snapshot);
    const encoded = canonicalSerialize(snapshot);
    const decoded = JSON.parse(encoded) as Snapshot<FixtureState>;
    validateSnapshot(decoded);
    const restored = restoreSession(decoded, rules);
    expect(restored.snapshot()).toEqual(session.snapshot());
    expect(restored.revision.hash).toBe(session.revision.hash);
    expect(restored.revision.rng).toEqual(session.revision.rng);
  });
  test("pins frozen rejection details in replay records and rejects detail divergence", () => {
    const original = runFixture();
    const transcript = original.transcript();
    const rejected = transcript.records.find(record => !record.accepted);
    expect(rejected).toEqual(
      expect.objectContaining({
        accepted: false,
        reason: "fixture rejection",
        details: { code: "draw-rejected", attemptedDraws: 1 }
      })
    );
    expect(Object.isFrozen(rejected?.details)).toBe(true);
    expect(
      transcript.records
        .filter(record => record.accepted)
        .every(record => record.details === null)
    ).toBe(true);

    const divergentRules: typeof rules = {
      transition(context) {
        const decision = rules.transition(context);
        return decision.accepted
          ? decision
          : {
              ...decision,
              details: { code: "different", attemptedDraws: 1 }
            };
      }
    };
    expect(() => replay(transcript, divergentRules)).toThrow(
      "Replay diverged at input sequence 2"
    );
  });

  test("replays repeatedly with byte-identical snapshots, events, RNG, and final hash", () => {
    const original = runFixture();
    const transcript = original.transcript();
    const first = replay(transcript, rules);
    const second = replay(transcript, rules);
    const firstTranscript = first.transcript();
    const secondTranscript = second.transcript();
    assertJsonValue(firstTranscript);
    assertJsonValue(secondTranscript);
    expect(canonicalSerialize(firstTranscript)).toBe(
      canonicalSerialize(secondTranscript)
    );
    expect(first.snapshot()).toEqual(second.snapshot());
    expect(first.revision.rng).toEqual(second.revision.rng);
    expect(first.revision.hash).toBe(second.revision.hash);
    expect(first.snapshot().hash).toBe(FIXTURE_SNAPSHOT_HASH);
    expect(first.revision.hash).toBe(FIXTURE_REVISION_HASH);
    expect(
      first
        .transcript()
        .records.flatMap(record => record.events)
        .map(event => event.order)
    ).toEqual([0, 1, 2, 3, 4]);
  });

  test("does not mutate authority when decision data validation fails", () => {
    for (const mode of [
      "invalid-state",
      "invalid-event",
      "invalid-details"
    ] as const) {
      const session = createAtomicSession();
      const beforeSnapshot = session.snapshot();
      const beforeTranscript = session.transcript();

      expect(() => session.transition(command(0, { mode }))).toThrow();
      expect(session.snapshot()).toEqual(beforeSnapshot);
      expect(session.transcript()).toEqual(beforeTranscript);

      const clean = createAtomicSession();
      const actual = session.transition(command(0, { mode: "accept" }));
      const expected = clean.transition(command(0, { mode: "accept" }));
      expect(actual).toEqual(expected);
      expect(session.revision).toEqual(clean.revision);
      expect(session.revision.rng).toEqual(clean.revision.rng);
      expect(session.transcript()).toEqual(clean.transcript());
      expect(
        session.transcript().records[0]?.events.map(event => event.order)
      ).toEqual([0]);
    }
  });

  test("rejects malformed envelopes and invalid cursors without mutation", () => {
    const invalidInputs = [
      { kind: "command", sequence: 0 },
      { kind: "command", sequence: 0, command: { mode: "accept" }, extra: 1 },
      { kind: "command", sequence: -1, command: { mode: "accept" } },
      { kind: "command", sequence: -0, command: { mode: "accept" } },
      { kind: "tick", sequence: 0, tick: 0 },
      { kind: "tick", sequence: 0, tick: 1, command: { mode: "accept" } }
    ];

    for (const invalidInput of invalidInputs) {
      const session = createAtomicSession();
      const before = session.transcript();
      expect(() => session.transition(invalidInput as never)).toThrow();
      expect(session.transcript()).toEqual(before);

      const clean = createAtomicSession();
      expect(session.transition(command(0, { mode: "accept" }))).toEqual(
        clean.transition(command(0, { mode: "accept" }))
      );
      expect(session.transcript()).toEqual(clean.transcript());
    }
  });

  test("stages revision and event-order overflow before its only commit", () => {
    for (const [counters, mode] of [
      [{ revision: Number.MAX_SAFE_INTEGER }, "accept"],
      [{ nextEventOrder: Number.MAX_SAFE_INTEGER }, "accept"],
      [{ nextEventOrder: Number.MAX_SAFE_INTEGER - 1 }, "accept-two"]
    ] as const) {
      const baseline = createAtomicSession();
      const snapshot = snapshotWithCounters(baseline, counters);
      const session = restoreSession(snapshot, atomicRules);
      const clean = restoreSession(snapshot, atomicRules);
      const before = session.transcript();

      expect(() => session.transition(command(0, { mode }))).toThrow(
        RangeError
      );
      expect(session.transcript()).toEqual(before);

      expect(session.transition(command(0, { mode: "reject" }))).toEqual(
        clean.transition(command(0, { mode: "reject" }))
      );
      expect(session.snapshot()).toEqual(clean.snapshot());
      expect(session.revision.rng).toEqual(clean.revision.rng);
      expect(session.transcript()).toEqual(clean.transcript());
    }
  });

  test("rejects sequence overflow before accepted or rejected rules run", () => {
    const snapshot = snapshotWithCounters(createAtomicSession(), {
      nextSequence: Number.MAX_SAFE_INTEGER
    });
    for (const mode of ["accept", "reject"] as const) {
      let calls = 0;
      const session = restoreSession<FixtureState, AtomicCommand, AtomicEvent>(
        snapshot,
        {
          transition(context) {
            calls += 1;
            return atomicRules.transition(context);
          }
        }
      );
      const before = session.transcript();

      expect(() =>
        session.transition(command(Number.MAX_SAFE_INTEGER, { mode }))
      ).toThrow(RangeError);
      expect(calls).toBe(0);
      expect(session.transcript()).toEqual(before);
    }
  });

  test("rejects signed-zero snapshot counters before they can diverge from canonical context", () => {
    for (const field of [
      "revision",
      "logicalTick",
      "nextSequence",
      "nextEventOrder"
    ] as const) {
      const baseline = createAtomicSession();
      const original = baseline.snapshot();
      const snapshot = snapshotWithCounters(baseline, { [field]: -0 });
      let calls = 0;
      const countingRules: typeof atomicRules = {
        transition(context) {
          calls += 1;
          return atomicRules.transition(context);
        }
      };

      expect(snapshot.hash).toBe(original.hash);
      expect(() => validateSnapshot(snapshot)).toThrow(RangeError);
      expect(() => restoreSession(snapshot, countingRules)).toThrow(RangeError);
      expect(calls).toBe(0);
      expect(baseline.snapshot()).toEqual(original);
    }
  });

  test("validates the exact literal decision shape before branching without partial mutation", () => {
    let acceptedGetterCalls = 0;
    const malformed: readonly (readonly [string, () => unknown])[] = [
      [
        "truthy discriminant",
        () => ({ accepted: "yes", state: {}, events: [] })
      ],
      [
        "falsy discriminant",
        () => ({
          accepted: 0,
          reason: "not accepted",
          details: null
        })
      ],
      [
        "nonboolean discriminant",
        () => ({ accepted: null, reason: "not accepted", details: null })
      ],
      ["missing discriminant", () => ({ state: {}, events: [] })],
      [
        "extra accepted field",
        () => ({ accepted: true, state: {}, events: [], reason: null })
      ],
      [
        "extra rejected field",
        () => ({
          accepted: false,
          reason: "not accepted",
          details: null,
          events: []
        })
      ],
      [
        "accessor discriminant",
        () => ({
          get accepted() {
            acceptedGetterCalls += 1;
            return true;
          },
          state: {},
          events: []
        })
      ]
    ];

    for (const [name, malformedDecision] of malformed) {
      let calls = 0;
      const makeRules = (
        firstDecision: () => unknown
      ): DeterministicRules<FixtureState, AtomicCommand, AtomicEvent> => ({
        transition({ state, rng, scheduler, tick }) {
          calls += 1;
          const sample = rng.drawInt(100);
          scheduler.schedule("staged", tick + 1, 0, { name });
          if (calls === 1) return firstDecision() as never;
          return {
            accepted: true,
            state: {
              ...state,
              count: state.count + 1,
              samples: [...state.samples, sample]
            },
            events: [{ type: "accepted", sample }]
          };
        }
      });
      const session = createSession({
        initialState: { count: 0, ticks: 0, samples: [] },
        rng: createRngState(19),
        rules: makeRules(malformedDecision)
      });
      const beforeSnapshot = session.snapshot();
      const beforeTranscript = session.transcript();

      expect(() =>
        session.transition(command(0, { mode: "accept" }))
      ).toThrow();
      expect(session.snapshot()).toEqual(beforeSnapshot);
      expect(session.transcript()).toEqual(beforeTranscript);

      calls = 1;
      const clean = createSession({
        initialState: { count: 0, ticks: 0, samples: [] },
        rng: createRngState(19),
        rules: makeRules(() => {
          throw new Error("clean session must take the accepted branch");
        })
      });
      calls = 1;
      expect(session.transition(command(0, { mode: "accept" }))).toEqual(
        clean.transition(command(0, { mode: "accept" }))
      );
      expect(session.snapshot()).toEqual(clean.snapshot());
      expect(session.transcript()).toEqual(clean.transcript());
    }
    expect(acceptedGetterCalls).toBe(0);
  });

  test("rejects a hostile reason getter before it can split result and record", () => {
    let reasonGetterCalls = 0;
    const rulesWithGetter: DeterministicRules<
      FixtureState,
      AtomicCommand,
      AtomicEvent
    > = {
      transition({ rng, scheduler, tick }) {
        rng.drawUint32();
        scheduler.schedule("staged", tick + 1, 0, null);
        return {
          accepted: false,
          get reason() {
            reasonGetterCalls += 1;
            return reasonGetterCalls === 1 ? "result reason" : "record reason";
          },
          details: { attempted: true }
        } as never;
      }
    };
    const session = createSession({
      initialState: { count: 0, ticks: 0, samples: [] },
      rng: createRngState(19),
      rules: rulesWithGetter
    });
    const beforeSnapshot = session.snapshot();
    const beforeTranscript = session.transcript();

    expect(() => session.transition(command(0, { mode: "reject" }))).toThrow();
    expect(reasonGetterCalls).toBe(0);
    expect(session.snapshot()).toEqual(beforeSnapshot);
    expect(session.transcript()).toEqual(beforeTranscript);
  });

  test("keeps public accepted and rejected replay variants discriminated", () => {
    const classify = (
      record: ReplayRecord<AtomicCommand, AtomicEvent>
    ): "accepted" | "rejected" => {
      if (record.accepted) {
        const accepted: AcceptedReplayRecord<AtomicCommand, AtomicEvent> =
          record;
        expect(accepted.reason).toBeNull();
        return "accepted";
      }
      const rejected: RejectedReplayRecord<AtomicCommand> = record;
      expect(rejected.events).toEqual([]);
      return "rejected";
    };

    const session = createAtomicSession();
    session.transition(command(0, { mode: "accept" }));
    session.transition(command(1, { mode: "reject" }));
    expect(session.transcript().records.map(classify)).toEqual([
      "accepted",
      "rejected"
    ]);
  });
});
