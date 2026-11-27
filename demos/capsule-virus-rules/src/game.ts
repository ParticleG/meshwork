import {
  createRngCursor,
  createRngState,
  createSchedulerCursor,
  extractSchedulerDue,
  type RejectedDecision,
  type RngState
} from "@meshwork/core";
import {
  CAPSULE_VIRUS_DEFAULT_CONFIG,
  capsuleVirusRules,
  createInitialCapsuleVirusScheduler,
  createInitialCapsuleVirusState
} from "./rules";
import type {
  CapsuleVirusCommand,
  CapsuleVirusConfig,
  CapsuleVirusEvent,
  CapsuleVirusSchedulerState,
  CapsuleVirusState
} from "./types";

export interface CapsuleVirusGame {
  readonly state: CapsuleVirusState;
  readonly scheduler: CapsuleVirusSchedulerState;
  readonly rng: RngState;
  readonly tick: number;
  readonly revision: number;
}

export type CapsuleVirusGameResult =
  | RejectedDecision
  | {
      readonly accepted: true;
      readonly game: CapsuleVirusGame;
      readonly events: readonly CapsuleVirusEvent[];
    };

export function createCapsuleVirusGame(
  seed: number,
  config: CapsuleVirusConfig = CAPSULE_VIRUS_DEFAULT_CONFIG
): CapsuleVirusGame {
  return {
    state: createInitialCapsuleVirusState(config),
    scheduler: createInitialCapsuleVirusScheduler(),
    rng: createRngState(seed),
    tick: 0,
    revision: 0
  };
}

export function stepCapsuleVirusGame(
  game: CapsuleVirusGame,
  input: CapsuleVirusCommand | "tick"
): CapsuleVirusGameResult {
  const tick = input === "tick" ? game.tick + 1 : game.tick;
  const extraction =
    input === "tick" ? extractSchedulerDue(game.scheduler, tick) : null;
  const scheduler = createSchedulerCursor(
    extraction?.state ?? game.scheduler,
    tick,
    extraction?.due
  );
  const rng = createRngCursor(game.rng);
  const decision = capsuleVirusRules.transition({
    state: game.state,
    input:
      input === "tick"
        ? { kind: "tick", sequence: game.revision, tick }
        : { kind: "command", sequence: game.revision, command: input },
    revision: game.revision,
    tick,
    rng,
    scheduler
  });
  if (!decision.accepted) return decision;
  return {
    accepted: true,
    game: {
      state: decision.state,
      scheduler: scheduler.state,
      rng: rng.state,
      tick,
      revision: game.revision + 1
    },
    events: decision.events
  };
}
