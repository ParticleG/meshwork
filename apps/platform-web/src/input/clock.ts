/** The part of `Document` the active clock observes. */
export type VisibilityDocument = {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
};

export type ActiveClock = {
  /** Integer milliseconds of active session time; never decreases. */
  now(): number;
  /** Stops observing visibility and freezes the clock. */
  dispose(): void;
};

/**
 * Session time that only advances while the document is visible, starting at `start` (0 for a new
 * game, the record's last `at` when resuming).
 */
export function createActiveClock(
  start: number,
  doc: VisibilityDocument = document,
  time: () => number = () => performance.now()
): ActiveClock {
  if (!Number.isSafeInteger(start) || start < 0)
    throw new RangeError("Clock start must be a non-negative safe integer");
  /** Visible milliseconds before the current visible stretch. */
  let elapsed = 0;
  /** When the current visible stretch began, or null while hidden. */
  let since: number | null = null;
  let last = start;
  function pause(): void {
    if (since === null) return;
    elapsed += Math.max(0, time() - since);
    since = null;
  }
  function observe(): void {
    if (doc.visibilityState === "visible") since ??= time();
    else pause();
  }
  observe();
  doc.addEventListener("visibilitychange", observe);
  return {
    now() {
      const running = since === null ? 0 : Math.max(0, time() - since);
      last = Math.max(
        last,
        Math.min(Number.MAX_SAFE_INTEGER, start + Math.floor(elapsed + running))
      );
      return last;
    },
    dispose() {
      pause();
      doc.removeEventListener("visibilitychange", observe);
    }
  };
}
