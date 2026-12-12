/** The part of `Document` the active clock observes. */
export type VisibilityDocument = {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
};

export type ActiveClock = {
  /** Integer milliseconds of active session time; never decreases. */
  now(): number;
  /** Manual pause is independent of page visibility. */
  setPaused(paused: boolean): void;
  /** Stops observing visibility and freezes the clock. */
  dispose(): void;
};

/**
 * Session time that advances while visible and unpaused, starting at `start` (0 for a new
 * game, the record's last `at` when resuming).
 */
export function createActiveClock(
  start: number,
  doc: VisibilityDocument = document,
  time: () => number = () => performance.now()
): ActiveClock {
  if (!Number.isSafeInteger(start) || start < 0)
    throw new RangeError("Clock start must be a non-negative safe integer");
  let paused = false;
  let disposed = false;
  let elapsed = 0;
  /** When the current active stretch began, or null while stopped. */
  let since: number | null = null;
  let last = start;
  function pause(): void {
    if (since === null) return;
    elapsed += Math.max(0, time() - since);
    since = null;
  }
  function observe(): void {
    if (!disposed && !paused && doc.visibilityState === "visible")
      since ??= time();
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
    setPaused(value) {
      paused = value;
      observe();
    },
    dispose() {
      disposed = true;
      pause();
      doc.removeEventListener("visibilitychange", observe);
    }
  };
}
