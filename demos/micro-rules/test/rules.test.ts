import { describe, expect, test } from "bun:test";
import {
  canonicalHash,
  command,
  createGraphTopology,
  createHexTopology,
  createRngState,
  createSession,
  replay,
  restoreSession,
  type DeterministicRules,
  type GraphNode,
  type HexCoordinate,
  type ReferenceSession
} from "@meshwork/core";
import {
  applyMicroTacticsCommand,
  createInitialMicroTacticsState,
  findMovementPath,
  listEffectTargets,
  listReachableLocations,
  type MicroTacticsCommand,
  type MicroTacticsConfig,
  type MicroTacticsEvent,
  type MicroTacticsState
} from "../src/main";

const tacticsRulesForReplay: DeterministicRules<
  MicroTacticsState,
  MicroTacticsCommand,
  MicroTacticsEvent
> = {
  transition: ({ state, input }) =>
    input.kind === "command"
      ? applyMicroTacticsCommand(state, input.command)
      : {
          accepted: false,
          reason: "logical-ticks-not-supported",
          details: null
        }
};

const SEED = 0x4d_54_47_34;
const FULL_HEX_STATE_HASH =
  "8a7f2ac08f4e11f2c1be8a9e15e68e82d313e6f0d23b71e0a01203ea8702378e";
const FULL_HEX_REVISION_HASH =
  "6f4fc937d738079544885b8ceea2e2233e86f361a0ad458b2e6200c139dd7a70";
const FULL_HEX_TRANSCRIPT_HASH =
  "04370d8024bebff5003bdbf935ae274a807d7099707025843bfce96e4013ca89";

function graphConfig(
  options: {
    readonly nodes?: readonly GraphNode[];
    readonly terrain?: Readonly<
      Record<
        string,
        {
          readonly kind?: "plain" | "rough" | "wall";
          readonly moveCost?: number;
          readonly blocked?: boolean;
        }
      >
    >;
    readonly units?: MicroTacticsConfig["units"];
    readonly effects?: MicroTacticsConfig["effects"];
    readonly turnOrder?: readonly string[];
  } = {}
): MicroTacticsConfig {
  const topology = createGraphTopology(
    options.nodes ?? [
      {
        id: "A",
        edges: [
          { to: "B", cost: 1 },
          { to: "C", cost: 1 }
        ]
      },
      {
        id: "B",
        edges: [
          { to: "A", cost: 1 },
          { to: "D", cost: 1 }
        ]
      },
      {
        id: "C",
        edges: [
          { to: "A", cost: 1 },
          { to: "D", cost: 1 }
        ]
      },
      {
        id: "D",
        edges: [
          { to: "B", cost: 1 },
          { to: "C", cost: 1 }
        ]
      },
      { id: "X", edges: [] }
    ],
    false
  );
  return {
    schemaVersion: 1,
    topology,
    terrain: topology.nodes.map(node => ({
      locationId: node.id,
      kind: options.terrain?.[node.id]?.kind ?? "plain",
      moveCost: options.terrain?.[node.id]?.moveCost ?? 1,
      blocked: options.terrain?.[node.id]?.blocked ?? false
    })),
    units: options.units ?? [
      {
        id: "alpha",
        playerId: "p1",
        locationId: "A",
        maxHp: 10,
        movement: 4,
        effectIds: ["strike"]
      },
      {
        id: "bravo",
        playerId: "p2",
        locationId: "X",
        maxHp: 10,
        movement: 4,
        effectIds: ["strike"]
      }
    ],
    effects: options.effects ?? [
      {
        id: "strike",
        range: 4,
        area: 0,
        targetRelation: "enemy",
        steps: [{ kind: "damage", amount: 2 }]
      }
    ],
    turnOrder: options.turnOrder ?? ["p1", "p2"]
  };
}

test("rejects malformed terrain and conflicting initial unit placements", () => {
  const valid = graphConfig();
  expect(() =>
    createInitialMicroTacticsState({
      ...valid,
      terrain: [...valid.terrain].reverse()
    })
  ).toThrow("Invalid Micro Tactics terrain or location order");
  expect(() =>
    createInitialMicroTacticsState({
      ...valid,
      units: [
        valid.units[0]!,
        { ...valid.units[1]!, locationId: valid.units[0]!.locationId }
      ]
    })
  ).toThrow("Invalid Micro Tactics unit");
});

function stateFixture(
  config: MicroTacticsConfig = graphConfig()
): MicroTacticsState {
  return createInitialMicroTacticsState(config);
}

function sessionFixture(state: MicroTacticsState = stateFixture()) {
  return createSession({
    initialState: state,
    rng: createRngState(SEED),
    rules: tacticsRulesForReplay
  });
}

function unitCommand(
  kind: "activate-unit" | "skip-move" | "skip-act",
  state: MicroTacticsState,
  unitId = "alpha"
): MicroTacticsCommand {
  return {
    schemaVersion: 1,
    kind,
    turnNumber: state.turnNumber,
    playerId: state.activePlayerId!,
    unitId
  };
}

function moveCommand(
  state: MicroTacticsState,
  destinationId = "B",
  unitId = "alpha"
): MicroTacticsCommand {
  return {
    schemaVersion: 1,
    kind: "move-unit",
    turnNumber: state.turnNumber,
    playerId: state.activePlayerId!,
    unitId,
    destinationId
  };
}

function effectCommand(
  state: MicroTacticsState,
  targetLocationId = "X",
  unitId = "alpha",
  effectId = "strike"
): MicroTacticsCommand {
  return {
    schemaVersion: 1,
    kind: "use-effect",
    turnNumber: state.turnNumber,
    playerId: state.activePlayerId!,
    unitId,
    effectId,
    targetLocationId
  };
}
function endTurnCommand(state: MicroTacticsState): MicroTacticsCommand {
  return {
    schemaVersion: 1,
    kind: "end-turn",
    turnNumber: state.turnNumber,
    playerId: state.activePlayerId!
  };
}

function accept(
  session: ReferenceSession<
    MicroTacticsState,
    MicroTacticsCommand,
    MicroTacticsEvent
  >,
  value: MicroTacticsCommand
) {
  const result = session.transition(
    command(session.transcript().records.length, value)
  );
  expect(result.accepted).toBe(true);
  if (!result.accepted)
    throw new Error(`expected accepted command, received ${result.reason}`);
  return result;
}

function events(result: {
  readonly events: readonly { readonly event: MicroTacticsEvent }[];
}) {
  return result.events.map(entry => entry.event);
}

function expectDeepFrozen(value: unknown): void {
  if (value === null || typeof value !== "object") return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value)) expectDeepFrozen(child);
}

describe("micro-tactics pure movement and effect queries", () => {
  test("chooses the canonical equal-cost graph path independent of graph input order", () => {
    const canonical = stateFixture();
    expect(findMovementPath(canonical, "alpha", "D")).toEqual({
      path: ["A", "B", "D"],
      cost: 2
    });

    const reversed = stateFixture(
      graphConfig({
        nodes: [
          { id: "X", edges: [] },
          {
            id: "D",
            edges: [
              { to: "C", cost: 1 },
              { to: "B", cost: 1 }
            ]
          },
          {
            id: "C",
            edges: [
              { to: "D", cost: 1 },
              { to: "A", cost: 1 }
            ]
          },
          {
            id: "B",
            edges: [
              { to: "D", cost: 1 },
              { to: "A", cost: 1 }
            ]
          },
          {
            id: "A",
            edges: [
              { to: "C", cost: 1 },
              { to: "B", cost: 1 }
            ]
          }
        ]
      })
    );
    expect(findMovementPath(reversed, "alpha", "D")).toEqual({
      path: ["A", "B", "D"],
      cost: 2
    });
    expect(listReachableLocations(reversed, "alpha")).toEqual(
      listReachableLocations(canonical, "alpha")
    );
  });

  test("uses entered terrain costs and excludes walls, occupied cells, and disconnected cells", () => {
    const config = graphConfig({
      nodes: [
        {
          id: "A",
          edges: [
            { to: "B", cost: 1 },
            { to: "C", cost: 1 }
          ]
        },
        {
          id: "B",
          edges: [
            { to: "A", cost: 1 },
            { to: "D", cost: 1 }
          ]
        },
        {
          id: "C",
          edges: [
            { to: "A", cost: 1 },
            { to: "D", cost: 1 },
            { to: "E", cost: 1 }
          ]
        },
        {
          id: "D",
          edges: [
            { to: "B", cost: 1 },
            { to: "C", cost: 1 }
          ]
        },
        { id: "E", edges: [{ to: "C", cost: 1 }] },
        { id: "X", edges: [] }
      ],
      terrain: {
        B: { kind: "rough", moveCost: 3 },
        C: { moveCost: 1 },
        E: { kind: "wall", blocked: true }
      },
      units: [
        {
          id: "alpha",
          playerId: "p1",
          locationId: "A",
          maxHp: 10,
          movement: 4,
          effectIds: ["strike"]
        },
        {
          id: "blocker",
          playerId: "p2",
          locationId: "B",
          maxHp: 10,
          movement: 2,
          effectIds: ["strike"]
        }
      ]
    });
    const state = stateFixture(config);
    expect(findMovementPath(state, "alpha", "D")).toEqual({
      path: ["A", "C", "D"],
      cost: 2
    });
    expect(findMovementPath(state, "alpha", "B")).toBeNull();
    expect(findMovementPath(state, "alpha", "E")).toBeNull();
    expect(findMovementPath(state, "alpha", "X")).toBeNull();
    expect(listReachableLocations(state, "alpha")).toEqual([
      { locationId: "C", cost: 1, path: ["A", "C"] },
      { locationId: "D", cost: 2, path: ["A", "C", "D"] }
    ]);
  });

  test("computes range and nonnegative area around the aimed location in canonical order", () => {
    const config = graphConfig({
      nodes: [
        { id: "A", edges: [{ to: "B", cost: 1 }] },
        {
          id: "B",
          edges: [
            { to: "A", cost: 1 },
            { to: "C", cost: 1 }
          ]
        },
        {
          id: "C",
          edges: [
            { to: "B", cost: 1 },
            { to: "D", cost: 1 }
          ]
        },
        { id: "D", edges: [{ to: "C", cost: 1 }] }
      ],
      units: [
        {
          id: "alpha",
          playerId: "p1",
          locationId: "A",
          maxHp: 10,
          movement: 4,
          effectIds: ["burst"]
        },
        {
          id: "enemy-b",
          playerId: "p2",
          locationId: "B",
          maxHp: 10,
          movement: 2,
          effectIds: ["burst"]
        },
        {
          id: "enemy-d",
          playerId: "p2",
          locationId: "D",
          maxHp: 10,
          movement: 2,
          effectIds: ["burst"]
        }
      ],
      effects: [
        {
          id: "burst",
          range: 2,
          area: 1,
          targetRelation: "enemy",
          steps: [{ kind: "damage", amount: 1 }]
        }
      ]
    });
    expect(listEffectTargets(stateFixture(config), "alpha", "burst")).toEqual([
      { locationId: "A", targetUnitIds: ["enemy-b"] },
      { locationId: "B", targetUnitIds: ["enemy-b"] },
      { locationId: "C", targetUnitIds: ["enemy-b", "enemy-d"] }
    ]);
  });

  test("validates state before every query and returns deeply frozen detached values", () => {
    const state = stateFixture();
    const path = findMovementPath(state, "alpha", "D")!;
    const reachable = listReachableLocations(state, "alpha");
    const targets = listEffectTargets(state, "alpha", "strike");
    expectDeepFrozen(path);
    expectDeepFrozen(reachable);
    expectDeepFrozen(targets);
    expect(() =>
      findMovementPath({ ...state, phase: "bogus" } as never, "alpha", "D")
    ).toThrow("state phase is invalid");
    expect(state).toEqual(stateFixture());
  });
});

describe("micro-tactics deserialized snapshot validation", () => {
  function rejectSnapshot(candidate: unknown, error: string | RegExp): void {
    const state = JSON.parse(JSON.stringify(candidate)) as MicroTacticsState;
    expect(() => findMovementPath(state, "alpha", "D")).toThrow(error);
    expect(() => listReachableLocations(state, "alpha")).toThrow(error);
    expect(() => listEffectTargets(state, "alpha", "strike")).toThrow(error);
    expect(() =>
      applyMicroTacticsCommand(state, unitCommand("activate-unit", state))
    ).toThrow(error);
  }

  test("requires valid topology and complete canonical terrain at every boundary", () => {
    const state = stateFixture();
    const [first, ...rest] = state.terrain;
    const error = "Invalid Micro Tactics terrain or location order";
    for (const terrain of [
      rest,
      [...state.terrain, first!],
      [...state.terrain].reverse(),
      [{ ...first!, locationId: "missing" }, ...rest],
      [{ ...first!, kind: "wall", blocked: false }, ...rest]
    ])
      rejectSnapshot({ ...state, terrain }, error);

    const topology = state.topology;
    if (topology.kind !== "graph") throw new Error("Expected graph fixture");
    const [node, ...nodes] = topology.nodes;
    const [edge, ...edges] = node!.edges;
    rejectSnapshot(
      {
        ...state,
        topology: {
          ...topology,
          nodes: [
            { ...node!, edges: [{ ...edge!, cost: 0 }, ...edges] },
            ...nodes
          ]
        }
      },
      /cost/
    );
  });

  test("requires positive bounded terrain and movement costs after JSON round-trip", () => {
    const state = stateFixture();
    const [tile, ...terrain] = state.terrain;
    const [unit, ...units] = state.units;
    for (const cost of [0, -1, 1.5, 1001, null]) {
      rejectSnapshot(
        { ...state, terrain: [{ ...tile!, moveCost: cost }, ...terrain] },
        "Invalid Micro Tactics terrain or location order"
      );
      rejectSnapshot(
        { ...state, units: [{ ...unit!, movement: cost }, ...units] },
        "Invalid Micro Tactics unit"
      );
    }
    const maxCost = {
      ...state,
      terrain: [{ ...tile!, moveCost: 1000 }, ...terrain],
      units: [{ ...unit!, movement: 1000 }, ...units]
    };
    expect(() => listReachableLocations(maxCost, "alpha")).not.toThrow();
  });

  test("rejects invalid effect data, dangling references and ambiguous occupancy", () => {
    const state = stateFixture();
    const [effect] = state.effects;
    const [unit, ...units] = state.units;
    rejectSnapshot(
      { ...state, effects: [{ ...effect!, range: -1 }] },
      "Invalid Micro Tactics effects"
    );
    rejectSnapshot(
      {
        ...state,
        effects: [{ ...effect!, steps: [{ kind: "damage", amount: 0 }] }]
      },
      "Invalid Micro Tactics effect damage"
    );
    rejectSnapshot(
      { ...state, units: [{ ...unit!, effectIds: ["missing"] }, ...units] },
      "Invalid Micro Tactics effect for unit"
    );
    rejectSnapshot(
      { ...state, occupancy: [...state.occupancy].reverse() },
      "Invalid Micro Tactics occupancy"
    );
  });
});

describe("micro-tactics command phases and rejection atomicity", () => {
  function statesByPhase(): Readonly<
    Record<MicroTacticsState["phase"], MicroTacticsState>
  > {
    const config = graphConfig({
      units: [
        {
          id: "alpha",
          playerId: "p1",
          locationId: "A",
          maxHp: 10,
          movement: 4,
          effectIds: ["strike"]
        },
        {
          id: "bravo",
          playerId: "p2",
          locationId: "D",
          maxHp: 10,
          movement: 4,
          effectIds: ["strike"]
        }
      ]
    });
    const session = sessionFixture(stateFixture(config));
    const select = session.revision.state;
    accept(session, unitCommand("activate-unit", select));
    const move = session.revision.state;
    accept(session, unitCommand("skip-move", move));
    const act = session.revision.state;
    accept(session, unitCommand("skip-act", act));
    return { select, move, act, "end-turn": session.revision.state };
  }

  test("accepts exactly the command kinds legal in each phase", () => {
    const factories: Readonly<
      Record<
        MicroTacticsCommand["kind"],
        (state: MicroTacticsState) => MicroTacticsCommand
      >
    > = {
      "activate-unit": state => unitCommand("activate-unit", state),
      "move-unit": state => moveCommand(state),
      "skip-move": state => unitCommand("skip-move", state),
      "use-effect": state => effectCommand(state, "D"),
      "skip-act": state => unitCommand("skip-act", state),
      "end-turn": state => endTurnCommand(state)
    };
    const legal: Readonly<
      Record<MicroTacticsState["phase"], readonly MicroTacticsCommand["kind"][]>
    > = {
      select: ["activate-unit"],
      move: ["move-unit", "skip-move"],
      act: ["use-effect", "skip-act"],
      "end-turn": ["end-turn"]
    };
    for (const [phase, state] of Object.entries(statesByPhase()) as [
      MicroTacticsState["phase"],
      MicroTacticsState
    ][]) {
      for (const [kind, factory] of Object.entries(factories) as [
        MicroTacticsCommand["kind"],
        (state: MicroTacticsState) => MicroTacticsCommand
      ][]) {
        const result = sessionFixture(state).transition(
          command(0, factory(state))
        );
        expect({
          phase,
          kind,
          accepted: result.accepted,
          reason: result.accepted ? null : result.reason
        }).toEqual({
          phase,
          kind,
          accepted: legal[phase].includes(kind),
          reason: legal[phase].includes(kind) ? null : "wrong-phase"
        });
      }
    }
  });

  test("rejects stale turn, wrong player, missing/dead/foreign/stale units and illegal choices distinctly", () => {
    const select = stateFixture();
    const cases: [MicroTacticsState, MicroTacticsCommand, string][] = [
      [
        select,
        {
          ...unitCommand("activate-unit", select),
          turnNumber: select.turnNumber + 1
        },
        "stale-turn-number"
      ],
      [
        select,
        { ...unitCommand("activate-unit", select), playerId: "p2" },
        "wrong-player"
      ],
      [
        select,
        unitCommand("activate-unit", select, "missing"),
        "unit-not-found"
      ],
      [select, unitCommand("activate-unit", select, "bravo"), "foreign-unit"]
    ];
    const moveSession = sessionFixture(select);
    accept(moveSession, unitCommand("activate-unit", select));
    const move = moveSession.revision.state;
    cases.push(
      [move, moveCommand(move, "X"), "illegal-destination"],
      [move, moveCommand(move, "B", "bravo"), "foreign-unit"],
      [move, moveCommand(move, "B", "missing"), "unit-not-found"]
    );
    const actSession = sessionFixture(move);
    accept(actSession, unitCommand("skip-move", move));
    const act = actSession.revision.state;
    cases.push(
      [act, effectCommand(act, "X", "alpha", "missing"), "illegal-effect"],
      [act, effectCommand(act, "A"), "illegal-target"]
    );

    const defeated: MicroTacticsState = {
      ...select,
      occupancy: [
        { locationId: "D", unitId: "aux" },
        { locationId: "X", unitId: "bravo" }
      ],
      units: [
        { ...select.units[0]!, hp: 0, status: "defeated" },
        {
          id: "aux",
          playerId: "p1",
          hp: 5,
          maxHp: 5,
          movement: 2,
          effectIds: ["strike"],
          status: "living"
        },
        select.units[1]!
      ]
    };
    cases.push([
      defeated,
      unitCommand("activate-unit", defeated),
      "unit-defeated"
    ]);

    const stale: MicroTacticsState = {
      ...move,
      units: [
        move.units[0]!,
        {
          id: "aux",
          playerId: "p1",
          hp: 5,
          maxHp: 5,
          movement: 2,
          effectIds: ["strike"],
          status: "living"
        },
        move.units[1]!
      ],
      occupancy: [
        move.occupancy[0]!,
        { locationId: "D", unitId: "aux" },
        move.occupancy[1]!
      ]
    };
    cases.push([stale, moveCommand(stale, "C", "aux"), "stale-unit"]);

    for (const [state, value, reason] of cases) {
      const session = sessionFixture(state);
      const before = session.revision;
      const result = session.transition(command(0, value));
      expect(result).toMatchObject({ accepted: false, reason });
      expect(session.revision).toBe(before);
      expect(session.revision.state).toBe(before.state);
      expect(session.revision.rng).toEqual(createRngState(SEED));
    }
  });

  test("rejects malformed and post-terminal commands without changing authority", () => {
    const session = sessionFixture();
    const before = session.revision;
    expect(
      session.transition(
        command(0, {
          ...unitCommand("activate-unit", before.state),
          extra: true
        } as never)
      )
    ).toMatchObject({ accepted: false, reason: "malformed-command" });
    expect(session.revision).toBe(before);

    const initial = stateFixture();
    const terminal: MicroTacticsState = {
      ...initial,
      occupancy: initial.occupancy.filter(entry => entry.unitId === "alpha"),
      units: initial.units.map(unit =>
        unit.id === "bravo"
          ? { ...unit, hp: 0, status: "defeated" as const }
          : unit
      ),
      activePlayerId: null,
      activeUnitId: null,
      phase: "select",
      status: "finished",
      result: { kind: "victory", winnerPlayerId: "p1" }
    };
    const finished = sessionFixture(terminal);
    const result = finished.transition(
      command(
        0,
        unitCommand("activate-unit", { ...terminal, activePlayerId: "p1" })
      )
    );
    expect(result).toMatchObject({ accepted: false, reason: "game-finished" });
    expect(finished.revision.state).toEqual(terminal);
  });
});

describe("micro-tactics ordered transitions and end conditions", () => {
  test("runs select, move, act, and end-turn with skips allowed and canonical events", () => {
    const session = sessionFixture(
      stateFixture(
        graphConfig({
          units: [
            {
              id: "alpha",
              playerId: "p1",
              locationId: "A",
              maxHp: 10,
              movement: 4,
              effectIds: ["strike"]
            },
            {
              id: "bravo",
              playerId: "p2",
              locationId: "D",
              maxHp: 10,
              movement: 4,
              effectIds: ["strike"]
            }
          ]
        })
      )
    );
    let state = session.revision.state;
    expect(
      events(accept(session, unitCommand("activate-unit", state))).map(
        event => event.kind
      )
    ).toEqual(["unit-activated", "phase-changed"]);
    state = session.revision.state;
    expect(
      events(accept(session, moveCommand(state))).map(event => event.kind)
    ).toEqual(["unit-moved", "phase-changed"]);
    state = session.revision.state;
    expect(
      events(accept(session, unitCommand("skip-act", state))).map(
        event => event.kind
      )
    ).toEqual(["phase-skipped", "phase-changed"]);
    state = session.revision.state;
    const ended = accept(session, endTurnCommand(state));
    expect(events(ended)).toEqual([
      { schemaVersion: 1, kind: "turn-ended", turnNumber: 1, playerId: "p1" },
      { schemaVersion: 1, kind: "turn-started", turnNumber: 2, playerId: "p2" }
    ]);
    expect(session.revision.state).toMatchObject({
      turnNumber: 2,
      activePlayerId: "p2",
      phase: "select",
      activeUnitId: null
    });
    state = session.revision.state;
    accept(session, unitCommand("activate-unit", state, "bravo"));
    state = session.revision.state;
    accept(session, unitCommand("skip-move", state, "bravo"));
    state = session.revision.state;
    expect(
      events(accept(session, effectCommand(state, "B", "bravo"))).map(
        event => event.kind
      )
    ).toEqual(["effect-applied", "phase-changed"]);
    state = session.revision.state;
    accept(session, endTurnCommand(state));
    expect(session.revision.state).toMatchObject({
      turnNumber: 3,
      activePlayerId: "p1",
      phase: "select",
      activeUnitId: null
    });
  });

  test("applies every effect step to targets in canonical location order, removes defeats, then declares victory", () => {
    const config = graphConfig({
      nodes: [
        { id: "A", edges: [{ to: "B", cost: 1 }] },
        {
          id: "B",
          edges: [
            { to: "A", cost: 1 },
            { to: "C", cost: 1 }
          ]
        },
        {
          id: "C",
          edges: [
            { to: "B", cost: 1 },
            { to: "D", cost: 1 }
          ]
        },
        { id: "D", edges: [{ to: "C", cost: 1 }] }
      ],
      units: [
        {
          id: "alpha",
          playerId: "p1",
          locationId: "A",
          maxHp: 10,
          movement: 2,
          effectIds: ["burst"]
        },
        {
          id: "enemy-b",
          playerId: "p2",
          locationId: "B",
          maxHp: 4,
          movement: 2,
          effectIds: ["burst"]
        },
        {
          id: "enemy-c",
          playerId: "p2",
          locationId: "C",
          maxHp: 4,
          movement: 2,
          effectIds: ["burst"]
        },
        {
          id: "enemy-d",
          playerId: "p2",
          locationId: "D",
          maxHp: 4,
          movement: 2,
          effectIds: ["burst"]
        }
      ],
      effects: [
        {
          id: "burst",
          range: 2,
          area: 1,
          targetRelation: "enemy",
          steps: [
            { kind: "damage", amount: 2 },
            { kind: "damage", amount: 3 }
          ]
        }
      ]
    });
    const session = sessionFixture(stateFixture(config));
    accept(session, unitCommand("activate-unit", session.revision.state));
    accept(session, unitCommand("skip-move", session.revision.state));
    const before = session.revision.state;
    const result = accept(
      session,
      effectCommand(before, "C", "alpha", "burst")
    );
    expect(
      events(result)
        .filter(
          (
            event
          ): event is Extract<MicroTacticsEvent, { kind: "effect-applied" }> =>
            event.kind === "effect-applied"
        )
        .map(event => [
          event.stepIndex,
          event.effectId,
          event.targetLocationId,
          event.affectedLocationId,
          event.targetUnitId,
          event.amount,
          event.hpBefore,
          event.hpAfter
        ])
    ).toEqual([
      [0, "burst", "C", "B", "enemy-b", 2, 4, 2],
      [0, "burst", "C", "C", "enemy-c", 2, 4, 2],
      [0, "burst", "C", "D", "enemy-d", 2, 4, 2],
      [1, "burst", "C", "B", "enemy-b", 3, 2, 0],
      [1, "burst", "C", "C", "enemy-c", 3, 2, 0],
      [1, "burst", "C", "D", "enemy-d", 3, 2, 0]
    ]);
    expect(events(result).map(event => event.kind)).toEqual([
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
    expect(
      events(result)
        .filter(
          (
            event
          ): event is Extract<MicroTacticsEvent, { kind: "unit-defeated" }> =>
            event.kind === "unit-defeated"
        )
        .map(({ unitId, playerId, locationId }) => ({
          unitId,
          playerId,
          locationId
        }))
    ).toEqual([
      { unitId: "enemy-b", playerId: "p2", locationId: "B" },
      { unitId: "enemy-c", playerId: "p2", locationId: "C" },
      { unitId: "enemy-d", playerId: "p2", locationId: "D" }
    ]);
    expect(events(result).at(-1)).toEqual({
      schemaVersion: 1,
      kind: "game-finished",
      turnNumber: 1,
      result: { kind: "victory", winnerPlayerId: "p1" }
    });
    expectDeepFrozen(result.events);
    expect(session.revision.state.occupancy).toEqual([
      { locationId: "A", unitId: "alpha" }
    ]);
    expect(session.revision.state).toMatchObject({
      status: "finished",
      activePlayerId: null,
      activeUnitId: null,
      result: { kind: "victory", winnerPlayerId: "p1" }
    });
    expect(before.units.map(unit => unit.hp)).toEqual([10, 4, 4, 4]);
    expect(before.occupancy).toHaveLength(4);
  });

  test("preserves an explicit terminal draw and rejects any later end-turn", () => {
    const initial = stateFixture();
    const draw: MicroTacticsState = {
      ...initial,
      occupancy: [],
      units: initial.units.map(unit => ({
        ...unit,
        hp: 0,
        status: "defeated" as const
      })),
      activePlayerId: null,
      activeUnitId: null,
      phase: "select",
      status: "finished",
      result: { kind: "draw" }
    };
    const session = sessionFixture(draw);
    const result = session.transition(
      command(0, {
        schemaVersion: 1,
        kind: "end-turn",
        turnNumber: draw.turnNumber,
        playerId: "p1"
      })
    );
    expect(result).toMatchObject({ accepted: false, reason: "game-finished" });
    expect(session.revision.state).toEqual(draw);
  });

  test("deep-freezes accepted states/events while retaining the previous immutable state", () => {
    const session = sessionFixture();
    const previous = session.revision.state;
    const result = accept(session, unitCommand("activate-unit", previous));
    expectDeepFrozen(result.current.state);
    expectDeepFrozen(result.events);
    expectDeepFrozen(result.input);
    expectDeepFrozen(previous);
    expect(previous).toMatchObject({ phase: "select", activeUnitId: null });
    expect(result.current.state).toMatchObject({
      phase: "move",
      activeUnitId: "alpha"
    });
  });
});

function hexConfig(): MicroTacticsConfig {
  const coordinates: HexCoordinate[] = [];
  for (let q = -2; q <= 2; q += 1) {
    for (let r = -2; r <= 2; r += 1) {
      if (Math.max(Math.abs(q), Math.abs(r), Math.abs(-q - r)) <= 2)
        coordinates.push({ q, r });
    }
  }
  const topology = createHexTopology(coordinates.reverse());
  return {
    schemaVersion: 1,
    topology,
    terrain: topology.cells.map(cell => ({
      locationId: cell.id,
      kind: "plain",
      moveCost: 1,
      blocked: false
    })),
    units: [
      {
        id: "alpha",
        playerId: "p1",
        locationId: "hex:-2,0",
        maxHp: 10,
        movement: 3,
        effectIds: ["strike"]
      },
      {
        id: "bravo",
        playerId: "p2",
        locationId: "hex:2,0",
        maxHp: 10,
        movement: 3,
        effectIds: ["strike"]
      }
    ],
    effects: [
      {
        id: "strike",
        range: 2,
        area: 0,
        targetRelation: "enemy",
        steps: [{ kind: "damage", amount: 3 }]
      }
    ],
    turnOrder: ["p1", "p2"]
  };
}

describe("micro-tactics deterministic hex corpus and replay", () => {
  function completeCorpus() {
    const session = sessionFixture(stateFixture(hexConfig()));
    const submitted: MicroTacticsCommand[] = [];
    const submit = (value: MicroTacticsCommand) => {
      submitted.push(value);
      accept(session, value);
    };
    submit(unitCommand("activate-unit", session.revision.state));
    submit(moveCommand(session.revision.state, "hex:0,0"));
    submit(unitCommand("skip-act", session.revision.state));
    submit(endTurnCommand(session.revision.state));
    submit(unitCommand("activate-unit", session.revision.state, "bravo"));
    submit(unitCommand("skip-move", session.revision.state, "bravo"));
    submit(unitCommand("skip-act", session.revision.state, "bravo"));
    submit(endTurnCommand(session.revision.state));
    return { session, submitted };
  }
  test("is byte-deterministic across the full canonical radius-two hex corpus", () => {
    const left = completeCorpus();
    const right = completeCorpus();
    expect(left.submitted).toEqual(right.submitted);
    expect(right.session.snapshot()).toEqual(left.session.snapshot());
    expect(right.session.transcript()).toEqual(left.session.transcript());
    expect(canonicalHash(left.session.revision.state)).toBe(
      FULL_HEX_STATE_HASH
    );
    expect(left.session.revision.hash).toBe(FULL_HEX_REVISION_HASH);
    expect(canonicalHash(left.session.transcript())).toBe(
      FULL_HEX_TRANSCRIPT_HASH
    );
    expect(canonicalHash(right.session.revision.state)).toBe(
      FULL_HEX_STATE_HASH
    );
    expect(right.session.revision.hash).toBe(FULL_HEX_REVISION_HASH);
    expect(canonicalHash(right.session.transcript())).toBe(
      FULL_HEX_TRANSCRIPT_HASH
    );
  });

  test("restores and replays to exactly the same snapshot and transcript", () => {
    const { session } = completeCorpus();
    const rules = tacticsRulesForReplay;
    const restored = restoreSession(session.snapshot(), rules);
    expect(restored.snapshot()).toEqual(session.snapshot());
    const replayed = replay(session.transcript(), rules);
    expect(replayed.snapshot()).toEqual(session.snapshot());
    expect(replayed.transcript()).toEqual(session.transcript());
  });
});
