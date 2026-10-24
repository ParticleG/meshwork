import { describe, expect, test } from "bun:test";
import {
  canonicalHash,
  command,
  hexLocationId,
  squareLocationId
} from "@meshwork/core";
import {
  createInitialMicroTacticsState,
  findMovementPath,
  isMicroTacticsConfig,
  isMicroTacticsState,
  listEffectTargets,
  listReachableLocations,
  validateMicroTacticsConfig,
  validateMicroTacticsState,
  type MicroTacticsEvent,
  type MicroTacticsState
} from "../../../src/rulesets/micro-tactics";
import {
  createSquareProjection,
  type SquareProjection
} from "../../../src/renderer/pixi/square-projection";
import {
  axialHexRadius2Config,
  deterministicCommandInputs,
  effectOrderingVictoryCommands,
  effectOrderingVictoryConfig,
  finishedDrawStateFixture,
  finishedVictoryStateFixture,
  graphEqualPathConfig,
  microTacticsSessionFixture,
  phaseLegalityStates,
  shuffledTopologyEquivalentConfig,
  squareProjectionProofConfig,
  terrainOccupancyConfig,
  weightedDisconnectedConfig
} from "./fixtures";

const hex = (q: number, r: number) => hexLocationId({ q, r });
const square = (x: number, y: number) => squareLocationId({ x, y });

function expectValidConfig(config: unknown): void {
  expect(isMicroTacticsConfig(config)).toBe(true);
  expect(() => validateMicroTacticsConfig(config)).not.toThrow();
}

function expectValidState(state: unknown): asserts state is MicroTacticsState {
  expect(isMicroTacticsState(state)).toBe(true);
  expect(() => validateMicroTacticsState(state)).not.toThrow();
}

function queries(
  state: MicroTacticsState,
  unitId: string,
  effectId: string,
  destinationId: string
) {
  return {
    path: findMovementPath(state, unitId, destinationId),
    reachable: listReachableLocations(state, unitId),
    targets: listEffectTargets(state, unitId, effectId)
  };
}

const fixedConfigs = [
  axialHexRadius2Config,
  shuffledTopologyEquivalentConfig,
  graphEqualPathConfig,
  weightedDisconnectedConfig,
  terrainOccupancyConfig,
  effectOrderingVictoryConfig,
  squareProjectionProofConfig
] as const;

describe("micro-tactics fixed fixtures", () => {
  test("validates every fixed config and every fixed initial, phase, and terminal state", () => {
    for (const config of fixedConfigs) {
      expectValidConfig(config);
      expectValidState(createInitialMicroTacticsState(config));
    }

    for (const phase of ["select", "move", "act", "end-turn"] as const) {
      const state = phaseLegalityStates[phase];
      expectValidState(state);
      expect(state.phase).toBe(phase);
      expect(state.activeUnitId).toBe(
        phase === "select" ? null : "alpha-scout"
      );
      expect(findMovementPath(state, "alpha-scout", hex(-2, 1))).toEqual({
        path: [hex(-2, 0), hex(-2, 1)],
        cost: 1
      });
      expect(listEffectTargets(state, "alpha-scout", "strike")).toEqual([
        { locationId: hex(2, 0), targetUnitIds: ["beta-guard"] }
      ]);
    }

    const victory = finishedVictoryStateFixture();
    expectValidState(victory);
    expect(victory).toMatchObject({
      status: "finished",
      phase: "select",
      activePlayerId: null,
      activeUnitId: null,
      occupancy: [{ locationId: hex(-2, 0), unitId: "alpha-scout" }],
      result: { kind: "victory", winnerPlayerId: "alpha" }
    });
    expect(listEffectTargets(victory, "alpha-scout", "strike")).toEqual([]);
    expect(findMovementPath(victory, "beta-guard", hex(0, 0))).toBeNull();

    const draw = finishedDrawStateFixture();
    expectValidState(draw);
    expect(draw).toMatchObject({
      status: "finished",
      phase: "select",
      activePlayerId: null,
      activeUnitId: null,
      occupancy: [],
      result: { kind: "draw" }
    });
    expect(listReachableLocations(draw, "alpha-scout")).toEqual([]);
    expect(listEffectTargets(draw, "beta-guard", "strike")).toEqual([]);
  });

  test("constructs shuffled hex input as the same state and the same three query outputs", () => {
    const canonical = createInitialMicroTacticsState(axialHexRadius2Config);
    const shuffled = createInitialMicroTacticsState(
      shuffledTopologyEquivalentConfig
    );
    const canonicalQueries = queries(
      canonical,
      "alpha-scout",
      "strike",
      hex(0, 1)
    );
    const shuffledQueries = queries(
      shuffled,
      "alpha-scout",
      "strike",
      hex(0, 1)
    );

    expect(shuffled).toEqual(canonical);
    expect(shuffledQueries).toEqual(canonicalQueries);
    expect(canonicalQueries.path).toEqual({
      path: [hex(-2, 0), hex(-2, 1), hex(-1, 1), hex(0, 1)],
      cost: 3
    });
    expect(canonicalQueries.targets).toEqual([
      { locationId: hex(2, 0), targetUnitIds: ["beta-guard"] }
    ]);
    expect(canonicalQueries.reachable).toContainEqual({
      locationId: hex(0, 1),
      path: [hex(-2, 0), hex(-2, 1), hex(-1, 1), hex(0, 1)],
      cost: 3
    });
  });

  test("chooses the exact equal path and accounts for graph edge, terrain, and disconnection costs", () => {
    const equal = createInitialMicroTacticsState(graphEqualPathConfig);
    expect(findMovementPath(equal, "alpha-runner", "d-goal")).toEqual({
      path: ["a-start", "b-upper", "d-goal"],
      cost: 2
    });
    expect(findMovementPath(equal, "alpha-runner", "z-island")).toBeNull();
    expect(listReachableLocations(equal, "alpha-runner")).toEqual([
      { locationId: "b-upper", cost: 1, path: ["a-start", "b-upper"] },
      { locationId: "c-lower", cost: 1, path: ["a-start", "c-lower"] },
      { locationId: "d-goal", cost: 2, path: ["a-start", "b-upper", "d-goal"] }
    ]);

    const weighted = createInitialMicroTacticsState(weightedDisconnectedConfig);
    expect(findMovementPath(weighted, "alpha-pathfinder", "d-goal")).toEqual({
      path: ["a-origin", "b-cheap", "d-goal"],
      cost: 4
    });
    expect(
      findMovementPath(weighted, "alpha-pathfinder", "z-disconnected")
    ).toBeNull();
    expect(listReachableLocations(weighted, "alpha-pathfinder")).toEqual([
      { locationId: "b-cheap", cost: 2, path: ["a-origin", "b-cheap"] },
      { locationId: "c-heavy", cost: 4, path: ["a-origin", "c-heavy"] },
      { locationId: "d-goal", cost: 4, path: ["a-origin", "b-cheap", "d-goal"] }
    ]);
  });

  test("blocks walls and occupied cells and returns the exact detours around each", () => {
    const state = createInitialMicroTacticsState(terrainOccupancyConfig);

    expect(findMovementPath(state, "alpha-mover", hex(-1, 0))).toBeNull();
    expect(findMovementPath(state, "alpha-mover", hex(-1, 1))).toBeNull();
    expect(findMovementPath(state, "alpha-mover", hex(0, -1))).toBeNull();
    expect(findMovementPath(state, "alpha-mover", hex(0, 1))).toEqual({
      path: [hex(-2, 0), hex(-2, 1), hex(-2, 2), hex(-1, 2), hex(0, 1)],
      cost: 4
    });
    expect(findMovementPath(state, "alpha-mover", hex(1, -1))).toEqual({
      path: [hex(-2, 0), hex(-1, -1), hex(0, -2), hex(1, -2), hex(1, -1)],
      cost: 4
    });
  });

  test("exposes the exact barrage target set and applies effects in canonical target order to victory", () => {
    const initial = createInitialMicroTacticsState(effectOrderingVictoryConfig);
    expect(listEffectTargets(initial, "alpha-caster", "barrage")).toEqual([
      { locationId: "a-origin", targetUnitIds: ["beta-center"] },
      {
        locationId: "b-center",
        targetUnitIds: ["beta-center", "beta-east", "beta-west"]
      }
    ]);

    const session = microTacticsSessionFixture(initial);
    let effectEvents: readonly MicroTacticsEvent[] = [];
    for (const input of deterministicCommandInputs(
      effectOrderingVictoryCommands
    )) {
      const result = session.transition(input);
      expect(result.accepted).toBe(true);
      if (result.accepted)
        effectEvents = result.events.map(entry => entry.event);
    }

    expect(
      effectEvents
        .filter(
          (
            event
          ): event is Extract<MicroTacticsEvent, { kind: "effect-applied" }> =>
            event.kind === "effect-applied"
        )
        .map(event => [
          event.stepIndex,
          event.targetLocationId,
          event.affectedLocationId,
          event.targetUnitId,
          event.amount,
          event.hpBefore,
          event.hpAfter
        ])
    ).toEqual([
      [0, "b-center", "b-center", "beta-center", 1, 3, 2],
      [0, "b-center", "c-east", "beta-east", 1, 3, 2],
      [0, "b-center", "d-west", "beta-west", 1, 3, 2],
      [1, "b-center", "b-center", "beta-center", 2, 2, 0],
      [1, "b-center", "c-east", "beta-east", 2, 2, 0],
      [1, "b-center", "d-west", "beta-west", 2, 2, 0]
    ]);
    expect(effectEvents.map(event => event.kind)).toEqual([
      "effect-applied",
      "effect-applied",
      "effect-applied",
      "effect-applied",
      "unit-defeated",
      "effect-applied",
      "unit-defeated",
      "effect-applied",
      "unit-defeated",
      "game-finished"
    ]);
    expectValidState(session.revision.state);
    expect(session.revision.state).toMatchObject({
      status: "finished",
      activePlayerId: null,
      activeUnitId: null,
      occupancy: [{ locationId: "a-origin", unitId: "alpha-caster" }],
      result: { kind: "victory", winnerPlayerId: "alpha" }
    });
  });

  test("keeps square projection labels outside identical authoritative state, queries, and hashes", () => {
    const capture = (presentationLabels: readonly string[]) =>
      presentationLabels.map(presentationLabel => {
        const state = createInitialMicroTacticsState(
          squareProjectionProofConfig
        );
        expect("projection" in state).toBe(false);
        expect("projectionLabel" in state).toBe(false);
        return {
          presentationLabel,
          authoritative: {
            state,
            queries: queries(state, "alpha-square", "strike", square(3, 0)),
            hash: canonicalHash(state)
          }
        };
      });

    const cameraLoop = capture(["camera-north", "camera-south"]);
    const rendererLoop = capture(["renderer-flat", "renderer-angled"]);
    const cameraAuthoritative = cameraLoop.map(entry => entry.authoritative);
    const rendererAuthoritative = rendererLoop.map(
      entry => entry.authoritative
    );

    expect(cameraLoop.map(entry => entry.presentationLabel)).toEqual([
      "camera-north",
      "camera-south"
    ]);
    expect(rendererLoop.map(entry => entry.presentationLabel)).toEqual([
      "renderer-flat",
      "renderer-angled"
    ]);
    expect(cameraAuthoritative[0]).toEqual(cameraAuthoritative[1]);
    expect(rendererAuthoritative[0]).toEqual(rendererAuthoritative[1]);
    expect(rendererAuthoritative).toEqual(cameraAuthoritative);
    expect(cameraAuthoritative[0]!.queries.path).toEqual({
      path: [
        square(0, 1),
        square(0, 0),
        square(1, 0),
        square(2, 0),
        square(3, 0)
      ],
      cost: 4
    });
    expect(cameraAuthoritative[0]!.queries.targets).toEqual([
      { locationId: square(3, 1), targetUnitIds: ["beta-square"] }
    ]);
    expect(cameraAuthoritative[0]!.queries.reachable).toEqual([
      { locationId: square(0, 0), cost: 1, path: [square(0, 1), square(0, 0)] },
      {
        locationId: square(1, 0),
        cost: 2,
        path: [square(0, 1), square(0, 0), square(1, 0)]
      },
      {
        locationId: square(2, 0),
        cost: 3,
        path: [square(0, 1), square(0, 0), square(1, 0), square(2, 0)]
      },
      {
        locationId: square(3, 0),
        cost: 4,
        path: [
          square(0, 1),
          square(0, 0),
          square(1, 0),
          square(2, 0),
          square(3, 0)
        ]
      },
      { locationId: square(1, 1), cost: 2, path: [square(0, 1), square(1, 1)] },
      { locationId: square(0, 2), cost: 1, path: [square(0, 1), square(0, 2)] },
      {
        locationId: square(1, 2),
        cost: 2,
        path: [square(0, 1), square(0, 2), square(1, 2)]
      },
      {
        locationId: square(2, 2),
        cost: 3,
        path: [square(0, 1), square(0, 2), square(1, 2), square(2, 2)]
      },
      {
        locationId: square(3, 2),
        cost: 4,
        path: [
          square(0, 1),
          square(0, 2),
          square(1, 2),
          square(2, 2),
          square(3, 2)
        ]
      }
    ]);
  });

  test("keeps two square sessions byte-identical at every orthographic and isometric render step", () => {
    const initial = createInitialMicroTacticsState(squareProjectionProofConfig);
    const orthographic = microTacticsSessionFixture(initial);
    const isometric = microTacticsSessionFixture(initial);
    const flatProjection = createSquareProjection({
      kind: "orthographic",
      width: 4,
      height: 3,
      tileWidth: 96,
      tileHeight: 48,
      origin: { x: 192, y: 96 }
    });
    const angledProjection = createSquareProjection({
      kind: "isometric",
      width: 4,
      height: 3,
      tileWidth: 96,
      tileHeight: 48,
      origin: { x: 192, y: 96 }
    });
    const render = (projection: SquareProjection, state: MicroTacticsState) =>
      state.occupancy.map(entry => {
        const [x, y] = entry.locationId
          .slice("square:".length)
          .split(",")
          .map(Number);
        return projection.projectCell({ x: x!, y: y! });
      });
    const commands = [
      {
        schemaVersion: 1,
        kind: "activate-unit",
        turnNumber: 1,
        playerId: "alpha",
        unitId: "alpha-square"
      },
      {
        schemaVersion: 1,
        kind: "move-unit",
        turnNumber: 1,
        playerId: "alpha",
        unitId: "alpha-square",
        destinationId: square(2, 0)
      },
      {
        schemaVersion: 1,
        kind: "skip-act",
        turnNumber: 1,
        playerId: "alpha",
        unitId: "alpha-square"
      },
      {
        schemaVersion: 1,
        kind: "end-turn",
        turnNumber: 1,
        playerId: "alpha"
      }
    ] as const;

    expect(render(flatProjection, orthographic.revision.state)).not.toEqual(
      render(angledProjection, isometric.revision.state)
    );
    expect(JSON.stringify(orthographic.snapshot())).toBe(
      JSON.stringify(isometric.snapshot())
    );
    expect(JSON.stringify(orthographic.transcript())).toBe(
      JSON.stringify(isometric.transcript())
    );

    for (const value of commands) {
      const sequence = orthographic.transcript().records.length;
      const left = orthographic.transition(command(sequence, value));
      const right = isometric.transition(command(sequence, value));
      expect(left.accepted).toBe(true);
      expect(right.accepted).toBe(true);
      render(flatProjection, orthographic.revision.state);
      render(angledProjection, isometric.revision.state);
      expect(JSON.stringify(orthographic.snapshot())).toBe(
        JSON.stringify(isometric.snapshot())
      );
      expect(JSON.stringify(orthographic.transcript())).toBe(
        JSON.stringify(isometric.transcript())
      );
      expect(orthographic.transcript().records).toHaveLength(sequence + 1);
      expect(isometric.transcript().records).toHaveLength(sequence + 1);
    }
  });
});
