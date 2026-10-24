import type { DomainEvent, GridCell } from "@meshwork/core";
import type { FallingBlocksRuntimeEvent as FallingBlocksEvent } from "../../rulesets/falling-blocks-runtime";

const LOCK_EFFECT_MS = 140;
const LINE_CLEAR_EFFECT_MS = 240;

export interface FallingBlocksLockEffect {
  readonly kind: "lock";
  readonly cells: readonly GridCell[];
  readonly remainingMs: number;
}

export interface FallingBlocksLineClearEffect {
  readonly kind: "line-clear";
  readonly rows: readonly number[];
  readonly remainingMs: number;
}

export type FallingBlocksPresentationEffect =
  | FallingBlocksLockEffect
  | FallingBlocksLineClearEffect;

export interface FallingBlocksEventPresentation {
  readonly lastEventOrder: number;
  readonly effects: readonly FallingBlocksPresentationEffect[];
}

export function stageFallingBlocksEvents(
  events: readonly DomainEvent<FallingBlocksEvent>[],
  lastEventOrder: number | null
): FallingBlocksEventPresentation {
  if (events.length === 0) {
    throw new Error("Cannot stage an empty event sequence");
  }

  let expectedOrder =
    lastEventOrder === null ? events[0]!.order : lastEventOrder + 1;
  const effects: FallingBlocksPresentationEffect[] = [];

  for (const envelope of events) {
    if (envelope.order !== expectedOrder) {
      throw new Error("Renderer received events out of order");
    }
    expectedOrder += 1;

    if (envelope.event.kind === "locked") {
      effects.push({
        kind: "lock",
        cells: envelope.event.cells.map(cell => ({ ...cell })),
        remainingMs: LOCK_EFFECT_MS
      });
    } else if (envelope.event.kind === "rows-cleared") {
      effects.push({
        kind: "line-clear",
        rows: [...envelope.event.rows],
        remainingMs: LINE_CLEAR_EFFECT_MS
      });
    }
  }

  return { lastEventOrder: expectedOrder - 1, effects };
}

export function enqueueFallingBlocksEffects(
  current: readonly FallingBlocksPresentationEffect[],
  incoming: readonly FallingBlocksPresentationEffect[]
): readonly FallingBlocksPresentationEffect[] {
  let lock: FallingBlocksLockEffect | null = null;
  let lineClear: FallingBlocksLineClearEffect | null = null;

  for (const effect of [...current, ...incoming]) {
    if (effect.kind === "lock") {
      lock = effect;
      continue;
    }

    lineClear = lineClear
      ? {
          kind: "line-clear",
          rows: [...new Set([...lineClear.rows, ...effect.rows])].sort(
            (left, right) => left - right
          ),
          remainingMs: Math.max(lineClear.remainingMs, effect.remainingMs)
        }
      : effect;
  }

  return [lock, lineClear].filter(
    (effect): effect is FallingBlocksPresentationEffect => effect !== null
  );
}

export function advanceFallingBlocksEffects(
  effects: readonly FallingBlocksPresentationEffect[],
  elapsedMs: number
): readonly FallingBlocksPresentationEffect[] {
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const advanced: FallingBlocksPresentationEffect[] = [];

  for (const effect of effects) {
    const remainingMs = effect.remainingMs - elapsed;
    if (remainingMs <= 0) continue;
    advanced.push({ ...effect, remainingMs });
  }

  return advanced;
}
