import { MAX_LOCATION_ID_LENGTH, topologyLocations } from "@meshwork/core";
import type {
  MicroTacticsCommand,
  MicroTacticsConfig,
  MicroTacticsState,
  MicroTacticsUnit
} from "./types";

const GAME_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const MAX_VALUE = 1000;

function isGameId(value: unknown): value is string {
  return typeof value === "string" && value.length <= 64 && GAME_ID.test(value);
}

function isLocationId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_LOCATION_ID_LENGTH
  );
}

function isTurnNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isBoundedInteger(value: number, minimum: number): boolean {
  return (
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= MAX_VALUE
  );
}

type ScenarioData = Pick<
  MicroTacticsState,
  "topology" | "terrain" | "effects" | "turnOrder"
> & {
  readonly units: readonly Pick<
    MicroTacticsUnit,
    "id" | "playerId" | "maxHp" | "movement" | "effectIds"
  >[];
};

// Rules and queries accept deserialized snapshots, not just states created here.
function validateScenarioData({
  topology,
  terrain,
  effects,
  turnOrder,
  units
}: ScenarioData): ReadonlyMap<string, number> {
  const locations = topologyLocations(topology);
  if (!Array.isArray(terrain) || terrain.length !== locations.length)
    throw new TypeError("Invalid Micro Tactics terrain or location order");
  const rank = new Map<string, number>();
  for (const [i, location] of locations.entries()) {
    const tile = terrain[i];
    if (
      !tile ||
      tile.locationId !== location ||
      (tile.kind !== "plain" &&
        tile.kind !== "rough" &&
        tile.kind !== "wall") ||
      !isBoundedInteger(tile.moveCost, 1) ||
      typeof tile.blocked !== "boolean" ||
      (tile.kind === "wall" && !tile.blocked)
    )
      throw new TypeError("Invalid Micro Tactics terrain or location order");
    rank.set(location, i);
  }

  if (!Array.isArray(effects) || effects.length > 32)
    throw new TypeError("Invalid Micro Tactics effects");
  const effectIds = new Set<string>();
  let previousEffect = "";
  for (const effect of effects) {
    if (
      !effect ||
      !isGameId(effect.id) ||
      effect.id <= previousEffect ||
      !isBoundedInteger(effect.range, 0) ||
      !isBoundedInteger(effect.area, 0) ||
      effect.targetRelation !== "enemy" ||
      !Array.isArray(effect.steps) ||
      effect.steps.length === 0 ||
      effect.steps.length > 8
    )
      throw new TypeError("Invalid Micro Tactics effects");
    for (const step of effect.steps)
      if (!step || step.kind !== "damage" || !isBoundedInteger(step.amount, 1))
        throw new TypeError("Invalid Micro Tactics effect damage");
    effectIds.add(effect.id);
    previousEffect = effect.id;
  }

  if (!Array.isArray(turnOrder) || turnOrder.length < 2 || turnOrder.length > 8)
    throw new TypeError("Invalid Micro Tactics turn order");
  const players = new Set<string>();
  for (const playerId of turnOrder) {
    if (!isGameId(playerId) || players.has(playerId))
      throw new TypeError("Invalid Micro Tactics turn order");
    players.add(playerId);
  }

  if (!Array.isArray(units) || units.length > 64)
    throw new TypeError("Invalid Micro Tactics units");
  const representedPlayers = new Set<string>();
  let previousUnit = "";
  for (const unit of units) {
    if (
      !unit ||
      !isGameId(unit.id) ||
      unit.id <= previousUnit ||
      !players.has(unit.playerId) ||
      !isBoundedInteger(unit.maxHp, 1) ||
      !isBoundedInteger(unit.movement, 1) ||
      !Array.isArray(unit.effectIds)
    )
      throw new TypeError("Invalid Micro Tactics unit");
    let previousEffectId = "";
    for (const id of unit.effectIds) {
      if (!effectIds.has(id) || id <= previousEffectId)
        throw new TypeError(`Invalid Micro Tactics effect for unit ${unit.id}`);
      previousEffectId = id;
    }
    representedPlayers.add(unit.playerId);
    previousUnit = unit.id;
  }
  if (representedPlayers.size !== players.size)
    throw new TypeError("Every Micro Tactics player requires a unit record");
  return rank;
}

export function validateMicroTacticsConfig(
  config: MicroTacticsConfig
): ReadonlyMap<string, number> {
  if (config.schemaVersion !== 1)
    throw new TypeError("Invalid Micro Tactics config version");
  const rank = validateScenarioData(config);
  const occupied = new Set<string>();
  for (const unit of config.units) {
    const position = rank.get(unit.locationId);
    if (
      position === undefined ||
      config.terrain[position]!.blocked ||
      occupied.has(unit.locationId)
    )
      throw new TypeError(`Invalid Micro Tactics unit ${unit.id}`);
    occupied.add(unit.locationId);
  }
  return rank;
}

export function validateMicroTacticsState(state: MicroTacticsState): void {
  if (state.schemaVersion !== 1 || !isTurnNumber(state.turnNumber))
    throw new TypeError("Invalid Micro Tactics state version or turn number");
  if (!["select", "move", "act", "end-turn"].includes(state.phase))
    throw new TypeError("state phase is invalid");
  const locations = validateScenarioData(state);

  const livingPlayers = new Set<string>();
  const livingUnits = new Map<string, MicroTacticsUnit>();
  for (const unit of state.units) {
    if (
      !(unit.status === "living"
        ? Number.isInteger(unit.hp) && unit.hp > 0 && unit.hp <= unit.maxHp
        : unit.status === "defeated" && unit.hp === 0)
    )
      throw new TypeError("Invalid Micro Tactics state unit");
    if (unit.status === "living") {
      livingPlayers.add(unit.playerId);
      livingUnits.set(unit.id, unit);
    }
  }

  if (
    !Array.isArray(state.occupancy) ||
    livingUnits.size !== state.occupancy.length
  )
    throw new TypeError("Each living unit must occupy one location");
  const occupiedUnits = new Set<string>();
  let previousLocation = -1;
  for (const { locationId, unitId } of state.occupancy) {
    const index = locations.get(locationId);
    if (
      index === undefined ||
      index <= previousLocation ||
      state.terrain[index]!.blocked ||
      !livingUnits.has(unitId) ||
      occupiedUnits.has(unitId)
    )
      throw new TypeError("Invalid Micro Tactics occupancy");
    previousLocation = index;
    occupiedUnits.add(unitId);
  }

  const { activePlayerId, activeUnitId, phase, result, status } = state;
  if (status === "playing") {
    if (
      livingPlayers.size < 2 ||
      activePlayerId === null ||
      !livingPlayers.has(activePlayerId) ||
      result !== null ||
      (phase === "select"
        ? activeUnitId !== null
        : activeUnitId === null ||
          livingUnits.get(activeUnitId)?.playerId !== activePlayerId)
    )
      throw new TypeError("Invalid active Micro Tactics turn");
  } else if (
    status !== "finished" ||
    phase !== "select" ||
    activePlayerId !== null ||
    activeUnitId !== null ||
    !(result?.kind === "victory"
      ? livingPlayers.size === 1 && livingPlayers.has(result.winnerPlayerId)
      : result?.kind === "draw" && livingPlayers.size === 0)
  )
    throw new TypeError("Invalid terminal Micro Tactics result");
}

export function isMicroTacticsCommand(
  value: unknown
): value is MicroTacticsCommand {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return false;
  const command = value as Partial<MicroTacticsCommand>;
  if (
    command.schemaVersion !== 1 ||
    !isTurnNumber(command.turnNumber) ||
    !isGameId(command.playerId)
  )
    return false;
  const count = Object.keys(command).length;
  if (command.kind === "end-turn") return count === 4;
  if (!("unitId" in command) || !isGameId(command.unitId)) return false;
  switch (command.kind) {
    case "activate-unit":
    case "skip-move":
    case "skip-act":
      return count === 5;
    case "move-unit":
      return count === 6 && isLocationId(command.destinationId);
    case "use-effect":
      return (
        count === 7 &&
        isGameId(command.effectId) &&
        isLocationId(command.targetLocationId)
      );
    default:
      return false;
  }
}
