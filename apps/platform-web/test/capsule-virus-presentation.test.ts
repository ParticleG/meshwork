import { describe, expect, test } from "bun:test";
import { canonicalHash, type DomainEvent } from "@meshwork/core";
import type {
  CapsuleVirusEvent,
  CapsuleVirusState
} from "../src/rulesets/capsule-virus";
import {
  advanceCapsuleVirusPresentation,
  convergeCapsuleVirusPresentation,
  createCapsuleVirusPresentation,
  enqueueCapsuleVirusStages,
  stageCapsuleVirusEvents
} from "../src/renderer/pixi/capsule-virus-presentation";
import { reviewedCapsuleVirusCorpus } from "./rulesets/capsule-virus/fixtures";

const emptyBoard = () =>
  Array.from({ length: 16 }, () => Array.from({ length: 8 }, () => null));
const state = (
  status: "playing" | "won" | "lost" = "playing"
): CapsuleVirusState => ({
  schemaVersion: 1,
  board: emptyBoard(),
  active:
    status === "playing"
      ? {
          capsuleIndex: 0,
          orientation: 0,
          origin: { x: 3, y: 0 },
          colors: ["red", "blue"]
        }
      : null,
  bag: { generation: 0, remaining: [] },
  nextCapsuleIndex: 1,
  virusCount: status === "won" ? 0 : 1,
  groundedSinceTick: null,
  status
});

const visualAuthority = (value: CapsuleVirusState) => ({
  schemaVersion: value.schemaVersion,
  board: value.board,
  active: value.active,
  nextCapsuleIndex: value.nextCapsuleIndex,
  virusCount: value.virusCount,
  groundedSinceTick: value.groundedSinceTick,
  status: value.status
});
const activeCells = [
  { id: "capsule:0:a", slot: "a", color: "red", x: 3, y: 0 },
  { id: "capsule:0:b", slot: "b", color: "blue", x: 4, y: 0 }
] as const;
const settledCells = [
  {
    id: "capsule:0:a",
    kind: "capsule",
    color: "red",
    partnerId: "capsule:0:b",
    x: 3,
    y: 14
  },
  {
    id: "capsule:0:b",
    kind: "capsule",
    color: "blue",
    partnerId: "capsule:0:a",
    x: 4,
    y: 14
  }
] as const;
const rawEvents: readonly CapsuleVirusEvent[] = [
  {
    schemaVersion: 1,
    kind: "capsule-spawned",
    capsuleIndex: 0,
    orientation: 0,
    origin: { x: 3, y: 0 },
    colors: ["red", "blue"],
    cells: activeCells
  },
  {
    schemaVersion: 1,
    kind: "capsule-moved",
    capsuleIndex: 0,
    cause: "move",
    fromOrigin: { x: 3, y: 0 },
    toOrigin: { x: 2, y: 0 },
    fromCells: activeCells,
    toCells: [
      { ...activeCells[0], x: 2 },
      { ...activeCells[1], x: 3 }
    ]
  },
  {
    schemaVersion: 1,
    kind: "capsule-rotated",
    capsuleIndex: 0,
    direction: "clockwise",
    fromOrientation: 0,
    toOrientation: 1,
    fromOrigin: { x: 2, y: 0 },
    toOrigin: { x: 2, y: 0 },
    kick: { x: 0, y: 0 },
    fromCells: activeCells,
    toCells: [
      { ...activeCells[0], x: 2 },
      { ...activeCells[1], x: 2, y: 1 }
    ]
  },
  {
    schemaVersion: 1,
    kind: "capsule-grounded",
    capsuleIndex: 0,
    tick: 4,
    cells: activeCells
  },
  {
    schemaVersion: 1,
    kind: "capsule-locked",
    capsuleIndex: 0,
    cells: settledCells
  },
  { schemaVersion: 1, kind: "resolution-started", depth: 1 },
  {
    schemaVersion: 1,
    kind: "links-severed",
    depth: 1,
    links: [{ survivor: settledCells[0], clearedId: settledCells[1].id }]
  },
  {
    schemaVersion: 1,
    kind: "cells-cleared",
    depth: 1,
    cells: [settledCells[1]],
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
        id: settledCells[0].id,
        color: "red",
        partnerId: null,
        from: { x: 3, y: 14 },
        to: { x: 3, y: 15 }
      }
    ]
  },
  { schemaVersion: 1, kind: "chain-completed", depth: 1, virusCount: 1 },
  { schemaVersion: 1, kind: "board-stabilized", virusCount: 1 },
  {
    schemaVersion: 1,
    kind: "game-lost",
    reason: "blocked-spawn",
    virusCount: 1
  }
];
const envelopes = rawEvents.map((event, order) => ({
  order,
  revision: 1,
  tick: 4,
  event
})) as readonly DomainEvent<CapsuleVirusEvent>[];

describe("Capsule/Virus presentation", () => {
  test("reduces canonical events into ordered semantic stages", () => {
    const staged = stageCapsuleVirusEvents(envelopes, null);
    expect(staged.lastEventOrder).toBe(11);
    expect(staged.stages.map(stage => stage.kind)).toEqual([
      "spawn",
      "move",
      "rotate",
      "lock",
      "sever",
      "clear",
      "gravity",
      "terminal"
    ]);
    expect(staged.stages.map(stage => stage.eventOrder)).toEqual([
      0, 1, 2, 4, 6, 7, 8, 11
    ]);
  });

  test("captures immutable event payloads and presentation state", () => {
    const mutable = structuredClone(envelopes);
    const staged = stageCapsuleVirusEvents(mutable, null);
    const presentation = enqueueCapsuleVirusStages(
      createCapsuleVirusPresentation(state()),
      staged
    );
    expect(presentation.queue[0]!.event).not.toBe(mutable[0]!.event);
    expect(presentation.queue[0]!.event.kind).toBe("capsule-spawned");
    expect(Object.isFrozen(presentation.queue)).toBe(true);
    expect(Object.isFrozen(presentation.queue[0]!.event)).toBe(true);
    expect(Object.isFrozen(presentation.visualState.board)).toBe(true);
  });

  test("rejects gaps, duplicates, and stale event envelopes", () => {
    expect(() => stageCapsuleVirusEvents([envelopes[1]!], 0)).not.toThrow();
    expect(() => stageCapsuleVirusEvents([envelopes[2]!], 0)).toThrow(
      "out of order"
    );
    expect(() =>
      stageCapsuleVirusEvents([envelopes[0]!, envelopes[0]!], null)
    ).toThrow("out of order");
    expect(() => stageCapsuleVirusEvents([], null)).toThrow("empty");
  });

  test("full, accelerated, skipped, and interrupted modes converge to authority", () => {
    const initial = enqueueCapsuleVirusStages(
      createCapsuleVirusPresentation(state()),
      stageCapsuleVirusEvents(envelopes, null)
    );
    const authoritative = state("lost");
    const full = advanceCapsuleVirusPresentation(initial, 10_000, "full");
    const accelerated = advanceCapsuleVirusPresentation(
      initial,
      2_500,
      "accelerated"
    );
    const skipped = advanceCapsuleVirusPresentation(initial, 0, "skipped");
    const interrupted = advanceCapsuleVirusPresentation(initial, 40, "full");
    expect(full.queue).toHaveLength(0);
    expect(accelerated.queue).toHaveLength(0);
    expect(skipped.queue).toHaveLength(0);
    expect(full.visualState.status).toBe("lost");
    expect(accelerated.visualState).toEqual(full.visualState);
    expect(skipped.visualState).toEqual(full.visualState);
    for (const candidate of [full, accelerated, skipped, interrupted])
      expect(
        convergeCapsuleVirusPresentation(candidate, authoritative).visualState
      ).toEqual(authoritative);
    expect(initial.queue).toHaveLength(8);
    expect(initial.visualState.status).toBe("playing");
  });

  test("real authoritative batches converge headless, full, accelerated, skipped, and interrupted presentation", () => {
    const { initialState, session, batches } = reviewedCapsuleVirusCorpus();
    const transcriptBatches = session
      .transcript()
      .records.map(record => record.events);
    expect(transcriptBatches).toEqual(batches.map(batch => batch.events));
    let queued = createCapsuleVirusPresentation(initialState);
    for (const events of transcriptBatches)
      queued = enqueueCapsuleVirusStages(
        queued,
        stageCapsuleVirusEvents(events, queued.lastEventOrder)
      );

    expect(
      transcriptBatches.map(events => events.map(event => event.order))
    ).toEqual([[0], [1], [2], [3, 4, 5, 6]]);
    expect(queued.queue.map(stage => stage.eventOrder)).toEqual([
      0, 1, 2, 3, 4, 6
    ]);

    const full = advanceCapsuleVirusPresentation(queued, 10_000, "full");
    const accelerated = advanceCapsuleVirusPresentation(
      queued,
      2_500,
      "accelerated"
    );
    const skipped = advanceCapsuleVirusPresentation(queued, 0, "skipped");

    let interrupted = createCapsuleVirusPresentation(initialState);
    for (const [index, events] of transcriptBatches.entries()) {
      interrupted = enqueueCapsuleVirusStages(
        interrupted,
        stageCapsuleVirusEvents(events, interrupted.lastEventOrder)
      );
      if (index === 1)
        interrupted = advanceCapsuleVirusPresentation(interrupted, 60, "full");
    }
    expect(interrupted.elapsedMs).toBe(60);
    expect(interrupted.queue.map(stage => stage.eventOrder)).toEqual([
      0, 1, 2, 3, 4, 6
    ]);
    interrupted = advanceCapsuleVirusPresentation(interrupted, 10_000, "full");

    const headless = visualAuthority(session.revision.state);
    for (const candidate of [full, accelerated, skipped, interrupted]) {
      expect(candidate.queue).toHaveLength(0);
      expect(candidate.lastEventOrder).toBe(6);
      expect(visualAuthority(candidate.visualState)).toEqual(headless);
      expect(canonicalHash(visualAuthority(candidate.visualState))).toBe(
        "cae08629b9c40a64889db544dd92bf2c6e138025e1112ab05ee8ba6a3406a64b"
      );
    }
    expect(canonicalHash(headless)).toBe(
      "cae08629b9c40a64889db544dd92bf2c6e138025e1112ab05ee8ba6a3406a64b"
    );
  });
});
