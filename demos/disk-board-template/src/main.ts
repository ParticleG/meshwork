import type { JsonObject, JsonValue } from "@meshwork/core";

/** Guest inputs of runtime interface 2; every input carries session time `at`. */
export type BoardInput =
  | { type: "press"; id: string; at: number }
  | { type: "release"; id: string; at: number }
  | { type: "cell"; x: number; y: number; at: number }
  | { type: "tick"; at: number }
  | { type: "effect"; id: string; value: JsonValue; at: number }
  | {
      type: "settings";
      at: number;
      changes: Readonly<Record<string, Readonly<Record<string, JsonValue>>>>;
    };

/** The application's own resolved settings, as passed to `initial`. */
export type BoardSettings = Readonly<Record<string, unknown>>;

export type ImageRef =
  | { package: string; path: string }
  | { package: string; setting: string };

export type BoardCell = {
  x: number;
  y: number;
  text?: string;
  color?: string;
  label?: string;
  key?: string;
  fromX?: number;
  fromY?: number;
  image?: ImageRef;
};

export type BoardControl =
  | { device: "key"; code: string }
  | { device: "pad"; button: number };
export type BoardAction = {
  id: string;
  label: string;
  /** Default bindings: each entry is one chord of controls. */
  bindings?: readonly (readonly BoardControl[])[];
};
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
  initial(seed: number, settings: BoardSettings): Game;
  restart(game: Game, seed: number): Game;
  update(game: Game, input: BoardInput): Game;
  view(game: Game, palette: Palette): BoardScene;
};

/**
 * Adds deterministic restart (R) and palette switching (T) to a board game.
 * The guest entry points are plain functions, safe to destructure and export.
 */
export function createBoardApplication<Game extends JsonObject, Palette>(
  board: BoardGame<Game, Palette>
) {
  return {
    initial: (
      seed: number,
      settings: BoardSettings = {}
    ): BoardApplicationState<Game> => ({
      seed,
      theme: "plain",
      game: board.initial(seed, settings)
    }),

    update: (
      state: BoardApplicationState<Game>,
      input: BoardInput
    ): BoardApplicationState<Game> => {
      if (input.type === "press" && input.id === "toggle-theme") {
        const theme = state.theme === "plain" ? "contrast" : "plain";
        return { ...state, theme };
      }
      const game =
        input.type === "press" && input.id === "restart"
          ? board.restart(state.game, state.seed)
          : board.update(state.game, input);
      return game === state.game ? state : { ...state, game };
    },

    view: (state: BoardApplicationState<Game>): BoardScene => {
      const scene = board.view(state.game, board.palettes[state.theme]);
      return {
        ...scene,
        actions: [
          ...scene.actions,
          {
            id: "restart",
            label: "Restart scenario",
            bindings: [
              [{ device: "key", code: "KeyR" }],
              [{ device: "pad", button: 8 }]
            ]
          },
          {
            id: "toggle-theme",
            label:
              state.theme === "plain" ? "High contrast" : "Standard palette",
            bindings: [
              [{ device: "key", code: "KeyT" }],
              [{ device: "pad", button: 3 }]
            ]
          }
        ]
      };
    }
  };
}
