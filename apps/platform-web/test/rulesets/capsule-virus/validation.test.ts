import { describe, expect, test } from "bun:test";
import {
  createInitialCapsuleVirusScheduler,
  createInitialCapsuleVirusState,
  isCapsuleVirusCommand,
  isCapsuleVirusConfig,
  isCapsuleVirusEvent,
  isCapsuleVirusSchedulerPayload,
  isCapsuleVirusSchedulerState,
  isCapsuleVirusState,
  snapshotCapsuleVirusConfig,
  snapshotCapsuleVirusEvent,
  validateCapsuleVirusState,
  type CapsuleVirusConfig,
  type CapsuleVirusEvent
} from "../../../src/rulesets/capsule-virus";
import { emptyBoard, placeLinkedPair, stateFixture, virus } from "./fixtures";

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

const spawnedEvent: CapsuleVirusEvent = {
  schemaVersion: 1,
  kind: "capsule-spawned",
  capsuleIndex: 0,
  orientation: 0,
  origin: { x: 3, y: 0 },
  colors: ["red", "blue"],
  cells: [
    { id: "capsule:0:a", slot: "a", color: "red", x: 3, y: 0 },
    { id: "capsule:0:b", slot: "b", color: "blue", x: 4, y: 0 }
  ]
};
const movedEvent: CapsuleVirusEvent = {
  schemaVersion: 1,
  kind: "capsule-moved",
  capsuleIndex: 0,
  cause: "move",
  fromOrigin: { x: 3, y: 1 },
  toOrigin: { x: 2, y: 1 },
  fromCells: [
    { id: "capsule:0:a", slot: "a", color: "red", x: 3, y: 1 },
    { id: "capsule:0:b", slot: "b", color: "blue", x: 4, y: 1 }
  ],
  toCells: [
    { id: "capsule:0:a", slot: "a", color: "red", x: 2, y: 1 },
    { id: "capsule:0:b", slot: "b", color: "blue", x: 3, y: 1 }
  ]
};
const rotatedEvent: CapsuleVirusEvent = {
  schemaVersion: 1,
  kind: "capsule-rotated",
  capsuleIndex: 0,
  direction: "clockwise",
  fromOrientation: 0,
  toOrientation: 1,
  fromOrigin: { x: 3, y: 1 },
  toOrigin: { x: 3, y: 1 },
  kick: { x: 0, y: 0 },
  fromCells: [
    { id: "capsule:0:a", slot: "a", color: "red", x: 3, y: 1 },
    { id: "capsule:0:b", slot: "b", color: "blue", x: 4, y: 1 }
  ],
  toCells: [
    { id: "capsule:0:a", slot: "a", color: "red", x: 3, y: 1 },
    { id: "capsule:0:b", slot: "b", color: "blue", x: 3, y: 2 }
  ]
};
const lockedEvent: CapsuleVirusEvent = {
  schemaVersion: 1,
  kind: "capsule-locked",
  capsuleIndex: 0,
  cells: [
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
  ]
};
const severedEvent: CapsuleVirusEvent = {
  schemaVersion: 1,
  kind: "links-severed",
  depth: 1,
  links: [
    {
      survivor: {
        id: "capsule:0:b",
        kind: "capsule",
        color: "blue",
        partnerId: null,
        x: 4,
        y: 6
      },
      clearedId: "capsule:0:a"
    }
  ]
};
const gravityEvent: CapsuleVirusEvent = {
  schemaVersion: 1,
  kind: "gravity-applied",
  depth: 1,
  wave: 1,
  movements: [
    {
      id: "capsule:0:a",
      color: "red",
      partnerId: "capsule:0:b",
      from: { x: 1, y: 5 },
      to: { x: 1, y: 6 }
    },
    {
      id: "capsule:0:b",
      color: "blue",
      partnerId: "capsule:0:a",
      from: { x: 2, y: 5 },
      to: { x: 2, y: 6 }
    }
  ]
};

describe("capsule-virus strict hostile config, command, and scheduler schemas", () => {
  test("captures the exact default config and rejects unknown, accessor, and proxy fields", () => {
    const config: CapsuleVirusConfig = {
      schemaVersion: 1,
      initialViruses: [{ id: "virus:0", color: "red", x: 0, y: 15 }]
    };
    expect(snapshotCapsuleVirusConfig(config)).toEqual(config);
    expect(isCapsuleVirusConfig({ ...config, extra: true })).toBe(false);
    expect(
      isCapsuleVirusConfig(
        Object.defineProperty({}, "schemaVersion", {
          enumerable: true,
          get() {
            throw new Error("must not execute");
          }
        })
      )
    ).toBe(false);
    expect(
      isCapsuleVirusConfig(
        new Proxy(config, {
          ownKeys() {
            throw new Error("hostile");
          }
        })
      )
    ).toBe(false);
  });

  test("rejects malformed commands, sparse arrays, payloads, and scheduler metadata", () => {
    expect(
      isCapsuleVirusCommand({ schemaVersion: 1, kind: "move", deltaX: 0 })
    ).toBe(false);
    expect(
      isCapsuleVirusCommand({ schemaVersion: 1, kind: "hard-drop", extra: 1 })
    ).toBe(false);
    expect(
      isCapsuleVirusSchedulerPayload({ schemaVersion: 1, kind: "gravity" })
    ).toBe(true);
    expect(
      isCapsuleVirusSchedulerPayload({ schemaVersion: 1, kind: "resolve" })
    ).toBe(false);
    const scheduler = createInitialCapsuleVirusScheduler();
    expect(isCapsuleVirusSchedulerState(scheduler)).toBe(true);
    expect(
      isCapsuleVirusSchedulerState({
        ...scheduler,
        items: [{ ...scheduler.items[0], priority: 0 }]
      })
    ).toBe(false);
    const sparse = Array(1);
    expect(
      isCapsuleVirusSchedulerState({ nextSequence: 1, items: sparse })
    ).toBe(false);
  });
});

describe("capsule-virus strict restored state invariants", () => {
  test("ties generation, suffix length, and next capsule index exactly", () => {
    const board = emptyBoard();
    board[15]![7] = virus(0, "blue");
    const valid = stateFixture({
      board,
      active: {
        capsuleIndex: 0,
        orientation: 0,
        origin: { x: 3, y: 0 },
        colors: ["red", "blue"]
      },
      bag: EIGHT_PAIR_REMAINDER,
      generation: 1,
      nextCapsuleIndex: 1
    });
    expect(isCapsuleVirusState(valid)).toBe(true);
    expect(isCapsuleVirusState({ ...valid, nextCapsuleIndex: 2 })).toBe(false);
    expect(
      isCapsuleVirusState({
        ...valid,
        bag: { generation: 0, remaining: EIGHT_PAIR_REMAINDER }
      })
    ).toBe(false);
    expect(
      isCapsuleVirusState({
        ...valid,
        bag: {
          generation: Math.floor(Number.MAX_SAFE_INTEGER / 9) + 1,
          remaining: []
        }
      })
    ).toBe(false);
  });

  test("rejects duplicate, dangling, asymmetric, non-adjacent, and unresolved links", () => {
    const board = emptyBoard();
    board[15]![7] = virus(0, "blue");
    placeLinkedPair(board, 0, [1, 10], [2, 10], ["red", "yellow"]);
    const valid = stateFixture({
      board,
      active: null,
      bag: EIGHT_PAIR_REMAINDER,
      generation: 1,
      nextCapsuleIndex: 1,
      status: "lost"
    });
    expect(() => validateCapsuleVirusState(valid)).not.toThrow();
    const asymmetric = valid.board.map(row => [...row]);
    asymmetric[10]![2] = { ...asymmetric[10]![2]!, partnerId: null };
    expect(isCapsuleVirusState({ ...valid, board: asymmetric })).toBe(false);
    const nonAdjacent = valid.board.map(row => [...row]);
    nonAdjacent[10]![2] = null;
    nonAdjacent[12]![2] = valid.board[10]![2];
    expect(isCapsuleVirusState({ ...valid, board: nonAdjacent })).toBe(false);
    const duplicate = valid.board.map(row => [...row]);
    duplicate[9]![0] = duplicate[10]![1];
    expect(isCapsuleVirusState({ ...valid, board: duplicate })).toBe(false);
  });

  test("rejects unstable boards, wrong counts, collisions, -0, and overflow", () => {
    const initial = createInitialCapsuleVirusState();
    expect(isCapsuleVirusState({ ...initial, virusCount: 11 })).toBe(false);
    expect(isCapsuleVirusState({ ...initial, nextCapsuleIndex: -0 })).toBe(
      false
    );
    const board = initial.board.map(row => [...row]);
    for (let x = 0; x < 4; x += 1) board[0]![x] = virus(20 + x, "red");
    expect(isCapsuleVirusState({ ...initial, board, virusCount: 16 })).toBe(
      false
    );
  });
});

describe("capsule-virus event cross-field identity and canonical ordering", () => {
  test("accepts literal canonical spawn, move, rotate, lock, sever, clear, and gravity events", () => {
    for (const event of [
      spawnedEvent,
      movedEvent,
      rotatedEvent,
      lockedEvent,
      severedEvent,
      gravityEvent,
      {
        schemaVersion: 1,
        kind: "cells-cleared",
        depth: 1,
        cells: [0, 1, 2, 3].map(x => ({
          id: `virus:${x}`,
          kind: "virus" as const,
          color: "red" as const,
          partnerId: null,
          x,
          y: 8
        })),
        virusesCleared: 4,
        virusesRemaining: 2
      } satisfies CapsuleVirusEvent
    ]) {
      expect(isCapsuleVirusEvent(event)).toBe(true);
      expect(Object.isFrozen(snapshotCapsuleVirusEvent(event))).toBe(true);
    }
  });

  test("rejects contradictory spawn, movement, rotation, and lock payloads", () => {
    expect(
      isCapsuleVirusEvent({ ...spawnedEvent, origin: { x: 4, y: 0 } })
    ).toBe(false);
    expect(
      isCapsuleVirusEvent({
        ...movedEvent,
        toCells: [
          movedEvent.toCells[0],
          { ...movedEvent.toCells[1], color: "yellow" }
        ]
      })
    ).toBe(false);
    expect(
      isCapsuleVirusEvent({
        ...rotatedEvent,
        kick: { x: 1, y: 0 }
      })
    ).toBe(false);
    expect(isCapsuleVirusEvent({ ...lockedEvent, capsuleIndex: 1 })).toBe(
      false
    );
  });

  test("rejects non-reciprocal, duplicate, and noncanonical sever/gravity facts", () => {
    expect(
      isCapsuleVirusEvent({
        ...severedEvent,
        links: [{ ...severedEvent.links[0]!, clearedId: "capsule:1:a" }]
      })
    ).toBe(false);
    expect(
      isCapsuleVirusEvent({
        ...gravityEvent,
        movements: [gravityEvent.movements[1]!, gravityEvent.movements[0]!]
      })
    ).toBe(false);
    expect(
      isCapsuleVirusEvent({
        ...gravityEvent,
        movements: [gravityEvent.movements[0]!]
      })
    ).toBe(false);
    expect(
      isCapsuleVirusEvent({
        ...gravityEvent,
        movements: [
          gravityEvent.movements[0]!,
          { ...gravityEvent.movements[1]!, partnerId: null }
        ]
      })
    ).toBe(false);
  });

  test("rejects hostile event accessors without invoking authority callbacks", () => {
    const hostile = Object.defineProperty({}, "kind", {
      enumerable: true,
      get() {
        throw new Error("hostile event");
      }
    });
    expect(isCapsuleVirusEvent(hostile)).toBe(false);
  });
});
