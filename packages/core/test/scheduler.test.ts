import { describe, expect, test } from "bun:test";
import {
  CORE_SEMANTICS_VERSION,
  canonicalHash,
  canonicalSerialize,
  command,
  compareSchedulerItems,
  createRngState,
  createSchedulerCursor,
  createSchedulerState,
  createSession,
  extractSchedulerDue,
  logicalTick,
  replay,
  restoreSession,
  validateSchedulerState,
  validateSnapshot,
  type DeterministicRules,
  type SchedulerItem,
  type SchedulerState,
  type Snapshot,
  type SnapshotBody
} from "../src/index";

type State = { seen: string[] };
type Payload = { label: string };
type Command =
  | { op: "schedule"; id: string; dueTick: number; priority: number }
  | { op: "cancel"; id: string }
  | { op: "reject" }
  | { op: "throw" }
  | { op: "none" };
type Event = { type: "due"; ids: string[] };

const rules: DeterministicRules<State, Command, Event, Payload> = {
  transition({ state, input, scheduler }) {
    if (input.kind === "tick") {
      const ids = scheduler.due.map(item => item.id);
      return {
        accepted: true,
        state: { seen: [...state.seen, ...ids] },
        events: [{ type: "due", ids }]
      };
    }
    switch (input.command.op) {
      case "schedule":
        scheduler.schedule({
          id: input.command.id,
          dueTick: input.command.dueTick,
          priority: input.command.priority,
          payload: { label: input.command.id }
        });
        return { accepted: true, state, events: [] };
      case "cancel":
        scheduler.cancel(input.command.id);
        return { accepted: true, state, events: [] };
      case "reject":
        scheduler.schedule("rejected", 1, 0, { label: "rejected" });
        return { accepted: false, reason: "rejected", details: null };
      case "throw":
        scheduler.schedule("thrown", 1, 0, { label: "thrown" });
        throw new Error("fixture throw");
      case "none":
        return { accepted: true, state, events: [] };
    }
  }
};

function session(scheduler?: SchedulerState<Payload>) {
  return createSession({
    initialState: { seen: [] },
    rng: createRngState(7),
    ...(scheduler === undefined ? {} : { scheduler }),
    rules
  });
}

function scheduledState(
  items: readonly Omit<SchedulerItem<Payload>, "sequence">[]
): SchedulerState<Payload> {
  const cursor = createSchedulerCursor<Payload>(
    createSchedulerState<Payload>(),
    0
  );
  for (const item of items) cursor.schedule(item);
  return cursor.state;
}

function snapshotAt(
  logicalTick: number,
  scheduler: SchedulerState<Payload>
): Snapshot<State, Payload> {
  const base = session().snapshot();
  const body: SnapshotBody<State, Payload> = {
    coreSemanticsVersion: CORE_SEMANTICS_VERSION,
    revision: base.revision,
    logicalTick,
    nextSequence: base.nextSequence,
    nextEventOrder: base.nextEventOrder,
    state: base.state,
    rng: base.rng,
    scheduler
  };
  return { ...body, hash: canonicalHash(body) };
}

function schedulerItem(
  id: string,
  dueTick: number,
  sequence: number
): SchedulerItem<Payload> {
  return { id, dueTick, priority: 0, sequence, payload: { label: id } };
}

describe("logical scheduler", () => {
  test("orders same-tick work by priority, sequence, and raw UTF-16 id", () => {
    const cursor = createSchedulerCursor<Payload>(
      createSchedulerState<Payload>(),
      0
    );
    cursor.schedule("later", 1, 2, { label: "later" });
    cursor.schedule("first", 1, -1, { label: "first" });
    cursor.schedule("second", 1, -1, { label: "second" });
    expect(cursor.state.items.map(item => item.id)).toEqual([
      "first",
      "second",
      "later"
    ]);

    const left = { ...cursor.state.items[0]!, id: "\ud800" };
    const right = { ...cursor.state.items[0]!, id: "\ue000" };
    expect(compareSchedulerItems(left, right)).toBeLessThan(0);
  });

  test("rejects duplicate ids and sequences", () => {
    const cursor = createSchedulerCursor<Payload>(
      createSchedulerState<Payload>(),
      0
    );
    cursor.schedule("same", 1, 0, { label: "one" });
    expect(cursor.has("same")).toBe(true);
    expect(() => cursor.schedule("same", 2, 0, { label: "two" })).toThrow();
    expect(cursor.cancel("same")).toBe(true);
    expect(cursor.has("same")).toBe(false);
    expect(cursor.cancel("same")).toBe(false);
    expect(() =>
      cursor.schedule("not-future", 0, 0, { label: "not-future" })
    ).toThrow(RangeError);

    expect(() =>
      validateSchedulerState({
        nextSequence: 2,
        items: [
          { id: "a", dueTick: 1, priority: 0, sequence: 0, payload: null },
          { id: "b", dueTick: 1, priority: 0, sequence: 0, payload: null }
        ]
      })
    ).toThrow();
  });

  test("rejects future items supplied as due", () => {
    expect(() =>
      createSchedulerCursor<Payload>({ nextSequence: 1, items: [] }, 4, [
        schedulerItem("future-due", 5, 0)
      ])
    ).toThrow(RangeError);
  });

  test("rejects due items left in active state", () => {
    expect(() =>
      createSchedulerCursor<Payload>(
        { nextSequence: 1, items: [schedulerItem("due-active", 4, 0)] },
        4
      )
    ).toThrow(RangeError);
  });

  test("rejects a mixed due partition containing future work", () => {
    expect(() =>
      createSchedulerCursor<Payload>(
        {
          nextSequence: 3,
          items: [schedulerItem("active", 6, 2)]
        },
        4,
        [schedulerItem("early", 3, 0), schedulerItem("future-due", 5, 1)]
      )
    ).toThrow(RangeError);
  });

  test("accepts early and edge due ticks with strictly future active work", () => {
    const cursor = createSchedulerCursor<Payload>(
      {
        nextSequence: 3,
        items: [schedulerItem("active", 5, 2)]
      },
      4,
      [schedulerItem("early", 3, 0), schedulerItem("edge", 4, 1)]
    );

    expect(cursor.due.map(item => item.id)).toEqual(["early", "edge"]);
    expect(cursor.state.items.map(item => item.id)).toEqual(["active"]);

    expect(
      createSchedulerCursor<Payload>(
        { nextSequence: 1, items: [] },
        Number.MAX_SAFE_INTEGER,
        [schedulerItem("max-edge", Number.MAX_SAFE_INTEGER, 0)]
      ).due[0]?.id
    ).toBe("max-edge");
  });

  test("accepts the exact partition returned by extractSchedulerDue", () => {
    const source = createSchedulerState<Payload>({
      nextSequence: 3,
      items: [
        schedulerItem("early", 3, 0),
        schedulerItem("edge", 4, 1),
        schedulerItem("active", 5, 2)
      ]
    });
    const extraction = extractSchedulerDue(source, 4);
    const cursor = createSchedulerCursor(extraction.state, 4, extraction.due);

    expect(cursor.due.map(item => item.id)).toEqual(["early", "edge"]);
    expect(cursor.state.items.map(item => item.id)).toEqual(["active"]);
  });

  test("cancels scheduled work and exposes command scheduling only when due", () => {
    const value = session();
    value.transition(
      command(0, { op: "schedule", id: "remove", dueTick: 1, priority: 0 })
    );
    value.transition(command(1, { op: "cancel", id: "remove" }));
    value.transition(
      command(2, { op: "schedule", id: "keep", dueTick: 1, priority: 0 })
    );
    expect(value.revision.scheduler.items.map(item => item.id)).toEqual([
      "keep"
    ]);
    const result = value.transition(logicalTick(3, 1));
    expect(result.accepted).toBe(true);
    expect(value.revision.state.seen).toEqual(["keep"]);
    expect(value.revision.scheduler.items).toEqual([]);
  });

  test("restores due extraction after a rejected logical tick", () => {
    const initial = scheduledState([
      { id: "due", dueTick: 1, priority: 0, payload: { label: "due" } }
    ]);
    let reject = true;
    const rejectingRules: DeterministicRules<State, Command, Event, Payload> = {
      transition(context) {
        if (context.input.kind === "tick" && reject) {
          reject = false;
          expect(context.scheduler.due.map(item => item.id)).toEqual(["due"]);
          context.scheduler.schedule("staged", 2, 0, { label: "staged" });
          return { accepted: false, reason: "retry", details: null };
        }
        return rules.transition(context);
      }
    };
    const value = createSession({
      initialState: { seen: [] },
      rng: createRngState(7),
      scheduler: initial,
      rules: rejectingRules
    });
    const before = value.revision.scheduler;
    expect(value.transition(logicalTick(0, 1)).accepted).toBe(false);
    expect(value.revision.scheduler).toEqual(before);
    value.transition(logicalTick(1, 1));
    expect(value.revision.state.seen).toEqual(["due"]);
    expect(value.revision.scheduler.items).toEqual([]);
  });

  test("rolls back thrown scheduler operations and due extraction byte-for-byte", () => {
    const initial = scheduledState([
      { id: "due", dueTick: 1, priority: 0, payload: { label: "due" } }
    ]);
    let shouldThrow = true;
    const throwingRules: DeterministicRules<State, Command, Event, Payload> = {
      transition(context) {
        if (context.input.kind === "tick" && shouldThrow) {
          shouldThrow = false;
          context.scheduler.schedule("staged", 2, 0, { label: "staged" });
          throw new Error("fixture throw");
        }
        return rules.transition(context);
      }
    };
    const value = createSession({
      initialState: { seen: [] },
      rng: createRngState(7),
      scheduler: initial,
      rules: throwingRules
    });
    const before = canonicalSerialize(value.snapshot());
    expect(() => value.transition(logicalTick(0, 1))).toThrow("fixture throw");
    expect(canonicalSerialize(value.snapshot())).toBe(before);
    value.transition(logicalTick(0, 1));
    expect(value.revision.state.seen).toEqual(["due"]);
  });

  test("round-trips scheduler through snapshot, restore, transcript, and replay", () => {
    const value = session();
    value.transition(
      command(0, { op: "schedule", id: "future", dueTick: 2, priority: 4 })
    );
    const restored = restoreSession(value.snapshot(), rules);
    expect(restored.snapshot()).toEqual(value.snapshot());
    restored.transition(logicalTick(1, 1));
    restored.transition(logicalTick(2, 2));
    const replayed = replay(restored.transcript(), rules);
    expect(replayed.snapshot()).toEqual(restored.snapshot());
    expect(replayed.revision.state.seen).toEqual(["future"]);
  });

  test("handles the largest safe logical tick", () => {
    const scheduler = createSchedulerState<Payload>({
      nextSequence: 1,
      items: [
        {
          id: "last",
          dueTick: Number.MAX_SAFE_INTEGER,
          priority: 0,
          sequence: 0,
          payload: { label: "last" }
        }
      ]
    });
    const restored = restoreSession(
      snapshotAt(Number.MAX_SAFE_INTEGER - 1, scheduler),
      rules
    );
    restored.transition(logicalTick(0, Number.MAX_SAFE_INTEGER));
    expect(restored.revision.state.seen).toEqual(["last"]);
  });

  test("fails sequence overflow before mutating staged state", () => {
    const scheduler = createSchedulerState<Payload>({
      nextSequence: Number.MAX_SAFE_INTEGER,
      items: []
    });
    const value = session(scheduler);
    const before = canonicalSerialize(value.snapshot());
    expect(() =>
      value.transition(
        command(0, { op: "schedule", id: "overflow", dueTick: 1, priority: 0 })
      )
    ).toThrow(RangeError);
    expect(canonicalSerialize(value.snapshot())).toBe(before);
  });

  test("rejects malformed scheduler state and snapshots", () => {
    const malformed = [
      { nextSequence: -1, items: [] },
      { nextSequence: 0, items: [], extra: true },
      {
        nextSequence: 1,
        items: [{ id: "", dueTick: 1, priority: 0, sequence: 0, payload: null }]
      },
      {
        nextSequence: 1,
        items: [
          { id: "a", dueTick: 1, priority: 0, sequence: 1, payload: null }
        ]
      },
      {
        nextSequence: 2,
        items: [
          { id: "b", dueTick: 2, priority: 0, sequence: 1, payload: null },
          { id: "a", dueTick: 1, priority: 0, sequence: 0, payload: null }
        ]
      },
      {
        nextSequence: 1,
        items: [
          {
            id: "x".repeat(257),
            dueTick: 1,
            priority: 0,
            sequence: 0,
            payload: null
          }
        ]
      },
      {
        nextSequence: 1,
        items: [
          {
            id: "unsafe",
            dueTick: Number.MAX_SAFE_INTEGER + 1,
            priority: 0,
            sequence: 0,
            payload: null
          }
        ]
      },
      {
        nextSequence: 1,
        items: [
          {
            id: "priority",
            dueTick: 1,
            priority: 0.5,
            sequence: 0,
            payload: null
          }
        ]
      }
    ];
    for (const candidate of malformed)
      expect(() => validateSchedulerState(candidate)).toThrow();

    const current = session().snapshot();
    const body = { ...current, scheduler: malformed[0] };
    const invalid = { ...body, hash: canonicalHash(body) } as never;
    expect(() => validateSnapshot(invalid)).toThrow();
  });
  test("rejects correctly rehashed snapshots containing due or overdue work", () => {
    for (const dueTick of [2, 1]) {
      const scheduler = createSchedulerState<Payload>({
        nextSequence: 1,
        items: [
          {
            id: `stale-${dueTick}`,
            dueTick,
            priority: 0,
            sequence: 0,
            payload: { label: "hostile" }
          }
        ]
      });
      const hostile = snapshotAt(2, scheduler);
      expect(hostile.hash).toBe(
        canonicalHash({
          coreSemanticsVersion: hostile.coreSemanticsVersion,
          revision: hostile.revision,
          logicalTick: hostile.logicalTick,
          nextSequence: hostile.nextSequence,
          nextEventOrder: hostile.nextEventOrder,
          state: hostile.state,
          rng: hostile.rng,
          scheduler: hostile.scheduler
        })
      );
      expect(() => validateSnapshot(hostile)).toThrow(RangeError);
      expect(() => restoreSession(hostile, rules)).toThrow(RangeError);
    }
  });

  test("clones and freezes scheduled payloads", () => {
    const payload = { label: "before" };
    const cursor = createSchedulerCursor<Payload>(
      createSchedulerState<Payload>(),
      0
    );
    const item = cursor.schedule("payload", 1, 0, payload);
    payload.label = "after";
    expect(item.payload).toEqual({ label: "before" });
    expect(Object.isFrozen(item.payload)).toBe(true);
    expect(Object.isFrozen(cursor.state.items)).toBe(true);
  });
});
