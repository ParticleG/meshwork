import type {
  DeterministicRules,
  GridCell,
  SchedulerState
} from "@meshwork/core";

export type FallingBlocksPiece =
  | "bar"
  | "square"
  | "tee"
  | "skew-left"
  | "skew-right"
  | "hook-left"
  | "hook-right";
export type FallingBlocksRotation = 0 | 1 | 2 | 3;
export type FallingBlocksCell = FallingBlocksPiece | null;
export type FallingBlocksActivePiece = {
  readonly piece: FallingBlocksPiece;
  readonly rotation: FallingBlocksRotation;
  readonly origin: GridCell;
};
export type FallingBlocksBagState = {
  readonly remaining: readonly FallingBlocksPiece[];
  readonly generation: number;
};
export type FallingBlocksState = {
  readonly schemaVersion: 2;
  readonly board: readonly (readonly FallingBlocksCell[])[];
  readonly active: FallingBlocksActivePiece | null;
  readonly bag: FallingBlocksBagState;
  readonly next: readonly FallingBlocksPiece[];
  readonly held: FallingBlocksPiece | null;
  readonly holdUsed: boolean;
  readonly score: number;
  readonly lines: number;
  readonly groundedSinceTick: number | null;
  readonly status: "playing" | "game-over";
};
export type FallingBlocksCommand =
  | {
      readonly schemaVersion: 2;
      readonly kind: "move";
      readonly deltaX: -1 | 1;
    }
  | {
      readonly schemaVersion: 2;
      readonly kind: "rotate";
      readonly direction: "clockwise" | "counterclockwise";
    }
  | {
      readonly schemaVersion: 2;
      readonly kind: "soft-drop" | "hard-drop" | "hold";
    };
export type FallingBlocksEvent =
  | {
      readonly schemaVersion: 2;
      readonly kind: "spawned";
      readonly piece: FallingBlocksPiece;
      readonly rotation: 0;
      readonly origin: GridCell;
    }
  | {
      readonly schemaVersion: 2;
      readonly kind: "moved";
      readonly piece: FallingBlocksPiece;
      readonly from: GridCell;
      readonly to: GridCell;
      readonly cause: "move" | "gravity" | "soft-drop" | "hard-drop";
    }
  | {
      readonly schemaVersion: 2;
      readonly kind: "rotated";
      readonly piece: FallingBlocksPiece;
      readonly fromRotation: FallingBlocksRotation;
      readonly toRotation: FallingBlocksRotation;
      readonly fromOrigin: GridCell;
      readonly toOrigin: GridCell;
    }
  | {
      readonly schemaVersion: 2;
      readonly kind: "locked";
      readonly piece: FallingBlocksPiece;
      readonly cells: readonly GridCell[];
    }
  | {
      readonly schemaVersion: 2;
      readonly kind: "rows-cleared";
      readonly rows: readonly number[];
    }
  | {
      readonly schemaVersion: 2;
      readonly kind: "scored";
      readonly delta: number;
      readonly total: number;
    }
  | {
      readonly schemaVersion: 2;
      readonly kind: "game-over";
      readonly score: number;
      readonly lines: number;
    }
  | {
      readonly schemaVersion: 2;
      readonly kind: "held";
      readonly piece: FallingBlocksPiece;
      readonly previous: FallingBlocksPiece | null;
    };
export type FallingBlocksSchedulerPayload =
  | {
      readonly schemaVersion: 1;
      readonly kind: "gravity";
    }
  | {
      readonly schemaVersion: 1;
      readonly kind: "lock";
    };
export type FallingBlocksSchedulerState =
  SchedulerState<FallingBlocksSchedulerPayload>;
export type FallingBlocksRules = DeterministicRules<
  FallingBlocksState,
  FallingBlocksCommand,
  FallingBlocksEvent,
  FallingBlocksSchedulerPayload
>;
export type FallingBlocksApproval = {
  readonly implementationId: "meshwork.rules.falling-blocks.v2";
  readonly implementationDigest: string;
  readonly schemas: {
    readonly command: "schema:meshwork.rules.falling-blocks.command:v2";
    readonly state: "schema:meshwork.rules.falling-blocks.state:v2";
    readonly event: "schema:meshwork.rules.falling-blocks.event:v2";
    readonly schedulerPayload: "schema:meshwork.rules.falling-blocks.scheduler-payload:v1";
  };
  readonly metadata: {
    readonly digestProcess: "meshwork-static-source-closure-sha256:v1";
    readonly closureVersion: 1;
    readonly closureFiles: readonly string[];
  };
};
