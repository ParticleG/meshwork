import {
  freezeJson,
  MAX_LOCATION_ID_LENGTH,
  MAX_TOPOLOGY_LOCATIONS,
  topologyHasLocation,
  topologyLocations,
  validateTopology,
  type JsonValue,
  type Topology
} from "@meshwork/core";
import type {
  MicroTacticsCommand,
  MicroTacticsConfig,
  MicroTacticsEffect,
  MicroTacticsEvent,
  MicroTacticsResult,
  MicroTacticsState,
  MicroTacticsTerrain,
  MicroTacticsUnit
} from "./types";

export const MAX_MICRO_TACTICS_GAME_ID_LENGTH = 64;
export const MAX_MICRO_TACTICS_PLAYERS = 8;
export const MAX_MICRO_TACTICS_UNITS = 64;

export const MAX_MICRO_TACTICS_EFFECTS = 32;
export const MAX_MICRO_TACTICS_EFFECT_STEPS = 8;
export const MAX_MICRO_TACTICS_VALUE = 1000;

function hostileTypeError(name: string, error: unknown): TypeError {
  return new TypeError(`${name} is not hostile-safe JSON`, { cause: error });
}
function runValidationBoundary(name: string, validate: () => void): void {
  try {
    validate();
  } catch (error) {
    if (error instanceof TypeError) throw error;
    throw hostileTypeError(name, error);
  }
}

const GAME_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

function assertRecord(
  value: unknown,
  name: string
): asserts value is Record<string, unknown> {
  let isArray: boolean;
  try {
    isArray = Array.isArray(value);
  } catch (error) {
    throw hostileTypeError(name, error);
  }
  if (value === null || typeof value !== "object" || isArray)
    throw new TypeError(`${name} must be a JSON object`);
  let prototype: object | null;
  try {
    prototype = Object.getPrototypeOf(value);
  } catch (error) {
    throw hostileTypeError(name, error);
  }
  if (prototype !== Object.prototype && prototype !== null)
    throw new TypeError(`${name} must be a plain JSON object`);
}

function snapshotRecord(
  value: unknown,
  keys: readonly string[],
  name: string
): Record<string, unknown> {
  assertRecord(value, name);
  let actual: (string | symbol)[];
  try {
    actual = Reflect.ownKeys(value);
  } catch (error) {
    throw hostileTypeError(name, error);
  }
  if (
    actual.length !== keys.length ||
    actual.some(key => typeof key !== "string") ||
    keys.some(key => !actual.includes(key))
  )
    throw new TypeError(`${name} contains unknown or missing fields`);

  const snapshot: Record<string, unknown> = Object.create(null);
  for (const key of keys) {
    let descriptor: PropertyDescriptor | undefined;
    try {
      descriptor = Object.getOwnPropertyDescriptor(value, key);
    } catch (error) {
      throw hostileTypeError(`${name}.${key}`, error);
    }
    if (
      descriptor === undefined ||
      !descriptor.enumerable ||
      !("value" in descriptor)
    )
      throw new TypeError(`${name}.${key} must be an enumerable data field`);
    snapshot[key] = descriptor.value;
  }
  return snapshot;
}
function snapshotField(value: unknown, key: string, name: string): unknown {
  assertRecord(value, name);
  let descriptor: PropertyDescriptor | undefined;
  try {
    descriptor = Object.getOwnPropertyDescriptor(value, key);
  } catch (error) {
    throw hostileTypeError(`${name}.${key}`, error);
  }
  if (
    descriptor === undefined ||
    !descriptor.enumerable ||
    !("value" in descriptor)
  )
    throw new TypeError(`${name}.${key} must be an enumerable data field`);
  return descriptor.value;
}

function snapshotArray(
  value: unknown,
  name: string,
  minimum: number,
  maximum: number
): unknown[] {
  let isArray: boolean;
  try {
    isArray = Array.isArray(value);
  } catch (error) {
    throw hostileTypeError(name, error);
  }
  if (!isArray) throw new TypeError(`${name} must be an array`);
  let lengthDescriptor: PropertyDescriptor | undefined;
  try {
    lengthDescriptor = Object.getOwnPropertyDescriptor(value, "length");
  } catch (error) {
    throw hostileTypeError(`${name}.length`, error);
  }
  if (
    lengthDescriptor === undefined ||
    !("value" in lengthDescriptor) ||
    !Number.isSafeInteger(lengthDescriptor.value) ||
    lengthDescriptor.value < minimum ||
    lengthDescriptor.value > maximum
  )
    throw new TypeError(
      `${name} must contain ${minimum} to ${maximum} entries`
    );
  const length = lengthDescriptor.value as number;
  let actual: (string | symbol)[];
  try {
    actual = Reflect.ownKeys(value as object);
  } catch (error) {
    throw hostileTypeError(name, error);
  }
  if (actual.length !== length + 1 || !actual.includes("length"))
    throw new TypeError(`${name} must be a dense array without extra fields`);

  const snapshot: unknown[] = [];
  for (let index = 0; index < length; index += 1) {
    let descriptor: PropertyDescriptor | undefined;
    try {
      descriptor = Object.getOwnPropertyDescriptor(
        value as object,
        String(index)
      );
    } catch (error) {
      throw hostileTypeError(`${name}[${index}]`, error);
    }
    if (
      descriptor === undefined ||
      !descriptor.enumerable ||
      !("value" in descriptor)
    )
      throw new TypeError(`${name} must be a dense data array`);
    snapshot.push(descriptor.value);
  }
  return snapshot;
}

function snapshotJson(
  value: unknown,
  name: string,
  depth = 0,
  seen = new Set<object>()
): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError(`${name} must be JSON`);
    return value;
  }
  if (typeof value !== "object" || depth > 12)
    throw new TypeError(`${name} must be bounded JSON`);
  if (seen.has(value)) throw new TypeError(`${name} must not contain cycles`);
  seen.add(value);
  try {
    let isArray: boolean;
    try {
      isArray = Array.isArray(value);
    } catch (error) {
      throw hostileTypeError(name, error);
    }
    if (isArray) {
      const items = snapshotArray(value, name, 0, MAX_TOPOLOGY_LOCATIONS);
      return items.map((item, index) =>
        snapshotJson(item, `${name}[${index}]`, depth + 1, seen)
      );
    }
    assertRecord(value, name);
    let keys: (string | symbol)[];
    try {
      keys = Reflect.ownKeys(value);
    } catch (error) {
      throw hostileTypeError(name, error);
    }
    if (
      keys.length > MAX_TOPOLOGY_LOCATIONS ||
      keys.some(key => typeof key !== "string")
    )
      throw new TypeError(`${name} must be bounded JSON`);
    const result: Record<string, unknown> = Object.create(null);
    for (const key of keys as string[]) {
      let descriptor: PropertyDescriptor | undefined;
      try {
        descriptor = Object.getOwnPropertyDescriptor(value, key);
      } catch (error) {
        throw hostileTypeError(`${name}.${key}`, error);
      }
      if (
        descriptor === undefined ||
        !descriptor.enumerable ||
        !("value" in descriptor)
      )
        throw new TypeError(`${name}.${key} must be an enumerable data field`);
      result[key] = snapshotJson(
        descriptor.value,
        `${name}.${key}`,
        depth + 1,
        seen
      );
    }
    return result;
  } finally {
    seen.delete(value);
  }
}

function assertGameId(value: unknown, name: string): asserts value is string {
  if (
    typeof value !== "string" ||
    value.length > MAX_MICRO_TACTICS_GAME_ID_LENGTH ||
    !GAME_ID.test(value)
  )
    throw new TypeError(`${name} must be a canonical lowercase kebab ID`);
}

function assertLocationId(
  value: unknown,
  name: string
): asserts value is string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_LOCATION_ID_LENGTH
  )
    throw new TypeError(`${name} must be a bounded topology location ID`);
}

function assertIntegerBetween(
  value: unknown,
  minimum: number,
  maximum: number,
  name: string
): asserts value is number {
  if (
    !Number.isSafeInteger(value) ||
    Object.is(value, -0) ||
    (value as number) < minimum ||
    (value as number) > maximum
  )
    throw new TypeError(
      `${name} must be an integer from ${minimum} to ${maximum}`
    );
}

function assertTurnNumber(
  value: unknown,
  name: string
): asserts value is number {
  if (
    !Number.isSafeInteger(value) ||
    Object.is(value, -0) ||
    (value as number) <= 0
  )
    throw new TypeError(`${name} must be a positive safe integer`);
}

function rawCompare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function assertStrictlySortedUnique(
  values: readonly string[],
  name: string
): void {
  for (let index = 1; index < values.length; index += 1)
    if (rawCompare(values[index - 1]!, values[index]!) >= 0)
      throw new TypeError(`${name} must be strictly sorted and unique`);
}

function validateTurnOrder(value: unknown): readonly string[] {
  const entries = snapshotArray(
    value,
    "turnOrder",
    2,
    MAX_MICRO_TACTICS_PLAYERS
  );
  const seen = new Set<string>();
  const turnOrder: string[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const playerId = entries[index];
    assertGameId(playerId, `turnOrder[${index}]`);
    if (seen.has(playerId))
      throw new TypeError("turnOrder contains a duplicate player");
    seen.add(playerId);
    turnOrder.push(playerId);
  }
  return turnOrder;
}

function validateTerrain(
  value: unknown,
  topology: Topology
): readonly MicroTacticsTerrain[] {
  const locations = topologyLocations(topology);
  const entries = snapshotArray(
    value,
    "terrain",
    locations.length,
    locations.length
  );
  const result: MicroTacticsTerrain[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const terrain = snapshotRecord(
      entries[index],
      ["locationId", "kind", "moveCost", "blocked"],
      `terrain[${index}]`
    );
    const { locationId, kind, moveCost, blocked } = terrain;
    assertLocationId(locationId, `terrain[${index}].locationId`);
    if (locationId !== locations[index])
      throw new TypeError("terrain must use canonical topology member order");
    if (kind !== "plain" && kind !== "rough" && kind !== "wall")
      throw new TypeError(`terrain[${index}].kind is invalid`);
    assertIntegerBetween(
      moveCost,
      1,
      MAX_MICRO_TACTICS_VALUE,
      `terrain[${index}].moveCost`
    );
    if (typeof blocked !== "boolean")
      throw new TypeError(`terrain[${index}].blocked must be boolean`);
    if (kind === "wall" && blocked !== true)
      throw new TypeError("wall terrain must be blocked");
    result.push({ locationId, kind, moveCost, blocked });
  }
  return result;
}

function validateEffects(value: unknown): readonly MicroTacticsEffect[] {
  const entries = snapshotArray(value, "effects", 0, MAX_MICRO_TACTICS_EFFECTS);
  const ids: string[] = [];
  const result: MicroTacticsEffect[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const effect = snapshotRecord(
      entries[index],
      ["id", "range", "area", "targetRelation", "steps"],
      `effects[${index}]`
    );
    const { id, range, area, targetRelation } = effect;
    assertGameId(id, `effects[${index}].id`);
    assertIntegerBetween(
      range,
      0,
      MAX_MICRO_TACTICS_VALUE,
      `effects[${index}].range`
    );
    assertIntegerBetween(
      area,
      0,
      MAX_MICRO_TACTICS_VALUE,
      `effects[${index}].area`
    );
    if (targetRelation !== "enemy")
      throw new TypeError("effect targetRelation must be enemy");
    const stepEntries = snapshotArray(
      effect.steps,
      `effects[${index}].steps`,
      1,
      MAX_MICRO_TACTICS_EFFECT_STEPS
    );
    const steps: MicroTacticsEffect["steps"][number][] = [];
    for (let stepIndex = 0; stepIndex < stepEntries.length; stepIndex += 1) {
      const step = snapshotRecord(
        stepEntries[stepIndex],
        ["kind", "amount"],
        `effects[${index}].steps[${stepIndex}]`
      );
      const { kind, amount } = step;
      if (kind !== "damage")
        throw new TypeError("effect step kind must be damage");
      assertIntegerBetween(
        amount,
        1,
        MAX_MICRO_TACTICS_VALUE,
        `effects[${index}].steps[${stepIndex}].amount`
      );
      steps.push({ kind, amount });
    }
    ids.push(id);
    result.push({ id, range, area, targetRelation, steps });
  }
  assertStrictlySortedUnique(ids, "effects");
  return result;
}

function validateEffectIds(
  value: unknown,
  knownEffects: ReadonlySet<string>,
  name: string
): readonly string[] {
  const entries = snapshotArray(value, name, 0, MAX_MICRO_TACTICS_EFFECTS);
  const effectIds: string[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const effectId = entries[index];
    assertGameId(effectId, `${name}[${index}]`);
    if (!knownEffects.has(effectId))
      throw new TypeError(`${name} contains a dangling effect ID`);
    effectIds.push(effectId);
  }
  assertStrictlySortedUnique(effectIds, name);
  return effectIds;
}

function validateConfigUnits(
  value: unknown,
  topology: Topology,
  terrain: readonly MicroTacticsTerrain[],
  effects: readonly MicroTacticsEffect[],
  turnOrder: readonly string[]
): void {
  const entries = snapshotArray(value, "units", 2, MAX_MICRO_TACTICS_UNITS);
  const effectIds = new Set(effects.map(effect => effect.id));
  const players = new Set(turnOrder);
  const representedPlayers = new Set<string>();
  const occupied = new Set<string>();
  const ids: string[] = [];
  const terrainByLocation = new Map(
    terrain.map(entry => [entry.locationId, entry])
  );
  for (let index = 0; index < entries.length; index += 1) {
    const unit = snapshotRecord(
      entries[index],
      ["id", "playerId", "locationId", "maxHp", "movement", "effectIds"],
      `units[${index}]`
    );
    const { id, playerId, locationId, maxHp, movement } = unit;
    assertGameId(id, `units[${index}].id`);
    assertGameId(playerId, `units[${index}].playerId`);
    if (!players.has(playerId))
      throw new TypeError("unit playerId is not in turnOrder");
    representedPlayers.add(playerId);
    assertLocationId(locationId, `units[${index}].locationId`);
    if (!topologyHasLocation(topology, locationId))
      throw new TypeError("unit locationId is not in topology");
    if (occupied.has(locationId))
      throw new TypeError("initial unit locations must be unique");
    occupied.add(locationId);
    if (terrainByLocation.get(locationId)?.blocked)
      throw new TypeError("an initial unit cannot occupy blocked terrain");
    assertIntegerBetween(
      maxHp,
      1,
      MAX_MICRO_TACTICS_VALUE,
      `units[${index}].maxHp`
    );
    assertIntegerBetween(
      movement,
      1,
      MAX_MICRO_TACTICS_VALUE,
      `units[${index}].movement`
    );
    validateEffectIds(unit.effectIds, effectIds, `units[${index}].effectIds`);
    ids.push(id);
  }
  assertStrictlySortedUnique(ids, "units");
  if (turnOrder.some(playerId => !representedPlayers.has(playerId)))
    throw new TypeError("every turnOrder player must have an initial unit");
}

function validateMicroTacticsConfigSnapshot(value: unknown): void {
  const config = snapshotRecord(
    value,
    ["schemaVersion", "topology", "terrain", "units", "effects", "turnOrder"],
    "config"
  );
  if (config.schemaVersion !== 1)
    throw new TypeError("config schemaVersion must be 1");
  const topology = snapshotJson(config.topology, "config.topology") as Topology;
  validateTopology(topology);
  const terrain = validateTerrain(config.terrain, topology);
  const effects = validateEffects(config.effects);
  const turnOrder = validateTurnOrder(config.turnOrder);
  validateConfigUnits(config.units, topology, terrain, effects, turnOrder);
}
export function validateMicroTacticsConfig(
  value: unknown
): asserts value is MicroTacticsConfig {
  runValidationBoundary("config", () =>
    validateMicroTacticsConfigSnapshot(value)
  );
}

export function isMicroTacticsConfig(
  value: unknown
): value is MicroTacticsConfig {
  try {
    validateMicroTacticsConfig(value);
    return true;
  } catch {
    return false;
  }
}

function validateStateUnits(
  value: unknown,
  effects: readonly MicroTacticsEffect[],
  turnOrder: readonly string[]
): readonly MicroTacticsUnit[] {
  const entries = snapshotArray(value, "units", 1, MAX_MICRO_TACTICS_UNITS);
  const knownEffects = new Set(effects.map(effect => effect.id));
  const knownPlayers = new Set(turnOrder);
  const ids: string[] = [];
  const representedPlayers = new Set<string>();
  const result: MicroTacticsUnit[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const unit = snapshotRecord(
      entries[index],
      ["id", "playerId", "hp", "maxHp", "movement", "effectIds", "status"],
      `units[${index}]`
    );
    const { id, playerId, hp, maxHp, movement, status } = unit;
    assertGameId(id, `units[${index}].id`);
    assertGameId(playerId, `units[${index}].playerId`);
    if (!knownPlayers.has(playerId))
      throw new TypeError("unit playerId is not in turnOrder");
    representedPlayers.add(playerId);
    assertIntegerBetween(
      maxHp,
      1,
      MAX_MICRO_TACTICS_VALUE,
      `units[${index}].maxHp`
    );
    assertIntegerBetween(
      movement,
      1,
      MAX_MICRO_TACTICS_VALUE,
      `units[${index}].movement`
    );
    const effectIds = validateEffectIds(
      unit.effectIds,
      knownEffects,
      `units[${index}].effectIds`
    );
    if (status === "living")
      assertIntegerBetween(hp, 1, maxHp, `units[${index}].hp`);
    else if (status === "defeated") {
      if (hp !== 0) throw new TypeError("defeated unit hp must be zero");
    } else throw new TypeError("unit status is invalid");
    ids.push(id);
    result.push({ id, playerId, hp, maxHp, movement, effectIds, status });
  }
  assertStrictlySortedUnique(ids, "units");
  if (turnOrder.some(playerId => !representedPlayers.has(playerId)))
    throw new TypeError("every turnOrder player must retain a unit record");
  return result;
}

function validateOccupancy(
  value: unknown,
  topology: Topology,
  terrain: readonly MicroTacticsTerrain[],
  units: readonly MicroTacticsUnit[]
): void {
  const living = units.filter(unit => unit.status === "living");
  const entries = snapshotArray(
    value,
    "occupancy",
    living.length,
    living.length
  );
  const unitById = new Map(units.map(unit => [unit.id, unit]));
  const seenUnits = new Set<string>();
  const seenLocations = new Set<string>();
  const terrainByLocation = new Map(
    terrain.map(entry => [entry.locationId, entry])
  );
  const rank = new Map(
    topologyLocations(topology).map((id, index) => [id, index])
  );
  let previousRank = -1;
  for (let index = 0; index < entries.length; index += 1) {
    const entry = snapshotRecord(
      entries[index],
      ["locationId", "unitId"],
      `occupancy[${index}]`
    );
    const { locationId, unitId } = entry;
    assertLocationId(locationId, `occupancy[${index}].locationId`);
    const locationRank = rank.get(locationId);
    if (locationRank === undefined || locationRank <= previousRank)
      throw new TypeError(
        "occupancy must use unique canonical topology member order"
      );
    previousRank = locationRank;
    if (terrainByLocation.get(locationId)?.blocked)
      throw new TypeError("living units cannot occupy blocked terrain");
    assertGameId(unitId, `occupancy[${index}].unitId`);
    const unit = unitById.get(unitId);
    if (unit === undefined)
      throw new TypeError("occupancy contains a dangling unitId");
    if (unit.status !== "living")
      throw new TypeError("defeated units cannot occupy a location");
    if (seenUnits.has(unitId) || seenLocations.has(locationId))
      throw new TypeError("occupancy identities must be unique");
    seenUnits.add(unitId);
    seenLocations.add(locationId);
  }
  if (living.some(unit => !seenUnits.has(unit.id)))
    throw new TypeError("every living unit must occupy one location");
}

function validateResult(value: unknown): MicroTacticsResult {
  assertRecord(value, "result");
  let kindDescriptor: PropertyDescriptor | undefined;
  try {
    kindDescriptor = Object.getOwnPropertyDescriptor(value, "kind");
  } catch (error) {
    throw hostileTypeError("result.kind", error);
  }
  if (
    kindDescriptor === undefined ||
    !kindDescriptor.enumerable ||
    !("value" in kindDescriptor)
  )
    throw new TypeError("result.kind must be an enumerable data field");
  if (kindDescriptor.value === "draw") {
    snapshotRecord(value, ["kind"], "result");
    return { kind: "draw" };
  }
  if (kindDescriptor.value === "victory") {
    const result = snapshotRecord(value, ["kind", "winnerPlayerId"], "result");
    assertGameId(result.winnerPlayerId, "result.winnerPlayerId");
    return { kind: "victory", winnerPlayerId: result.winnerPlayerId };
  }
  throw new TypeError("result kind is invalid");
}

function validateMicroTacticsStateSnapshot(value: unknown): void {
  const state = snapshotRecord(
    value,
    [
      "schemaVersion",
      "topology",
      "terrain",
      "occupancy",
      "units",
      "effects",
      "turnOrder",
      "turnNumber",
      "activePlayerId",
      "phase",
      "activeUnitId",
      "status",
      "result"
    ],
    "state"
  );
  if (state.schemaVersion !== 1)
    throw new TypeError("state schemaVersion must be 1");
  const topology = snapshotJson(state.topology, "state.topology") as Topology;
  validateTopology(topology);
  const terrain = validateTerrain(state.terrain, topology);
  const effects = validateEffects(state.effects);
  const turnOrder = validateTurnOrder(state.turnOrder);
  const units = validateStateUnits(state.units, effects, turnOrder);
  validateOccupancy(state.occupancy, topology, terrain, units);
  assertTurnNumber(state.turnNumber, "turnNumber");
  const { phase, activePlayerId, activeUnitId, status } = state;
  if (!["select", "move", "act", "end-turn"].includes(phase as string))
    throw new TypeError("state phase is invalid");
  if (activePlayerId !== null) assertGameId(activePlayerId, "activePlayerId");
  if (activeUnitId !== null) assertGameId(activeUnitId, "activeUnitId");
  if (status !== "playing" && status !== "finished")
    throw new TypeError("state status is invalid");

  const livingPlayers = new Set(
    units.filter(unit => unit.status === "living").map(unit => unit.playerId)
  );
  if (status === "playing") {
    if (state.result !== null)
      throw new TypeError("playing state result must be null");
    if (livingPlayers.size < 2)
      throw new TypeError("playing state requires at least two living players");
    if (activePlayerId === null || !livingPlayers.has(activePlayerId))
      throw new TypeError(
        "playing state activePlayerId must identify a living player"
      );
    if (phase === "select") {
      if (activeUnitId !== null)
        throw new TypeError("select phase activeUnitId must be null");
    } else {
      if (activeUnitId === null)
        throw new TypeError("active phase requires activeUnitId");
      const activeUnit = units.find(unit => unit.id === activeUnitId);
      if (
        activeUnit === undefined ||
        activeUnit.status !== "living" ||
        activeUnit.playerId !== activePlayerId
      )
        throw new TypeError(
          "activeUnitId must identify an active-player living unit"
        );
    }
    return;
  }

  if (phase !== "select" || activePlayerId !== null || activeUnitId !== null)
    throw new TypeError(
      "finished state must clear active authority and use select phase"
    );
  if (state.result === null)
    throw new TypeError("finished state requires a result");
  const result = validateResult(state.result);
  if (result.kind === "draw") {
    if (livingPlayers.size !== 0)
      throw new TypeError("draw requires zero living players");
  } else if (
    livingPlayers.size !== 1 ||
    !livingPlayers.has(result.winnerPlayerId)
  )
    throw new TypeError("victory winner must be the sole living player");
}
export function validateMicroTacticsState(
  value: unknown
): asserts value is MicroTacticsState {
  runValidationBoundary("state", () =>
    validateMicroTacticsStateSnapshot(value)
  );
}

export function isMicroTacticsState(
  value: unknown
): value is MicroTacticsState {
  try {
    validateMicroTacticsState(value);
    return true;
  } catch {
    return false;
  }
}

const BASE_COMMAND_KEYS = [
  "schemaVersion",
  "kind",
  "turnNumber",
  "playerId"
] as const;
const UNIT_COMMAND_KEYS = [...BASE_COMMAND_KEYS, "unitId"] as const;

function validateMicroTacticsCommandSnapshot(value: unknown): void {
  const validateCommon = (command: Record<string, unknown>): void => {
    if (command.schemaVersion !== 1)
      throw new TypeError("command schemaVersion must be 1");
    assertTurnNumber(command.turnNumber, "command.turnNumber");
    assertGameId(command.playerId, "command.playerId");
  };
  switch (snapshotField(value, "kind", "command")) {
    case "activate-unit":
    case "skip-move":
    case "skip-act": {
      const command = snapshotRecord(value, UNIT_COMMAND_KEYS, "command");
      validateCommon(command);
      assertGameId(command.unitId, "command.unitId");
      return;
    }
    case "move-unit": {
      const command = snapshotRecord(
        value,
        [...UNIT_COMMAND_KEYS, "destinationId"],
        "command"
      );
      validateCommon(command);
      assertGameId(command.unitId, "command.unitId");
      assertLocationId(command.destinationId, "command.destinationId");
      return;
    }
    case "use-effect": {
      const command = snapshotRecord(
        value,
        [...UNIT_COMMAND_KEYS, "effectId", "targetLocationId"],
        "command"
      );
      validateCommon(command);
      assertGameId(command.unitId, "command.unitId");
      assertGameId(command.effectId, "command.effectId");
      assertLocationId(command.targetLocationId, "command.targetLocationId");
      return;
    }
    case "end-turn": {
      const command = snapshotRecord(value, BASE_COMMAND_KEYS, "command");
      validateCommon(command);
      return;
    }
    default:
      throw new TypeError("command kind is invalid");
  }
}
export function validateMicroTacticsCommand(
  value: unknown
): asserts value is MicroTacticsCommand {
  runValidationBoundary("command", () =>
    validateMicroTacticsCommandSnapshot(value)
  );
}

export function isMicroTacticsCommand(
  value: unknown
): value is MicroTacticsCommand {
  try {
    validateMicroTacticsCommand(value);
    return true;
  } catch {
    return false;
  }
}

function validateEventCommon(value: Record<string, unknown>): void {
  if (value.schemaVersion !== 1)
    throw new TypeError("event schemaVersion must be 1");
  assertTurnNumber(value.turnNumber, "event.turnNumber");
}

function validateMicroTacticsEventSnapshot(value: unknown): void {
  const commonActor = (event: Record<string, unknown>): void => {
    validateEventCommon(event);
    assertGameId(event.playerId, "event.playerId");
    assertGameId(event.unitId, "event.unitId");
  };
  switch (snapshotField(value, "kind", "event")) {
    case "unit-activated": {
      const event = snapshotRecord(
        value,
        ["schemaVersion", "kind", "turnNumber", "playerId", "unitId"],
        "event"
      );
      commonActor(event);
      return;
    }
    case "unit-moved": {
      const event = snapshotRecord(
        value,
        [
          "schemaVersion",
          "kind",
          "turnNumber",
          "playerId",
          "unitId",
          "fromLocationId",
          "toLocationId",
          "path",
          "cost"
        ],
        "event"
      );
      commonActor(event);
      assertLocationId(event.fromLocationId, "event.fromLocationId");
      assertLocationId(event.toLocationId, "event.toLocationId");
      const path = snapshotArray(
        event.path,
        "event.path",
        2,
        MAX_TOPOLOGY_LOCATIONS
      );
      for (let index = 0; index < path.length; index += 1)
        assertLocationId(path[index], `event.path[${index}]`);
      if (
        path[0] !== event.fromLocationId ||
        path[path.length - 1] !== event.toLocationId
      )
        throw new TypeError(
          "unit-moved path endpoints must match fromLocationId and toLocationId"
        );
      assertIntegerBetween(
        event.cost,
        1,
        MAX_MICRO_TACTICS_VALUE,
        "event.cost"
      );
      return;
    }
    case "phase-skipped": {
      const event = snapshotRecord(
        value,
        ["schemaVersion", "kind", "turnNumber", "playerId", "unitId", "phase"],
        "event"
      );
      commonActor(event);
      if (event.phase !== "move" && event.phase !== "act")
        throw new TypeError("skipped phase is invalid");
      return;
    }
    case "phase-changed": {
      const event = snapshotRecord(
        value,
        [
          "schemaVersion",
          "kind",
          "turnNumber",
          "playerId",
          "unitId",
          "from",
          "to"
        ],
        "event"
      );
      commonActor(event);
      if (
        !(
          (event.from === "select" && event.to === "move") ||
          (event.from === "move" && event.to === "act") ||
          (event.from === "act" && event.to === "end-turn")
        )
      )
        throw new TypeError("phase change is invalid");
      return;
    }
    case "effect-applied": {
      const event = snapshotRecord(
        value,
        [
          "schemaVersion",
          "kind",
          "turnNumber",
          "playerId",
          "unitId",
          "effectId",
          "targetLocationId",
          "affectedLocationId",
          "stepIndex",
          "targetUnitId",
          "amount",
          "hpBefore",
          "hpAfter"
        ],
        "event"
      );
      commonActor(event);
      assertGameId(event.effectId, "event.effectId");
      assertLocationId(event.targetLocationId, "event.targetLocationId");
      assertLocationId(event.affectedLocationId, "event.affectedLocationId");
      assertIntegerBetween(
        event.stepIndex,
        0,
        MAX_MICRO_TACTICS_EFFECT_STEPS - 1,
        "event.stepIndex"
      );
      assertGameId(event.targetUnitId, "event.targetUnitId");
      assertIntegerBetween(
        event.amount,
        1,
        MAX_MICRO_TACTICS_VALUE,
        "event.amount"
      );
      assertIntegerBetween(
        event.hpBefore,
        1,
        MAX_MICRO_TACTICS_VALUE,
        "event.hpBefore"
      );
      assertIntegerBetween(event.hpAfter, 0, event.hpBefore, "event.hpAfter");
      if (
        event.hpAfter !==
        (event.hpBefore > event.amount ? event.hpBefore - event.amount : 0)
      )
        throw new TypeError("event.hpAfter does not match damage arithmetic");
      return;
    }
    case "unit-defeated": {
      const event = snapshotRecord(
        value,
        [
          "schemaVersion",
          "kind",
          "turnNumber",
          "playerId",
          "unitId",
          "locationId"
        ],
        "event"
      );
      validateEventCommon(event);
      assertGameId(event.playerId, "event.playerId");
      assertGameId(event.unitId, "event.unitId");
      assertLocationId(event.locationId, "event.locationId");
      return;
    }
    case "turn-ended":
    case "turn-started": {
      const event = snapshotRecord(
        value,
        ["schemaVersion", "kind", "turnNumber", "playerId"],
        "event"
      );
      validateEventCommon(event);
      assertGameId(event.playerId, "event.playerId");
      return;
    }
    case "game-finished": {
      const event = snapshotRecord(
        value,
        ["schemaVersion", "kind", "turnNumber", "result"],
        "event"
      );
      validateEventCommon(event);
      validateResult(event.result);
      return;
    }
    default:
      throw new TypeError("event kind is invalid");
  }
}
export function validateMicroTacticsEvent(
  value: unknown
): asserts value is MicroTacticsEvent {
  runValidationBoundary("event", () =>
    validateMicroTacticsEventSnapshot(value)
  );
}

export function isMicroTacticsEvent(
  value: unknown
): value is MicroTacticsEvent {
  try {
    validateMicroTacticsEvent(value);
    return true;
  } catch {
    return false;
  }
}

export function freezeMicroTacticsConfig(
  config: MicroTacticsConfig
): MicroTacticsConfig {
  return freezeJson(config);
}

export function freezeMicroTacticsState(
  state: MicroTacticsState
): MicroTacticsState {
  return freezeJson(state);
}

export function freezeMicroTacticsCommand(
  command: MicroTacticsCommand
): MicroTacticsCommand {
  return freezeJson(command);
}

export function freezeMicroTacticsEvents(
  events: MicroTacticsEvent[]
): readonly MicroTacticsEvent[] {
  return freezeJson(events);
}

export function freezeMicroTacticsJson<T extends JsonValue>(value: T): T {
  return freezeJson(value);
}
