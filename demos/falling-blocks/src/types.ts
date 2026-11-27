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

export type State = Readonly<{
  schemaVersion: 2;
  board: Board;
  active: Active | null;
  bag: Bag<Piece>;
  next: readonly Piece[];
  held: Piece | null;
  holdUsed: boolean;
  score: number;
  lines: number;
  tick: number;
  groundedSinceTick: number | null;
  status: "playing" | "game-over";
  rng: RngState;
  spawnCount: number;
  lastLock: Readonly<{ landed: Active; rows: readonly number[] }> | null;
}>;

export type Input =
  | { type: "action"; id: string }
  | { type: "cell"; x: number; y: number }
  | { type: "tick" }
  | { type: "effect"; id: string; value: JsonValue };

export type SceneCell = {
  x: number;
  y: number;
  text?: string;
  color?: string;
  label?: string;
  key: string;
};

export type SceneAction = {
  id: string;
  label: string;
  key: string;
  keys?: string[];
  buttons?: number[];
};

export type Scene = {
  width: number;
  height: number;
  cells: SceneCell[];
  actions: readonly SceneAction[];
  status: string;
  tickMs?: number;
  frames?: { duration: number; cells: SceneCell[] }[];
};
