import type {
  DeterministicRules,
  GridCell,
  JsonObject,
  SchedulerState
} from "@meshwork/core";

type JsonRecord<T extends JsonObject> = T;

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

export type FallingBlocksActivePiece = JsonRecord<{
  readonly piece: FallingBlocksPiece;
  readonly rotation: FallingBlocksRotation;
  readonly origin: GridCell;
}>;

export type FallingBlocksBagState = JsonRecord<{
  readonly remaining: readonly FallingBlocksPiece[];
  readonly generation: number;
}>;

export type FallingBlocksState = JsonRecord<{
  readonly schemaVersion: 1;
  readonly board: readonly (readonly FallingBlocksCell[])[];
  readonly active: FallingBlocksActivePiece | null;
  readonly bag: FallingBlocksBagState;
  readonly score: number;
  readonly lines: number;
  readonly groundedSinceTick: number | null;
  readonly status: "playing" | "game-over";
}>;

export type FallingBlocksMoveCommand = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "move";
  readonly deltaX: -1 | 1;
}>;
export type FallingBlocksRotateCommand = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "rotate";
  readonly direction: "clockwise" | "counterclockwise";
}>;
export type FallingBlocksSoftDropCommand = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "soft-drop";
}>;
export type FallingBlocksHardDropCommand = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "hard-drop";
}>;
export type FallingBlocksCommand =
  | FallingBlocksMoveCommand
  | FallingBlocksRotateCommand
  | FallingBlocksSoftDropCommand
  | FallingBlocksHardDropCommand;

export type FallingBlocksSpawnedEvent = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "spawned";
  readonly piece: FallingBlocksPiece;
  readonly rotation: 0;
  readonly origin: GridCell;
}>;
export type FallingBlocksMovedEvent = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "moved";
  readonly piece: FallingBlocksPiece;
  readonly from: GridCell;
  readonly to: GridCell;
  readonly cause: "move" | "gravity" | "soft-drop" | "hard-drop";
}>;
export type FallingBlocksRotatedEvent = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "rotated";
  readonly piece: FallingBlocksPiece;
  readonly fromRotation: FallingBlocksRotation;
  readonly toRotation: FallingBlocksRotation;
  readonly fromOrigin: GridCell;
  readonly toOrigin: GridCell;
}>;
export type FallingBlocksLockedEvent = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "locked";
  readonly piece: FallingBlocksPiece;
  readonly cells: readonly GridCell[];
}>;
export type FallingBlocksRowsClearedEvent = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "rows-cleared";
  readonly rows: readonly number[];
}>;
export type FallingBlocksScoredEvent = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "scored";
  readonly delta: number;
  readonly total: number;
}>;
export type FallingBlocksGameOverEvent = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "game-over";
  readonly score: number;
  readonly lines: number;
}>;
export type FallingBlocksEvent =
  | FallingBlocksSpawnedEvent
  | FallingBlocksMovedEvent
  | FallingBlocksRotatedEvent
  | FallingBlocksLockedEvent
  | FallingBlocksRowsClearedEvent
  | FallingBlocksScoredEvent
  | FallingBlocksGameOverEvent;

export type FallingBlocksGravityPayload = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "gravity";
}>;
export type FallingBlocksLockPayload = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "lock";
}>;
export type FallingBlocksSchedulerPayload =
  | FallingBlocksGravityPayload
  | FallingBlocksLockPayload;
export type FallingBlocksSchedulerState =
  SchedulerState<FallingBlocksSchedulerPayload>;
export type FallingBlocksRules = DeterministicRules<
  FallingBlocksState,
  FallingBlocksCommand,
  FallingBlocksEvent,
  FallingBlocksSchedulerPayload
>;

export type FallingBlocksSchemaIds = JsonRecord<{
  readonly command: "schema:meshwork.rules.falling-blocks.command:v1";
  readonly state: "schema:meshwork.rules.falling-blocks.state:v1";
  readonly event: "schema:meshwork.rules.falling-blocks.event:v1";
  readonly schedulerPayload: "schema:meshwork.rules.falling-blocks.scheduler-payload:v1";
}>;
export type FallingBlocksApprovalMetadata = JsonRecord<{
  readonly digestProcess: "meshwork-static-source-closure-sha256:v1";
  readonly closureVersion: 1;
  readonly closureFiles: readonly string[];
}>;
export type FallingBlocksApproval = JsonRecord<{
  readonly implementationId: "meshwork.rules.falling-blocks.g2";
  readonly implementationDigest: string;
  readonly schemas: FallingBlocksSchemaIds;
  readonly metadata: FallingBlocksApprovalMetadata;
}>;
