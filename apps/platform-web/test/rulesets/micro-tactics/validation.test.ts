import { describe, expect, test } from "bun:test";
import {
  MAX_LOCATION_ID_LENGTH,
  MAX_TOPOLOGY_LOCATIONS,
  command,
  createSession,
  createRngState,
  replay,
  createSquareTopology,
  topologyLocations
} from "@meshwork/core";
import {
  MAX_MICRO_TACTICS_EFFECTS,
  MAX_MICRO_TACTICS_EFFECT_STEPS,
  MAX_MICRO_TACTICS_GAME_ID_LENGTH,
  MAX_MICRO_TACTICS_PLAYERS,
  MAX_MICRO_TACTICS_UNITS,
  MAX_MICRO_TACTICS_VALUE,
  MICRO_TACTICS_APPROVAL,
  createInitialMicroTacticsState,
  findMovementPath,
  isMicroTacticsCommand,
  isMicroTacticsConfig,
  isMicroTacticsEvent,
  isMicroTacticsState,
  listEffectTargets,
  listReachableLocations,
  resolveApprovedMicroTacticsRules,
  validateMicroTacticsCommand,
  validateMicroTacticsConfig,
  validateMicroTacticsEvent,
  validateMicroTacticsState,
  type MicroTacticsConfig,
  type MicroTacticsEvent,
  type MicroTacticsState
} from "../../../src/rulesets/micro-tactics";

function configFixture(): MicroTacticsConfig {
  return {
    schemaVersion: 1,
    topology: createSquareTopology(3, 1),
    terrain: [
      { locationId: "square:0,0", kind: "plain", moveCost: 1, blocked: false },
      { locationId: "square:1,0", kind: "rough", moveCost: 2, blocked: false },
      { locationId: "square:2,0", kind: "plain", moveCost: 1, blocked: false }
    ],
    units: [
      {
        id: "alpha-scout",
        playerId: "alpha",
        locationId: "square:0,0",
        maxHp: 5,
        movement: 3,
        effectIds: ["strike"]
      },
      {
        id: "beta-scout",
        playerId: "beta",
        locationId: "square:2,0",
        maxHp: 5,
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
        steps: [{ kind: "damage", amount: 2 }]
      }
    ],
    turnOrder: ["alpha", "beta"]
  };
}

const copy = <T>(value: T): T => structuredClone(value);
type Mutable<T> = T extends readonly (infer Item)[]
  ? Mutable<Item>[]
  : T extends object
    ? { -readonly [Key in keyof T]: Mutable<T[Key]> }
    : T;
type MutableConfig = Mutable<MicroTacticsConfig>;
const mutableConfig = (): MutableConfig =>
  structuredClone(configFixture()) as MutableConfig;

function rejectConfig(value: unknown): void {
  expect(isMicroTacticsConfig(value)).toBe(false);
  expect(() => validateMicroTacticsConfig(value)).toThrow(TypeError);
}
function rejectState(value: unknown): void {
  expect(isMicroTacticsState(value)).toBe(false);
  expect(() => validateMicroTacticsState(value)).toThrow(TypeError);
}
function rejectCommand(value: unknown): void {
  expect(isMicroTacticsCommand(value)).toBe(false);
  expect(() => validateMicroTacticsCommand(value)).toThrow(TypeError);
}
function rejectEvent(value: unknown): void {
  expect(isMicroTacticsEvent(value)).toBe(false);
  expect(() => validateMicroTacticsEvent(value)).toThrow(TypeError);
}
function deepFrozen(value: unknown, seen = new Set<object>()): void {
  if (value === null || typeof value !== "object" || seen.has(value)) return;
  seen.add(value);
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value)) deepFrozen(child, seen);
}
function sparse<T>(items: readonly T[]): T[] {
  const result = [...items];
  Reflect.deleteProperty(result, "0");
  return result;
}
function extraArray<T>(items: readonly T[]): T[] {
  const result = [...items];
  Object.defineProperty(result, "extra", { enumerable: true, value: true });
  return result;
}
function descriptorOnlyProxy<T extends object>(value: T, onGet: () => void): T {
  return new Proxy(value, {
    get() {
      onGet();
      throw new Error("attacker get trap");
    }
  });
}

function movementEvent(): Extract<
  MicroTacticsEvent,
  { readonly kind: "unit-moved" }
> {
  return {
    schemaVersion: 1,
    kind: "unit-moved",
    turnNumber: 1,
    playerId: "alpha",
    unitId: "alpha-scout",
    fromLocationId: "square:0,0",
    toLocationId: "square:1,0",
    path: ["square:0,0", "square:1,0"],
    cost: 1
  };
}

function effectEvent(): MicroTacticsEvent {
  return {
    schemaVersion: 1,
    kind: "effect-applied",
    turnNumber: 1,
    playerId: "alpha",
    unitId: "alpha-scout",
    effectId: "strike",
    targetLocationId: "square:1,0",
    affectedLocationId: "square:1,0",
    stepIndex: 0,
    targetUnitId: "beta-scout",
    amount: 2,
    hpBefore: 5,
    hpAfter: 3
  };
}
describe("micro-tactics hostile-safe validation", () => {
  test("rejects accessors without invoking them and contains proxy traps", () => {
    const validators = [
      [isMicroTacticsConfig, validateMicroTacticsConfig],
      [isMicroTacticsState, validateMicroTacticsState],
      [isMicroTacticsCommand, validateMicroTacticsCommand]
    ] as const;
    for (const [isValid, validate] of validators) {
      let reads = 0;
      const accessor = Object.defineProperty({}, "schemaVersion", {
        enumerable: true,
        get() {
          reads += 1;
          return 1;
        }
      });
      expect(isValid(accessor)).toBe(false);
      expect(() => validate(accessor)).toThrow(TypeError);
      expect(reads).toBe(0);

      const proxy = new Proxy(
        {},
        {
          ownKeys() {
            throw new Error("hostile trap");
          }
        }
      );
      expect(() => isValid(proxy)).not.toThrow();
      expect(isValid(proxy)).toBe(false);
      expect(() => validate(proxy)).toThrow(TypeError);
    }
  });
  test("uses descriptor snapshots without invoking get traps at any depth", () => {
    let reads = 0;
    const onGet = (): void => {
      reads += 1;
    };
    const plainConfig = configFixture();
    const topology = structuredClone(createSquareTopology(3, 1));
    const proxiedTopology = descriptorOnlyProxy(
      {
        ...topology,
        offsets: descriptorOnlyProxy(
          topology.offsets.map(offset =>
            descriptorOnlyProxy({ ...offset }, onGet)
          ),
          onGet
        )
      },
      onGet
    );
    const proxiedConfig = descriptorOnlyProxy(
      {
        ...plainConfig,
        topology: proxiedTopology,
        terrain: descriptorOnlyProxy(
          plainConfig.terrain.map(entry =>
            descriptorOnlyProxy({ ...entry }, onGet)
          ),
          onGet
        ),
        units: descriptorOnlyProxy(
          plainConfig.units.map(unit =>
            descriptorOnlyProxy(
              {
                ...unit,
                effectIds: descriptorOnlyProxy([...unit.effectIds], onGet)
              },
              onGet
            )
          ),
          onGet
        ),
        effects: descriptorOnlyProxy(
          plainConfig.effects.map(effect =>
            descriptorOnlyProxy(
              {
                ...effect,
                steps: descriptorOnlyProxy(
                  effect.steps.map(step =>
                    descriptorOnlyProxy({ ...step }, onGet)
                  ),
                  onGet
                )
              },
              onGet
            )
          ),
          onGet
        ),
        turnOrder: descriptorOnlyProxy([...plainConfig.turnOrder], onGet)
      },
      onGet
    );
    expect(isMicroTacticsConfig(proxiedConfig)).toBe(true);
    expect(() => validateMicroTacticsConfig(proxiedConfig)).not.toThrow();

    const plainState = createInitialMicroTacticsState(plainConfig);
    const proxiedState = descriptorOnlyProxy(
      {
        ...plainState,
        topology: proxiedTopology,
        terrain: descriptorOnlyProxy(
          plainState.terrain.map(entry =>
            descriptorOnlyProxy({ ...entry }, onGet)
          ),
          onGet
        ),
        occupancy: descriptorOnlyProxy(
          plainState.occupancy.map(entry =>
            descriptorOnlyProxy({ ...entry }, onGet)
          ),
          onGet
        ),
        units: descriptorOnlyProxy(
          plainState.units.map(unit =>
            descriptorOnlyProxy(
              {
                ...unit,
                effectIds: descriptorOnlyProxy([...unit.effectIds], onGet)
              },
              onGet
            )
          ),
          onGet
        ),
        effects: descriptorOnlyProxy(
          plainState.effects.map(effect =>
            descriptorOnlyProxy(
              {
                ...effect,
                steps: descriptorOnlyProxy(
                  effect.steps.map(step =>
                    descriptorOnlyProxy({ ...step }, onGet)
                  ),
                  onGet
                )
              },
              onGet
            )
          ),
          onGet
        ),
        turnOrder: descriptorOnlyProxy([...plainState.turnOrder], onGet)
      },
      onGet
    );
    expect(isMicroTacticsState(proxiedState)).toBe(true);
    expect(() => validateMicroTacticsState(proxiedState)).not.toThrow();

    const commandValue = descriptorOnlyProxy(
      {
        schemaVersion: 1 as const,
        kind: "activate-unit" as const,
        turnNumber: 1,
        playerId: "alpha",
        unitId: "alpha-scout"
      },
      onGet
    );
    expect(isMicroTacticsCommand(commandValue)).toBe(true);
    expect(() => validateMicroTacticsCommand(commandValue)).not.toThrow();
    let statefulReads = 0;
    const statefulCommand = new Proxy(
      {
        schemaVersion: 1 as const,
        kind: "activate-unit" as const,
        turnNumber: 1,
        playerId: "alpha",
        unitId: "alpha-scout"
      },
      {
        get(target, key, receiver) {
          statefulReads += 1;
          return statefulReads % 2 === 0
            ? Reflect.get(target, key, receiver)
            : "corrupt";
        }
      }
    );
    expect(isMicroTacticsCommand(statefulCommand)).toBe(true);
    expect(() => validateMicroTacticsCommand(statefulCommand)).not.toThrow();
    expect(statefulReads).toBe(0);

    const eventValue = descriptorOnlyProxy(
      {
        ...movementEvent(),
        path: descriptorOnlyProxy([...movementEvent().path], onGet)
      },
      onGet
    );
    expect(isMicroTacticsEvent(eventValue)).toBe(true);
    expect(() => validateMicroTacticsEvent(eventValue)).not.toThrow();

    const approvalValue = descriptorOnlyProxy(
      {
        ...MICRO_TACTICS_APPROVAL,
        schemas: descriptorOnlyProxy(
          { ...MICRO_TACTICS_APPROVAL.schemas },
          onGet
        ),
        metadata: descriptorOnlyProxy(
          {
            ...MICRO_TACTICS_APPROVAL.metadata,
            closureFiles: descriptorOnlyProxy(
              [...MICRO_TACTICS_APPROVAL.metadata.closureFiles],
              onGet
            )
          },
          onGet
        )
      },
      onGet
    );
    expect(resolveApprovedMicroTacticsRules(approvalValue)).toBe(
      resolveApprovedMicroTacticsRules(MICRO_TACTICS_APPROVAL)
    );
    expect(reads).toBe(0);
  });

  test("normalizes descriptor trap failures without leaking attacker errors", () => {
    const attacker = new Error("attacker descriptor trap");
    const hostile = new Proxy(
      {},
      {
        getOwnPropertyDescriptor() {
          throw attacker;
        },
        ownKeys() {
          return ["schemaVersion", "kind", "turnNumber", "playerId", "unitId"];
        }
      }
    );
    let thrown: unknown;
    try {
      validateMicroTacticsCommand(hostile);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(TypeError);
    expect(thrown).not.toBe(attacker);
    expect((thrown as Error).message).not.toContain("attacker descriptor trap");
    expect(() =>
      resolveApprovedMicroTacticsRules(hostile as typeof MICRO_TACTICS_APPROVAL)
    ).toThrow("Micro-tactics rules approval mismatch");
  });
  test("rejects descriptor-invalid authority at transition and replay boundaries", () => {
    const rules = resolveApprovedMicroTacticsRules(MICRO_TACTICS_APPROVAL);
    const session = createSession({
      initialState: createInitialMicroTacticsState(configFixture()),
      rng: createRngState(71),
      rules
    });
    const before = session.revision;
    let commandReads = 0;
    const hostileCommand = new Proxy(
      {
        schemaVersion: 2,
        kind: "activate-unit" as const,
        turnNumber: 1,
        playerId: "mallory",
        unitId: "alpha-scout"
      },
      {
        get(target, key, receiver) {
          commandReads += 1;
          if (key === "schemaVersion") return 1;
          if (key === "playerId")
            return commandReads % 2 === 0 ? "alpha" : "mallory";
          return Reflect.get(target, key, receiver);
        }
      }
    );
    const rejected = session.transition({
      kind: "command",
      sequence: 0,
      command: hostileCommand
    } as Parameters<typeof session.transition>[0]);
    expect(rejected.accepted).toBe(false);
    if (!rejected.accepted) expect(rejected.reason).toBe("malformed-command");
    expect(session.revision).toBe(before);
    expect(commandReads).toBe(0);

    const accepted = session.transition(
      command(1, {
        schemaVersion: 1,
        kind: "activate-unit",
        turnNumber: 1,
        playerId: "alpha",
        unitId: "alpha-scout"
      })
    );
    expect(accepted.accepted).toBe(true);
    const moved = session.transition(
      command(2, {
        schemaVersion: 1,
        kind: "move-unit",
        turnNumber: 1,
        playerId: "alpha",
        unitId: "alpha-scout",
        destinationId: "square:1,0"
      })
    );
    expect(moved.accepted).toBe(true);
    const transcript = session.transcript();
    const replayBefore = session.revision;
    let eventReads = 0;
    const firstRecordIndex = transcript.records.findIndex(
      record => record.events.length > 0
    );
    if (firstRecordIndex < 0)
      throw new Error("Expected an accepted event record");
    const firstRecord = transcript.records[firstRecordIndex]!;
    const firstEvent = firstRecord.events[0]!;
    const hostileEvent = new Proxy(
      { ...firstEvent.event, schemaVersion: 2 },
      {
        get(target, key, receiver) {
          eventReads += 1;
          if (key === "schemaVersion") return 1;
          if (key === "playerId")
            return eventReads % 2 === 0 ? "alpha" : "mallory";
          return Reflect.get(target, key, receiver);
        }
      }
    );
    const hostileTranscript = {
      ...transcript,
      records: transcript.records.map((record, index) =>
        index === firstRecordIndex
          ? {
              ...firstRecord,
              events: [
                { ...firstEvent, event: hostileEvent },
                ...firstRecord.events.slice(1)
              ]
            }
          : record
      )
    };
    expect(() =>
      replay(hostileTranscript as unknown as typeof transcript, rules)
    ).toThrow();
    expect(session.revision).toBe(replayBefore);
    expect(eventReads).toBe(0);
  });

  test("rejects cycles, non-JSON values, non-finite numbers, and noncanonical arrays", () => {
    const cyclic = configFixture() as MicroTacticsConfig & { self?: unknown };
    cyclic.self = cyclic;
    rejectConfig(cyclic);
    for (const invalid of [
      undefined,
      1n,
      Symbol("x"),
      () => 1,
      NaN,
      Infinity,
      -Infinity
    ]) {
      const candidate = copy(configFixture()) as unknown as Record<
        string,
        unknown
      >;
      candidate.schemaVersion = invalid;
      rejectConfig(candidate);
    }
    const base = configFixture();
    for (const terrain of [sparse(base.terrain), extraArray(base.terrain)])
      rejectConfig({ ...base, terrain });
    for (const units of [sparse(base.units), extraArray(base.units)])
      rejectConfig({ ...base, units });
    for (const effects of [sparse(base.effects), extraArray(base.effects)])
      rejectConfig({ ...base, effects });
    for (const turnOrder of [
      sparse(base.turnOrder),
      extraArray(base.turnOrder)
    ])
      rejectConfig({ ...base, turnOrder });
  });

  test("applies cycle and non-JSON rejection to state and command inputs too", () => {
    for (const invalid of [
      undefined,
      1n,
      Symbol("x"),
      () => 1,
      NaN,
      Infinity
    ]) {
      rejectState(invalid);
      rejectCommand(invalid);
    }
    const stateCycle: Record<string, unknown> = {};
    stateCycle.self = stateCycle;
    rejectState(stateCycle);
    const baseCommand = {
      schemaVersion: 1,
      kind: "activate-unit",
      turnNumber: 1,
      playerId: "alpha",
      unitId: "alpha-scout"
    } as const;
    const commandCycle = { ...baseCommand } as Record<string, unknown>;
    commandCycle.self = commandCycle;
    rejectCommand(commandCycle);
    rejectState({
      ...createInitialMicroTacticsState(configFixture()),
      activePlayerId: 1n
    });
    rejectCommand({ ...baseCommand, playerId: 1n });
  });

  test("rejects huge and deep unknown fields before traversing them", () => {
    let traversals = 0;
    const trap = new Proxy(
      {},
      {
        getPrototypeOf() {
          traversals += 1;
          throw new Error("unknown subtree was traversed");
        }
      }
    );
    let deep: unknown = trap;
    for (let index = 0; index < 128; index += 1) deep = { child: deep };
    const huge = Array.from({ length: 20_000 }, (_, index) =>
      index === 0 ? trap : null
    );
    const unknownPayloads = [deep, huge];
    const commandValue = {
      schemaVersion: 1,
      kind: "activate-unit",
      turnNumber: 1,
      playerId: "alpha",
      unitId: "alpha-scout"
    } as const;
    const candidates = [
      [validateMicroTacticsConfig, configFixture()],
      [
        validateMicroTacticsState,
        createInitialMicroTacticsState(configFixture())
      ],
      [validateMicroTacticsCommand, commandValue],
      [validateMicroTacticsEvent, movementEvent()]
    ] as const;

    for (const payload of unknownPayloads) {
      for (const [validate, valid] of candidates)
        expect(() =>
          validate({ ...valid, unknownHostileSubtree: payload })
        ).toThrow(TypeError);
      expect(() =>
        resolveApprovedMicroTacticsRules({
          ...MICRO_TACTICS_APPROVAL,
          unknownHostileSubtree: payload
        } as typeof MICRO_TACTICS_APPROVAL)
      ).toThrow("Micro-tactics rules approval mismatch");
    }
    expect(traversals).toBe(0);
  });

  test("validates moved paths against topology bounds and endpoints", () => {
    expect(() => validateMicroTacticsEvent(movementEvent())).not.toThrow();

    rejectEvent({ ...movementEvent(), path: ["square:0,0"] });
    rejectEvent({
      ...movementEvent(),
      path: Array.from(
        { length: MAX_TOPOLOGY_LOCATIONS + 1 },
        () => "square:0,0"
      )
    });
    rejectEvent({
      ...movementEvent(),
      path: ["square:2,0", "square:1,0"]
    });
    rejectEvent({
      ...movementEvent(),
      path: ["square:0,0", "square:2,0"]
    });
  });

  test("requires effect HP to equal saturating damage arithmetic", () => {
    expect(() => validateMicroTacticsEvent(effectEvent())).not.toThrow();
    expect(() =>
      validateMicroTacticsEvent({
        ...effectEvent(),
        amount: 10,
        hpAfter: 0
      })
    ).not.toThrow();
    rejectEvent({ ...effectEvent(), hpAfter: 4 });
    rejectEvent({ ...effectEvent(), amount: 10, hpAfter: 1 });
  });
});

describe("micro-tactics config limits and exact keys", () => {
  test("accepts inclusive scalar limits", () => {
    const value = mutableConfig();
    value.terrain[0]!.moveCost = MAX_MICRO_TACTICS_VALUE;
    value.units[0]!.maxHp = MAX_MICRO_TACTICS_VALUE;
    value.units[0]!.movement = MAX_MICRO_TACTICS_VALUE;
    value.effects[0]!.range = 0;
    value.effects[0]!.area = MAX_MICRO_TACTICS_VALUE;
    value.effects[0]!.steps[0]!.amount = MAX_MICRO_TACTICS_VALUE;
    expect(isMicroTacticsConfig(value)).toBe(true);
    expect(() => validateMicroTacticsConfig(value)).not.toThrow();
  });

  test("rejects every scalar outside its domain", () => {
    const positive: readonly [
      (c: MutableConfig, n: number) => void,
      readonly number[]
    ][] = [
      [
        (c, n) => {
          c.terrain[0]!.moveCost = n;
        },
        [0, -1, 1.5, -0, MAX_MICRO_TACTICS_VALUE + 1, NaN, Infinity]
      ],
      [
        (c, n) => {
          c.units[0]!.maxHp = n;
        },
        [0, -1, 1.5, -0, MAX_MICRO_TACTICS_VALUE + 1, NaN, Infinity]
      ],
      [
        (c, n) => {
          c.units[0]!.movement = n;
        },
        [0, -1, 1.5, -0, MAX_MICRO_TACTICS_VALUE + 1, NaN, Infinity]
      ],
      [
        (c, n) => {
          c.effects[0]!.steps[0]!.amount = n;
        },
        [0, -1, 1.5, -0, MAX_MICRO_TACTICS_VALUE + 1, NaN, Infinity]
      ],
      [
        (c, n) => {
          c.effects[0]!.range = n;
        },
        [-1, 1.5, -0, MAX_MICRO_TACTICS_VALUE + 1, NaN, Infinity]
      ],
      [
        (c, n) => {
          c.effects[0]!.area = n;
        },
        [-1, 1.5, -0, MAX_MICRO_TACTICS_VALUE + 1, NaN, Infinity]
      ]
    ];
    for (const [mutate, values] of positive)
      for (const n of values) {
        const candidate = mutableConfig();
        mutate(candidate, n);
        rejectConfig(candidate);
      }
  });

  test("enforces unit, effect, step, and player maxima", () => {
    const topology = createSquareTopology(MAX_MICRO_TACTICS_UNITS + 1, 1);
    const terrain = Array.from(
      { length: MAX_MICRO_TACTICS_UNITS + 1 },
      (_, x) => ({
        locationId: `square:${x},0`,
        kind: "plain" as const,
        moveCost: 1,
        blocked: false
      })
    );
    const units = Array.from(
      { length: MAX_MICRO_TACTICS_UNITS + 1 },
      (_, i) => ({
        id: `unit-${String(i).padStart(2, "0")}`,
        playerId: i % 2 ? "beta" : "alpha",
        locationId: `square:${i},0`,
        maxHp: 1,
        movement: 1,
        effectIds: ["strike"]
      })
    );
    rejectConfig({ ...configFixture(), topology, terrain, units });

    const effects = Array.from(
      { length: MAX_MICRO_TACTICS_EFFECTS + 1 },
      (_, i) => ({
        id: `effect-${String(i).padStart(2, "0")}`,
        range: 0,
        area: 0,
        targetRelation: "enemy" as const,
        steps: [{ kind: "damage" as const, amount: 1 }]
      })
    );
    rejectConfig({ ...configFixture(), effects });

    const steps = Array.from(
      { length: MAX_MICRO_TACTICS_EFFECT_STEPS + 1 },
      () => ({ kind: "damage" as const, amount: 1 })
    );
    rejectConfig({
      ...configFixture(),
      effects: [{ ...configFixture().effects[0]!, steps }]
    });

    const turnOrder = Array.from(
      { length: MAX_MICRO_TACTICS_PLAYERS + 1 },
      (_, i) => `player-${i}`
    );
    rejectConfig({ ...configFixture(), turnOrder });
  });

  test("accepts every collection at its inclusive maximum", () => {
    const unitTopology = createSquareTopology(MAX_MICRO_TACTICS_UNITS, 1);
    const unitTerrain = Array.from(
      { length: MAX_MICRO_TACTICS_UNITS },
      (_, x) => ({
        locationId: `square:${x},0`,
        kind: "plain" as const,
        moveCost: 1,
        blocked: false
      })
    );
    const maxUnits = Array.from(
      { length: MAX_MICRO_TACTICS_UNITS },
      (_, i) => ({
        id: `unit-${String(i).padStart(2, "0")}`,
        playerId: i % 2 ? "beta" : "alpha",
        locationId: `square:${i},0`,
        maxHp: 1,
        movement: 1,
        effectIds: ["strike"]
      })
    );
    expect(() =>
      validateMicroTacticsConfig({
        ...configFixture(),
        topology: unitTopology,
        terrain: unitTerrain,
        units: maxUnits
      })
    ).not.toThrow();

    const maxEffects = Array.from(
      { length: MAX_MICRO_TACTICS_EFFECTS },
      (_, i) => ({
        id: `effect-${String(i).padStart(2, "0")}`,
        range: 0,
        area: 0,
        targetRelation: "enemy" as const,
        steps: [{ kind: "damage" as const, amount: 1 }]
      })
    );
    expect(() =>
      validateMicroTacticsConfig({
        ...configFixture(),
        units: configFixture().units.map(unit => ({
          ...unit,
          effectIds: ["effect-00"]
        })),
        effects: maxEffects
      })
    ).not.toThrow();

    const maxSteps = Array.from(
      { length: MAX_MICRO_TACTICS_EFFECT_STEPS },
      () => ({
        kind: "damage" as const,
        amount: 1
      })
    );
    expect(() =>
      validateMicroTacticsConfig({
        ...configFixture(),
        effects: [{ ...configFixture().effects[0]!, steps: maxSteps }]
      })
    ).not.toThrow();

    const playerTopology = createSquareTopology(MAX_MICRO_TACTICS_PLAYERS, 1);
    const playerTerrain = Array.from(
      { length: MAX_MICRO_TACTICS_PLAYERS },
      (_, x) => ({
        locationId: `square:${x},0`,
        kind: "plain" as const,
        moveCost: 1,
        blocked: false
      })
    );
    const turnOrder = Array.from(
      { length: MAX_MICRO_TACTICS_PLAYERS },
      (_, i) => `player-${i}`
    );
    const playerUnits = turnOrder.map((playerId, i) => ({
      id: `unit-${i}`,
      playerId,
      locationId: `square:${i},0`,
      maxHp: 1,
      movement: 1,
      effectIds: ["strike"]
    }));
    expect(() =>
      validateMicroTacticsConfig({
        ...configFixture(),
        topology: playerTopology,
        terrain: playerTerrain,
        units: playerUnits,
        turnOrder
      })
    ).not.toThrow();
    const maximumTopology = createSquareTopology(64, 64);
    expect(topologyLocations(maximumTopology)).toHaveLength(
      MAX_TOPOLOGY_LOCATIONS
    );
    const maximumTerrain = topologyLocations(maximumTopology).map(
      locationId => ({
        locationId,
        kind: "plain" as const,
        moveCost: 1,
        blocked: false
      })
    );
    expect(() =>
      validateMicroTacticsConfig({
        ...configFixture(),
        topology: maximumTopology,
        terrain: maximumTerrain,
        units: [
          {
            ...configFixture().units[0]!,
            locationId: maximumTerrain[0]!.locationId
          },
          {
            ...configFixture().units[1]!,
            locationId: maximumTerrain.at(-1)!.locationId
          }
        ]
      })
    ).not.toThrow();
  });

  test("requires exact nested keys and strict lowercase kebab IDs", () => {
    for (const select of [
      (c: MutableConfig) => c.terrain[0]!,
      (c: MutableConfig) => c.units[0]!,
      (c: MutableConfig) => c.effects[0]!,
      (c: MutableConfig) => c.effects[0]!.steps[0]!
    ]) {
      for (const key of Object.keys(select(mutableConfig()))) {
        const candidate = mutableConfig();
        Reflect.deleteProperty(select(candidate), key);
        rejectConfig(candidate);
      }
    }
    const base = configFixture();
    rejectConfig({ ...base, projection: "isometric" });
    for (const key of Object.keys(base)) {
      const missingTopLevel = { ...base } as Record<string, unknown>;
      Reflect.deleteProperty(missingTopLevel, key);
      rejectConfig(missingTopLevel);
    }
    for (const id of [
      "",
      "Alpha",
      "alpha_beta",
      "-alpha",
      "alpha-",
      "alpha--beta",
      "a".repeat(MAX_MICRO_TACTICS_GAME_ID_LENGTH + 1)
    ]) {
      const candidate = mutableConfig();
      candidate.units[0]!.id = id;
      rejectConfig(candidate);
    }
    for (const mutate of [
      (c: MutableConfig) => {
        (c.terrain[0] as unknown as Record<string, unknown>).extra = true;
      },
      (c: MutableConfig) => {
        (c.units[0] as unknown as Record<string, unknown>).hp = 5;
      },
      (c: MutableConfig) => {
        (c.effects[0] as unknown as Record<string, unknown>).extra = true;
      },
      (c: MutableConfig) => {
        (c.effects[0]!.steps[0] as unknown as Record<string, unknown>).extra =
          true;
      }
    ]) {
      const candidate = mutableConfig();
      mutate(candidate);
      rejectConfig(candidate);
    }
  });
});

describe("micro-tactics config canonical references", () => {
  test("requires topology-complete, topology-ranked terrain and blocked walls", () => {
    const base = configFixture();
    rejectConfig({ ...base, terrain: base.terrain.slice(1) });
    rejectConfig({ ...base, terrain: [...base.terrain, base.terrain[0]!] });
    rejectConfig({ ...base, terrain: [...base.terrain].reverse() });
    rejectConfig({
      ...base,
      terrain: base.terrain.map((v, i) =>
        i ? v : { ...v, locationId: "missing" }
      )
    });
    rejectConfig({
      ...base,
      terrain: base.terrain.map((v, i) =>
        i ? v : { ...v, kind: "wall" as const, blocked: false }
      )
    });
  });

  test("requires canonical unique arrays and non-dangling references", () => {
    const base = configFixture();
    rejectConfig({ ...base, units: [...base.units].reverse() });
    rejectConfig({
      ...base,
      units: [base.units[0]!, { ...base.units[1]!, id: base.units[0]!.id }]
    });
    rejectConfig({
      ...base,
      units: [
        base.units[0]!,
        { ...base.units[1]!, locationId: base.units[0]!.locationId }
      ]
    });
    rejectConfig({
      ...base,
      units: [{ ...base.units[0]!, locationId: "missing" }, base.units[1]!]
    });
    rejectConfig({
      ...base,
      units: [{ ...base.units[0]!, effectIds: ["missing"] }, base.units[1]!]
    });
    rejectConfig({
      ...base,
      units: [
        { ...base.units[0]!, effectIds: ["strike", "strike"] },
        base.units[1]!
      ]
    });
    rejectConfig({
      ...base,
      effects: [base.effects[0]!, { ...base.effects[0]!, id: "strike" }]
    });
    rejectConfig({ ...base, turnOrder: ["alpha", "alpha"] });
    rejectConfig({ ...base, turnOrder: ["alpha"] });
    rejectConfig({ ...base, turnOrder: ["alpha", "beta", "gamma"] });
    rejectConfig({
      ...base,
      units: [{ ...base.units[0]!, playerId: "missing" }, base.units[1]!]
    });
  });

  test("rejects sparse and noncanonical nested arrays", () => {
    const base = configFixture();
    rejectConfig({
      ...base,
      units: [
        { ...base.units[0]!, effectIds: sparse(base.units[0]!.effectIds) },
        base.units[1]!
      ]
    });
    rejectConfig({
      ...base,
      units: [
        { ...base.units[0]!, effectIds: extraArray(base.units[0]!.effectIds) },
        base.units[1]!
      ]
    });
    rejectConfig({
      ...base,
      effects: [{ ...base.effects[0]!, steps: sparse(base.effects[0]!.steps) }]
    });
    rejectConfig({
      ...base,
      effects: [
        { ...base.effects[0]!, steps: extraArray(base.effects[0]!.steps) }
      ]
    });
  });
});

const stateFixture = (): MicroTacticsState =>
  copy(createInitialMicroTacticsState(configFixture()));

describe("micro-tactics state invariants", () => {
  test("accepts canonical state and rejects exact-key and copied-data violations", () => {
    const state = stateFixture();
    expect(isMicroTacticsState(state)).toBe(true);
    expect(() => validateMicroTacticsState(state)).not.toThrow();
    rejectState({ ...state, camera: { x: 0, y: 0 } });
    for (const key of Object.keys(state)) {
      const missing = { ...state } as Record<string, unknown>;
      Reflect.deleteProperty(missing, key);
      rejectState(missing);
    }
    rejectState({ ...state, effects: [...state.effects, state.effects[0]!] });
    rejectState({ ...state, terrain: state.terrain.slice(1) });
    rejectState({
      ...state,
      units: [state.units[0]!, { ...state.units[1]!, id: state.units[0]!.id }]
    });
    rejectState({
      ...state,
      units: [{ ...state.units[0]!, effectIds: ["missing"] }, state.units[1]!]
    });
    rejectState({ ...state, turnOrder: ["alpha", "alpha"] });
  });

  test("requires a positive safe turn number", () => {
    for (const turnNumber of [
      0,
      -1,
      1.5,
      -0,
      NaN,
      Infinity,
      Number.MAX_SAFE_INTEGER + 1
    ])
      rejectState({ ...stateFixture(), turnNumber });
    expect(() =>
      validateMicroTacticsState({
        ...stateFixture(),
        turnNumber: Number.MAX_SAFE_INTEGER
      })
    ).not.toThrow();
  });

  test("requires canonical one-to-one living occupancy", () => {
    const s = stateFixture();
    rejectState({ ...s, occupancy: s.occupancy.slice(1) });
    rejectState({ ...s, occupancy: [...s.occupancy].reverse() });
    rejectState({ ...s, occupancy: [...s.occupancy, s.occupancy[0]!] });
    rejectState({
      ...s,
      occupancy: [
        { ...s.occupancy[0]!, locationId: "missing" },
        s.occupancy[1]!
      ]
    });
    rejectState({
      ...s,
      occupancy: [{ ...s.occupancy[0]!, unitId: "missing" }, s.occupancy[1]!]
    });
    rejectState({
      ...s,
      occupancy: [
        s.occupancy[0]!,
        { ...s.occupancy[1]!, locationId: s.occupancy[0]!.locationId }
      ]
    });
    rejectState({ ...s, occupancy: sparse(s.occupancy) });
    rejectState({ ...s, occupancy: extraArray(s.occupancy) });
    for (const key of Object.keys(s.occupancy[0]!)) {
      const entry = { ...s.occupancy[0]! } as Record<string, unknown>;
      Reflect.deleteProperty(entry, key);
      rejectState({ ...s, occupancy: [entry, s.occupancy[1]!] });
    }
  });

  test("enforces HP/status consistency and defeated occupancy removal", () => {
    const s = stateFixture();
    for (const key of Object.keys(s.units[0]!)) {
      const unit = { ...s.units[0]! } as Record<string, unknown>;
      Reflect.deleteProperty(unit, key);
      rejectState({ ...s, units: [unit, s.units[1]!] });
    }
    for (const hp of [-1, 0, 1.5, 6, NaN, Infinity])
      rejectState({ ...s, units: [{ ...s.units[0]!, hp }, s.units[1]!] });
    rejectState({
      ...s,
      units: [{ ...s.units[0]!, status: "defeated" }, s.units[1]!]
    });
    const defeated = { ...s.units[1]!, hp: 0, status: "defeated" as const };
    rejectState({ ...s, units: [s.units[0]!, defeated] });
    rejectState({
      ...s,
      units: [s.units[0]!, { ...defeated, hp: 1 }],
      occupancy: s.occupancy.slice(0, 1)
    });
    for (const maxHp of [0, 1.5, MAX_MICRO_TACTICS_VALUE + 1, NaN, Infinity])
      rejectState({ ...s, units: [{ ...s.units[0]!, maxHp }, s.units[1]!] });
    for (const movement of [0, 1.5, MAX_MICRO_TACTICS_VALUE + 1, NaN, Infinity])
      rejectState({ ...s, units: [{ ...s.units[0]!, movement }, s.units[1]!] });
    rejectState({
      ...s,
      units: [{ ...s.units[0]!, status: "unknown" }, s.units[1]!]
    });
  });

  test("enforces playing phase, player, active-unit, and result relationships", () => {
    const s = stateFixture();
    rejectState({ ...s, activePlayerId: "missing" });
    rejectState({ ...s, result: { kind: "victory", winnerPlayerId: "alpha" } });
    rejectState({ ...s, status: "finished" });
    for (const phase of ["move", "act", "end-turn"] as const)
      rejectState({ ...s, phase, activeUnitId: null });
    rejectState({ ...s, phase: "select", activeUnitId: "alpha-scout" });
    rejectState({ ...s, phase: "move", activeUnitId: "beta-scout" });
    for (const phase of ["move", "act", "end-turn"] as const)
      expect(() =>
        validateMicroTacticsState({ ...s, phase, activeUnitId: "alpha-scout" })
      ).not.toThrow();
    rejectState({ ...s, phase: "unknown" });
    rejectState({ ...s, status: "unknown" });
  });

  test("requires exact terminal victory and draw semantics", () => {
    const s = stateFixture();
    const defeated = { ...s.units[1]!, hp: 0, status: "defeated" as const };
    const victory = {
      ...s,
      units: [s.units[0]!, defeated],
      occupancy: s.occupancy.slice(0, 1),
      phase: "select" as const,
      activePlayerId: null,
      activeUnitId: null,
      status: "finished" as const,
      result: { kind: "victory" as const, winnerPlayerId: "alpha" }
    };
    expect(() => validateMicroTacticsState(victory)).not.toThrow();
    rejectState({
      ...victory,
      result: { kind: "victory", winnerPlayerId: "beta" }
    });
    rejectState({ ...victory, activePlayerId: "alpha" });
    rejectState({ ...victory, phase: "act", activeUnitId: "alpha-scout" });
    const draw = {
      ...victory,
      units: s.units.map(unit => ({
        ...unit,
        hp: 0,
        status: "defeated" as const
      })),
      occupancy: [],
      result: { kind: "draw" as const }
    };
    expect(() => validateMicroTacticsState(draw)).not.toThrow();
    rejectState({
      ...draw,
      result: { kind: "victory", winnerPlayerId: "alpha" }
    });
    rejectState({
      ...s,
      status: "finished",
      phase: "select",
      activePlayerId: null,
      activeUnitId: null,
      result: { kind: "draw" }
    });
    rejectState({ ...draw, result: { kind: "draw", winnerPlayerId: "alpha" } });
  });
});

const commands = [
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
    destinationId: "square:1,0"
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
    targetLocationId: "square:2,0"
  },
  {
    schemaVersion: 1,
    kind: "skip-act",
    turnNumber: 1,
    playerId: "alpha",
    unitId: "alpha-scout"
  },
  { schemaVersion: 1, kind: "end-turn", turnNumber: 1, playerId: "alpha" }
] as const;

describe("micro-tactics command exact union", () => {
  test("accepts all six exact shapes", () => {
    for (const command of commands) {
      expect(isMicroTacticsCommand(command)).toBe(true);
      expect(() => validateMicroTacticsCommand(command)).not.toThrow();
    }
  });

  test("rejects missing, extra, cross-variant, and unknown fields", () => {
    for (const command of commands) {
      rejectCommand({ ...command, projection: "screen" });
      for (const key of Object.keys(command)) {
        const missing = { ...command } as Record<string, unknown>;
        Reflect.deleteProperty(missing, key);
        rejectCommand(missing);
      }
    }
    rejectCommand({ ...commands[0], kind: "unknown" });
    rejectCommand({ ...commands[0], destinationId: "square:1,0" });
    rejectCommand({ ...commands[5], unitId: "alpha-scout" });
    rejectCommand({
      ...commands[1],
      effectId: "strike",
      targetLocationId: "square:2,0"
    });
  });

  test("rejects malformed common and variant fields", () => {
    for (const turnNumber of [
      0,
      -1,
      1.5,
      -0,
      NaN,
      Infinity,
      Number.MAX_SAFE_INTEGER + 1
    ])
      rejectCommand({ ...commands[0], turnNumber });
    for (const schemaVersion of [0, 2, "1"])
      rejectCommand({ ...commands[0], schemaVersion });
    for (const playerId of [
      "",
      "Alpha",
      "alpha_beta",
      "a".repeat(MAX_MICRO_TACTICS_GAME_ID_LENGTH + 1)
    ])
      rejectCommand({ ...commands[0], playerId });
    for (const unitId of [
      "",
      "Alpha",
      "alpha_beta",
      "a".repeat(MAX_MICRO_TACTICS_GAME_ID_LENGTH + 1)
    ])
      rejectCommand({ ...commands[0], unitId });
    rejectCommand({ ...commands[1], destinationId: "" });
    rejectCommand({ ...commands[3], effectId: "Strike" });
    rejectCommand({ ...commands[3], targetLocationId: "" });
  });

  test("accepts bounded identifiers and rejects overlong locations", () => {
    const maxId = "a".repeat(MAX_MICRO_TACTICS_GAME_ID_LENGTH);
    expect(() =>
      validateMicroTacticsCommand({
        ...commands[0],
        playerId: maxId,
        unitId: maxId
      })
    ).not.toThrow();
    expect(() =>
      validateMicroTacticsCommand({
        ...commands[1],
        destinationId: "x".repeat(MAX_LOCATION_ID_LENGTH)
      })
    ).not.toThrow();
    rejectCommand({
      ...commands[1],
      destinationId: "x".repeat(MAX_LOCATION_ID_LENGTH + 1)
    });
    rejectCommand({
      ...commands[3],
      targetLocationId: "x".repeat(MAX_LOCATION_ID_LENGTH + 1)
    });
  });
});

describe("micro-tactics frozen validation boundaries", () => {
  test("deep-freezes creation and query results", () => {
    const state = createInitialMicroTacticsState(configFixture());
    deepFrozen(state);
    deepFrozen(listReachableLocations(state, "alpha-scout"));
    deepFrozen(findMovementPath(state, "alpha-scout", "square:1,0"));
    deepFrozen(listEffectTargets(state, "alpha-scout", "strike"));
  });

  test("deep-freezes accepted transition state and event boundaries", () => {
    const session = createSession({
      initialState: createInitialMicroTacticsState(configFixture()),
      rng: createRngState(41),
      rules: resolveApprovedMicroTacticsRules(MICRO_TACTICS_APPROVAL)
    });
    const result = session.transition(command(0, commands[0]));
    expect(result.accepted).toBe(true);
    if (!result.accepted) return;
    deepFrozen(result.current.state);
    for (const event of result.events) deepFrozen(event.event);
  });

  test("queries reject invalid state before reading it", () => {
    const invalid = {
      ...stateFixture(),
      turnNumber: 0
    } as unknown as MicroTacticsState;
    expect(() => listReachableLocations(invalid, "alpha-scout")).toThrow(
      TypeError
    );
    expect(() =>
      findMovementPath(invalid, "alpha-scout", "square:1,0")
    ).toThrow(TypeError);
    expect(() => listEffectTargets(invalid, "alpha-scout", "strike")).toThrow(
      TypeError
    );
  });
});
