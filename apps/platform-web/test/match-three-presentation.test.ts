import { describe, expect, test } from "bun:test";
import type { DomainEvent } from "@meshwork/core";
import type {
  MatchThreeBoard,
  MatchThreeEvent
} from "../src/rulesets/match-three";
import {
  MATCH_THREE_STAGE_DURATION_MS,
  advanceMatchThreePresentation,
  createMatchThreePresentation,
  enqueueMatchThreeStages,
  sampleMatchThreePieces,
  stageMatchThreeEvents
} from "../src/renderer/pixi/match-three-presentation";

const colors = ["red", "orange", "yellow", "green", "blue", "purple"] as const;
const board: MatchThreeBoard = Array.from({ length: 8 }, (_, y) =>
  Array.from({ length: 8 }, (_, x) => colors[(x + y) % colors.length]!)
);
const envelope = (
  order: number,
  event: MatchThreeEvent
): DomainEvent<MatchThreeEvent> =>
  Object.freeze({ order, revision: 1, tick: 0, event });

function cascadeEvents(): DomainEvent<MatchThreeEvent>[] {
  return [
    envelope(10, {
      schemaVersion: 1,
      kind: "swap-committed",
      from: { x: 0, y: 0, color: "red" },
      to: { x: 1, y: 0, color: "orange" }
    }),
    envelope(11, { schemaVersion: 1, kind: "cascade-started", depth: 1 }),
    envelope(12, {
      schemaVersion: 1,
      kind: "cells-cleared",
      depth: 1,
      cells: [{ x: 0, y: 0, color: "orange" }]
    }),
    envelope(13, {
      schemaVersion: 1,
      kind: "pieces-fallen",
      depth: 1,
      movements: [{ color: "yellow", from: { x: 0, y: 1 }, to: { x: 0, y: 0 } }]
    }),
    envelope(14, {
      schemaVersion: 1,
      kind: "pieces-refilled",
      depth: 1,
      cells: [{ x: 0, y: 1, color: "purple" }]
    }),
    envelope(15, {
      schemaVersion: 1,
      kind: "score-changed",
      depth: 1,
      delta: 30,
      total: 30
    }),
    envelope(16, {
      schemaVersion: 1,
      kind: "cascade-completed",
      depth: 1,
      board
    }),
    envelope(17, { schemaVersion: 1, kind: "cascade-started", depth: 2 }),
    envelope(18, {
      schemaVersion: 1,
      kind: "cells-cleared",
      depth: 2,
      cells: [{ x: 2, y: 2, color: "blue" }]
    }),
    envelope(19, {
      schemaVersion: 1,
      kind: "pieces-fallen",
      depth: 2,
      movements: []
    }),
    envelope(20, {
      schemaVersion: 1,
      kind: "pieces-refilled",
      depth: 2,
      cells: [{ x: 2, y: 2, color: "green" }]
    }),
    envelope(21, {
      schemaVersion: 1,
      kind: "score-changed",
      depth: 2,
      delta: 60,
      total: 90
    }),
    envelope(22, {
      schemaVersion: 1,
      kind: "cascade-completed",
      depth: 2,
      board
    }),
    envelope(23, {
      schemaVersion: 1,
      kind: "board-shuffled",
      attempts: 1,
      cells: board.flatMap((row, y) => row.map((color, x) => ({ x, y, color })))
    }),
    envelope(24, {
      schemaVersion: 1,
      kind: "board-stabilized",
      board,
      score: 90,
      movesRemaining: 19
    }),
    envelope(25, {
      schemaVersion: 1,
      kind: "game-finished",
      result: "won",
      score: 90
    })
  ];
}

function gravityCascade() {
  const finalBoard: MatchThreeBoard = board.map((row, y) =>
    row.map((color, x) => {
      if (x === 0)
        return y === 0 ? "blue" : y === 1 ? "green" : board[y - 2]![x]!;
      if (x === 1) return y === 0 ? "purple" : board[y - 1]![x]!;
      return color;
    })
  );
  const events = [
    envelope(0, { schemaVersion: 1, kind: "cascade-started", depth: 1 }),
    envelope(1, {
      schemaVersion: 1,
      kind: "cells-cleared",
      depth: 1,
      cells: [
        { x: 0, y: 6, color: board[6]![0]! },
        { x: 0, y: 7, color: board[7]![0]! },
        { x: 1, y: 7, color: board[7]![1]! }
      ]
    }),
    envelope(2, {
      schemaVersion: 1,
      kind: "pieces-fallen",
      depth: 1,
      movements: [0, 1].flatMap(x =>
        Array.from({ length: x === 0 ? 6 : 7 }, (_, y) => ({
          color: board[y]![x]!,
          from: { x, y },
          to: { x, y: y + (x === 0 ? 2 : 1) }
        }))
      )
    }),
    envelope(3, {
      schemaVersion: 1,
      kind: "pieces-refilled",
      depth: 1,
      cells: [
        { x: 0, y: 1, color: "green" },
        { x: 1, y: 0, color: "purple" },
        { x: 0, y: 0, color: "blue" }
      ]
    }),
    envelope(4, {
      schemaVersion: 1,
      kind: "cascade-completed",
      depth: 1,
      board: finalBoard
    }),
    envelope(5, {
      schemaVersion: 1,
      kind: "board-stabilized",
      board: finalBoard,
      score: 90,
      movesRemaining: 19
    })
  ];
  return {
    finalBoard,
    queued: enqueueMatchThreeStages(
      createMatchThreePresentation(board),
      stageMatchThreeEvents(events, null)
    )
  };
}

describe("Match Three event presentation", () => {
  test("preserves exact supplied stage order and cascade boundaries", () => {
    const staged = stageMatchThreeEvents(cascadeEvents(), null);
    expect(staged.lastEventOrder).toBe(25);
    expect(staged.stages.map(stage => stage.kind)).toEqual([
      "swap",
      "clear",
      "fall",
      "refill",
      "clear",
      "fall",
      "refill",
      "shuffle",
      "finish"
    ]);
    expect(
      staged.stages
        .filter(stage => "cascadeDepth" in stage)
        .map(stage => stage.cascadeDepth)
    ).toEqual([1, 1, 1, 2, 2, 2]);
  });

  test("rejects global gaps and broken cascade boundaries", () => {
    const events = cascadeEvents();
    expect(() => stageMatchThreeEvents([events[0]!, events[2]!], null)).toThrow(
      "out of order"
    );
    expect(() =>
      stageMatchThreeEvents(
        [
          envelope(1, {
            schemaVersion: 1,
            kind: "cells-cleared",
            depth: 1,
            cells: []
          })
        ],
        null
      )
    ).toThrow("invalid cascade boundary");
    expect(() =>
      stageMatchThreeEvents(
        [
          envelope(10, {
            schemaVersion: 1,
            kind: "board-stabilized",
            board,
            score: 0,
            movesRemaining: 19
          })
        ],
        8
      )
    ).toThrow("out of order");
  });

  test("copies and freezes nested payloads", () => {
    const cells = [{ x: 1, y: 1, color: "red" as const }];
    const staged = stageMatchThreeEvents(
      [
        envelope(1, { schemaVersion: 1, kind: "cascade-started", depth: 1 }),
        envelope(2, {
          schemaVersion: 1,
          kind: "cells-cleared",
          depth: 1,
          cells
        })
      ],
      null
    );
    cells[0]!.x = 7;
    const clear = staged.stages[0]!;
    expect(clear.kind).toBe("clear");
    if (clear.kind === "clear")
      expect(clear.cells[0]).toEqual({ x: 1, y: 1, color: "red" });
    expect(Object.isFrozen(clear)).toBe(true);
    expect(Object.isFrozen(clear.kind === "clear" ? clear.cells : [])).toBe(
      true
    );
  });

  test("moves both swapped colors between cells without stationary duplicates", () => {
    const queued = enqueueMatchThreeStages(
      createMatchThreePresentation(board),
      stageMatchThreeEvents([cascadeEvents()[0]!], null)
    );
    expect(sampleMatchThreePieces(queued).moving).toEqual([
      { x: 0, y: 0, color: "red" },
      { x: 1, y: 0, color: "orange" }
    ]);
    const intermediate = advanceMatchThreePresentation(
      queued,
      MATCH_THREE_STAGE_DURATION_MS.swap / 4,
      "full"
    );
    const pieces = sampleMatchThreePieces(intermediate);
    expect(pieces.moving).toEqual([
      { x: 0.15625, y: 0, color: "red" },
      { x: 0.84375, y: 0, color: "orange" }
    ]);
    expect(pieces.stationary).toHaveLength(62);
    expect(pieces.stationary.some(piece => piece.y === 0 && piece.x < 2)).toBe(
      false
    );
    expect(intermediate.visualBoard).toEqual(board);
    expect(queued.elapsedMs).toBe(0);
    const completed = advanceMatchThreePresentation(
      queued,
      MATCH_THREE_STAGE_DURATION_MS.swap,
      "full"
    );
    expect(sampleMatchThreePieces(completed).moving).toHaveLength(0);
    expect(completed.visualBoard[0]?.slice(0, 2)).toEqual(["orange", "red"]);
  });

  test("moves every gravity survivor without leaving source or destination copies", () => {
    const { queued } = gravityCascade();
    const falling = advanceMatchThreePresentation(
      queued,
      MATCH_THREE_STAGE_DURATION_MS.clear,
      "full"
    );
    expect(falling.queue[0]?.kind).toBe("fall");
    const intermediate = advanceMatchThreePresentation(
      falling,
      MATCH_THREE_STAGE_DURATION_MS.fall / 4,
      "full"
    );
    const pieces = sampleMatchThreePieces(intermediate);
    expect(pieces.moving).toHaveLength(13);
    expect(pieces.moving[0]).toEqual({ x: 0, y: 0.3125, color: "red" });
    expect(pieces.moving[6]).toEqual({ x: 1, y: 0.15625, color: "orange" });
    expect(pieces.moving.every(piece => !Number.isInteger(piece.y))).toBe(true);
    expect(pieces.stationary).toHaveLength(48);
    expect(pieces.stationary.every(piece => piece.x > 1)).toBe(true);
    expect(intermediate.visualBoard).toEqual(falling.visualBoard);
  });

  test("drops refill stacks from negative rows in column order, not event array order", () => {
    const { queued, finalBoard } = gravityCascade();
    const refilling = advanceMatchThreePresentation(
      queued,
      MATCH_THREE_STAGE_DURATION_MS.clear + MATCH_THREE_STAGE_DURATION_MS.fall,
      "full"
    );
    expect(refilling.queue[0]?.kind).toBe("refill");
    expect(sampleMatchThreePieces(refilling).moving).toEqual([
      { x: 0, y: -1, color: "green" },
      { x: 1, y: -1, color: "purple" },
      { x: 0, y: -2, color: "blue" }
    ]);
    for (const progress of [0.25, 0.5, 0.75]) {
      const pieces = sampleMatchThreePieces(
        advanceMatchThreePresentation(
          refilling,
          MATCH_THREE_STAGE_DURATION_MS.refill * progress,
          "full"
        )
      );
      const column = pieces.moving
        .filter(piece => piece.x === 0)
        .sort((left, right) => left.y - right.y);
      expect(column.map(piece => piece.color)).toEqual(["blue", "green"]);
      expect(column[1]!.y - column[0]!.y).toBe(1);
      expect(pieces.stationary).toHaveLength(61);
      expect(
        pieces.stationary.some(
          piece =>
            (piece.x === 0 && piece.y < 2) || (piece.x === 1 && piece.y === 0)
        )
      ).toBe(false);
    }
    const midway = sampleMatchThreePieces(
      advanceMatchThreePresentation(
        refilling,
        MATCH_THREE_STAGE_DURATION_MS.refill / 2,
        "full"
      )
    );
    expect(midway.moving.some(piece => piece.y < 0)).toBe(true);
    expect(midway.moving.some(piece => piece.y >= 0)).toBe(true);
    const completed = advanceMatchThreePresentation(
      refilling,
      MATCH_THREE_STAGE_DURATION_MS.refill,
      "full"
    );
    expect(completed.visualBoard).toEqual(finalBoard);
    expect(sampleMatchThreePieces(completed).stationary).toHaveLength(64);
    expect(sampleMatchThreePieces(completed).moving).toHaveLength(0);
  });

  test("queues rapid swaps behind the in-flight geometry without a visual snap", () => {
    const first = advanceMatchThreePresentation(
      enqueueMatchThreeStages(
        createMatchThreePresentation(board),
        stageMatchThreeEvents([cascadeEvents()[0]!], null)
      ),
      MATCH_THREE_STAGE_DURATION_MS.swap / 4,
      "full"
    );
    const appended = enqueueMatchThreeStages(
      first,
      stageMatchThreeEvents(
        [
          envelope(11, {
            schemaVersion: 1,
            kind: "swap-committed",
            from: { x: 1, y: 0, color: "red" },
            to: { x: 2, y: 0, color: "yellow" }
          })
        ],
        first.lastEventOrder
      )
    );
    expect(sampleMatchThreePieces(appended)).toEqual(
      sampleMatchThreePieces(first)
    );
    const second = advanceMatchThreePresentation(
      appended,
      MATCH_THREE_STAGE_DURATION_MS.swap,
      "full"
    );
    expect(second.queue[0]?.eventOrder).toBe(11);
    expect(sampleMatchThreePieces(second).moving).toEqual([
      { x: 1.15625, y: 0, color: "red" },
      { x: 1.84375, y: 0, color: "yellow" }
    ]);
    const settled = advanceMatchThreePresentation(second, 0, "skipped");
    expect(settled.visualBoard[0]?.slice(0, 3)).toEqual([
      "orange",
      "yellow",
      "red"
    ]);
  });

  test("motion modes sample the same path and converge to the event-defined board", () => {
    const { queued, finalBoard } = gravityCascade();
    const elapsed =
      MATCH_THREE_STAGE_DURATION_MS.clear +
      MATCH_THREE_STAGE_DURATION_MS.fall / 4;
    expect(
      sampleMatchThreePieces(
        advanceMatchThreePresentation(queued, elapsed, "full")
      )
    ).toEqual(
      sampleMatchThreePieces(
        advanceMatchThreePresentation(queued, elapsed / 4, "accelerated")
      )
    );
    const duration =
      MATCH_THREE_STAGE_DURATION_MS.clear +
      MATCH_THREE_STAGE_DURATION_MS.fall +
      MATCH_THREE_STAGE_DURATION_MS.refill;
    for (const [mode, elapsedMs] of [
      ["full", duration],
      ["accelerated", duration / 4],
      ["skipped", 0]
    ] as const) {
      const completed = advanceMatchThreePresentation(queued, elapsedMs, mode);
      expect(completed.visualBoard).toEqual(finalBoard);
      expect(completed.queue).toHaveLength(0);
      expect(sampleMatchThreePieces(completed).moving).toHaveLength(0);
    }
  });

  test("full, accelerated, and skipped modes converge to equal boards", () => {
    const staged = stageMatchThreeEvents(cascadeEvents(), null);
    const queued = enqueueMatchThreeStages(
      createMatchThreePresentation(board),
      staged
    );
    const full = advanceMatchThreePresentation(queued, 10_000, "full");
    const accelerated = advanceMatchThreePresentation(
      queued,
      10_000,
      "accelerated"
    );
    const skipped = advanceMatchThreePresentation(queued, 0, "skipped");
    expect(full.queue).toHaveLength(0);
    expect(accelerated.visualBoard).toEqual(full.visualBoard);
    expect(skipped.visualBoard).toEqual(full.visualBoard);
    expect(advanceMatchThreePresentation(queued, Number.NaN, "full")).toBe(
      queued
    );
    expect(advanceMatchThreePresentation(queued, Infinity, "full")).toBe(
      queued
    );
  });
});
