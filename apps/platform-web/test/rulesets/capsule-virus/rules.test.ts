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
  CAPSULE_VIRUS_DEFAULT_CONFIG,
  CAPSULE_VIRUS_EVENT_CAP,
  CAPSULE_VIRUS_GRAVITY_WAVE_CAP,
  CAPSULE_VIRUS_IMPLEMENTATION_ID,
  CAPSULE_VIRUS_RULES_CONTRACT,
  canApplyCapsuleVirusCommand,
  createHardDropCommand,
  createInitialCapsuleVirusScheduler,
  createInitialCapsuleVirusState,
  createMoveCommand,
  createRotateCommand,
  createSoftDropCommand,
  resolveApprovedCapsuleVirusRules,
  isCapsuleVirusState,
  validateCapsuleVirusState
} from "../../../src/rulesets/capsule-virus";

import {
  blockedSpawnState,
  emptyBoard,
  eventKinds,
  sessionFixture,
  stateFixture,
  terminalWinState,
  twoChainState,
  virus
} from "./fixtures";

const capsuleVirusRules = resolveApprovedCapsuleVirusRules(
  CAPSULE_VIRUS_APPROVAL
);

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

describe("capsule-virus defaults, scheduler, and seeded bag", () => {
  test("creates the exact fixed initial authority", () => {
    const state = createInitialCapsuleVirusState(CAPSULE_VIRUS_DEFAULT_CONFIG);
    expect(CAPSULE_VIRUS_RULES_CONTRACT).toBe(
      "@meshwork/rules-capsule-virus/v1"
    );
    expect(CAPSULE_VIRUS_IMPLEMENTATION_ID).toBe(
      "meshwork.rules.capsule-virus.g6"
    );
    expect(state).toMatchObject({
      schemaVersion: 1,
      active: null,
      bag: { generation: 0, remaining: [] },
      nextCapsuleIndex: 0,
      virusCount: 12,
      groundedSinceTick: null,
      status: "playing"
    });
    expect(state.board).toHaveLength(16);
    expect(state.board.every(row => row.length === 8)).toBe(true);
    expect(Object.isFrozen(state)).toBe(true);
    expect(Object.isFrozen(state.board[0])).toBe(true);
    expect(createInitialCapsuleVirusScheduler()).toEqual({
      nextSequence: 1,
      items: [
        {
          id: "capsule-virus:gravity",
          dueTick: 1,
          priority: 10,
          sequence: 0,
          payload: { schemaVersion: 1, kind: "gravity" }
        }
      ]
    });
  });

  test("uses one seeded Fisher-Yates bag in RR,RY,RB,YR,YY,YB,BR,BY,BB catalog order", () => {
    const session = sessionFixture(
      createInitialCapsuleVirusState(),
      0x1234_5678
    );
    const result = session.transition(logicalTick(0, 1));
    expect(result.accepted).toBe(true);
    expect(eventKinds(result)).toEqual(["capsule-spawned"]);
    expect(session.revision.state.active?.colors).toEqual(["blue", "red"]);
    expect(session.revision.state.bag).toEqual({
      generation: 1,
      remaining: [
        ["yellow", "red"],
        ["blue", "blue"],
        ["red", "red"],
        ["blue", "yellow"],
        ["red", "yellow"],
        ["yellow", "blue"],
        ["red", "blue"],
        ["yellow", "yellow"]
      ]
    });
    expect(session.snapshot().rng).toEqual({
      algorithm: "xorshift32",
      value: 3306712617,
      draws: 8
    });
  });

  test("restores the exact remaining bag suffix and rejects without a draw", () => {
    const original = sessionFixture(
      createInitialCapsuleVirusState(),
      0x1234_5678
    );
    original.transition(logicalTick(0, 1));
    const restored = restoreSession(original.snapshot(), capsuleVirusRules);
    const next = createHardDropCommand();
    expect(original.transition(command(1, next)).accepted).toBe(true);
    expect(restored.transition(command(1, next)).accepted).toBe(true);
    expect(restored.snapshot()).toEqual(original.snapshot());
    expect(original.revision.state.active?.colors).toEqual(["yellow", "red"]);
    expect(original.revision.state.bag.remaining[0]).toEqual(["blue", "blue"]);
    expect(original.snapshot().rng.draws).toBe(8);

    let sequence = 2;
    while (
      original.transition(command(sequence++, createMoveCommand(-1))).accepted
    ) {}
    const beforeRejected = original.snapshot();
    const rejected = original.transition(
      command(sequence, createMoveCommand(-1))
    );
    expect(rejected).toMatchObject({ accepted: false, reason: "blocked-move" });
    expect(original.snapshot().rng).toEqual(beforeRejected.rng);
    expect(original.snapshot().scheduler).toEqual(beforeRejected.scheduler);
  });
});

describe("capsule-virus commands, grounding, and atomic lock", () => {
  test("prechecks only commands the authoritative transition can apply", () => {
    const board = emptyBoard();
    board[15]![7] = virus(0, "yellow");
    const state = stateFixture({
      board,
      active: {
        capsuleIndex: 0,
        orientation: 0,
        origin: { x: 0, y: 14 },
        colors: ["red", "blue"]
      },
      bag: EIGHT_PAIR_REMAINDER,
      generation: 1,
      nextCapsuleIndex: 1
    });
    expect(canApplyCapsuleVirusCommand(state, createMoveCommand(-1))).toBe(
      false
    );
    expect(canApplyCapsuleVirusCommand(state, createMoveCommand(1))).toBe(true);
    expect(
      canApplyCapsuleVirusCommand(state, createRotateCommand("clockwise"))
    ).toBe(true);
    expect(canApplyCapsuleVirusCommand(state, createSoftDropCommand())).toBe(
      true
    );
    expect(canApplyCapsuleVirusCommand(state, createHardDropCommand())).toBe(
      true
    );
  });

  test("uses two logical ticks of continuous grounding and lock priority zero", () => {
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
    expect(eventKinds(grounded)).toEqual(["capsule-grounded"]);
    expect(session.revision.state.groundedSinceTick).toBe(1);
    expect(session.snapshot().scheduler.items).toEqual([
      {
        id: "capsule-virus:gravity",
        dueTick: 2,
        priority: 10,
        sequence: 2,
        payload: { schemaVersion: 1, kind: "gravity" }
      },
      {
        id: "capsule-virus:lock",
        dueTick: 3,
        priority: 0,
        sequence: 1,
        payload: { schemaVersion: 1, kind: "lock" }
      }
    ]);
    expect(eventKinds(session.transition(logicalTick(1, 2)))).toEqual([]);
    const locked = session.transition(logicalTick(2, 3));
    expect(eventKinds(locked)).toEqual([
      "capsule-locked",
      "board-stabilized",
      "capsule-spawned"
    ]);
  });

  test("atomically rejects blocked soft drop and malformed command", () => {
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
    const before = session.snapshot();
    const beforeRevisionHash = session.revision.hash;
    expect(
      session.transition(command(0, createSoftDropCommand()))
    ).toMatchObject({ accepted: false, reason: "blocked-soft-drop" });
    expect(session.revision.hash).toBe(beforeRevisionHash);
    expect(session.snapshot().rng).toEqual(before.rng);
    expect(session.snapshot().scheduler).toEqual(before.scheduler);
    expect(
      session.transition(
        command(1, { schemaVersion: 1, kind: "move", deltaX: 0 } as never)
      )
    ).toMatchObject({ accepted: false, reason: "malformed-command" });
  });
});

describe("capsule-virus synchronous chains and terminal precedence", () => {
  test("resolves a literal two-chain board with canonical sever, clear, gravity, and spawn events", () => {
    const session = sessionFixture(twoChainState());
    const result = session.transition(command(0, createHardDropCommand()));
    expect(result.accepted).toBe(true);
    expect(eventKinds(result)).toEqual([
      "capsule-moved",
      "capsule-locked",
      "resolution-started",
      "links-severed",
      "cells-cleared",
      "gravity-applied",
      "gravity-applied",
      "chain-completed",
      "resolution-started",
      "cells-cleared",
      "chain-completed",
      "board-stabilized",
      "capsule-spawned"
    ]);
    const clearEvents = result.events
      .map(entry => entry.event)
      .filter(event => event.kind === "cells-cleared");
    expect(
      clearEvents.map(event => [
        event.depth,
        event.virusesCleared,
        event.virusesRemaining
      ])
    ).toEqual([
      [1, 3, 4],
      [2, 3, 1]
    ]);
    expect(session.revision.state).toMatchObject({
      virusCount: 1,
      nextCapsuleIndex: 3,
      status: "playing"
    });
    expect(session.revision.state.active?.colors).toEqual(["red", "blue"]);
    expect(() =>
      validateCapsuleVirusState(session.revision.state)
    ).not.toThrow();
  });

  test("wins after the full chain without consuming the next pair or RNG", () => {
    const session = sessionFixture(terminalWinState(), 17);
    const before = session.snapshot();
    const result = session.transition(command(0, createHardDropCommand()));
    expect(result.accepted).toBe(true);
    expect(eventKinds(result).slice(-2)).toEqual([
      "board-stabilized",
      "game-won"
    ]);
    expect(session.revision.state).toMatchObject({
      status: "won",
      virusCount: 0,
      active: null,
      nextCapsuleIndex: 3,
      bag: {
        generation: 1,
        remaining: [
          ["yellow", "yellow"],
          ["red", "red"],
          ["red", "yellow"],
          ["red", "blue"],
          ["yellow", "red"],
          ["yellow", "blue"]
        ]
      }
    });
    expect(session.snapshot().rng).toEqual(before.rng);
  });

  test("consumes the next pair before accepting blocked-spawn loss", () => {
    const session = sessionFixture(blockedSpawnState(), 23);
    const result = session.transition(command(0, createHardDropCommand()));
    expect(result.accepted).toBe(true);
    expect(eventKinds(result).slice(-2)).toEqual([
      "board-stabilized",
      "game-lost"
    ]);
    expect(session.revision.state).toMatchObject({
      status: "lost",
      active: null,
      nextCapsuleIndex: 2,
      bag: {
        generation: 1,
        remaining: [
          ["red", "red"],
          ["red", "blue"],
          ["yellow", "red"],
          ["yellow", "yellow"],
          ["yellow", "blue"],
          ["blue", "red"],
          ["blue", "yellow"]
        ]
      }
    });
    expect(session.snapshot().rng.draws).toBe(0);
  });
});

describe("capsule-virus bounds, overflow, and replay determinism", () => {
  test("publishes the literal synchronous safety caps", () => {
    expect(CAPSULE_VIRUS_CHAIN_DEPTH_CAP).toBe(32);
    expect(CAPSULE_VIRUS_GRAVITY_WAVE_CAP).toBe(15);
    expect(CAPSULE_VIRUS_EVENT_CAP).toBe(1024);
  });

  test("rejects maximum safe bag-generation exhaustion atomically", () => {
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
          origin: { x: 3, y: 14 },
          colors: ["red", "yellow"]
        },
        bag: [],
        generation,
        nextCapsuleIndex
      })
    );
    const before = session.snapshot();
    const beforeRevisionHash = session.revision.hash;
    expect(
      session.transition(command(0, createHardDropCommand()))
    ).toMatchObject({ accepted: false, reason: "bag-generation-overflow" });
    expect(session.revision.hash).toBe(beforeRevisionHash);
    expect(session.snapshot().rng).toEqual(before.rng);
    expect(session.snapshot().scheduler).toEqual(before.scheduler);
  });

  test("replay and snapshot restore reproduce state, RNG, scheduler, events, and hashes", () => {
    const original = sessionFixture(
      createInitialCapsuleVirusState(),
      0x1234_5678
    );
    original.transition(logicalTick(0, 1));
    original.transition(command(1, createMoveCommand(-1)));
    original.transition(command(2, createRotateCommand("clockwise")));
    const restored = restoreSession(original.snapshot(), capsuleVirusRules);
    const hardDrop = createHardDropCommand();
    original.transition(command(3, hardDrop));
    restored.transition(command(3, hardDrop));
    expect(restored.snapshot()).toEqual(original.snapshot());

    const replayed = replay(original.transcript(), capsuleVirusRules);
    expect(replayed.snapshot()).toEqual(original.snapshot());
    expect(replayed.transcript()).toEqual(original.transcript());
    expect(canonicalHash(replayed.snapshot())).toBe(
      canonicalHash(original.snapshot())
    );
    expect(isCapsuleVirusState(replayed.revision.state)).toBe(true);
  });
});
