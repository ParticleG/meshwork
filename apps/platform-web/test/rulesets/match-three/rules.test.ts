import { describe, expect, test } from "bun:test";
import {
  canonicalHash,
  command,
  createRngState,
  createSchedulerCursor,
  createSchedulerState,
  createSession,
  replay,
  type RngCursor
} from "@meshwork/core";
import {
  createInitialMatchThreeState,
  createSwapCommand,
  findMatchUnion,
  hasLegalSwap,
  MATCH_THREE_APPROVAL,
  matchThreeRules,
  resolveApprovedMatchThreeRules,
  type MatchThreeCommand
} from "../../../src/rulesets/match-three";
import {
  boardFromRows,
  configFixture,
  playingState,
  shuffleSourceBoard
} from "./fixtures";

function sessionFor(moveLimit = 20, targetScore = 30, seed = 1) {
  return createSession({
    initialState: createInitialMatchThreeState(
      configFixture({ moveLimit, targetScore })
    ),
    rng: createRngState(seed),
    rules: resolveApprovedMatchThreeRules(MATCH_THREE_APPROVAL)
  });
}

describe("match-three transition contract", () => {
  test("rejects invalid and nonmatching swaps atomically, including the complete RNG state", () => {
    for (const value of [
      createSwapCommand({ x: 0, y: 0 }, { x: 2, y: 0 }),
      createSwapCommand({ x: 0, y: 0 }, { x: 1, y: 0 }),
      {
        schemaVersion: 1,
        kind: "swap",
        from: { x: 0, y: 0 },
        to: { x: 1, y: 0 },
        extra: true
      }
    ]) {
      const session = sessionFor();
      const before = session.snapshot();
      const result = session.transition(command(0, value as MatchThreeCommand));
      expect(result.accepted).toBe(false);
      expect(session.snapshot().revision).toBe(before.revision);
      expect(session.snapshot().state).toEqual(before.state);
      expect(session.snapshot().rng).toEqual(before.rng);
      expect(session.snapshot().scheduler).toEqual(before.scheduler);
      expect(session.transcript().records).toHaveLength(1);
    }
  });

  test("emits one canonical simultaneous-match cascade before terminal win", () => {
    const session = sessionFor(20, 60, 1);
    const result = session.transition(
      command(0, createSwapCommand({ x: 4, y: 0 }, { x: 5, y: 0 }))
    );
    expect(result.accepted).toBe(true);
    if (!result.accepted) return;
    const finalBoard = boardFromRows();
    finalBoard[0]![4] = "yellow";
    finalBoard[0]![5] = "red";
    finalBoard[0]![6] = "yellow";
    finalBoard[0]![7] = "blue";
    finalBoard[1]![4] = "blue";
    finalBoard[2]![4] = "green";
    expect(result.events.map(entry => entry.event)).toEqual([
      {
        schemaVersion: 1,
        kind: "swap-committed",
        from: { x: 4, y: 0, color: "blue" },
        to: { x: 5, y: 0, color: "red" }
      },
      { schemaVersion: 1, kind: "cascade-started", depth: 1 },
      {
        schemaVersion: 1,
        kind: "cells-cleared",
        depth: 1,
        cells: [
          { x: 4, y: 0, color: "red" },
          { x: 5, y: 0, color: "blue" },
          { x: 6, y: 0, color: "blue" },
          { x: 7, y: 0, color: "blue" },
          { x: 4, y: 1, color: "red" },
          { x: 4, y: 2, color: "red" }
        ]
      },
      { schemaVersion: 1, kind: "pieces-fallen", depth: 1, movements: [] },
      {
        schemaVersion: 1,
        kind: "pieces-refilled",
        depth: 1,
        cells: [
          { x: 4, y: 0, color: "yellow" },
          { x: 5, y: 0, color: "red" },
          { x: 6, y: 0, color: "yellow" },
          { x: 7, y: 0, color: "blue" },
          { x: 4, y: 1, color: "blue" },
          { x: 4, y: 2, color: "green" }
        ]
      },
      {
        schemaVersion: 1,
        kind: "score-changed",
        depth: 1,
        delta: 60,
        total: 60
      },
      {
        schemaVersion: 1,
        kind: "cascade-completed",
        depth: 1,
        board: finalBoard
      },
      {
        schemaVersion: 1,
        kind: "board-stabilized",
        board: finalBoard,
        score: 60,
        movesRemaining: 19
      },
      { schemaVersion: 1, kind: "game-finished", result: "won", score: 60 }
    ]);
    expect(result.current.state).toMatchObject({
      score: 60,
      movesRemaining: 19,
      status: "finished",
      result: "won"
    });
    expect(Object.isFrozen(result.current.state.board[0])).toBe(true);
    expect(Object.isFrozen(result.events[0]!.event)).toBe(true);
  });

  test("loses when the last move does not reach the target", () => {
    const session = sessionFor(1, 1000, 1);
    const result = session.transition(
      command(0, createSwapCommand({ x: 4, y: 0 }, { x: 5, y: 0 }))
    );
    expect(result).toMatchObject({
      accepted: true,
      current: {
        state: { movesRemaining: 0, status: "finished", result: "lost" }
      }
    });
    if (result.accepted)
      expect(result.events.at(-1)?.event).toEqual({
        schemaVersion: 1,
        kind: "game-finished",
        result: "lost",
        score: 60
      });
  });

  test("rejects score overflow atomically after seeded refill work", () => {
    const session = createSession({
      initialState: playingState({
        score: Number.MAX_SAFE_INTEGER - 1,
        targetScore: Number.MAX_SAFE_INTEGER
      }),
      rng: createRngState(1),
      rules: resolveApprovedMatchThreeRules(MATCH_THREE_APPROVAL)
    });
    const before = session.snapshot();
    const result = session.transition(
      command(0, createSwapCommand({ x: 4, y: 0 }, { x: 5, y: 0 }))
    );
    expect(result).toMatchObject({
      accepted: false,
      reason: "score-overflow",
      events: []
    });
    expect(session.snapshot().revision).toBe(before.revision);
    expect(session.snapshot().state).toEqual(before.state);
    expect(session.snapshot().rng).toEqual(before.rng);
  });

  test("emits a bounded seeded shuffle after a literal dead board", () => {
    const session = createSession({
      initialState: playingState({ board: shuffleSourceBoard() }),
      rng: createRngState(2),
      rules: resolveApprovedMatchThreeRules(MATCH_THREE_APPROVAL)
    });
    const result = session.transition(
      command(0, createSwapCommand({ x: 1, y: 0 }, { x: 1, y: 1 }))
    );
    expect(result.accepted).toBe(true);
    if (!result.accepted) return;
    const events = result.events.map(entry => entry.event);
    expect(events.map(event => event.kind)).toEqual([
      "swap-committed",
      "cascade-started",
      "cells-cleared",
      "pieces-fallen",
      "pieces-refilled",
      "score-changed",
      "cascade-completed",
      "board-shuffled",
      "board-stabilized"
    ]);
    const completed = events.find(event => event.kind === "cascade-completed");
    expect(completed?.kind).toBe("cascade-completed");
    if (completed?.kind !== "cascade-completed") return;
    expect(findMatchUnion(completed.board)).toEqual([]);
    expect(hasLegalSwap(completed.board)).toBe(false);
    const shuffled = events.find(event => event.kind === "board-shuffled");
    expect(shuffled?.kind).toBe("board-shuffled");
    if (shuffled?.kind !== "board-shuffled") return;
    expect(shuffled.attempts).toBe(5);
    expect(shuffled.cells).toHaveLength(64);
    expect(shuffled.cells[0]).toEqual({ x: 0, y: 0, color: "blue" });
    expect(shuffled.cells[63]).toEqual({ x: 7, y: 7, color: "blue" });
    expect(result.current.state).toMatchObject({
      score: 30,
      movesRemaining: 19,
      status: "playing",
      result: null
    });
    expect(result.current.rng).toEqual({
      algorithm: "xorshift32",
      value: 669266458,
      draws: 318
    });
    expect(canonicalHash(result.current.state)).toBe(
      "feb650b77844847de5f2c54c77c2827675defc334fba397610ae27f6bb95e4c2"
    );
    expect(result.current.hash).toBe(
      "eedda6e3edcde40c03c68a93f19f25c6d26236816bd3bc8d540f997c825a5ee8"
    );
    expect(canonicalHash(session.transcript())).toBe(
      "205b0c35de3f702826bc219fe3b1a62a6a8ed91632f8aaaf9c28da848440e983"
    );
  });

  test("rejects after exactly 64 unresolved cascades", () => {
    let draws = 0;
    const rngState = createRngState(1);
    const rng: RngCursor = {
      get state() {
        return rngState;
      },
      drawUint32() {
        draws += 1;
        return 0;
      },
      drawUnit() {
        draws += 1;
        return 0;
      },
      drawInt() {
        draws += 1;
        return 0;
      },
      shuffle(values) {
        draws += values.length - 1;
        return Object.freeze([...values]);
      }
    };
    const decision = matchThreeRules.transition({
      state: createInitialMatchThreeState(configFixture()),
      input: command(0, createSwapCommand({ x: 4, y: 0 }, { x: 5, y: 0 })),
      revision: 0,
      tick: 0,
      rng,
      scheduler: createSchedulerCursor(createSchedulerState(), 0, [])
    });
    expect(decision).toEqual({
      accepted: false,
      reason: "cascade-limit-exhausted",
      details: null
    });
    expect(draws).toBe(384);
  });

  test("locks the multi-cascade replay to literal events, RNG, and hashes", () => {
    const session = sessionFor(20, 1000, 8);
    const result = session.transition(
      command(0, createSwapCommand({ x: 4, y: 0 }, { x: 5, y: 0 }))
    );
    expect(result.accepted).toBe(true);
    if (!result.accepted) return;
    const events = result.events.map(entry => entry.event);
    expect(events.map(event => event.kind)).toEqual([
      "swap-committed",
      "cascade-started",
      "cells-cleared",
      "pieces-fallen",
      "pieces-refilled",
      "score-changed",
      "cascade-completed",
      "cascade-started",
      "cells-cleared",
      "pieces-fallen",
      "pieces-refilled",
      "score-changed",
      "cascade-completed",
      "board-stabilized"
    ]);
    expect(
      events
        .filter(event => event.kind === "cells-cleared")
        .map(event => ({ depth: event.depth, cells: event.cells }))
    ).toEqual([
      {
        depth: 1,
        cells: [
          { x: 4, y: 0, color: "red" },
          { x: 5, y: 0, color: "blue" },
          { x: 6, y: 0, color: "blue" },
          { x: 7, y: 0, color: "blue" },
          { x: 4, y: 1, color: "red" },
          { x: 4, y: 2, color: "red" }
        ]
      },
      {
        depth: 2,
        cells: [
          { x: 4, y: 0, color: "purple" },
          { x: 2, y: 1, color: "purple" },
          { x: 3, y: 1, color: "purple" },
          { x: 4, y: 1, color: "purple" },
          { x: 4, y: 2, color: "purple" }
        ]
      }
    ]);
    expect(
      events.find(event => event.kind === "pieces-fallen" && event.depth === 2)
    ).toEqual({
      schemaVersion: 1,
      kind: "pieces-fallen",
      depth: 2,
      movements: [
        { color: "purple", from: { x: 2, y: 0 }, to: { x: 2, y: 1 } },
        { color: "green", from: { x: 3, y: 0 }, to: { x: 3, y: 1 } }
      ]
    });
    expect(result.current.state).toMatchObject({
      score: 160,
      movesRemaining: 19,
      status: "playing",
      result: null
    });
    expect(result.current.rng).toEqual({
      algorithm: "xorshift32",
      value: 502002592,
      draws: 11
    });
    expect(canonicalHash(result.current.state)).toBe(
      "89738df8203f6b2c40b3ef0b1e9609e7e5f661acb6203cc420dffd0eda6d3008"
    );
    expect(result.current.hash).toBe(
      "b6a01edc902dec3a3a67212bd9a37dc04cfe4ef3443758a5b0a3f56eb23c821a"
    );
    const transcript = session.transcript();
    expect(canonicalHash(transcript)).toBe(
      "0c3b510de5e0bf6eaba6ddc0beafcaf7b95ae202a67ad74393b4517404270daa"
    );
    const replayed = replay(
      transcript,
      resolveApprovedMatchThreeRules(MATCH_THREE_APPROVAL)
    );
    expect(replayed.snapshot()).toEqual(session.snapshot());
    expect(canonicalHash(replayed.transcript())).toBe(
      "0c3b510de5e0bf6eaba6ddc0beafcaf7b95ae202a67ad74393b4517404270daa"
    );
  });
});
