import {
  command,
  createGraphTopology,
  createHexTopology,
  createRngState,
  createSession,
  createSquareTopology,
  freezeJson,
  hexLocationId,
  squareLocationId,
  topologyLocations,
  type ReferenceSession,
  type Topology
} from "@meshwork/core";
import {
  MICRO_TACTICS_APPROVAL,
  createInitialMicroTacticsState,
  resolveApprovedMicroTacticsRules,
  type MicroTacticsCommand,
  type MicroTacticsConfig,
  type MicroTacticsEffect,
  type MicroTacticsEvent,
  type MicroTacticsPhase,
  type MicroTacticsState,
  type MicroTacticsTerrain
} from "../../../src/rulesets/micro-tactics";

const axialRadiusTwoCoordinates = freezeJson(
  Array.from({ length: 5 }, (_, qIndex) => qIndex - 2).flatMap(q =>
    Array.from({ length: 5 }, (_, rIndex) => rIndex - 2)
      .filter(r => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= 2)
      .map(r => ({ q, r }))
  )
);

export const axialHexRadius2Topology = createHexTopology(
  axialRadiusTwoCoordinates
);

export const shuffledAxialHexRadius2Topology = createHexTopology(
  [...axialRadiusTwoCoordinates].reverse()
);

function terrainFor(
  topology: Topology,
  changes: Readonly<
    Record<
      string,
      Partial<Pick<MicroTacticsTerrain, "kind" | "moveCost" | "blocked">>
    >
  > = {}
): readonly MicroTacticsTerrain[] {
  return topologyLocations(topology).map(locationId => ({
    locationId,
    kind: changes[locationId]?.kind ?? "plain",
    moveCost: changes[locationId]?.moveCost ?? 1,
    blocked: changes[locationId]?.blocked ?? false
  }));
}

const strikeEffect: MicroTacticsEffect = {
  id: "strike",
  range: 4,
  area: 0,
  targetRelation: "enemy",
  steps: [{ kind: "damage", amount: 2 }]
};

export const axialHexRadius2Config: MicroTacticsConfig = freezeJson({
  schemaVersion: 1,
  topology: axialHexRadius2Topology,
  terrain: terrainFor(axialHexRadius2Topology, {
    [hexLocationId({ q: -1, r: 0 })]: {
      kind: "rough",
      moveCost: 2,
      blocked: false
    },
    [hexLocationId({ q: 0, r: -1 })]: {
      kind: "rough",
      moveCost: 2,
      blocked: false
    }
  }),
  units: [
    {
      id: "alpha-scout",
      playerId: "alpha",
      locationId: hexLocationId({ q: -2, r: 0 }),
      maxHp: 5,
      movement: 4,
      effectIds: ["strike"]
    },
    {
      id: "beta-guard",
      playerId: "beta",
      locationId: hexLocationId({ q: 2, r: 0 }),
      maxHp: 5,
      movement: 3,
      effectIds: ["strike"]
    }
  ],
  effects: [strikeEffect],
  turnOrder: ["alpha", "beta"]
});

export const shuffledTopologyEquivalentConfig: MicroTacticsConfig = freezeJson({
  ...axialHexRadius2Config,
  topology: shuffledAxialHexRadius2Topology,
  terrain: terrainFor(shuffledAxialHexRadius2Topology, {
    [hexLocationId({ q: -1, r: 0 })]: {
      kind: "rough",
      moveCost: 2,
      blocked: false
    },
    [hexLocationId({ q: 0, r: -1 })]: {
      kind: "rough",
      moveCost: 2,
      blocked: false
    }
  })
});

export const graphEqualPathTopology = createGraphTopology(
  [
    {
      id: "a-start",
      edges: [
        { to: "b-upper", cost: 1 },
        { to: "c-lower", cost: 1 }
      ]
    },
    {
      id: "b-upper",
      edges: [
        { to: "a-start", cost: 1 },
        { to: "d-goal", cost: 1 }
      ]
    },
    {
      id: "c-lower",
      edges: [
        { to: "a-start", cost: 1 },
        { to: "d-goal", cost: 1 }
      ]
    },
    {
      id: "d-goal",
      edges: [
        { to: "b-upper", cost: 1 },
        { to: "c-lower", cost: 1 }
      ]
    },
    { id: "z-island", edges: [] }
  ],
  false
);

export const graphEqualPathConfig: MicroTacticsConfig = freezeJson({
  schemaVersion: 1,
  topology: graphEqualPathTopology,
  terrain: terrainFor(graphEqualPathTopology),
  units: [
    {
      id: "alpha-runner",
      playerId: "alpha",
      locationId: "a-start",
      maxHp: 4,
      movement: 3,
      effectIds: ["strike"]
    },
    {
      id: "beta-sentry",
      playerId: "beta",
      locationId: "z-island",
      maxHp: 4,
      movement: 2,
      effectIds: ["strike"]
    }
  ],
  effects: [strikeEffect],
  turnOrder: ["alpha", "beta"]
});

export const weightedDisconnectedTopology = createGraphTopology(
  [
    {
      id: "a-origin",
      edges: [
        { to: "b-cheap", cost: 1 },
        { to: "c-heavy", cost: 4 }
      ]
    },
    {
      id: "b-cheap",
      edges: [
        { to: "a-origin", cost: 1 },
        { to: "d-goal", cost: 2 }
      ]
    },
    {
      id: "c-heavy",
      edges: [
        { to: "a-origin", cost: 4 },
        { to: "d-goal", cost: 2 }
      ]
    },
    {
      id: "d-goal",
      edges: [
        { to: "b-cheap", cost: 2 },
        { to: "c-heavy", cost: 2 }
      ]
    },
    { id: "z-disconnected", edges: [] }
  ],
  false
);

export const weightedDisconnectedConfig: MicroTacticsConfig = freezeJson({
  schemaVersion: 1,
  topology: weightedDisconnectedTopology,
  terrain: terrainFor(weightedDisconnectedTopology, {
    "b-cheap": { kind: "rough", moveCost: 2, blocked: false }
  }),
  units: [
    {
      id: "alpha-pathfinder",
      playerId: "alpha",
      locationId: "a-origin",
      maxHp: 6,
      movement: 5,
      effectIds: ["strike"]
    },
    {
      id: "beta-isolate",
      playerId: "beta",
      locationId: "z-disconnected",
      maxHp: 6,
      movement: 2,
      effectIds: ["strike"]
    }
  ],
  effects: [strikeEffect],
  turnOrder: ["alpha", "beta"]
});

export const terrainOccupancyConfig: MicroTacticsConfig = freezeJson({
  schemaVersion: 1,
  topology: axialHexRadius2Topology,
  terrain: terrainFor(axialHexRadius2Topology, {
    [hexLocationId({ q: -1, r: 0 })]: {
      kind: "wall",
      moveCost: 1,
      blocked: true
    },
    [hexLocationId({ q: 0, r: 0 })]: {
      kind: "rough",
      moveCost: 3,
      blocked: false
    }
  }),
  units: [
    {
      id: "alpha-mover",
      playerId: "alpha",
      locationId: hexLocationId({ q: -2, r: 0 }),
      maxHp: 5,
      movement: 6,
      effectIds: ["strike"]
    },
    {
      id: "alpha-screen",
      playerId: "alpha",
      locationId: hexLocationId({ q: -1, r: 1 }),
      maxHp: 5,
      movement: 2,
      effectIds: ["strike"]
    },
    {
      id: "beta-blocker",
      playerId: "beta",
      locationId: hexLocationId({ q: 0, r: -1 }),
      maxHp: 5,
      movement: 2,
      effectIds: ["strike"]
    }
  ],
  effects: [strikeEffect],
  turnOrder: ["alpha", "beta"]
});

export const effectOrderingTopology = createGraphTopology(
  [
    { id: "a-origin", edges: [{ to: "b-center", cost: 1 }] },
    {
      id: "b-center",
      edges: [
        { to: "a-origin", cost: 1 },
        { to: "c-east", cost: 1 },
        { to: "d-west", cost: 1 }
      ]
    },
    { id: "c-east", edges: [{ to: "b-center", cost: 1 }] },
    { id: "d-west", edges: [{ to: "b-center", cost: 1 }] }
  ],
  false
);

const barrageEffect: MicroTacticsEffect = {
  id: "barrage",
  range: 1,
  area: 1,
  targetRelation: "enemy",
  steps: [
    { kind: "damage", amount: 1 },
    { kind: "damage", amount: 2 }
  ]
};

export const effectOrderingVictoryConfig: MicroTacticsConfig = freezeJson({
  schemaVersion: 1,
  topology: effectOrderingTopology,
  terrain: terrainFor(effectOrderingTopology),
  units: [
    {
      id: "alpha-caster",
      playerId: "alpha",
      locationId: "a-origin",
      maxHp: 5,
      movement: 1,
      effectIds: ["barrage"]
    },
    {
      id: "beta-center",
      playerId: "beta",
      locationId: "b-center",
      maxHp: 3,
      movement: 1,
      effectIds: ["barrage"]
    },
    {
      id: "beta-east",
      playerId: "beta",
      locationId: "c-east",
      maxHp: 3,
      movement: 1,
      effectIds: ["barrage"]
    },
    {
      id: "beta-west",
      playerId: "beta",
      locationId: "d-west",
      maxHp: 3,
      movement: 1,
      effectIds: ["barrage"]
    }
  ],
  effects: [barrageEffect],
  turnOrder: ["alpha", "beta"]
});

export const squareProjectionProofTopology = createSquareTopology(
  4,
  3,
  "cardinal"
);

export const squareProjectionProofConfig: MicroTacticsConfig = freezeJson({
  schemaVersion: 1,
  topology: squareProjectionProofTopology,
  terrain: terrainFor(squareProjectionProofTopology, {
    [squareLocationId({ x: 1, y: 1 })]: {
      kind: "rough",
      moveCost: 2,
      blocked: false
    },
    [squareLocationId({ x: 2, y: 1 })]: {
      kind: "wall",
      moveCost: 1,
      blocked: true
    }
  }),
  units: [
    {
      id: "alpha-square",
      playerId: "alpha",
      locationId: squareLocationId({ x: 0, y: 1 }),
      maxHp: 4,
      movement: 4,
      effectIds: ["strike"]
    },
    {
      id: "beta-square",
      playerId: "beta",
      locationId: squareLocationId({ x: 3, y: 1 }),
      maxHp: 4,
      movement: 4,
      effectIds: ["strike"]
    }
  ],
  effects: [strikeEffect],
  turnOrder: ["alpha", "beta"]
});

export function microTacticsStateFixture(
  config: MicroTacticsConfig = axialHexRadius2Config,
  overrides: Partial<MicroTacticsState> = {}
): MicroTacticsState {
  return freezeJson({
    ...createInitialMicroTacticsState(config),
    ...overrides
  } as MicroTacticsState);
}

export function phaseLegalityState(
  phase: MicroTacticsPhase,
  config: MicroTacticsConfig = axialHexRadius2Config
): MicroTacticsState {
  return microTacticsStateFixture(config, {
    phase,
    activeUnitId: phase === "select" ? null : "alpha-scout"
  });
}

export const phaseLegalityStates: Readonly<
  Record<MicroTacticsPhase, MicroTacticsState>
> = freezeJson({
  select: phaseLegalityState("select"),
  move: phaseLegalityState("move"),
  act: phaseLegalityState("act"),
  "end-turn": phaseLegalityState("end-turn")
});

export function finishedVictoryStateFixture(): MicroTacticsState {
  const initial = createInitialMicroTacticsState(axialHexRadius2Config);
  return microTacticsStateFixture(axialHexRadius2Config, {
    occupancy: initial.occupancy.filter(
      entry => entry.unitId === "alpha-scout"
    ),
    units: initial.units.map(unit =>
      unit.playerId === "alpha"
        ? unit
        : { ...unit, hp: 0, status: "defeated" as const }
    ),
    activePlayerId: null,
    phase: "select",
    activeUnitId: null,
    status: "finished",
    result: { kind: "victory", winnerPlayerId: "alpha" }
  });
}

export function finishedDrawStateFixture(): MicroTacticsState {
  const initial = createInitialMicroTacticsState(axialHexRadius2Config);
  return microTacticsStateFixture(axialHexRadius2Config, {
    occupancy: [],
    units: initial.units.map(unit => ({
      ...unit,
      hp: 0,
      status: "defeated" as const
    })),
    activePlayerId: null,
    phase: "select",
    activeUnitId: null,
    status: "finished",
    result: { kind: "draw" }
  });
}

export const phaseLegalityCommands: readonly MicroTacticsCommand[] = freezeJson<
  MicroTacticsCommand[]
>([
  {
    schemaVersion: 1,
    kind: "activate-unit",
    turnNumber: 1,
    playerId: "alpha",
    unitId: "alpha-scout"
  },
  {
    schemaVersion: 1,
    kind: "move-unit",
    turnNumber: 1,
    playerId: "alpha",
    unitId: "alpha-scout",
    destinationId: hexLocationId({ q: -1, r: 1 })
  },
  {
    schemaVersion: 1,
    kind: "skip-move",
    turnNumber: 1,
    playerId: "alpha",
    unitId: "alpha-scout"
  },
  {
    schemaVersion: 1,
    kind: "use-effect",
    turnNumber: 1,
    playerId: "alpha",
    unitId: "alpha-scout",
    effectId: "strike",
    targetLocationId: hexLocationId({ q: 2, r: 0 })
  },
  {
    schemaVersion: 1,
    kind: "skip-act",
    turnNumber: 1,
    playerId: "alpha",
    unitId: "alpha-scout"
  },
  {
    schemaVersion: 1,
    kind: "end-turn",
    turnNumber: 1,
    playerId: "alpha"
  }
] satisfies MicroTacticsCommand[]);

export const deterministicCommandCorpus: readonly MicroTacticsCommand[] =
  freezeJson([
    phaseLegalityCommands[0]!,
    phaseLegalityCommands[1]!,
    phaseLegalityCommands[4]!,
    phaseLegalityCommands[5]!,
    {
      schemaVersion: 1,
      kind: "activate-unit",
      turnNumber: 2,
      playerId: "beta",
      unitId: "beta-guard"
    },
    {
      schemaVersion: 1,
      kind: "skip-move",
      turnNumber: 2,
      playerId: "beta",
      unitId: "beta-guard"
    },
    {
      schemaVersion: 1,
      kind: "skip-act",
      turnNumber: 2,
      playerId: "beta",
      unitId: "beta-guard"
    },
    {
      schemaVersion: 1,
      kind: "end-turn",
      turnNumber: 2,
      playerId: "beta"
    }
  ]);

export const effectOrderingVictoryCommands: readonly MicroTacticsCommand[] =
  freezeJson<MicroTacticsCommand[]>([
    {
      schemaVersion: 1,
      kind: "activate-unit",
      turnNumber: 1,
      playerId: "alpha",
      unitId: "alpha-caster"
    },
    {
      schemaVersion: 1,
      kind: "skip-move",
      turnNumber: 1,
      playerId: "alpha",
      unitId: "alpha-caster"
    },
    {
      schemaVersion: 1,
      kind: "use-effect",
      turnNumber: 1,
      playerId: "alpha",
      unitId: "alpha-caster",
      effectId: "barrage",
      targetLocationId: "b-center"
    }
  ] satisfies MicroTacticsCommand[]);

export function deterministicCommandInputs(
  commands: readonly MicroTacticsCommand[] = deterministicCommandCorpus
) {
  return Object.freeze(
    commands.map((value, sequence) => command(sequence, value))
  );
}

export function microTacticsSessionFixture(
  state: MicroTacticsState = createInitialMicroTacticsState(
    axialHexRadius2Config
  ),
  seed = 0x4d54_0001
): ReferenceSession<MicroTacticsState, MicroTacticsCommand, MicroTacticsEvent> {
  return createSession({
    initialState: state,
    rng: createRngState(seed),
    rules: resolveApprovedMicroTacticsRules(MICRO_TACTICS_APPROVAL)
  });
}
