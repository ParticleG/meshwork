export {
  createMatchThreeGame,
  stepMatchThreeGame,
  type MatchThreeGame,
  type MatchThreeGameResult
} from "./game";
export {
  applyGravity,
  boardFromRowMajor,
  findMatchUnion,
  hasLegalSwap,
  listLegalSwaps,
  MATCH_THREE_CASCADE_LIMIT,
  MATCH_THREE_HEIGHT,
  MATCH_THREE_POINTS_PER_CELL,
  MATCH_THREE_SHUFFLE_LIMIT,
  MATCH_THREE_WIDTH,
  shuffleStableBoard,
  swapCreatesMatch
} from "./mechanics";
export {
  createInitialMatchThreeState,
  createSwapCommand,
  MATCH_THREE_DEFAULT_CONFIG,
  MATCH_THREE_INITIAL_BOARD,
  matchThreeRules
} from "./rules";
export {
  isMatchThreeCommand,
  isMatchThreeConfig,
  isMatchThreeEvent,
  isMatchThreeState,
  snapshotMatchThreeCommand,
  snapshotMatchThreeConfig,
  snapshotMatchThreeEvent,
  snapshotMatchThreeState,
  validateMatchThreeCommand,
  validateMatchThreeConfig,
  validateMatchThreeEvent,
  validateMatchThreeState
} from "./validation";
export { MATCH_THREE_COLORS } from "./types";
export type {
  MatchThreeBoard,
  MatchThreeBoardShuffledEvent,
  MatchThreeBoardStabilizedEvent,
  MatchThreeCascadeCompletedEvent,
  MatchThreeCascadeStartedEvent,
  MatchThreeCell,
  MatchThreeCellsClearedEvent,
  MatchThreeColor,
  MatchThreeColoredCell,
  MatchThreeCommand,
  MatchThreeConfig,
  MatchThreeCoordinate,
  MatchThreeEvent,
  MatchThreeGameFinishedEvent,
  MatchThreeGravityResult,
  MatchThreeMovement,
  MatchThreeNullableBoard,
  MatchThreePiecesFallenEvent,
  MatchThreePiecesRefilledEvent,
  MatchThreeResult,
  MatchThreeRules,
  MatchThreeShuffleResult,
  MatchThreeScoreChangedEvent,
  MatchThreeState,
  MatchThreeSwap,
  MatchThreeSwapCommand,
  MatchThreeSwapCommittedEvent
} from "./types";
