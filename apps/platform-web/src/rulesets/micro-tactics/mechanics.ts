import {
  freezeJson,
  squareLocationId,
  topologyLocations,
  topologyRange
} from "@meshwork/core";
import type {
  MicroTacticsEffect,
  MicroTacticsEffectTarget,
  MicroTacticsMovementPath,
  MicroTacticsReachableLocation,
  MicroTacticsResult,
  MicroTacticsState,
  MicroTacticsUnit
} from "./types";
import { validateMicroTacticsState } from "./validation";

interface PathCandidate {
  readonly locationId: string;
  readonly cost: number;
  readonly path: readonly string[];
}

interface TopologyStep {
  readonly locationId: string;
  readonly cost: number;
}

function rawCompare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function comparePaths(
  left: readonly string[],
  right: readonly string[],
  rank: ReadonlyMap<string, number>
): number {
  const length = left.length < right.length ? left.length : right.length;
  for (let index = 0; index < length; index += 1) {
    const difference = rank.get(left[index]!)! - rank.get(right[index]!)!;
    if (difference !== 0) return difference;
  }
  return left.length - right.length;
}

function compareCandidates(
  left: PathCandidate,
  right: PathCandidate,
  rank: ReadonlyMap<string, number>
): number {
  return left.cost - right.cost || comparePaths(left.path, right.path, rank);
}

function pushPathCandidate(
  heap: PathCandidate[],
  value: PathCandidate,
  rank: ReadonlyMap<string, number>
): void {
  heap.push(value);
  let index = heap.length - 1;
  while (index > 0) {
    const parent = (index - 1) >>> 1;
    if (compareCandidates(heap[parent]!, value, rank) <= 0) break;
    heap[index] = heap[parent]!;
    index = parent;
  }
  heap[index] = value;
}

function popPathCandidate(
  heap: PathCandidate[],
  rank: ReadonlyMap<string, number>
): PathCandidate {
  const result = heap[0]!;
  const tail = heap.pop()!;
  if (heap.length === 0) return result;
  let index = 0;
  while (true) {
    const left = index * 2 + 1;
    if (left >= heap.length) break;
    const right = left + 1;
    const child =
      right < heap.length &&
      compareCandidates(heap[right]!, heap[left]!, rank) < 0
        ? right
        : left;
    if (compareCandidates(tail, heap[child]!, rank) <= 0) break;
    heap[index] = heap[child]!;
    index = child;
  }
  heap[index] = tail;
  return result;
}

function movementAdjacency(
  state: MicroTacticsState,
  locations: readonly string[]
): ReadonlyMap<string, readonly TopologyStep[]> {
  if (state.topology.kind === "hex")
    return new Map(
      state.topology.cells.map(cell => [
        cell.id,
        cell.neighbors.map(locationId => ({ locationId, cost: 1 }))
      ])
    );
  if (state.topology.kind === "graph")
    return new Map(
      state.topology.nodes.map(node => [
        node.id,
        node.edges.map(edge => ({ locationId: edge.to, cost: edge.cost }))
      ])
    );

  const adjacency = new Map<string, TopologyStep[]>(
    locations.map(locationId => [locationId, []])
  );
  for (let y = 0; y < state.topology.height; y += 1)
    for (let x = 0; x < state.topology.width; x += 1) {
      const locationId = squareLocationId({ x, y });
      const neighbors = adjacency.get(locationId)!;
      for (const offset of state.topology.offsets) {
        const neighborX = x + offset.dx;
        const neighborY = y + offset.dy;
        if (
          neighborX >= 0 &&
          neighborX < state.topology.width &&
          neighborY >= 0 &&
          neighborY < state.topology.height
        )
          neighbors.push({
            locationId: squareLocationId({ x: neighborX, y: neighborY }),
            cost: 1
          });
      }
    }
  return adjacency;
}

function movementCandidates(
  state: MicroTacticsState,
  unit: MicroTacticsUnit,
  maximumCost: number
): ReadonlyMap<string, PathCandidate> {
  const origin = state.occupancy.find(
    entry => entry.unitId === unit.id
  )?.locationId;
  if (origin === undefined) return new Map();

  const locations = topologyLocations(state.topology);
  const rank = new Map(
    locations.map((locationId, index) => [locationId, index])
  );
  const adjacency = movementAdjacency(state, locations);
  const terrain = new Map(
    state.terrain.map(entry => [entry.locationId, entry])
  );
  const occupied = new Set(
    state.occupancy
      .filter(entry => entry.unitId !== unit.id)
      .map(entry => entry.locationId)
  );
  const best = new Map<string, PathCandidate>();
  const pending: PathCandidate[] = [
    { locationId: origin, cost: 0, path: [origin] }
  ];
  best.set(origin, pending[0]!);

  while (pending.length > 0) {
    const current = popPathCandidate(pending, rank);
    const recorded = best.get(current.locationId);
    if (
      recorded === undefined ||
      recorded.cost !== current.cost ||
      comparePaths(recorded.path, current.path, rank) !== 0
    )
      continue;

    for (const neighbor of adjacency.get(current.locationId)!) {
      const enteredTerrain = terrain.get(neighbor.locationId)!;
      if (enteredTerrain.blocked || occupied.has(neighbor.locationId)) continue;
      const stepCost = neighbor.cost + enteredTerrain.moveCost - 1;
      const cost = current.cost + stepCost;
      if (!Number.isSafeInteger(cost) || cost > maximumCost) continue;
      const candidate: PathCandidate = {
        locationId: neighbor.locationId,
        cost,
        path: [...current.path, neighbor.locationId]
      };
      const previous = best.get(neighbor.locationId);
      if (
        previous === undefined ||
        compareCandidates(candidate, previous, rank) < 0
      ) {
        best.set(neighbor.locationId, candidate);
        pushPathCandidate(pending, candidate, rank);
      }
    }
  }
  return best;
}

function findUnit(
  state: MicroTacticsState,
  unitId: string
): MicroTacticsUnit | undefined {
  return state.units.find(
    unit => unit.id === unitId && unit.status === "living"
  );
}

export function findMovementPath(
  state: MicroTacticsState,
  unitId: string,
  destinationId: string
): MicroTacticsMovementPath | null {
  validateMicroTacticsState(state);
  const unit = findUnit(state, unitId);
  if (unit === undefined) return null;
  const candidate = movementCandidates(state, unit, unit.movement).get(
    destinationId
  );
  if (candidate === undefined) return null;
  return freezeJson({ path: [...candidate.path], cost: candidate.cost });
}

export function listReachableLocations(
  state: MicroTacticsState,
  unitId: string
): readonly MicroTacticsReachableLocation[] {
  validateMicroTacticsState(state);
  const unit = findUnit(state, unitId);
  if (unit === undefined) return freezeJson([]);
  const origin = state.occupancy.find(
    entry => entry.unitId === unit.id
  )?.locationId;
  if (origin === undefined) return freezeJson([]);
  const candidates = movementCandidates(state, unit, unit.movement);
  const result: MicroTacticsReachableLocation[] = [];
  for (const locationId of topologyLocations(state.topology)) {
    if (locationId === origin) continue;
    const candidate = candidates.get(locationId);
    if (candidate !== undefined)
      result.push({
        locationId,
        cost: candidate.cost,
        path: [...candidate.path]
      });
  }
  return freezeJson(result);
}

interface DistanceNode {
  readonly locationId: string;
  readonly cost: number;
}

function distanceOrder(left: DistanceNode, right: DistanceNode): number {
  return (
    left.cost - right.cost || rawCompare(left.locationId, right.locationId)
  );
}

function pushDistance(heap: DistanceNode[], value: DistanceNode): void {
  heap.push(value);
  let index = heap.length - 1;
  while (index > 0) {
    const parent = (index - 1) >>> 1;
    if (distanceOrder(heap[parent]!, value) <= 0) break;
    heap[index] = heap[parent]!;
    index = parent;
  }
  heap[index] = value;
}

function popDistance(heap: DistanceNode[]): DistanceNode {
  const result = heap[0]!;
  const tail = heap.pop()!;
  if (heap.length === 0) return result;
  let index = 0;
  while (true) {
    const left = index * 2 + 1;
    if (left >= heap.length) break;
    const right = left + 1;
    const child =
      right < heap.length && distanceOrder(heap[right]!, heap[left]!) < 0
        ? right
        : left;
    if (distanceOrder(tail, heap[child]!) <= 0) break;
    heap[index] = heap[child]!;
    index = child;
  }
  heap[index] = tail;
  return result;
}

function boundedDistances(
  adjacency: ReadonlyMap<string, readonly DistanceNode[]>,
  origin: string,
  maximumCost: number
): ReadonlyMap<string, number> {
  const best = new Map<string, number>([[origin, 0]]);
  const pending: DistanceNode[] = [{ locationId: origin, cost: 0 }];
  while (pending.length > 0) {
    const current = popDistance(pending);
    if (best.get(current.locationId) !== current.cost) continue;
    for (const neighbor of adjacency.get(current.locationId) ?? []) {
      const cost = current.cost + neighbor.cost;
      if (
        cost > maximumCost ||
        cost >= (best.get(neighbor.locationId) ?? Infinity)
      )
        continue;
      best.set(neighbor.locationId, cost);
      pushDistance(pending, { locationId: neighbor.locationId, cost });
    }
  }
  return best;
}

export function effectTargetsUnchecked(
  state: MicroTacticsState,
  unit: MicroTacticsUnit,
  effect: MicroTacticsEffect
): readonly MicroTacticsEffectTarget[] {
  const origin = state.occupancy.find(
    entry => entry.unitId === unit.id
  )?.locationId;
  if (origin === undefined) return [];
  const locations = topologyLocations(state.topology);
  const rank = new Map(
    locations.map((locationId, index) => [locationId, index])
  );
  const unitById = new Map(
    state.units.map(candidate => [candidate.id, candidate])
  );
  const enemies = state.occupancy
    .flatMap(entry => {
      const targetUnit = unitById.get(entry.unitId)!;
      return targetUnit.status === "living" &&
        targetUnit.playerId !== unit.playerId
        ? [{ locationId: entry.locationId, unitId: entry.unitId }]
        : [];
    })
    .sort(
      (left, right) =>
        rank.get(left.locationId)! - rank.get(right.locationId)! ||
        rawCompare(left.unitId, right.unitId)
    );
  if (enemies.length === 0) return [];

  const inRange = new Set(
    topologyRange(state.topology, origin, effect.range).map(
      location => location.locationId
    )
  );
  const targets: MicroTacticsEffectTarget[] = [];
  if (effect.area === 0) {
    const enemyByLocation = new Map(
      enemies.map(enemy => [enemy.locationId, enemy.unitId])
    );
    for (const locationId of locations) {
      const targetUnitId = enemyByLocation.get(locationId);
      if (inRange.has(locationId) && targetUnitId !== undefined)
        targets.push({ locationId, targetUnitIds: [targetUnitId] });
    }
    return targets;
  }

  let targetLocationsByEnemy: readonly ReadonlyMap<string, number>[];
  if (state.topology.kind === "graph" && state.topology.directed) {
    const reverse = new Map<string, DistanceNode[]>(
      locations.map(locationId => [locationId, []])
    );
    for (const node of state.topology.nodes)
      for (const edge of node.edges)
        reverse.get(edge.to)!.push({ locationId: node.id, cost: edge.cost });
    targetLocationsByEnemy = enemies.map(enemy =>
      boundedDistances(reverse, enemy.locationId, effect.area)
    );
  } else {
    targetLocationsByEnemy = enemies.map(
      enemy =>
        new Map(
          topologyRange(state.topology, enemy.locationId, effect.area).map(
            location => [location.locationId, location.cost]
          )
        )
    );
  }
  for (const locationId of locations) {
    if (!inRange.has(locationId)) continue;
    const targetUnitIds = enemies.flatMap((enemy, index) =>
      targetLocationsByEnemy[index]!.has(locationId) ? [enemy.unitId] : []
    );
    if (targetUnitIds.length > 0) targets.push({ locationId, targetUnitIds });
  }
  return targets;
}

export function listEffectTargets(
  state: MicroTacticsState,
  unitId: string,
  effectId: string
): readonly MicroTacticsEffectTarget[] {
  validateMicroTacticsState(state);
  const unit = findUnit(state, unitId);
  if (unit === undefined || !unit.effectIds.includes(effectId))
    return freezeJson([]);
  const effect = state.effects.find(candidate => candidate.id === effectId);
  if (effect === undefined) return freezeJson([]);
  return freezeJson(
    effectTargetsUnchecked(state, unit, effect).map(target => ({
      locationId: target.locationId,
      targetUnitIds: [...target.targetUnitIds]
    }))
  );
}

export function resultForUnits(
  units: readonly MicroTacticsUnit[]
): MicroTacticsResult | null {
  const livingPlayers = [
    ...new Set(
      units.filter(unit => unit.status === "living").map(unit => unit.playerId)
    )
  ];
  if (livingPlayers.length > 1) return null;
  return livingPlayers.length === 0
    ? { kind: "draw" }
    : { kind: "victory", winnerPlayerId: livingPlayers[0]! };
}

export function nextLivingPlayer(state: MicroTacticsState): string {
  const livingPlayers = new Set(
    state.units
      .filter(unit => unit.status === "living")
      .map(unit => unit.playerId)
  );
  const activeIndex = state.turnOrder.indexOf(state.activePlayerId!);
  for (let offset = 1; offset <= state.turnOrder.length; offset += 1) {
    const playerId =
      state.turnOrder[(activeIndex + offset) % state.turnOrder.length]!;
    if (livingPlayers.has(playerId)) return playerId;
  }
  throw new Error("No living player remains");
}
