import type { Repeats } from "@meshwork/autorepeat";
import type { JsonValue } from "@meshwork/core/json";
import type { RngState } from "@meshwork/core/rng";
import type {
  Piece,
  Point,
  Rotation
} from "@meshwork/falling-rotation-centers";
import type { Bag } from "@meshwork/falling-preview";

export type Cell = Piece | null;
export type Board = readonly (readonly Cell[])[];
export type Active = Readonly<{
  piece: Piece;
  rotation: Rotation;
  origin: Point;
}>;

/** This application's own settings (see nmesh.json). */
export type Settings = Readonly<{
  repeatDelay: number;
  repeatInterval: number;
  softDropInterval: number;
  ghost: boolean;
}>;

export type State = Readonly<{
  schemaVersion: 3;
  board: Board;
  active: Active | null;
  bag: Bag<Piece>;
  next: readonly Piece[];
  held: Piece | null;
  holdUsed: boolean;
  score: number;
  lines: number;
  status: "playing" | "game-over";
  rng: RngState;
  spawnCount: number;
  lastLock: Readonly<{ landed: Active; rows: readonly number[] }> | null;
  /** Session time (`at`) of the latest input. */
  now: number;
  /** Session time of the next gravity step. */
  gravityAt: number;
  /** Session time at which a grounded piece locks; null while it can fall. */
  lockAt: number | null;
  /** Next repeat of each held movement action. */
  repeats: Repeats;
  settings: Settings;
}>;

export type Input =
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

export type SceneCell = {
  x: number;
  y: number;
  text?: string;
  color?: string;
  label?: string;
  key: string;
};

export type Control =
  | { device: "key"; code: string }
  | { device: "pad"; button: number }
  | { device: "axis"; axis: number; direction: -1 | 1 }
  | {
      device: "gesture";
      gesture:
        | "tap"
        | "two-finger-tap"
        | "swipe-up"
        | "swipe-down"
        | "swipe-left"
        | "swipe-right"
        | "long-press";
    };

export type SceneAction = {
  id: string;
  label: string;
  /** Default bindings: each entry is one chord of controls. */
  bindings: readonly (readonly Control[])[];
};

export type Scene = {
  width: number;
  height: number;
  cells: SceneCell[];
  actions: readonly SceneAction[];
  status: string;
  wakeMs?: number;
  frames?: { duration: number; cells: SceneCell[] }[];
};
