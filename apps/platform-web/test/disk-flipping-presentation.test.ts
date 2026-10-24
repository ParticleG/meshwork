import { describe, expect, test } from "bun:test";
import type { DomainEvent } from "@meshwork/core";
import type { DiskFlippingEvent } from "../src/rulesets/disk-flipping";
import { stageDiskFlippingEvents } from "../src/renderer/pixi/disk-flipping-presentation";

function envelope(
  order: number,
  event: DiskFlippingEvent
): DomainEvent<DiskFlippingEvent> {
  return { order, revision: 1, tick: 0, event };
}

describe("disk-flipping renderer presentation", () => {
  test("collects cells from every flip event before a terminal event", () => {
    const staged = stageDiskFlippingEvents(
      [
        envelope(4, {
          schemaVersion: 1,
          kind: "placed",
          player: "dark",
          x: 3,
          y: 3
        }),
        envelope(5, {
          schemaVersion: 1,
          kind: "flipped",
          player: "dark",
          direction: "N",
          cells: [
            { x: 3, y: 2 },
            { x: 3, y: 1 }
          ]
        }),
        envelope(6, {
          schemaVersion: 1,
          kind: "flipped",
          player: "dark",
          direction: "E",
          cells: [{ x: 4, y: 3 }]
        }),
        envelope(7, {
          schemaVersion: 1,
          kind: "finished",
          result: { dark: 40, light: 24, winner: "dark" }
        })
      ],
      3
    );

    expect(staged).toEqual({
      lastEventOrder: 7,
      flippedCells: [
        { x: 3, y: 2 },
        { x: 3, y: 1 },
        { x: 4, y: 3 }
      ]
    });
  });

  test("retains flip highlights when a pass is the final event", () => {
    const staged = stageDiskFlippingEvents(
      [
        envelope(20, {
          schemaVersion: 1,
          kind: "flipped",
          player: "light",
          direction: "SW",
          cells: [{ x: 2, y: 5 }]
        }),
        envelope(21, {
          schemaVersion: 1,
          kind: "passed",
          player: "dark"
        })
      ],
      19
    );

    expect(staged.flippedCells).toEqual([{ x: 2, y: 5 }]);
    expect(staged.lastEventOrder).toBe(21);
  });

  test("rejects a gap anywhere in the staged sequence", () => {
    expect(() =>
      stageDiskFlippingEvents(
        [
          envelope(10, {
            schemaVersion: 1,
            kind: "flipped",
            player: "light",
            direction: "N",
            cells: [{ x: 1, y: 1 }]
          }),
          envelope(12, {
            schemaVersion: 1,
            kind: "passed",
            player: "dark"
          })
        ],
        9
      )
    ).toThrow("Renderer received events out of order");
  });
});
