import {
  cloneJson,
  topologyLocations,
  type RuleDecision
} from "@meshwork/core";
import {
  effectTargetsUnchecked,
  findMovementPath,
  nextLivingPlayer,
  resultForUnits
} from "./mechanics";
import type {
  MicroTacticsCommand,
  MicroTacticsConfig,
  MicroTacticsEffectAppliedEvent,
  MicroTacticsEvent,
  MicroTacticsOccupancy,
  MicroTacticsPhase,
  MicroTacticsRules,
  MicroTacticsState,
  MicroTacticsUnit,
  MicroTacticsUnitDefeatedEvent
} from "./types";
import {
  freezeMicroTacticsEvents,
  freezeMicroTacticsState,
  isMicroTacticsCommand,
  validateMicroTacticsConfig,
  validateMicroTacticsEvent,
  validateMicroTacticsState
} from "./validation";

function reject(
  reason: string
): RuleDecision<MicroTacticsState, MicroTacticsEvent> {
  return Object.freeze({ accepted: false as const, reason, details: null });
}

function accept(
  state: MicroTacticsState,
  events: MicroTacticsEvent[]
): RuleDecision<MicroTacticsState, MicroTacticsEvent> {
  validateMicroTacticsState(state);
  for (const event of events) validateMicroTacticsEvent(event);
  return Object.freeze({
    accepted: true as const,
    state: freezeMicroTacticsState(state),
    events: freezeMicroTacticsEvents(events)
  });
}

export function createInitialMicroTacticsState(
  config: MicroTacticsConfig
): MicroTacticsState {
  validateMicroTacticsConfig(config);
  const isolated = cloneJson(config);
  const rank = new Map(
    topologyLocations(isolated.topology).map((locationId, index) => [
      locationId,
      index
    ])
  );
  const occupancy: MicroTacticsOccupancy[] = isolated.units
    .map(unit => ({ locationId: unit.locationId, unitId: unit.id }))
    .sort(
      (left, right) => rank.get(left.locationId)! - rank.get(right.locationId)!
    );
  const units: MicroTacticsUnit[] = isolated.units.map(unit => ({
    id: unit.id,
    playerId: unit.playerId,
    hp: unit.maxHp,
    maxHp: unit.maxHp,
    movement: unit.movement,
    effectIds: [...unit.effectIds],
    status: "living"
  }));
  const state: MicroTacticsState = {
    schemaVersion: 1,
    topology: isolated.topology,
    terrain: isolated.terrain,
    occupancy,
    units,
    effects: isolated.effects,
    turnOrder: isolated.turnOrder,
    turnNumber: 1,
    activePlayerId: isolated.turnOrder[0]!,
    phase: "select",
    activeUnitId: null,
    status: "playing",
    result: null
  };
  validateMicroTacticsState(state);
  return freezeMicroTacticsState(state);
}

function expectedPhase(command: MicroTacticsCommand): MicroTacticsPhase {
  switch (command.kind) {
    case "activate-unit":
      return "select";
    case "move-unit":
    case "skip-move":
      return "move";
    case "use-effect":
    case "skip-act":
      return "act";
    case "end-turn":
      return "end-turn";
  }
}

function unitRejection(
  state: MicroTacticsState,
  command: Exclude<MicroTacticsCommand, { readonly kind: "end-turn" }>
): string | null {
  const unit = state.units.find(candidate => candidate.id === command.unitId);
  if (unit === undefined) return "unit-not-found";
  if (unit.status !== "living") return "unit-defeated";
  if (unit.playerId !== command.playerId) return "foreign-unit";
  if (command.kind !== "activate-unit" && state.activeUnitId !== unit.id)
    return "stale-unit";
  return null;
}

function phaseChanged(
  state: MicroTacticsState,
  unitId: string,
  from: "select" | "move" | "act",
  to: "move" | "act" | "end-turn"
): MicroTacticsEvent {
  return {
    schemaVersion: 1,
    kind: "phase-changed",
    turnNumber: state.turnNumber,
    playerId: state.activePlayerId!,
    unitId,
    from,
    to
  };
}

function withPhase(
  state: MicroTacticsState,
  phase: MicroTacticsPhase,
  activeUnitId: string | null = state.activeUnitId
): MicroTacticsState {
  return { ...state, phase, activeUnitId };
}

function moveUnit(
  state: MicroTacticsState,
  command: Extract<MicroTacticsCommand, { readonly kind: "move-unit" }>
): RuleDecision<MicroTacticsState, MicroTacticsEvent> {
  const path = findMovementPath(state, command.unitId, command.destinationId);
  if (path === null || path.path.length < 2)
    return reject("illegal-destination");
  const fromLocationId = state.occupancy.find(
    entry => entry.unitId === command.unitId
  )!.locationId;
  const rank = new Map(
    topologyLocations(state.topology).map((locationId, index) => [
      locationId,
      index
    ])
  );
  const occupancy = state.occupancy
    .map(entry =>
      entry.unitId === command.unitId
        ? { locationId: command.destinationId, unitId: entry.unitId }
        : entry
    )
    .sort(
      (left, right) => rank.get(left.locationId)! - rank.get(right.locationId)!
    );
  return accept({ ...state, occupancy, phase: "act" }, [
    {
      schemaVersion: 1,
      kind: "unit-moved",
      turnNumber: state.turnNumber,
      playerId: command.playerId,
      unitId: command.unitId,
      fromLocationId,
      toLocationId: command.destinationId,
      path: [...path.path],
      cost: path.cost
    },
    phaseChanged(state, command.unitId, "move", "act")
  ]);
}

function useEffect(
  state: MicroTacticsState,
  command: Extract<MicroTacticsCommand, { readonly kind: "use-effect" }>
): RuleDecision<MicroTacticsState, MicroTacticsEvent> {
  const actor = state.units.find(unit => unit.id === command.unitId)!;
  const effect = state.effects.find(
    candidate => candidate.id === command.effectId
  );
  if (effect === undefined || !actor.effectIds.includes(effect.id))
    return reject("illegal-effect");
  const target = effectTargetsUnchecked(state, actor, effect).find(
    candidate => candidate.locationId === command.targetLocationId
  );
  if (target === undefined) return reject("illegal-target");

  const units: MicroTacticsUnit[] = state.units.map(unit => ({
    ...unit,
    effectIds: [...unit.effectIds]
  }));
  let occupancy: MicroTacticsOccupancy[] = state.occupancy.map(entry => ({
    ...entry
  }));
  const affectedLocations = new Map(
    state.occupancy.map(entry => [entry.unitId, entry.locationId])
  );
  const events: MicroTacticsEvent[] = [];
  for (let stepIndex = 0; stepIndex < effect.steps.length; stepIndex += 1) {
    const step = effect.steps[stepIndex]!;
    for (const targetUnitId of target.targetUnitIds) {
      const unitIndex = units.findIndex(unit => unit.id === targetUnitId);
      const targetUnit = units[unitIndex]!;
      if (targetUnit.status !== "living") continue;
      const hpBefore = targetUnit.hp;
      const hpAfter = hpBefore > step.amount ? hpBefore - step.amount : 0;
      units[unitIndex] = {
        ...targetUnit,
        hp: hpAfter,
        status: hpAfter === 0 ? "defeated" : "living"
      };
      const applied: MicroTacticsEffectAppliedEvent = {
        schemaVersion: 1,
        kind: "effect-applied",
        turnNumber: state.turnNumber,
        playerId: command.playerId,
        unitId: command.unitId,
        effectId: command.effectId,
        targetLocationId: command.targetLocationId,
        affectedLocationId: affectedLocations.get(targetUnitId)!,
        stepIndex,
        targetUnitId,
        amount: step.amount,
        hpBefore,
        hpAfter
      };
      events.push(applied);
      if (hpAfter === 0) {
        occupancy = occupancy.filter(entry => entry.unitId !== targetUnitId);
        const defeated: MicroTacticsUnitDefeatedEvent = {
          schemaVersion: 1,
          kind: "unit-defeated",
          turnNumber: state.turnNumber,
          playerId: targetUnit.playerId,
          unitId: targetUnit.id,
          locationId: affectedLocations.get(targetUnitId)!
        };
        events.push(defeated);
      }
    }
  }

  const result = resultForUnits(units);
  if (result !== null) {
    const finished: MicroTacticsState = {
      ...state,
      occupancy,
      units,
      activePlayerId: null,
      phase: "select",
      activeUnitId: null,
      status: "finished",
      result
    };
    events.push({
      schemaVersion: 1,
      kind: "game-finished",
      turnNumber: state.turnNumber,
      result
    });
    return accept(finished, events);
  }

  events.push(phaseChanged(state, command.unitId, "act", "end-turn"));
  return accept({ ...state, occupancy, units, phase: "end-turn" }, events);
}

const rules: MicroTacticsRules = {
  transition(context) {
    validateMicroTacticsState(context.state);
    if (context.input.kind !== "command")
      return reject("logical-ticks-not-supported");
    if (!isMicroTacticsCommand(context.input.command))
      return reject("malformed-command");

    const state = context.state;
    const command = context.input.command;
    if (state.status !== "playing") return reject("game-finished");
    if (command.turnNumber !== state.turnNumber)
      return reject("stale-turn-number");
    if (command.playerId !== state.activePlayerId)
      return reject("wrong-player");
    if (state.phase !== expectedPhase(command)) return reject("wrong-phase");
    if (command.kind !== "end-turn") {
      const reason = unitRejection(state, command);
      if (reason !== null) return reject(reason);
    }

    switch (command.kind) {
      case "activate-unit":
        return accept(withPhase(state, "move", command.unitId), [
          {
            schemaVersion: 1,
            kind: "unit-activated",
            turnNumber: state.turnNumber,
            playerId: command.playerId,
            unitId: command.unitId
          },
          phaseChanged(state, command.unitId, "select", "move")
        ]);
      case "move-unit":
        return moveUnit(state, command);
      case "skip-move":
        return accept(withPhase(state, "act"), [
          {
            schemaVersion: 1,
            kind: "phase-skipped",
            turnNumber: state.turnNumber,
            playerId: command.playerId,
            unitId: command.unitId,
            phase: "move"
          },
          phaseChanged(state, command.unitId, "move", "act")
        ]);
      case "use-effect":
        return useEffect(state, command);
      case "skip-act":
        return accept(withPhase(state, "end-turn"), [
          {
            schemaVersion: 1,
            kind: "phase-skipped",
            turnNumber: state.turnNumber,
            playerId: command.playerId,
            unitId: command.unitId,
            phase: "act"
          },
          phaseChanged(state, command.unitId, "act", "end-turn")
        ]);
      case "end-turn": {
        if (state.turnNumber === Number.MAX_SAFE_INTEGER)
          return reject("turn-number-exhausted");
        const playerId = nextLivingPlayer(state);
        const turnNumber = state.turnNumber + 1;
        return accept(
          {
            ...state,
            turnNumber,
            activePlayerId: playerId,
            phase: "select",
            activeUnitId: null
          },
          [
            {
              schemaVersion: 1,
              kind: "turn-ended",
              turnNumber: state.turnNumber,
              playerId: command.playerId
            },
            {
              schemaVersion: 1,
              kind: "turn-started",
              turnNumber,
              playerId
            }
          ]
        );
      }
    }
  }
};

export const microTacticsRules: MicroTacticsRules = Object.freeze(rules);
