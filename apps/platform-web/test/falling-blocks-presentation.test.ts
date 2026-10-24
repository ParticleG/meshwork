import { describe, expect, test } from "bun:test";
import type { DomainEvent } from "@meshwork/core";
import type { FallingBlocksEvent } from "../src/rulesets/falling-blocks";
import {
  advanceFallingBlocksEffects,
  enqueueFallingBlocksEffects,
  stageFallingBlocksEvents
} from "../src/renderer/pixi/falling-blocks-presentation";

function envelope(
  order: number,
  event: FallingBlocksEvent
): DomainEvent<FallingBlocksEvent> {
  return { order, revision: 1, tick: 2, event };
}

describe("falling-blocks presentation", () => {
  test("stages lock and line-clear effects without changing event authority", () => {
    const events = Object.freeze([
      envelope(7, {
        schemaVersion: 1,
        kind: "locked",
        piece: "square",
        cells: [
          { x: 4, y: 18 },
          { x: 5, y: 18 }
        ]
      }),
      envelope(8, {
        schemaVersion: 1,
        kind: "rows-cleared",
        rows: [19]
      }),
      envelope(9, {
        schemaVersion: 1,
        kind: "scored",
        delta: 100,
        total: 100
      })
    ]);
    const before = structuredClone(events);

    const staged = stageFallingBlocksEvents(events, 6);

    expect(staged.lastEventOrder).toBe(9);
    expect(staged.effects.map(effect => effect.kind)).toEqual([
      "lock",
      "line-clear"
    ]);
    expect(events).toEqual(before);
  });

  test("rejects event gaps before enqueuing presentation", () => {
    expect(() =>
      stageFallingBlocksEvents(
        [
          envelope(3, {
            schemaVersion: 1,
            kind: "rows-cleared",
            rows: [18]
          }),
          envelope(5, {
            schemaVersion: 1,
            kind: "scored",
            delta: 100,
            total: 100
          })
        ],
        2
      )
    ).toThrow("Renderer received events out of order");
  });

  test("coalesces delayed effects and expires them using presentation time only", () => {
    const first = stageFallingBlocksEvents(
      [
        envelope(10, {
          schemaVersion: 1,
          kind: "rows-cleared",
          rows: [19]
        })
      ],
      9
    ).effects;
    const second = stageFallingBlocksEvents(
      [
        envelope(11, {
          schemaVersion: 1,
          kind: "rows-cleared",
          rows: [17, 18]
        })
      ],
      10
    ).effects;

    const coalesced = enqueueFallingBlocksEffects(first, second);
    expect(coalesced).toHaveLength(1);
    expect(coalesced[0]).toMatchObject({
      kind: "line-clear",
      rows: [17, 18, 19]
    });
    expect(advanceFallingBlocksEffects(coalesced, 10_000)).toEqual([]);
    expect(first[0]).toMatchObject({ remainingMs: 240 });
    expect(second[0]).toMatchObject({ remainingMs: 240 });
  });
});
