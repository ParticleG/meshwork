import {
  MATCH_THREE_DEFAULT_CONFIG,
  MATCH_THREE_HEIGHT,
  MATCH_THREE_WIDTH,
  createMatchThreeGame,
  createSwapCommand,
  stepMatchThreeGame,
  type MatchThreeCoordinate,
  type MatchThreeGame
} from "@meshwork/match-three-rules";
import {
  buildMatchThreeFrames,
  describeMatchThreeBoard,
  type MatchThreeFrame
} from "./presentation";

type MatchThreeInput = { readonly at: number } & (
  | { readonly type: "cell"; readonly x: number; readonly y: number }
  | { readonly type: "press"; readonly id: string }
  | { readonly type: "release"; readonly id: string }
  | { readonly type: "tick" }
  | { readonly type: "effect"; readonly id: string; readonly value: unknown }
  | { readonly type: "settings"; readonly changes: unknown }
);

export interface MatchThreeAppState {
  readonly game: MatchThreeGame;
  readonly selected: MatchThreeCoordinate | null;
  readonly notice: string | null;
  readonly keys: readonly number[];
  readonly nextKey: number;
  readonly frames: readonly MatchThreeFrame[];
}

/** A launch-only count setting; the host enforces its range (see nmesh.json). */
function positive(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : fallback;
}

export function initial(
  seed: number,
  settings: Readonly<Record<string, unknown>> = {}
): MatchThreeAppState {
  const count = MATCH_THREE_WIDTH * MATCH_THREE_HEIGHT;
  const { moveLimit, targetScore } = MATCH_THREE_DEFAULT_CONFIG;
  return {
    game: createMatchThreeGame(seed, {
      ...MATCH_THREE_DEFAULT_CONFIG,
      moveLimit: positive(settings.moveLimit, moveLimit),
      targetScore: positive(settings.targetScore, targetScore)
    }),
    selected: null,
    notice: null,
    keys: Array.from({ length: count }, (_, index) => index),
    nextKey: count,
    frames: []
  };
}

export function update(
  state: MatchThreeAppState,
  input: MatchThreeInput
): MatchThreeAppState {
  if (
    input.type === "press" &&
    input.id === "cancel-selection" &&
    state.selected
  )
    return { ...state, selected: null, notice: null, frames: [] };
  if (input.type !== "cell" || state.game.state.status !== "playing")
    return state.frames.length ? { ...state, frames: [] } : state;

  const { x, y } = input;
  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    y < 0 ||
    x >= MATCH_THREE_WIDTH ||
    y >= MATCH_THREE_HEIGHT
  )
    return state.frames.length ? { ...state, frames: [] } : state;

  const to = { x, y };
  const from = state.selected;
  if (!from || Math.abs(from.x - x) + Math.abs(from.y - y) !== 1)
    return { ...state, selected: to, notice: null, frames: [] };

  const result = stepMatchThreeGame(state.game, createSwapCommand(from, to));
  if (!result.accepted)
    return {
      ...state,
      selected: null,
      notice:
        result.reason === "swap-does-not-create-match"
          ? "Swap must make a match."
          : "That swap could not be completed.",
      frames: []
    };

  return {
    game: result.game,
    selected: null,
    notice: null,
    ...buildMatchThreeFrames(
      state.game.state.board,
      state.keys,
      state.nextKey,
      result.events
    )
  };
}

export function view(state: MatchThreeAppState) {
  const { board, score, targetScore, movesRemaining, result } =
    state.game.state;
  const summary = `Score ${score} / ${targetScore} · ${movesRemaining} moves left`;
  const message =
    result === "won"
      ? "You reached the target!"
      : result === "lost"
        ? "No moves remain."
        : (state.notice ??
          (state.selected
            ? "Choose a neighboring piece."
            : "Select two adjacent pieces to swap."));
  return {
    width: MATCH_THREE_WIDTH,
    height: MATCH_THREE_HEIGHT,
    cells: describeMatchThreeBoard(board, state.keys, state.selected),
    actions: state.selected
      ? [
          {
            id: "cancel-selection",
            label: "Cancel selection",
            bindings: [
              [{ device: "key", code: "Escape" }],
              [{ device: "pad", button: 1 }]
            ]
          }
        ]
      : [],
    status: `${summary} · ${message}`,
    ...(state.frames.length ? { frames: state.frames } : {})
  };
}
