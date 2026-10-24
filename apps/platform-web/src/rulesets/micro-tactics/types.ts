import type { DeterministicRules, JsonObject, Topology } from "@meshwork/core";

type JsonRecord<T extends JsonObject> = T;

export type MicroTacticsTerrainKind = "plain" | "rough" | "wall";
export type MicroTacticsUnitStatus = "living" | "defeated";
export type MicroTacticsPhase = "select" | "move" | "act" | "end-turn";
export type MicroTacticsStatus = "playing" | "finished";

export type MicroTacticsTerrain = JsonRecord<{
  readonly locationId: string;
  readonly kind: MicroTacticsTerrainKind;
  readonly moveCost: number;
  readonly blocked: boolean;
}>;

export type MicroTacticsUnitConfig = JsonRecord<{
  readonly id: string;
  readonly playerId: string;
  readonly locationId: string;
  readonly maxHp: number;
  readonly movement: number;
  readonly effectIds: readonly string[];
}>;

export type MicroTacticsDamageStep = JsonRecord<{
  readonly kind: "damage";
  readonly amount: number;
}>;

export type MicroTacticsEffect = JsonRecord<{
  readonly id: string;
  readonly range: number;
  readonly area: number;
  readonly targetRelation: "enemy";
  readonly steps: readonly MicroTacticsDamageStep[];
}>;

export type MicroTacticsConfig = JsonRecord<{
  readonly schemaVersion: 1;
  readonly topology: Topology;
  readonly terrain: readonly MicroTacticsTerrain[];
  readonly units: readonly MicroTacticsUnitConfig[];
  readonly effects: readonly MicroTacticsEffect[];
  readonly turnOrder: readonly string[];
}>;

export type MicroTacticsOccupancy = JsonRecord<{
  readonly locationId: string;
  readonly unitId: string;
}>;

export type MicroTacticsUnit = JsonRecord<{
  readonly id: string;
  readonly playerId: string;
  readonly hp: number;
  readonly maxHp: number;
  readonly movement: number;
  readonly effectIds: readonly string[];
  readonly status: MicroTacticsUnitStatus;
}>;

export type MicroTacticsVictoryResult = JsonRecord<{
  readonly kind: "victory";
  readonly winnerPlayerId: string;
}>;
export type MicroTacticsDrawResult = JsonRecord<{
  readonly kind: "draw";
}>;
export type MicroTacticsResult =
  | MicroTacticsVictoryResult
  | MicroTacticsDrawResult;

export type MicroTacticsState = JsonRecord<{
  readonly schemaVersion: 1;
  readonly topology: Topology;
  readonly terrain: readonly MicroTacticsTerrain[];
  readonly occupancy: readonly MicroTacticsOccupancy[];
  readonly units: readonly MicroTacticsUnit[];
  readonly effects: readonly MicroTacticsEffect[];
  readonly turnOrder: readonly string[];
  readonly turnNumber: number;
  readonly activePlayerId: string | null;
  readonly phase: MicroTacticsPhase;
  readonly activeUnitId: string | null;
  readonly status: MicroTacticsStatus;
  readonly result: MicroTacticsResult | null;
}>;

type CommandBase = {
  readonly schemaVersion: 1;
  readonly turnNumber: number;
  readonly playerId: string;
};
type UnitCommandBase = CommandBase & { readonly unitId: string };

export type MicroTacticsActivateUnitCommand = JsonRecord<
  UnitCommandBase & { readonly kind: "activate-unit" }
>;
export type MicroTacticsMoveUnitCommand = JsonRecord<
  UnitCommandBase & {
    readonly kind: "move-unit";
    readonly destinationId: string;
  }
>;
export type MicroTacticsSkipMoveCommand = JsonRecord<
  UnitCommandBase & { readonly kind: "skip-move" }
>;
export type MicroTacticsUseEffectCommand = JsonRecord<
  UnitCommandBase & {
    readonly kind: "use-effect";
    readonly effectId: string;
    readonly targetLocationId: string;
  }
>;
export type MicroTacticsSkipActCommand = JsonRecord<
  UnitCommandBase & { readonly kind: "skip-act" }
>;
export type MicroTacticsEndTurnCommand = JsonRecord<
  CommandBase & { readonly kind: "end-turn" }
>;
export type MicroTacticsCommand =
  | MicroTacticsActivateUnitCommand
  | MicroTacticsMoveUnitCommand
  | MicroTacticsSkipMoveCommand
  | MicroTacticsUseEffectCommand
  | MicroTacticsSkipActCommand
  | MicroTacticsEndTurnCommand;

export type MicroTacticsUnitActivatedEvent = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "unit-activated";
  readonly turnNumber: number;
  readonly playerId: string;
  readonly unitId: string;
}>;
export type MicroTacticsUnitMovedEvent = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "unit-moved";
  readonly turnNumber: number;
  readonly playerId: string;
  readonly unitId: string;
  readonly fromLocationId: string;
  readonly toLocationId: string;
  readonly path: readonly string[];
  readonly cost: number;
}>;
export type MicroTacticsPhaseSkippedEvent = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "phase-skipped";
  readonly turnNumber: number;
  readonly playerId: string;
  readonly unitId: string;
  readonly phase: "move" | "act";
}>;
export type MicroTacticsPhaseChangedEvent = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "phase-changed";
  readonly turnNumber: number;
  readonly playerId: string;
  readonly unitId: string;
  readonly from: "select" | "move" | "act";
  readonly to: "move" | "act" | "end-turn";
}>;
export type MicroTacticsEffectAppliedEvent = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "effect-applied";
  readonly turnNumber: number;
  readonly playerId: string;
  readonly unitId: string;
  readonly effectId: string;
  readonly targetLocationId: string;
  readonly affectedLocationId: string;
  readonly stepIndex: number;
  readonly targetUnitId: string;
  readonly amount: number;
  readonly hpBefore: number;
  readonly hpAfter: number;
}>;
export type MicroTacticsUnitDefeatedEvent = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "unit-defeated";
  readonly turnNumber: number;
  readonly playerId: string;
  readonly unitId: string;
  readonly locationId: string;
}>;
export type MicroTacticsTurnEndedEvent = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "turn-ended";
  readonly turnNumber: number;
  readonly playerId: string;
}>;
export type MicroTacticsTurnStartedEvent = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "turn-started";
  readonly turnNumber: number;
  readonly playerId: string;
}>;
export type MicroTacticsGameFinishedEvent = JsonRecord<{
  readonly schemaVersion: 1;
  readonly kind: "game-finished";
  readonly turnNumber: number;
  readonly result: MicroTacticsResult;
}>;
export type MicroTacticsEvent =
  | MicroTacticsUnitActivatedEvent
  | MicroTacticsUnitMovedEvent
  | MicroTacticsPhaseSkippedEvent
  | MicroTacticsPhaseChangedEvent
  | MicroTacticsEffectAppliedEvent
  | MicroTacticsUnitDefeatedEvent
  | MicroTacticsTurnEndedEvent
  | MicroTacticsTurnStartedEvent
  | MicroTacticsGameFinishedEvent;

export type MicroTacticsMovementPath = JsonRecord<{
  readonly path: readonly string[];
  readonly cost: number;
}>;
export type MicroTacticsReachableLocation = JsonRecord<{
  readonly locationId: string;
  readonly cost: number;
  readonly path: readonly string[];
}>;
export type MicroTacticsEffectTarget = JsonRecord<{
  readonly locationId: string;
  readonly targetUnitIds: readonly string[];
}>;

export type MicroTacticsRules = DeterministicRules<
  MicroTacticsState,
  MicroTacticsCommand,
  MicroTacticsEvent
>;

export type MicroTacticsSchemaIds = JsonRecord<{
  readonly command: "schema:meshwork.rules.micro-tactics.command:v1";
  readonly state: "schema:meshwork.rules.micro-tactics.state:v1";
  readonly event: "schema:meshwork.rules.micro-tactics.event:v1";
}>;
export type MicroTacticsApprovalMetadata = JsonRecord<{
  readonly digestProcess: "meshwork-static-source-closure-sha256:v1";
  readonly closureVersion: 1;
  readonly closureFiles: readonly string[];
}>;
export type MicroTacticsApproval = JsonRecord<{
  readonly implementationId: "meshwork.rules.micro-tactics.g4";
  readonly implementationDigest: string;
  readonly schemas: MicroTacticsSchemaIds;
  readonly metadata: MicroTacticsApprovalMetadata;
}>;
