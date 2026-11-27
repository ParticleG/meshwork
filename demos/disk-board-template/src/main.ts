import type { JsonObject, JsonValue } from "@meshwork/core";

export type BoardInput =
  | { type: "action"; id: string }
  | { type: "cell"; x: number; y: number }
  | { type: "tick" }
  | { type: "effect"; id: string; value: JsonValue };

export type BoardCell = {
  x: number;
  y: number;
  text?: string;
  color?: string;
  label?: string;
  key?: string;
  fromX?: number;
  fromY?: number;
};

export type BoardAction = { id: string; label: string; key?: string };
export type BoardScene = {
  width: number;
  height: number;
  cells: BoardCell[];
  actions: BoardAction[];
  status: string;
  frames?: { duration: number; cells: BoardCell[] }[];
};

export type BoardTheme = "plain" | "contrast";

export type BoardApplicationState<Game extends JsonObject> = {
  readonly seed: number;
  readonly theme: BoardTheme;
  readonly game: Game;
};

type BoardGame<Game extends JsonObject, Palette> = {
  palettes: Readonly<Record<BoardTheme, Palette>>;
  initial(seed: number): Game;
  restart(game: Game, seed: number): Game;
  update(game: Game, input: BoardInput): Game;
  view(game: Game, palette: Palette): BoardScene;
};

/** Adds deterministic restart (R) and palette switching (T) to a board game. */
export function createBoardApplication<Game extends JsonObject, Palette>(
  board: BoardGame<Game, Palette>
) {
  return {
    initial(seed: number): BoardApplicationState<Game> {
      return { seed, theme: "plain", game: board.initial(seed) };
    },

    update(
      state: BoardApplicationState<Game>,
      input: BoardInput
    ): BoardApplicationState<Game> {
      if (input.type === "action" && input.id === "toggle-theme") {
        const theme = state.theme === "plain" ? "contrast" : "plain";
        return { ...state, theme };
      }
      const game =
        input.type === "action" && input.id === "restart"
          ? board.restart(state.game, state.seed)
          : board.update(state.game, input);
      return game === state.game ? state : { ...state, game };
    },

    view(state: BoardApplicationState<Game>): BoardScene {
      const scene = board.view(state.game, board.palettes[state.theme]);
      return {
        ...scene,
        actions: [
          ...scene.actions,
          { id: "restart", label: "Restart scenario", key: "r" },
          {
            id: "toggle-theme",
            label:
              state.theme === "plain" ? "High contrast" : "Standard palette",
            key: "t"
          }
        ]
      };
    }
  };
}
