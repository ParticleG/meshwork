import {
  createRngCursor,
  createRngState,
  createSchedulerCursor,
  createSchedulerState,
  type RejectedDecision,
  type RngState
} from "@meshwork/core";
import {
  createInitialMatchThreeState,
  MATCH_THREE_DEFAULT_CONFIG,
  matchThreeRules
} from "./rules";
import type {
  MatchThreeCommand,
  MatchThreeConfig,
  MatchThreeEvent,
  MatchThreeState
} from "./types";

export interface MatchThreeGame {
  readonly state: MatchThreeState;
  readonly rng: RngState;
  readonly revision: number;
}

export type MatchThreeGameResult =
  | RejectedDecision
  | {
      readonly accepted: true;
      readonly game: MatchThreeGame;
      readonly events: readonly MatchThreeEvent[];
    };

const EMPTY_SCHEDULER = createSchedulerState();

export function createMatchThreeGame(
  seed: number,
  config: MatchThreeConfig = MATCH_THREE_DEFAULT_CONFIG
): MatchThreeGame {
  return {
    state: createInitialMatchThreeState(config),
    rng: createRngState(seed),
    revision: 0
  };
}

export function stepMatchThreeGame(
  game: MatchThreeGame,
  command: MatchThreeCommand
): MatchThreeGameResult {
  const rng = createRngCursor(game.rng);
  const decision = matchThreeRules.transition({
    state: game.state,
    input: { kind: "command", sequence: game.revision, command },
    revision: game.revision,
    tick: 0,
    rng,
    scheduler: createSchedulerCursor(EMPTY_SCHEDULER, 0)
  });
  if (!decision.accepted) return decision;
  return {
    accepted: true,
    game: {
      state: decision.state,
      rng: rng.state,
      revision: game.revision + 1
    },
    events: decision.events
  };
}
