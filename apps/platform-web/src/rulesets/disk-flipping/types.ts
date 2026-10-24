import type { DeterministicRules } from "@meshwork/core";

export type DiskFlippingPlayer = "dark" | "light";
export type DiskFlippingCell = DiskFlippingPlayer | null;
export type DiskFlippingDirection =
  | "N"
  | "E"
  | "S"
  | "W"
  | "NE"
  | "SE"
  | "SW"
  | "NW";

export type DiskFlippingCoordinate = {
  readonly x: number;
  readonly y: number;
};

export type DiskFlippingResult = {
  readonly dark: number;
  readonly light: number;
  readonly winner: DiskFlippingPlayer | "draw";
};

export type DiskFlippingState = {
  readonly schemaVersion: 1;
  readonly board: readonly (readonly DiskFlippingCell[])[];
  readonly activePlayer: DiskFlippingPlayer | null;
  readonly status: "playing" | "finished";
  readonly result: DiskFlippingResult | null;
};

export type DiskFlippingPlacementCommand = {
  readonly schemaVersion: 1;
  readonly kind: "place";
  readonly player: DiskFlippingPlayer;
  readonly x: number;
  readonly y: number;
};

export type DiskFlippingCommand = DiskFlippingPlacementCommand;

export type DiskFlippingPlacedEvent = {
  readonly schemaVersion: 1;
  readonly kind: "placed";
  readonly player: DiskFlippingPlayer;
  readonly x: number;
  readonly y: number;
};

export type DiskFlippingFlippedEvent = {
  readonly schemaVersion: 1;
  readonly kind: "flipped";
  readonly player: DiskFlippingPlayer;
  readonly direction: DiskFlippingDirection;
  readonly cells: readonly DiskFlippingCoordinate[];
};

export type DiskFlippingPassedEvent = {
  readonly schemaVersion: 1;
  readonly kind: "passed";
  readonly player: DiskFlippingPlayer;
};

export type DiskFlippingFinishedEvent = {
  readonly schemaVersion: 1;
  readonly kind: "finished";
  readonly result: DiskFlippingResult;
};

export type DiskFlippingEvent =
  | DiskFlippingPlacedEvent
  | DiskFlippingFlippedEvent
  | DiskFlippingPassedEvent
  | DiskFlippingFinishedEvent;

export type DiskFlippingRules = DeterministicRules<
  DiskFlippingState,
  DiskFlippingCommand,
  DiskFlippingEvent
>;

export interface DiskFlippingSchemaIds {
  readonly command: "schema:meshwork.rules.disk-flipping.command:v1";
  readonly state: "schema:meshwork.rules.disk-flipping.state:v1";
  readonly event: "schema:meshwork.rules.disk-flipping.event:v1";
}

export interface DiskFlippingApprovalMetadata {
  readonly digestProcess: "meshwork-static-source-closure-sha256:v1";
  readonly closureVersion: 1;
  readonly closureFiles: readonly string[];
}

export interface DiskFlippingApproval {
  readonly implementationId: "meshwork.rules.disk-flipping.g1";
  readonly implementationDigest: string;
  readonly schemas: DiskFlippingSchemaIds;
  readonly metadata: DiskFlippingApprovalMetadata;
}
