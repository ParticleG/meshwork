import type {
  MatchThreeBoard,
  MatchThreeColor,
  MatchThreeConfig,
  MatchThreeState
} from "../../../src/rulesets/match-three";

export const MATCH_THREE_FIXTURE_SEED = 0x475235;
export const MATCH_THREE_DEFAULT_ROWS = [
  "yellow green purple green blue red blue blue",
  "blue orange purple purple red red purple red",
  "purple purple yellow yellow red blue green blue",
  "green orange blue yellow yellow green blue green",
  "blue purple orange blue green purple green purple",
  "yellow blue purple blue purple orange red yellow",
  "orange blue blue red yellow red yellow purple",
  "yellow orange purple green yellow orange purple blue"
] as const;
export const MATCH_THREE_DEAD_ROWS = [
  "red orange yellow green blue purple red orange",
  "yellow green blue purple red orange yellow green",
  "blue purple red orange yellow green blue purple",
  "red orange yellow green blue purple red orange",
  "yellow green blue purple red orange yellow green",
  "blue purple red orange yellow green blue purple",
  "red orange yellow green blue purple red orange",
  "yellow green blue purple red orange yellow green"
] as const;
export const MATCH_THREE_SHUFFLE_SOURCE_ROWS = [
  "red yellow red green blue purple red orange",
  "orange red green blue purple red orange yellow",
  "yellow green blue purple red orange yellow green",
  "green blue purple red orange yellow green blue",
  "blue purple red orange yellow green blue purple",
  "purple red orange yellow green blue purple red",
  "red orange yellow green blue purple red orange",
  "orange yellow green blue purple red orange yellow"
] as const;

export const EXPECTED_INITIAL_LEGAL_SWAPS = [
  [
    [4, 0],
    [5, 0]
  ],
  [
    [1, 1],
    [1, 2]
  ],
  [
    [2, 1],
    [2, 2]
  ],
  [
    [6, 1],
    [7, 1]
  ],
  [
    [1, 2],
    [2, 2]
  ],
  [
    [2, 2],
    [2, 3]
  ],
  [
    [4, 2],
    [5, 2]
  ],
  [
    [4, 2],
    [4, 3]
  ],
  [
    [6, 2],
    [6, 3]
  ],
  [
    [2, 3],
    [3, 3]
  ],
  [
    [5, 3],
    [6, 3]
  ],
  [
    [5, 3],
    [5, 4]
  ],
  [
    [6, 3],
    [7, 3]
  ],
  [
    [6, 3],
    [6, 4]
  ],
  [
    [0, 4],
    [1, 4]
  ],
  [
    [2, 5],
    [2, 6]
  ],
  [
    [3, 5],
    [3, 6]
  ],
  [
    [2, 6],
    [3, 6]
  ]
] as const;

export function boardFromRows(
  rows: readonly string[] = MATCH_THREE_DEFAULT_ROWS
): MatchThreeColor[][] {
  return rows.map(row => row.split(" ") as MatchThreeColor[]);
}
export function configFixture(
  overrides: Partial<MatchThreeConfig> = {}
): MatchThreeConfig {
  return {
    schemaVersion: 1,
    initialBoard: boardFromRows(),
    moveLimit: 20,
    targetScore: 1000,
    ...overrides
  };
}
export function playingState(
  overrides: Partial<MatchThreeState> = {}
): MatchThreeState {
  return {
    schemaVersion: 1,
    board: boardFromRows(),
    score: 0,
    movesRemaining: 20,
    targetScore: 1000,
    status: "playing",
    result: null,
    ...overrides
  };
}
export function deadBoard(): MatchThreeColor[][] {
  return boardFromRows(MATCH_THREE_DEAD_ROWS);
}
export function shuffleSourceBoard(): MatchThreeColor[][] {
  return boardFromRows(MATCH_THREE_SHUFFLE_SOURCE_ROWS);
}

export function crossBoard(): MatchThreeBoard {
  const board = deadBoard();
  for (const [x, y] of [
    [1, 0],
    [0, 1],
    [1, 1],
    [2, 1],
    [1, 2]
  ] as const)
    board[y]![x] = "red";
  return board;
}
export const CROSS_UNION = [
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: 1, y: 1 },
  { x: 2, y: 1 },
  { x: 1, y: 2 }
] as const;
