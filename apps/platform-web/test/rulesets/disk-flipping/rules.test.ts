import { describe, expect, test } from "bun:test";
import {
  canonicalHash,
  command,
  createRngState,
  createSession,
  replay
} from "@meshwork/core";
import * as diskFlippingPublic from "../../../src/rulesets/disk-flipping";
import {
  DISK_FLIPPING_APPROVAL,
  createInitialDiskFlippingState,
  createPlacementCommand,
  listLegalMoves,
  resolveDiskFlippingRules,
  type DiskFlippingApproval,
  type DiskFlippingCell,
  type DiskFlippingCommand,
  type DiskFlippingDirection,
  type DiskFlippingEvent,
  type DiskFlippingState
} from "../../../src/rulesets/disk-flipping";
import {
  createDeterministicFullGameFixture,
  createHostileSemanticStates,
  filledBoard,
  stateFromRows
} from "./fixtures";

const FULL_GAME_SNAPSHOT_HASH =
  "1b9f7bf83968f099012a6503d7d663262dea1c1ae29a908979dd18d23d821579";
const FULL_GAME_REVISION_HASH =
  "190bad3e376ff2c93ccdc68a316dbb43d4a452921bb4816a792e4172337df333";
const FULL_GAME_TRANSCRIPT_HASH =
  "b88353ed361b543d039a53ca803c8fa6863e40f5ec40140fe77116641c106d6a";

const DIRECTION_FIXTURES: readonly Readonly<{
  direction: DiskFlippingDirection;
  adjacent: readonly [number, number];
  anchor: readonly [number, number];
}>[] = [
  { direction: "N", adjacent: [3, 2], anchor: [3, 1] },
  { direction: "E", adjacent: [4, 3], anchor: [5, 3] },
  { direction: "S", adjacent: [3, 4], anchor: [3, 5] },
  { direction: "W", adjacent: [2, 3], anchor: [1, 3] },
  { direction: "NE", adjacent: [4, 2], anchor: [5, 1] },
  { direction: "SE", adjacent: [4, 4], anchor: [5, 5] },
  { direction: "SW", adjacent: [2, 4], anchor: [1, 5] },
  { direction: "NW", adjacent: [2, 2], anchor: [1, 1] }
];

function emptyBoard(): DiskFlippingCell[][] {
  return filledBoard(null);
}

function transition(state: DiskFlippingState, value: unknown) {
  const rules = resolveDiskFlippingRules(DISK_FLIPPING_APPROVAL);
  const session = createSession({
    initialState: state,
    rng: createRngState(0x475231),
    rules
  });
  return {
    session,
    result: session.transition(command(0, value as DiskFlippingCommand))
  };
}

function cloneApproval(): DiskFlippingApproval {
  return {
    ...DISK_FLIPPING_APPROVAL,
    schemas: { ...DISK_FLIPPING_APPROVAL.schemas },
    metadata: {
      ...DISK_FLIPPING_APPROVAL.metadata,
      closureFiles: [...DISK_FLIPPING_APPROVAL.metadata.closureFiles]
    }
  };
}

describe("disk-flipping canonical capture", () => {
  for (const fixture of DIRECTION_FIXTURES) {
    test(`captures ${fixture.direction}`, () => {
      const board = emptyBoard();
      board[fixture.adjacent[1]]![fixture.adjacent[0]] = "light";
      board[fixture.anchor[1]]![fixture.anchor[0]] = "dark";
      const { result } = transition(
        stateFromRows(board),
        createPlacementCommand("dark", 3, 3)
      );
      expect(result.accepted).toBe(true);
      if (!result.accepted) return;
      expect(result.events.map(event => event.event)).toEqual([
        { schemaVersion: 1, kind: "placed", player: "dark", x: 3, y: 3 },
        {
          schemaVersion: 1,
          kind: "flipped",
          player: "dark",
          direction: fixture.direction,
          cells: [{ x: fixture.adjacent[0], y: fixture.adjacent[1] }]
        },
        { schemaVersion: 1, kind: "passed", player: "light" },
        {
          schemaVersion: 1,
          kind: "finished",
          result: { dark: 3, light: 0, winner: "dark" }
        }
      ]);
    });
  }

  test("orders cells within a captured ray nearest-to-farthest", () => {
    const board = emptyBoard();
    board[2]![3] = "light";
    board[1]![3] = "light";
    board[0]![3] = "dark";
    const { result } = transition(
      stateFromRows(board),
      createPlacementCommand("dark", 3, 3)
    );
    expect(result.accepted).toBe(true);
    if (!result.accepted) return;
    const flip = result.events
      .map(event => event.event)
      .find(event => event.kind === "flipped");
    expect(flip).toMatchObject({
      direction: "N",
      cells: [
        { x: 3, y: 2 },
        { x: 3, y: 1 }
      ]
    });
  });

  test("emits three captured rays in canonical direction order", () => {
    const board = emptyBoard();
    for (const fixture of DIRECTION_FIXTURES.filter(({ direction }) =>
      ["N", "E", "SW"].includes(direction)
    )) {
      board[fixture.adjacent[1]]![fixture.adjacent[0]] = "light";
      board[fixture.anchor[1]]![fixture.anchor[0]] = "dark";
    }
    const { result } = transition(
      stateFromRows(board),
      createPlacementCommand("dark", 3, 3)
    );
    expect(result.accepted).toBe(true);
    if (!result.accepted) return;
    expect(
      result.events
        .map(event => event.event)
        .filter(
          (event): event is Extract<DiskFlippingEvent, { kind: "flipped" }> =>
            event.kind === "flipped"
        )
        .map(event => event.direction)
    ).toEqual(["N", "E", "SW"]);
  });

  test("derives initial legal moves in row-major order", () => {
    expect(listLegalMoves(createInitialDiskFlippingState())).toEqual([
      { x: 3, y: 2 },
      { x: 2, y: 3 },
      { x: 5, y: 4 },
      { x: 4, y: 5 }
    ]);
  });
});

describe("disk-flipping rejection and immutability", () => {
  test("rejects non-capturing, occupied, malformed, stale, and post-terminal commands", () => {
    expect(
      transition(
        createInitialDiskFlippingState(),
        createPlacementCommand("dark", 0, 0)
      ).result
    ).toMatchObject({ accepted: false, reason: "non-capturing-move" });
    expect(
      transition(
        createInitialDiskFlippingState(),
        createPlacementCommand("dark", 3, 3)
      ).result
    ).toMatchObject({ accepted: false, reason: "occupied-cell" });
    expect(
      transition(createInitialDiskFlippingState(), {
        schemaVersion: 1,
        kind: "place",
        player: "dark",
        x: 3,
        y: 2,
        extra: true
      }).result
    ).toMatchObject({ accepted: false, reason: "malformed-command" });
    expect(
      transition(
        createInitialDiskFlippingState(),
        createPlacementCommand("light", 3, 2)
      ).result
    ).toMatchObject({ accepted: false, reason: "stale-player" });

    const terminalBoard = filledBoard("dark");
    const terminal: DiskFlippingState = {
      schemaVersion: 1,
      board: terminalBoard,
      activePlayer: null,
      status: "finished",
      result: { dark: 64, light: 0, winner: "dark" }
    };
    expect(
      transition(terminal, createPlacementCommand("dark", 0, 0)).result
    ).toMatchObject({ accepted: false, reason: "game-finished" });
  });

  test("rejects semantically impossible snapshots before applying a transition", () => {
    for (const state of createHostileSemanticStates()) {
      expect(() =>
        transition(state, createPlacementCommand("dark", 0, 0))
      ).toThrow("Invalid disk-flipping state schema");
    }
  });

  test("keeps state and RNG unchanged on rejection", () => {
    const { session, result } = transition(
      createInitialDiskFlippingState(),
      createPlacementCommand("dark", 0, 0)
    );
    expect(result.accepted).toBe(false);
    expect(session.revision.number).toBe(0);
    expect(session.revision.state).toEqual(createInitialDiskFlippingState());
    expect(session.revision.rng).toEqual(createRngState(0x475231));
  });

  test("freezes commands and accepted boundary data", () => {
    const commandValue = createPlacementCommand("dark", 3, 2);
    const { result } = transition(
      createInitialDiskFlippingState(),
      commandValue
    );
    expect(Object.isFrozen(commandValue)).toBe(true);
    expect(result.accepted).toBe(true);
    if (!result.accepted) return;
    expect(Object.isFrozen(result.current.state)).toBe(true);
    expect(Object.isFrozen(result.current.state.board)).toBe(true);
    expect(result.current.state.board.every(Object.isFrozen)).toBe(true);
    expect(result.events.every(event => Object.isFrozen(event.event))).toBe(
      true
    );
  });
});

describe("disk-flipping passes and terminal scoring", () => {
  test("automatically forces a pass while the mover retains a legal move", () => {
    const board = filledBoard("dark");
    board[0]![0] = null;
    board[0]![1] = "light";
    board[2]![0] = null;
    board[2]![1] = "light";
    const { result } = transition(
      stateFromRows(board),
      createPlacementCommand("dark", 0, 0)
    );
    expect(result.accepted).toBe(true);
    if (!result.accepted) return;
    expect(result.events.map(event => event.event.kind)).toEqual([
      "placed",
      "flipped",
      "passed"
    ]);
    expect(result.current.state).toMatchObject({
      status: "playing",
      activePlayer: "dark",
      result: null
    });
    expect(listLegalMoves(result.current.state)).toContainEqual({
      x: 0,
      y: 2
    });
  });

  test("ends on a double-pass with an unfilled board", () => {
    const board = filledBoard("dark");
    board[0]![0] = null;
    board[0]![1] = "light";
    board[7]![7] = null;
    const { result } = transition(
      stateFromRows(board),
      createPlacementCommand("dark", 0, 0)
    );
    expect(result.accepted).toBe(true);
    if (!result.accepted) return;
    expect(result.events.map(event => event.event.kind)).toEqual([
      "placed",
      "flipped",
      "passed",
      "finished"
    ]);
    expect(result.current.state.result).toEqual({
      dark: 63,
      light: 0,
      winner: "dark"
    });
  });

  test("ends and scores a full board", () => {
    const board = filledBoard("dark");
    board[0]![0] = null;
    board[0]![1] = "light";
    const { result } = transition(
      stateFromRows(board),
      createPlacementCommand("dark", 0, 0)
    );
    expect(result.accepted).toBe(true);
    if (!result.accepted) return;
    expect(result.events.map(event => event.event.kind)).toEqual([
      "placed",
      "flipped",
      "finished"
    ]);
    expect(result.current.state.result).toEqual({
      dark: 64,
      light: 0,
      winner: "dark"
    });
  });
});

describe("disk-flipping approval and deterministic replay", () => {
  test("exposes rules only through exact approval resolution", () => {
    expect("diskFlippingRules" in diskFlippingPublic).toBe(false);
    expect(Object.isFrozen(DISK_FLIPPING_APPROVAL)).toBe(true);
    expect(resolveDiskFlippingRules(DISK_FLIPPING_APPROVAL)).toBe(
      resolveDiskFlippingRules(DISK_FLIPPING_APPROVAL)
    );
    for (const altered of [
      {
        ...cloneApproval(),
        implementationId: "meshwork.rules.disk-flipping.other"
      },
      { ...cloneApproval(), implementationDigest: "sha256:altered" },
      {
        ...cloneApproval(),
        schemas: { ...cloneApproval().schemas, event: "schema:altered:v1" }
      },
      {
        ...cloneApproval(),
        metadata: { ...cloneApproval().metadata, closureFiles: ["rules.ts"] }
      }
    ]) {
      expect(() =>
        resolveDiskFlippingRules(altered as DiskFlippingApproval)
      ).toThrow("Disk-flipping rules approval mismatch");
    }
  });

  test("pointer-derived logical coordinates produce the identical command", () => {
    const cellSize = 75;
    const pointerX = 4 * cellSize + 20;
    const pointerY = 5 * cellSize + 10;
    const derived = createPlacementCommand(
      "dark",
      Math.floor(pointerX / cellSize),
      Math.floor(pointerY / cellSize)
    );
    expect(derived).toEqual(createPlacementCommand("dark", 4, 5));
  });

  test("replays the complete deterministic legal-game transcript exactly", () => {
    const first = createDeterministicFullGameFixture();
    const second = createDeterministicFullGameFixture();
    expect(first.commands).toEqual(second.commands);
    expect(first.session.revision.state.status).toBe("finished");
    expect(second.session.snapshot()).toEqual(first.session.snapshot());
    expect(canonicalHash(second.session.transcript())).toBe(
      canonicalHash(first.session.transcript())
    );
    expect(first.commands).toHaveLength(60);
    expect(first.session.revision.state.result).toEqual({
      dark: 19,
      light: 45,
      winner: "light"
    });
    expect(first.session.snapshot().hash).toBe(FULL_GAME_SNAPSHOT_HASH);
    expect(first.session.revision.hash).toBe(FULL_GAME_REVISION_HASH);
    expect(canonicalHash(first.session.transcript())).toBe(
      FULL_GAME_TRANSCRIPT_HASH
    );

    const restored = replay(
      first.session.transcript(),
      resolveDiskFlippingRules(DISK_FLIPPING_APPROVAL)
    );
    expect(restored.snapshot()).toEqual(first.session.snapshot());
    expect(restored.transcript()).toEqual(first.session.transcript());
  });
});
