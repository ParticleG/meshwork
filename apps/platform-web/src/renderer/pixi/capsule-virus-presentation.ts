import { cloneJson, freezeJson, type DomainEvent } from "@meshwork/core";
import type {
  CapsuleVirusEvent,
  CapsuleVirusSettledCell,
  CapsuleVirusState
} from "../../rulesets/capsule-virus";
import type { CapsuleVirusAnimationMode } from "./types";

export const CAPSULE_VIRUS_STAGE_DURATION_MS = Object.freeze({
  spawn: 120,
  move: 80,
  rotate: 110,
  lock: 100,
  sever: 120,
  clear: 180,
  gravity: 160,
  terminal: 220
});

export type CapsuleVirusPresentationStageKind =
  | "spawn"
  | "move"
  | "rotate"
  | "lock"
  | "sever"
  | "clear"
  | "gravity"
  | "terminal";

export interface CapsuleVirusPresentationStage {
  readonly kind: CapsuleVirusPresentationStageKind;
  readonly eventOrder: number;
  readonly durationMs: number;
  readonly event: CapsuleVirusEvent;
}

export interface CapsuleVirusStagedEvents {
  readonly lastEventOrder: number;
  readonly stages: readonly CapsuleVirusPresentationStage[];
}

export interface CapsuleVirusPresentation {
  readonly visualState: CapsuleVirusState;
  readonly queue: readonly CapsuleVirusPresentationStage[];
  readonly elapsedMs: number;
  readonly lastEventOrder: number | null;
}

export function copyCapsuleVirusState(
  state: CapsuleVirusState
): CapsuleVirusState {
  return freezeJson(cloneJson(state)) as CapsuleVirusState;
}

export function createCapsuleVirusPresentation(
  state: CapsuleVirusState,
  lastEventOrder: number | null = null
): CapsuleVirusPresentation {
  return Object.freeze({
    visualState: copyCapsuleVirusState(state),
    queue: Object.freeze([]),
    elapsedMs: 0,
    lastEventOrder
  });
}

export function stageCapsuleVirusEvents(
  events: readonly DomainEvent<CapsuleVirusEvent>[],
  lastEventOrder: number | null
): CapsuleVirusStagedEvents {
  if (events.length === 0)
    throw new Error("Cannot stage an empty Capsule/Virus event sequence");
  let expected =
    lastEventOrder === null ? events[0]!.order : lastEventOrder + 1;
  const stages: CapsuleVirusPresentationStage[] = [];
  for (const envelope of events) {
    if (!Number.isSafeInteger(envelope.order) || envelope.order !== expected)
      throw new Error("Renderer received Capsule/Virus events out of order");
    expected += 1;
    const kind = stageKind(envelope.event.kind);
    if (kind === null) continue;
    stages.push(
      Object.freeze({
        kind,
        eventOrder: envelope.order,
        durationMs: CAPSULE_VIRUS_STAGE_DURATION_MS[kind],
        event: freezeJson(cloneJson(envelope.event)) as CapsuleVirusEvent
      })
    );
  }
  return Object.freeze({
    lastEventOrder: expected - 1,
    stages: Object.freeze(stages)
  });
}

export function enqueueCapsuleVirusStages(
  presentation: CapsuleVirusPresentation,
  staged: CapsuleVirusStagedEvents
): CapsuleVirusPresentation {
  return Object.freeze({
    visualState: presentation.visualState,
    queue: Object.freeze([...presentation.queue, ...staged.stages]),
    elapsedMs: presentation.elapsedMs,
    lastEventOrder: staged.lastEventOrder
  });
}

export function advanceCapsuleVirusPresentation(
  presentation: CapsuleVirusPresentation,
  elapsedMs: number,
  mode: CapsuleVirusAnimationMode
): CapsuleVirusPresentation {
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  if (presentation.queue.length === 0 || (elapsed === 0 && mode !== "skipped"))
    return presentation;
  let remaining =
    mode === "skipped" ? Infinity : elapsed * (mode === "accelerated" ? 4 : 1);
  let visualState = presentation.visualState;
  let queue = presentation.queue;
  let stageElapsed = presentation.elapsedMs;
  while (queue.length > 0) {
    const needed = Math.max(0, queue[0]!.durationMs - stageElapsed);
    if (remaining < needed) {
      stageElapsed += remaining;
      break;
    }
    remaining -= needed;
    visualState = applyCapsuleVirusStage(visualState, queue[0]!);
    queue = Object.freeze(queue.slice(1));
    stageElapsed = 0;
    if (remaining === 0) break;
  }
  return Object.freeze({
    visualState,
    queue,
    elapsedMs: stageElapsed,
    lastEventOrder: presentation.lastEventOrder
  });
}

export function convergeCapsuleVirusPresentation(
  presentation: CapsuleVirusPresentation,
  authoritativeState: CapsuleVirusState
): CapsuleVirusPresentation {
  return Object.freeze({
    visualState: copyCapsuleVirusState(authoritativeState),
    queue: Object.freeze([]),
    elapsedMs: 0,
    lastEventOrder: presentation.lastEventOrder
  });
}

export function applyCapsuleVirusStage(
  source: CapsuleVirusState,
  stage: CapsuleVirusPresentationStage
): CapsuleVirusState {
  const board: (CapsuleVirusSettledCell | null)[][] = source.board.map(row =>
    row.map(cell => (cell ? { ...cell } : null))
  );
  const event = stage.event;
  let active = source.active;
  let virusCount = source.virusCount;
  let groundedSinceTick = source.groundedSinceTick;
  let status = source.status;
  let nextCapsuleIndex = source.nextCapsuleIndex;
  switch (event.kind) {
    case "capsule-spawned":
      active = {
        capsuleIndex: event.capsuleIndex,
        orientation: event.orientation,
        origin: { ...event.origin },
        colors: [...event.colors]
      };
      nextCapsuleIndex = Math.max(nextCapsuleIndex, event.capsuleIndex + 1);
      groundedSinceTick = null;
      break;
    case "capsule-moved":
      if (!active)
        throw new Error("Renderer cannot move a missing active capsule");
      active = { ...active, origin: { ...event.toOrigin } };
      break;
    case "capsule-rotated":
      if (!active)
        throw new Error("Renderer cannot rotate a missing active capsule");
      active = {
        ...active,
        orientation: event.toOrientation,
        origin: { ...event.toOrigin }
      };
      break;
    case "capsule-locked":
      for (const cell of event.cells)
        board[cell.y]![cell.x] = {
          id: cell.id,
          kind: cell.kind,
          color: cell.color,
          partnerId: cell.partnerId
        };
      active = null;
      groundedSinceTick = null;
      break;
    case "links-severed":
      for (const link of event.links) {
        const cell = link.survivor;
        board[cell.y]![cell.x] = {
          id: cell.id,
          kind: cell.kind,
          color: cell.color,
          partnerId: null
        };
      }
      break;
    case "cells-cleared":
      for (const cell of event.cells) board[cell.y]![cell.x] = null;
      virusCount = event.virusesRemaining;
      break;
    case "gravity-applied": {
      const moving = new Map<string, CapsuleVirusSettledCell>();
      for (const movement of event.movements) {
        const cell = board[movement.from.y]![movement.from.x];
        moving.set(
          movement.id,
          cell ?? {
            id: movement.id,
            kind: "capsule",
            color: movement.color,
            partnerId: movement.partnerId
          }
        );
        board[movement.from.y]![movement.from.x] = null;
      }
      for (const movement of event.movements)
        board[movement.to.y]![movement.to.x] = moving.get(movement.id)!;
      break;
    }
    case "game-won":
    case "game-lost":
      status = event.kind === "game-won" ? "won" : "lost";
      virusCount = event.virusCount;
      active = null;
      groundedSinceTick = null;
      break;
    default:
      break;
  }
  return copyCapsuleVirusState({
    ...source,
    board,
    active,
    nextCapsuleIndex,
    virusCount,
    groundedSinceTick,
    status
  });
}

function stageKind(
  kind: CapsuleVirusEvent["kind"]
): CapsuleVirusPresentationStageKind | null {
  switch (kind) {
    case "capsule-spawned":
      return "spawn";
    case "capsule-moved":
      return "move";
    case "capsule-rotated":
      return "rotate";
    case "capsule-locked":
      return "lock";
    case "links-severed":
      return "sever";
    case "cells-cleared":
      return "clear";
    case "gravity-applied":
      return "gravity";
    case "game-won":
    case "game-lost":
      return "terminal";
    default:
      return null;
  }
}
