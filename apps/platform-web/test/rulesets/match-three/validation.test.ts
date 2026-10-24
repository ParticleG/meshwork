import { describe, expect, test } from "bun:test";
import {
  createInitialMatchThreeState,
  isMatchThreeCommand,
  isMatchThreeConfig,
  isMatchThreeEvent,
  isMatchThreeState,
  MATCH_THREE_INITIAL_BOARD,
  snapshotMatchThreeCommand,
  snapshotMatchThreeConfig
} from "../../../src/rulesets/match-three";
import type { MatchThreeColor } from "../../../src/rulesets/match-three";
import { configFixture, crossBoard, deadBoard } from "./fixtures";

describe("match-three strict hostile-safe validation", () => {
  test("accepts and isolates the exact config and state schemas", () => {
    const input = configFixture();
    const captured = snapshotMatchThreeConfig(input);
    (input.initialBoard[0] as MatchThreeColor[])[0] = "red";
    expect(captured.initialBoard[0]![0]).toBe("yellow");
    expect(Object.isFrozen(captured.initialBoard[0])).toBe(true);
    expect(
      isMatchThreeState(createInitialMatchThreeState(configFixture()))
    ).toBe(true);
  });

  test("rejects extra fields, sparse rows, noncanonical colors, -0, and accessors", () => {
    expect(isMatchThreeConfig({ ...configFixture(), extra: true })).toBe(false);
    const sparse = configFixture();
    const sparseRow = sparse.initialBoard[0] as unknown[];
    sparseRow.splice(3, 1);
    sparseRow.length = 8;
    expect(isMatchThreeConfig(sparse)).toBe(false);
    const badColor = configFixture();
    (badColor.initialBoard[0] as unknown[])[0] = "cyan";
    expect(isMatchThreeConfig(badColor)).toBe(false);
    expect(
      isMatchThreeCommand({
        schemaVersion: 1,
        kind: "swap",
        from: { x: -0, y: 0 },
        to: { x: 1, y: 0 }
      })
    ).toBe(false);
    let invoked = false;
    const accessor = {
      schemaVersion: 1,
      kind: "swap",
      from: { x: 0, y: 0 },
      to: { x: 1, y: 0 }
    };
    Object.defineProperty(accessor, "kind", {
      enumerable: true,
      get() {
        invoked = true;
        return "swap";
      }
    });
    expect(isMatchThreeCommand(accessor)).toBe(false);
    expect(invoked).toBe(false);
  });

  test("turns proxy traps into deterministic rejection", () => {
    const hostile = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error("trap");
        }
      }
    );
    expect(isMatchThreeConfig(hostile)).toBe(false);
    expect(isMatchThreeState(hostile)).toBe(false);
    expect(isMatchThreeEvent(hostile)).toBe(false);
    expect(() => snapshotMatchThreeCommand(hostile)).toThrow(TypeError);

    let validationErrorConstructor: new (message?: string) => Error = Error;
    try {
      snapshotMatchThreeCommand({});
    } catch (error) {
      validationErrorConstructor = (error as Error).constructor as new (
        message?: string
      ) => Error;
    }
    const typeErrorTrap = new Proxy(
      {},
      {
        ownKeys() {
          throw new validationErrorConstructor("secret trap text");
        }
      }
    );
    try {
      snapshotMatchThreeCommand(typeErrorTrap);
      throw new Error("Expected hostile command rejection");
    } catch (error) {
      expect(error).toBeInstanceOf(TypeError);
      expect((error as Error).message).toBe(
        "Match-three command is not hostile-safe JSON"
      );
    }
  });
  test("strictly validates complete event payloads", () => {
    const event = {
      schemaVersion: 1,
      kind: "cascade-started",
      depth: 1
    } as const;
    expect(isMatchThreeEvent(event)).toBe(true);
    expect(isMatchThreeEvent({ ...event, extra: 1 })).toBe(false);
    expect(isMatchThreeEvent({ ...event, depth: 65 })).toBe(false);
  });

  test("enforces canonical event coordinates and movement semantics", () => {
    const cells = MATCH_THREE_INITIAL_BOARD.flatMap((row, y) =>
      row.map((color, x) => ({ x, y, color }))
    );
    expect(
      isMatchThreeEvent({
        schemaVersion: 1,
        kind: "board-shuffled",
        attempts: 1,
        cells
      })
    ).toBe(true);
    expect(
      isMatchThreeEvent({
        schemaVersion: 1,
        kind: "board-shuffled",
        attempts: 1,
        cells: [...cells].reverse()
      })
    ).toBe(false);
    expect(
      isMatchThreeEvent({
        schemaVersion: 1,
        kind: "board-shuffled",
        attempts: 1,
        cells: deadBoard().flatMap((row, y) =>
          row.map((color, x) => ({ x, y, color }))
        )
      })
    ).toBe(false);
    expect(
      isMatchThreeEvent({
        schemaVersion: 1,
        kind: "cells-cleared",
        depth: 1,
        cells: [
          { x: 1, y: 0, color: "red" },
          { x: 0, y: 0, color: "red" }
        ]
      })
    ).toBe(false);
    expect(
      isMatchThreeEvent({
        schemaVersion: 1,
        kind: "pieces-fallen",
        depth: 1,
        movements: [
          {
            color: "red",
            from: { x: 0, y: 2 },
            to: { x: 0, y: 1 }
          }
        ]
      })
    ).toBe(false);
    expect(
      isMatchThreeEvent({
        schemaVersion: 1,
        kind: "swap-committed",
        from: { x: 0, y: 0, color: "red" },
        to: { x: 1, y: 0, color: "red" }
      })
    ).toBe(false);
    expect(
      isMatchThreeEvent({
        schemaVersion: 1,
        kind: "board-stabilized",
        board: crossBoard(),
        score: 0,
        movesRemaining: 1
      })
    ).toBe(false);

    expect(
      isMatchThreeEvent({
        schemaVersion: 1,
        kind: "cells-cleared",
        depth: 1,
        cells: [
          { x: 0, y: 0, color: "red" },
          { x: 1, y: 0, color: "orange" },
          { x: 2, y: 0, color: "yellow" }
        ]
      })
    ).toBe(false);
    expect(
      isMatchThreeEvent({
        schemaVersion: 1,
        kind: "pieces-refilled",
        depth: 1,
        cells: [
          { x: 0, y: 7, color: "red" },
          { x: 1, y: 7, color: "orange" },
          { x: 2, y: 7, color: "yellow" }
        ]
      })
    ).toBe(false);
    expect(
      isMatchThreeEvent({
        schemaVersion: 1,
        kind: "pieces-fallen",
        depth: 1,
        movements: [
          {
            color: "red",
            from: { x: 0, y: 1 },
            to: { x: 0, y: 6 }
          },
          {
            color: "orange",
            from: { x: 0, y: 0 },
            to: { x: 0, y: 7 }
          }
        ]
      })
    ).toBe(false);
    expect(
      isMatchThreeEvent({
        schemaVersion: 1,
        kind: "score-changed",
        depth: 1,
        delta: 1,
        total: 1
      })
    ).toBe(false);
    expect(
      isMatchThreeEvent({
        schemaVersion: 1,
        kind: "score-changed",
        depth: 2,
        delta: 100,
        total: 160
      })
    ).toBe(true);
  });
});
