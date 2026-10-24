import type {
  DeterministicRules,
  JsonObject,
  SchedulerState
} from "@meshwork/core";

type JsonRecord<T extends JsonObject> = T;

export const CAPSULE_VIRUS_COLORS = ["red", "yellow", "blue"] as const;
export type CapsuleVirusColor = (typeof CAPSULE_VIRUS_COLORS)[number];
export type CapsuleVirusOrientation = 0 | 1 | 2 | 3;
export type CapsuleVirusSlot = "a" | "b";
export type CapsuleVirusStatus = "playing" | "won" | "lost";
export type CapsuleVirusPair = readonly [CapsuleVirusColor, CapsuleVirusColor];

export type CapsuleVirusCoordinate = JsonRecord<{
  readonly x: number;
  readonly y: number;
}>;
export type CapsuleVirusInitialVirus = JsonRecord<{
  readonly id: string;
  readonly color: CapsuleVirusColor;
  readonly x: number;
  readonly y: number;
}>;
export type CapsuleVirusSettledCell = JsonRecord<{
  readonly id: string;
  readonly kind: "virus" | "capsule";
  readonly color: CapsuleVirusColor;
  readonly partnerId: string | null;
}>;
export type CapsuleVirusCell = CapsuleVirusSettledCell | null;
export type CapsuleVirusBoard = readonly (readonly CapsuleVirusCell[])[];

export type CapsuleVirusActiveCapsule = JsonRecord<{
  readonly capsuleIndex: number;
  readonly orientation: CapsuleVirusOrientation;
  readonly origin: CapsuleVirusCoordinate;
  readonly colors: CapsuleVirusPair;
}>;
export type CapsuleVirusActiveCell = JsonRecord<{
  readonly id: string;
  readonly slot: CapsuleVirusSlot;
  readonly color: CapsuleVirusColor;
  readonly x: number;
  readonly y: number;
}>;
export type CapsuleVirusCellSnapshot = JsonRecord<{
  readonly id: string;
  readonly kind: "virus" | "capsule";
  readonly color: CapsuleVirusColor;
  readonly partnerId: string | null;
  readonly x: number;
  readonly y: number;
}>;
export type CapsuleVirusBagState = JsonRecord<{
  readonly generation: number;
  readonly remaining: readonly CapsuleVirusPair[];
}>;
export type CapsuleVirusConfig = JsonRecord<{
  readonly schemaVersion: 1;
  readonly initialViruses: readonly CapsuleVirusInitialVirus[];
}>;
export type CapsuleVirusState = JsonRecord<{
  readonly schemaVersion: 1;
  readonly board: CapsuleVirusBoard;
  readonly active: CapsuleVirusActiveCapsule | null;
  readonly bag: CapsuleVirusBagState;
  readonly nextCapsuleIndex: number;
  readonly virusCount: number;
  readonly groundedSinceTick: number | null;
  readonly status: CapsuleVirusStatus;
}>;

export type CapsuleVirusMoveCommand = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "move";
  readonly deltaX: -1 | 1;
}>;
export type CapsuleVirusRotateCommand = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "rotate";
  readonly direction: "clockwise" | "counterclockwise";
}>;
export type CapsuleVirusSoftDropCommand = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "soft-drop";
}>;
export type CapsuleVirusHardDropCommand = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "hard-drop";
}>;
export type CapsuleVirusCommand =
  | CapsuleVirusMoveCommand
  | CapsuleVirusRotateCommand
  | CapsuleVirusSoftDropCommand
  | CapsuleVirusHardDropCommand;

interface CapsuleVirusEventBase extends JsonObject {
  readonly schemaVersion: 1;
}
export type CapsuleVirusSpawnedEvent = JsonRecord<
  CapsuleVirusEventBase & {
    readonly kind: "capsule-spawned";
    readonly capsuleIndex: number;
    readonly orientation: 0;
    readonly origin: CapsuleVirusCoordinate;
    readonly colors: CapsuleVirusPair;
    readonly cells: readonly [CapsuleVirusActiveCell, CapsuleVirusActiveCell];
  }
>;
export type CapsuleVirusMovedEvent = JsonRecord<
  CapsuleVirusEventBase & {
    readonly kind: "capsule-moved";
    readonly capsuleIndex: number;
    readonly cause: "move" | "gravity" | "soft-drop" | "hard-drop";
    readonly fromOrigin: CapsuleVirusCoordinate;
    readonly toOrigin: CapsuleVirusCoordinate;
    readonly fromCells: readonly [
      CapsuleVirusActiveCell,
      CapsuleVirusActiveCell
    ];
    readonly toCells: readonly [CapsuleVirusActiveCell, CapsuleVirusActiveCell];
  }
>;
export type CapsuleVirusRotatedEvent = JsonRecord<
  CapsuleVirusEventBase & {
    readonly kind: "capsule-rotated";
    readonly capsuleIndex: number;
    readonly direction: "clockwise" | "counterclockwise";
    readonly fromOrientation: CapsuleVirusOrientation;
    readonly toOrientation: CapsuleVirusOrientation;
    readonly fromOrigin: CapsuleVirusCoordinate;
    readonly toOrigin: CapsuleVirusCoordinate;
    readonly kick: CapsuleVirusCoordinate;
    readonly fromCells: readonly [
      CapsuleVirusActiveCell,
      CapsuleVirusActiveCell
    ];
    readonly toCells: readonly [CapsuleVirusActiveCell, CapsuleVirusActiveCell];
  }
>;
export type CapsuleVirusGroundedEvent = JsonRecord<
  CapsuleVirusEventBase & {
    readonly kind: "capsule-grounded";
    readonly capsuleIndex: number;
    readonly tick: number;
    readonly cells: readonly [CapsuleVirusActiveCell, CapsuleVirusActiveCell];
  }
>;
export type CapsuleVirusLockedEvent = JsonRecord<
  CapsuleVirusEventBase & {
    readonly kind: "capsule-locked";
    readonly capsuleIndex: number;
    readonly cells: readonly [
      CapsuleVirusCellSnapshot,
      CapsuleVirusCellSnapshot
    ];
  }
>;
export type CapsuleVirusResolutionStartedEvent = JsonRecord<
  CapsuleVirusEventBase & {
    readonly kind: "resolution-started";
    readonly depth: number;
  }
>;
export type CapsuleVirusSeveredLink = JsonRecord<{
  readonly survivor: CapsuleVirusCellSnapshot;
  readonly clearedId: string;
}>;
export type CapsuleVirusLinksSeveredEvent = JsonRecord<
  CapsuleVirusEventBase & {
    readonly kind: "links-severed";
    readonly depth: number;
    readonly links: readonly CapsuleVirusSeveredLink[];
  }
>;
export type CapsuleVirusCellsClearedEvent = JsonRecord<
  CapsuleVirusEventBase & {
    readonly kind: "cells-cleared";
    readonly depth: number;
    readonly cells: readonly CapsuleVirusCellSnapshot[];
    readonly virusesCleared: number;
    readonly virusesRemaining: number;
  }
>;
export type CapsuleVirusMovement = JsonRecord<{
  readonly id: string;
  readonly color: CapsuleVirusColor;
  readonly partnerId: string | null;
  readonly from: CapsuleVirusCoordinate;
  readonly to: CapsuleVirusCoordinate;
}>;
export type CapsuleVirusGravityAppliedEvent = JsonRecord<
  CapsuleVirusEventBase & {
    readonly kind: "gravity-applied";
    readonly depth: number;
    readonly wave: number;
    readonly movements: readonly CapsuleVirusMovement[];
  }
>;
export type CapsuleVirusChainCompletedEvent = JsonRecord<
  CapsuleVirusEventBase & {
    readonly kind: "chain-completed";
    readonly depth: number;
    readonly virusCount: number;
  }
>;
export type CapsuleVirusBoardStabilizedEvent = JsonRecord<
  CapsuleVirusEventBase & {
    readonly kind: "board-stabilized";
    readonly virusCount: number;
  }
>;
export type CapsuleVirusGameWonEvent = JsonRecord<
  CapsuleVirusEventBase & {
    readonly kind: "game-won";
    readonly virusCount: 0;
  }
>;
export type CapsuleVirusGameLostEvent = JsonRecord<
  CapsuleVirusEventBase & {
    readonly kind: "game-lost";
    readonly reason: "blocked-spawn";
    readonly virusCount: number;
  }
>;
export type CapsuleVirusEvent =
  | CapsuleVirusSpawnedEvent
  | CapsuleVirusMovedEvent
  | CapsuleVirusRotatedEvent
  | CapsuleVirusGroundedEvent
  | CapsuleVirusLockedEvent
  | CapsuleVirusResolutionStartedEvent
  | CapsuleVirusLinksSeveredEvent
  | CapsuleVirusCellsClearedEvent
  | CapsuleVirusGravityAppliedEvent
  | CapsuleVirusChainCompletedEvent
  | CapsuleVirusBoardStabilizedEvent
  | CapsuleVirusGameWonEvent
  | CapsuleVirusGameLostEvent;

export type CapsuleVirusGravityPayload = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "gravity";
}>;
export type CapsuleVirusLockPayload = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "lock";
}>;
export type CapsuleVirusSchedulerPayload =
  | CapsuleVirusGravityPayload
  | CapsuleVirusLockPayload;
export type CapsuleVirusSchedulerState =
  SchedulerState<CapsuleVirusSchedulerPayload>;
export type CapsuleVirusRules = DeterministicRules<
  CapsuleVirusState,
  CapsuleVirusCommand,
  CapsuleVirusEvent,
  CapsuleVirusSchedulerPayload
>;

export type CapsuleVirusSchemaIds = JsonRecord<{
  readonly command: "schema:meshwork.rules.capsule-virus.command:v1";
  readonly state: "schema:meshwork.rules.capsule-virus.state:v1";
  readonly event: "schema:meshwork.rules.capsule-virus.event:v1";
  readonly schedulerPayload: "schema:meshwork.rules.capsule-virus.scheduler-payload:v1";
}>;
export type CapsuleVirusApprovalMetadata = JsonRecord<{
  readonly digestProcess: "meshwork-static-source-closure-sha256:v1";
  readonly closureVersion: 1;
  readonly closureFiles: readonly string[];
}>;
export type CapsuleVirusApproval = JsonRecord<{
  readonly implementationId: "meshwork.rules.capsule-virus.g6";
  readonly implementationDigest: string;
  readonly schemas: CapsuleVirusSchemaIds;
  readonly metadata: CapsuleVirusApprovalMetadata;
}>;

export type CapsuleVirusGravityWave = JsonRecord<{
  readonly board: CapsuleVirusBoard;
  readonly movements: readonly CapsuleVirusMovement[];
}>;
export type CapsuleVirusSeverResult = JsonRecord<{
  readonly board: CapsuleVirusBoard;
  readonly links: readonly CapsuleVirusSeveredLink[];
}>;
