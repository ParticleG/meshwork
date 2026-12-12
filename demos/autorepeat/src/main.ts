/**
 * Delayed auto-repeat for held actions, computed only from logical session
 * time (`at`). The schedule is plain JSON, so restored saves and replays
 * repeat exactly like the original session.
 */

/** Bounds of a scene's one-shot `wakeMs` request. */
export const MIN_WAKE_MS = 16;
export const MAX_WAKE_MS = 60_000;

/** Session time of the next repeat of each held action, keyed by action ID. */
export type Repeats = Readonly<Record<string, number>>;

/** A repeat that came due, with the schedule after it fired. */
export type DueRepeat = Readonly<{ id: string; at: number; repeats: Repeats }>;

/** The press itself acts at `at`; its first repeat follows `delay` ms later. */
export function startRepeat(
  repeats: Repeats,
  id: string,
  at: number,
  delay: number
): Repeats {
  return { ...repeats, [id]: at + delay };
}

/** A released (or overridden) action stops repeating. */
export function stopRepeat(repeats: Repeats, id: string): Repeats {
  if (!Object.hasOwn(repeats, id)) return repeats;
  return Object.fromEntries(
    Object.entries(repeats).filter(([held]) => held !== id)
  );
}

/**
 * The earliest repeat due at or before `at` (ties resolve by action ID), or
 * null. Its successor is scheduled `interval(id)` ms after the due time, not
 * after `at`, so a late wake catches up one repeat at a time without drift.
 * Intervals below 1 ms count as 1 ms, so a caller's loop always advances.
 */
export function takeRepeat(
  repeats: Repeats,
  at: number,
  interval: (id: string) => number
): DueRepeat | null {
  let due: [string, number] | undefined;
  for (const entry of Object.entries(repeats)) {
    const [id, time] = entry;
    if (
      time <= at &&
      (due === undefined || time < due[1] || (time === due[1] && id < due[0]))
    )
      due = entry;
  }
  if (due === undefined) return null;
  const [id, time] = due;
  return {
    id,
    at: time,
    repeats: { ...repeats, [id]: time + Math.max(1, interval(id)) }
  };
}

/**
 * `Scene.wakeMs` for the earliest pending time, kept within the host bounds,
 * or undefined when nothing is pending.
 */
export function wakeDelay(
  at: number,
  pending: readonly (number | null)[]
): number | undefined {
  let earliest = Infinity;
  for (const time of pending)
    if (time !== null && time < earliest) earliest = time;
  if (earliest === Infinity) return undefined;
  return Math.min(MAX_WAKE_MS, Math.max(MIN_WAKE_MS, earliest - at));
}
