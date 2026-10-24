import type { DomainEvent, Snapshot } from "@meshwork/core";
import type {
  DiskFlippingEvent,
  DiskFlippingState
} from "../../rulesets/disk-flipping";
import type { FallingBlocksSchedulerPayload } from "../../rulesets/falling-blocks";
import type {
  FallingBlocksRuntimeEvent,
  FallingBlocksRuntimeState
} from "../../rulesets/falling-blocks-runtime";
import type {
  MicroTacticsEffectTarget,
  MicroTacticsEvent,
  MicroTacticsMovementPath,
  MicroTacticsReachableLocation,
  MicroTacticsState
} from "../../rulesets/micro-tactics";
import type {
  MatchThreeEvent,
  MatchThreeState
} from "../../rulesets/match-three";
import type {
  CapsuleVirusEvent,
  CapsuleVirusSchedulerPayload,
  CapsuleVirusState
} from "../../rulesets/capsule-virus";

export interface CanvasPoint {
  readonly clientX: number;
  readonly clientY: number;
}

export interface CanvasBounds {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface BoardCoordinate {
  readonly x: number;
  readonly y: number;
}

export interface DiskFlippingRendererCallbacks {
  readonly onCell: (coordinate: BoardCoordinate) => void;
}

export interface DiskFlippingRenderer {
  mount(
    target: HTMLElement,
    callbacks: DiskFlippingRendererCallbacks
  ): Promise<void>;
  syncSnapshot(snapshot: Snapshot<DiskFlippingState>): void;
  consumeEvents(events: readonly DomainEvent<DiskFlippingEvent>[]): void;
  resize(width: number, height: number): void;
  suspend(): void;
  resume(): void;
  dispose(): void;
}

export type DiskFlippingRendererFactory = () => DiskFlippingRenderer;

export interface FallingBlocksRenderer {
  mount(target: HTMLElement): Promise<void>;
  syncSnapshot(
    snapshot: Snapshot<FallingBlocksRuntimeState, FallingBlocksSchedulerPayload>
  ): void;
  consumeEvents(
    events: readonly DomainEvent<FallingBlocksRuntimeEvent>[]
  ): void;
  resize(width: number, height: number): void;
  suspend(): void;
  resume(): void;
  dispose(): void;
}

export type FallingBlocksRendererFactory = () => FallingBlocksRenderer;

export type MicroTacticsProjectionMode =
  | "hex"
  | "square-orthographic"
  | "square-isometric";

export type MicroTacticsRendererIntent =
  | Readonly<{
      kind: "location";
      revision: number;
      locationId: string;
    }>
  | Readonly<{
      kind: "hover-location";
      revision: number;
      locationId: string | null;
    }>;

export interface MicroTacticsRendererCallbacks {
  readonly onIntent: (intent: MicroTacticsRendererIntent) => void;
}

export interface MicroTacticsRendererFrame {
  readonly revision: number;
  readonly projection: MicroTacticsProjectionMode;
  readonly snapshot: Snapshot<MicroTacticsState>;
  readonly selectedEffectId: string | null;
  readonly reachableLocations: readonly MicroTacticsReachableLocation[];
  readonly pathPreview: MicroTacticsMovementPath | null;
  readonly effectTargets: readonly MicroTacticsEffectTarget[];
}

export interface MicroTacticsRenderer {
  mount(
    target: HTMLElement,
    callbacks: MicroTacticsRendererCallbacks
  ): Promise<void>;
  syncFrame(frame: MicroTacticsRendererFrame): void;
  consumeEvents(events: readonly DomainEvent<MicroTacticsEvent>[]): void;
  resize(width: number, height: number): void;
  suspend(): void;
  resume(): void;
  dispose(): void;
}

export type MicroTacticsRendererFactory = () => MicroTacticsRenderer;

export type MatchThreeAnimationMode = "full" | "accelerated" | "skipped";

export type MatchThreeRendererIntent = Readonly<{
  kind: "swap";
  revision: number;
  from: BoardCoordinate;
  to: BoardCoordinate;
}>;

export interface MatchThreeRendererCallbacks {
  readonly onIntent: (intent: MatchThreeRendererIntent) => void;
}

export interface MatchThreeRendererFrame {
  readonly revision: number;
  readonly snapshot: Snapshot<MatchThreeState>;
}

export interface MatchThreeRenderer {
  mount(
    target: HTMLElement,
    callbacks: MatchThreeRendererCallbacks
  ): Promise<void>;
  syncFrame(frame: MatchThreeRendererFrame): void;
  consumeEvents(events: readonly DomainEvent<MatchThreeEvent>[]): void;
  setAnimationMode(mode: MatchThreeAnimationMode): void;
  skipAnimations(): void;
  resize(width: number, height: number): void;
  suspend(): void;
  resume(): void;
  dispose(): void;
}

export type CreateMatchThreeRenderer = () => MatchThreeRenderer;
export type MatchThreeRendererFactory = CreateMatchThreeRenderer;

export type CapsuleVirusAnimationMode = "full" | "accelerated" | "skipped";

export type CapsuleVirusRendererIntent =
  | Readonly<{ kind: "move"; revision: number; deltaX: -1 | 1 }>
  | Readonly<{
      kind: "rotate";
      revision: number;
      direction: "clockwise" | "counterclockwise";
    }>
  | Readonly<{ kind: "soft-drop"; revision: number }>
  | Readonly<{ kind: "hard-drop"; revision: number }>;

export interface CapsuleVirusRendererCallbacks {
  readonly onIntent: (intent: CapsuleVirusRendererIntent) => void;
}

export interface CapsuleVirusRendererFrame {
  readonly revision: number;
  readonly snapshot: Snapshot<CapsuleVirusState, CapsuleVirusSchedulerPayload>;
}

export interface CapsuleVirusRenderer {
  mount(
    target: HTMLElement,
    callbacks: CapsuleVirusRendererCallbacks
  ): Promise<void>;
  syncFrame(frame: CapsuleVirusRendererFrame): void;
  consumeEvents(events: readonly DomainEvent<CapsuleVirusEvent>[]): void;
  setAnimationMode(mode: CapsuleVirusAnimationMode): void;
  skipAnimations(): void;
  resize(width: number, height: number): void;
  suspend(): void;
  resume(): void;
  dispose(): void;
}

export type CreateCapsuleVirusRenderer = () => CapsuleVirusRenderer;
