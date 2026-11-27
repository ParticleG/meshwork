import assets from "@meshwork/micro-tactics-assets";
import type {
  MicroTacticsConfig,
  MicroTacticsUnitConfig
} from "@meshwork/rules-micro-tactics";
import {
  createGraphTopology,
  createHexTopology,
  createSquareTopology,
  squareLocationId,
  topologyLocations,
  type Topology
} from "@meshwork/core";

export type ScenarioId = keyof typeof assets.scenarios;
export type Projection = "orthographic" | "isometric";

type Position = { x: number; y: number };
type Located = Position & { id: string };

type BoardLayout = {
  width: number;
  height: number;
  byLocation: ReadonlyMap<string, Position>;
  byCoordinate: ReadonlyMap<string, string>;
};

type TacticsScenario = {
  title: string;
  config: MicroTacticsConfig;
  layout: BoardLayout;
  isometric?: BoardLayout;
};

function boardLayout(positions: readonly Located[]): BoardLayout {
  return {
    width: Math.max(...positions.map(point => point.x)) + 1,
    height: Math.max(...positions.map(point => point.y)) + 1,
    byLocation: new Map(positions.map(({ id, x, y }) => [id, { x, y }])),
    byCoordinate: new Map(positions.map(({ id, x, y }) => [`${x},${y}`, id]))
  };
}

function scenarioConfig(
  topology: Topology,
  units: readonly MicroTacticsUnitConfig[],
  rough: readonly string[] = [],
  walls: readonly string[] = []
): MicroTacticsConfig {
  const usedEffects = new Set(units.flatMap(unit => unit.effectIds));
  return {
    schemaVersion: 1,
    topology,
    units,
    turnOrder: ["alpha", "beta"],
    terrain: topologyLocations(topology).map(locationId => {
      const blocked = walls.includes(locationId);
      const isRough = rough.includes(locationId);
      return {
        locationId,
        kind: blocked ? "wall" : isRough ? "rough" : "plain",
        moveCost: isRough ? 2 : 1,
        blocked
      };
    }),
    effects: assets.effects
      .filter(effect => usedEffects.has(effect.id))
      .map(({ id, range, area, damage }) => ({
        id,
        range,
        area,
        targetRelation: "enemy",
        steps: damage.map(amount => ({ kind: "damage", amount }))
      }))
  };
}

const { hex, square, graph } = assets.scenarios;
const hexPoints: { q: number; r: number }[] = [];
for (let q = -hex.radius; q <= hex.radius; q += 1)
  for (let r = -hex.radius; r <= hex.radius; r += 1)
    if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= hex.radius)
      hexPoints.push({ q, r });
const hexTopology = createHexTopology(hexPoints);
const hexLayout = boardLayout(
  hexTopology.cells.map(({ id, q, r }) => ({
    id,
    x: 2 * q + r + hex.radius * 2,
    y: r + hex.radius
  }))
);
const squareTopology = createSquareTopology(
  square.width,
  square.height,
  "cardinal"
);
const squarePoints: Located[] = [];
for (let y = 0; y < square.height; y += 1)
  for (let x = 0; x < square.width; x += 1)
    squarePoints.push({ id: squareLocationId({ x, y }), x, y });
const isometricLayout = boardLayout(
  squarePoints.map(({ id, x, y }) => ({
    id,
    x: x - y + square.height - 1,
    y: x + y
  }))
);
const graphTopology = createGraphTopology(graph.nodes, false);

export const scenarios: Readonly<Record<ScenarioId, TacticsScenario>> = {
  hex: {
    title: hex.title,
    config: scenarioConfig(hexTopology, hex.units, hex.rough),
    layout: hexLayout
  },
  square: {
    title: square.title,
    config: scenarioConfig(
      squareTopology,
      square.units,
      square.rough,
      square.walls
    ),
    layout: boardLayout(squarePoints),
    isometric: isometricLayout
  },
  graph: {
    title: graph.title,
    config: scenarioConfig(graphTopology, graph.units),
    layout: boardLayout(graph.positions)
  }
};

export function layoutFor(
  scenario: ScenarioId,
  projection: Projection
): BoardLayout {
  const { layout, isometric } = scenarios[scenario];
  return projection === "isometric" && isometric ? isometric : layout;
}
