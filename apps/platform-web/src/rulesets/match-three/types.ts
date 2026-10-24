import type { DeterministicRules, JsonObject } from "@meshwork/core";

type JsonRecord<T extends JsonObject> = T;

export const MATCH_THREE_COLORS = [
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple"
] as const;

export type MatchThreeColor = (typeof MATCH_THREE_COLORS)[number];
export type MatchThreeCell = MatchThreeColor;
export type MatchThreeBoard = readonly (readonly MatchThreeCell[])[];
export type MatchThreeNullableBoard =
  readonly (readonly (MatchThreeCell | null)[])[];
export type MatchThreeCoordinate = JsonRecord<{
  readonly x: number;
  readonly y: number;
}>;
export type MatchThreeColoredCell = JsonRecord<
  MatchThreeCoordinate & { readonly color: MatchThreeColor }
>;
export type MatchThreeMovement = JsonRecord<{
  readonly color: MatchThreeColor;
  readonly from: MatchThreeCoordinate;
  readonly to: MatchThreeCoordinate;
}>;
export type MatchThreeSwap = JsonRecord<{
  readonly from: MatchThreeCoordinate;
  readonly to: MatchThreeCoordinate;
}>;

export type MatchThreeConfig = JsonRecord<{
  readonly schemaVersion: 1;
  readonly initialBoard: MatchThreeBoard;
  readonly moveLimit: number;
  readonly targetScore: number;
}>;
export type MatchThreeResult = "won" | "lost";
export type MatchThreeState = JsonRecord<{
  readonly schemaVersion: 1;
  readonly board: MatchThreeBoard;
  readonly score: number;
  readonly movesRemaining: number;
  readonly targetScore: number;
  readonly status: "playing" | "finished";
  readonly result: MatchThreeResult | null;
}>;
export type MatchThreeSwapCommand = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "swap";
  readonly from: MatchThreeCoordinate;
  readonly to: MatchThreeCoordinate;
}>;
export type MatchThreeCommand = MatchThreeSwapCommand;

type EventBase = { readonly schemaVersion: 1 };
export type MatchThreeSwapCommittedEvent = JsonRecord<
  EventBase & {
    readonly kind: "swap-committed";
    readonly from: MatchThreeColoredCell;
    readonly to: MatchThreeColoredCell;
  }
>;
export type MatchThreeCascadeStartedEvent = JsonRecord<
  EventBase & {
    readonly kind: "cascade-started";
    readonly depth: number;
  }
>;
export type MatchThreeCellsClearedEvent = JsonRecord<
  EventBase & {
    readonly kind: "cells-cleared";
    readonly depth: number;
    readonly cells: readonly MatchThreeColoredCell[];
  }
>;
export type MatchThreePiecesFallenEvent = JsonRecord<
  EventBase & {
    readonly kind: "pieces-fallen";
    readonly depth: number;
    readonly movements: readonly MatchThreeMovement[];
  }
>;
export type MatchThreePiecesRefilledEvent = JsonRecord<
  EventBase & {
    readonly kind: "pieces-refilled";
    readonly depth: number;
    readonly cells: readonly MatchThreeColoredCell[];
  }
>;
export type MatchThreeScoreChangedEvent = JsonRecord<
  EventBase & {
    readonly kind: "score-changed";
    readonly depth: number;
    readonly delta: number;
    readonly total: number;
  }
>;
export type MatchThreeCascadeCompletedEvent = JsonRecord<
  EventBase & {
    readonly kind: "cascade-completed";
    readonly depth: number;
    readonly board: MatchThreeBoard;
  }
>;
export type MatchThreeBoardShuffledEvent = JsonRecord<
  EventBase & {
    readonly kind: "board-shuffled";
    readonly attempts: number;
    readonly cells: readonly MatchThreeColoredCell[];
  }
>;
export type MatchThreeBoardStabilizedEvent = JsonRecord<
  EventBase & {
    readonly kind: "board-stabilized";
    readonly board: MatchThreeBoard;
    readonly score: number;
    readonly movesRemaining: number;
  }
>;
export type MatchThreeGameFinishedEvent = JsonRecord<
  EventBase & {
    readonly kind: "game-finished";
    readonly result: MatchThreeResult;
    readonly score: number;
  }
>;
export type MatchThreeEvent =
  | MatchThreeSwapCommittedEvent
  | MatchThreeCascadeStartedEvent
  | MatchThreeCellsClearedEvent
  | MatchThreePiecesFallenEvent
  | MatchThreePiecesRefilledEvent
  | MatchThreeScoreChangedEvent
  | MatchThreeCascadeCompletedEvent
  | MatchThreeBoardShuffledEvent
  | MatchThreeBoardStabilizedEvent
  | MatchThreeGameFinishedEvent;

export type MatchThreeGravityResult = JsonRecord<{
  readonly board: MatchThreeNullableBoard;
  readonly movements: readonly MatchThreeMovement[];
}>;
export type MatchThreeShuffleResult = JsonRecord<{
  readonly board: MatchThreeBoard;
  readonly attempts: number;
}>;
export type MatchThreeRules = DeterministicRules<
  MatchThreeState,
  MatchThreeCommand,
  MatchThreeEvent
>;
export type MatchThreeSchemaIds = JsonRecord<{
  readonly command: "schema:meshwork.rules.match-three.command:v1";
  readonly state: "schema:meshwork.rules.match-three.state:v1";
  readonly event: "schema:meshwork.rules.match-three.event:v1";
}>;
export type MatchThreeApprovalMetadata = JsonRecord<{
  readonly digestProcess: "meshwork-static-source-closure-sha256:v1";
  readonly closureVersion: 1;
  readonly closureFiles: readonly string[];
}>;
export type MatchThreeApproval = JsonRecord<{
  readonly implementationId: "meshwork.rules.match-three.g5";
  readonly implementationDigest: string;
  readonly schemas: MatchThreeSchemaIds;
  readonly metadata: MatchThreeApprovalMetadata;
}>;
