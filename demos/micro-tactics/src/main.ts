import assets from "@meshwork/micro-tactics-assets";
import {
  applyMicroTacticsCommand,
  createInitialMicroTacticsState,
  listEffectTargets,
  listReachableLocations,
  type MicroTacticsCommand,
  type MicroTacticsEvent,
  type MicroTacticsState
} from "@meshwork/rules-micro-tactics";
import {
  createBoardApplication,
  type BoardAction,
  type BoardCell,
  type BoardControl,
  type BoardInput,
  type BoardScene,
  type BoardSettings
} from "@meshwork/template-board-controls";
import {
  layoutFor,
  scenarios,
  type Projection,
  type ScenarioId
} from "./scenarios";

export type TacticsGame = {
  readonly scenario: ScenarioId;
  readonly projection: Projection;
  readonly position: MicroTacticsState;
  readonly effectId: string | null;
  readonly movement: {
    readonly unitId: string;
    readonly fromLocationId: string;
  } | null;
  readonly note: string;
};

type TacticsPalette = typeof assets.palettes.plain;

const key = (code: string): readonly BoardControl[] => [
  { device: "key", code }
];
const pad = (button: number): readonly BoardControl[] => [
  { device: "pad", button }
];

// Cells take pointer input; the d-pad switches scenarios.
const SCENARIO_ACTIONS: readonly (BoardAction & { scenario: ScenarioId })[] = [
  {
    id: "scenario-hex",
    scenario: "hex",
    label: scenarios.hex.title,
    bindings: [key("KeyH"), pad(12)]
  },
  {
    id: "scenario-square",
    scenario: "square",
    label: scenarios.square.title,
    bindings: [key("KeyQ"), pad(14)]
  },
  {
    id: "scenario-graph",
    scenario: "graph",
    label: scenarios.graph.title,
    bindings: [key("KeyG"), pad(15)]
  }
];

/** The launch-only `scenario` setting picks the opening map. */
function openingScenario(settings: BoardSettings): ScenarioId {
  const [chosen] = Array.isArray(settings.scenario) ? settings.scenario : [];
  return (
    SCENARIO_ACTIONS.find(action => action.scenario === chosen)?.scenario ??
    "hex"
  );
}

function playerName(id: string): string {
  return id === "alpha" ? "Alpha" : "Beta";
}

function startScenario(
  scenario: ScenarioId,
  projection: Projection = "orthographic"
): TacticsGame {
  return {
    scenario,
    projection,
    position: createInitialMicroTacticsState(scenarios[scenario].config),
    effectId: null,
    movement: null,
    note: ""
  };
}

function summarize(events: readonly MicroTacticsEvent[]): string {
  const parts: string[] = [];
  for (const event of events) {
    switch (event.kind) {
      case "unit-moved":
        parts.push(
          `${event.unitId} moved (cost ${event.cost}): ${event.path.join(" → ")}`
        );
        break;
      case "effect-applied":
        parts.push(
          `${event.effectId}: ${event.targetUnitId} ${event.hpBefore} → ${event.hpAfter} HP`
        );
        break;
      case "unit-defeated":
        parts.push(`${event.unitId} defeated`);
        break;
    }
  }
  return parts.join("; ");
}

function updateTactics(game: TacticsGame, input: BoardInput): TacticsGame {
  if (input.type === "press") {
    const option = SCENARIO_ACTIONS.find(action => action.id === input.id);
    if (option) return startScenario(option.scenario);
    if (input.id === "toggle-projection" && game.scenario === "square") {
      const projection =
        game.projection === "orthographic" ? "isometric" : "orthographic";
      return { ...game, projection };
    }
  }

  const { position, effectId } = game;
  const playerId = position.activePlayerId;
  if (playerId === null) return game;
  const unitId = position.activeUnitId;
  const base = {
    schemaVersion: 1 as const,
    turnNumber: position.turnNumber,
    playerId
  };
  let command: MicroTacticsCommand | undefined;
  if (input.type === "cell") {
    const layout = layoutFor(game.scenario, game.projection);
    const locationId = layout.byCoordinate.get(`${input.x},${input.y}`);
    if (locationId === undefined) return game;
    if (position.phase === "select") {
      const occupied = position.occupancy.find(
        entry => entry.locationId === locationId
      );
      if (occupied)
        command = { ...base, kind: "activate-unit", unitId: occupied.unitId };
    } else if (position.phase === "move" && unitId !== null) {
      command = {
        ...base,
        kind: "move-unit",
        unitId,
        destinationId: locationId
      };
    } else if (
      position.phase === "act" &&
      unitId !== null &&
      effectId !== null
    ) {
      command = {
        ...base,
        kind: "use-effect",
        unitId,
        effectId,
        targetLocationId: locationId
      };
    }
  } else if (input.type === "press") {
    if (input.id === "end-turn") command = { ...base, kind: "end-turn" };
    else if (unitId !== null) {
      if (input.id === "skip-move" || input.id === "skip-act") {
        command = { ...base, kind: input.id, unitId };
      } else if (position.phase === "act" && input.id.startsWith("effect:")) {
        const chosen = input.id.slice("effect:".length);
        const actor = position.units.find(unit => unit.id === unitId)!;
        if (chosen !== effectId && actor.effectIds.includes(chosen))
          return { ...game, effectId: chosen };
      }
    }
  }
  if (command === undefined) return game;
  const decision = applyMicroTacticsCommand(position, command);
  if (!decision.accepted) return game;
  const next = decision.state;
  const moved = decision.events.find(event => event.kind === "unit-moved");
  const actor =
    next.phase === "act"
      ? next.units.find(unit => unit.id === next.activeUnitId)
      : undefined;
  return {
    ...game,
    position: next,
    effectId: actor?.effectIds[0] ?? null,
    movement: moved
      ? { unitId: moved.unitId, fromLocationId: moved.fromLocationId }
      : null,
    note: summarize(decision.events)
  };
}

function tacticsView(game: TacticsGame, palette: TacticsPalette): BoardScene {
  const { position, scenario, projection, effectId, movement } = game;
  const activeUnit = position.activeUnitId;
  const layout = layoutFor(scenario, projection);
  const reachable = new Map(
    activeUnit && position.phase === "move"
      ? listReachableLocations(position, activeUnit).map(move => [
          move.locationId,
          move
        ])
      : []
  );
  const targets = new Map(
    activeUnit && effectId && position.phase === "act"
      ? listEffectTargets(position, activeUnit, effectId).map(target => [
          target.locationId,
          target
        ])
      : []
  );
  const occupation = new Map(
    position.occupancy.map(entry => [entry.locationId, entry.unitId])
  );
  const units = new Map(position.units.map(unit => [unit.id, unit]));
  const cells: BoardCell[] = position.terrain.map(tile => {
    const id = tile.locationId;
    const point = layout.byLocation.get(id)!;
    const unitId = occupation.get(id);
    const unit = unitId === undefined ? undefined : units.get(unitId);
    const isSelected = unit !== undefined && unit.id === activeUnit;
    const move = reachable.get(id);
    const target = targets.get(id);
    const label = [`${id}: ${tile.kind}, movement cost ${tile.moveCost}`];
    if (tile.blocked) label.push("blocked");
    if (unit) label.push(`${unit.id}, ${unit.hp}/${unit.maxHp} HP`);
    if (isSelected) label.push("selected");
    if (move) label.push(`Move cost ${move.cost} via ${move.path.join(" → ")}`);
    if (target)
      label.push(`${effectId} targets ${target.targetUnitIds.join(", ")}`);

    let color = palette[tile.kind];
    let text = tile.kind === "wall" ? "▦" : tile.kind === "rough" ? "≈" : "";
    if (unit) {
      color = unit.playerId === "alpha" ? palette.alpha : palette.beta;
      text = `${unit.playerId === "alpha" ? "A" : "B"}${unit.hp}`;
    }
    if (isSelected) color = palette.selection;
    if (move) {
      color = palette.movement;
      text = String(move.cost);
    }
    if (target) {
      color = palette.attack;
      if (!unit) text = "◎";
    }
    const cell: BoardCell = {
      ...point,
      key: unit ? `unit:${unit.id}` : `terrain:${id}`,
      color,
      text,
      label: label.join("; ")
    };
    if (movement && unit?.id === movement.unitId) {
      const from = layout.byLocation.get(movement.fromLocationId)!;
      cell.fromX = from.x;
      cell.fromY = from.y;
    }
    return cell;
  });
  if (position.topology.kind === "graph") {
    for (const node of position.topology.nodes) {
      const from = layout.byLocation.get(node.id)!;
      for (const edge of node.edges) {
        if (node.id >= edge.to) continue;
        const to = layout.byLocation.get(edge.to)!;
        cells.push({
          x: (from.x + to.x) / 2,
          y: (from.y + to.y) / 2,
          text: from.x === to.x ? "│" : "─",
          color: palette.link,
          label: `Link: ${node.id} to ${edge.to}`,
          key: `link:${node.id}:${edge.to}`
        });
      }
    }
  }

  const labels = [scenarios[scenario].title];
  if (scenario === "square")
    labels.push(projection === "isometric" ? "Isometric" : "Orthographic");
  const actions: BoardAction[] = SCENARIO_ACTIONS.filter(
    action => action.scenario !== scenario
  ).map(({ id, label, bindings }) => ({ id, label, bindings }));
  if (scenario === "square")
    actions.push({
      id: "toggle-projection",
      label:
        projection === "orthographic" ? "Isometric view" : "Orthographic view",
      bindings: [key("KeyP"), pad(2)]
    });

  if (position.result) {
    labels.push(
      position.result.kind === "draw"
        ? "Draw"
        : `${playerName(position.result.winnerPlayerId)} wins`
    );
  } else {
    labels.push(
      `Turn ${position.turnNumber}: ${playerName(position.activePlayerId!)}`
    );
    if (activeUnit) labels.push(activeUnit);
    switch (position.phase) {
      case "select":
        labels.push("Select a unit from your team");
        break;
      case "move":
        labels.push(
          reachable.size
            ? `Move: ${reachable.size} destinations`
            : "Move: no reachable destination"
        );
        actions.push({
          id: "skip-move",
          label: "Skip move",
          bindings: [key("KeyS"), pad(1)]
        });
        break;
      case "act": {
        labels.push(
          effectId
            ? `${effectId}: ${targets.size} target cells`
            : "No effect available"
        );
        const effectIds = units.get(activeUnit!)!.effectIds;
        if (effectIds.length > 1)
          effectIds.forEach((id, index) =>
            actions.push({
              id: `effect:${id}`,
              label: id === effectId ? `${id} (selected)` : `Use ${id}`,
              bindings: [
                ...(index < 9 ? [key(`Digit${index + 1}`)] : []),
                ...(index < 2 ? [pad(4 + index)] : [])
              ]
            })
          );
        actions.push({
          id: "skip-act",
          label: "Skip action",
          bindings: [key("KeyS"), pad(1)]
        });
        break;
      }
      case "end-turn":
        labels.push("End turn");
        actions.push({
          id: "end-turn",
          label: "End turn",
          bindings: [key("KeyE"), pad(9)]
        });
        break;
    }
  }
  if (game.note) labels.push(game.note);
  return {
    width: layout.width,
    height: layout.height,
    cells,
    actions,
    status: labels.join(" — ")
  };
}

export const { initial, update, view } = createBoardApplication<
  TacticsGame,
  TacticsPalette
>({
  palettes: assets.palettes,
  initial: (_seed, settings) => startScenario(openingScenario(settings)),
  restart: game => startScenario(game.scenario, game.projection),
  update: updateTactics,
  view: tacticsView
});
