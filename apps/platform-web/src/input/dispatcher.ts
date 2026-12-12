/** What the dispatcher reads from an input; every other field passes through untouched. */
export type DispatchInput =
  | {
      readonly type: "press" | "release";
      readonly id: string;
      readonly at: number;
    }
  | { readonly type: "cell" | "tick" | "settings"; readonly at: number };

/** Inputs waiting beyond this are dropped on arrival, except releases. */
export const MAX_QUEUED_INPUTS = 64;

export type DispatcherOptions<T extends DispatchInput> = {
  /**
   * Applies one input to the session and resolves to whether the resulting scene plays frames;
   * `true` holds back further inputs until `setAnimating(false)`. A rejection fails the dispatcher.
   */
  deliver(input: T): Promise<boolean>;
  /**
   * Re-checks a press, cell, tick or settings input against the session right before delivery,
   * since the scene may have changed while it waited (an action no longer offered, a stale wake);
   * `false` drops it. Releases are never re-checked.
   */
  accepts?(input: T): boolean;
  /** Receives the error that failed the dispatcher. */
  onError?(error: unknown): void;
};

export type Dispatcher<T extends DispatchInput> = {
  /** Delivers or queues one input; `false` when it was dropped on arrival. */
  push(input: T): boolean;
  /** Runs in FIFO order, except that a paused save reads the session before any pending inputs. */
  run<R>(operation: () => Promise<R>): Promise<R>;
  /** Hold input delivery, including matched releases, until play resumes. */
  setPaused(paused: boolean): void;
  /** Mirrors scene frame playback: arriving presses, cells and settings are dropped and queued inputs wait. */
  setAnimating(animating: boolean): void;
  /** Inputs waiting for delivery. */
  readonly pending: number;
  readonly failed: boolean;
  /** Drops every waiting input; waiting operations reject. */
  dispose(): void;
};

type Job<T> =
  | { readonly kind: "input"; readonly input: T }
  | {
      readonly kind: "operation";
      readonly start: () => Promise<void>;
      readonly cancel: (error: unknown) => void;
    };

/**
 * A FIFO in front of a session that runs one operation at a time. Presses, cells and settings
 * arriving while frames play (or after a failure) are dropped; a release is delivered exactly when
 * its press was, even past the queue bound or after an animation; waiting ticks coalesce into one.
 */
export function createDispatcher<T extends DispatchInput>(
  options: DispatcherOptions<T>
): Dispatcher<T> {
  const jobs: Job<T>[] = [];
  /** Presses delivered (or being delivered) whose release has not been. */
  const pressed = new Set<string>();
  let busy = false;
  let animating = false;
  let paused = false;
  let closed = false;
  let failure: { error: unknown } | undefined;

  function waiting(match: (input: DispatchInput) => boolean): number {
    return jobs.filter(job => job.kind === "input" && match(job.input)).length;
  }

  function fail(error: unknown): void {
    busy = false;
    if (closed || failure) return;
    failure = { error };
    for (const job of jobs.splice(0))
      if (job.kind === "operation") job.cancel(error);
    options.onError?.(error);
  }

  function pump(): void {
    while (!busy && !closed && !failure) {
      // A paused animation cannot drain its inputs. Save the committed state
      // without applying a queued tick or losing the release behind it.
      const index = paused
        ? jobs.findIndex(job => job.kind === "operation")
        : 0;
      const job = jobs[index];
      if (!job || (job.kind === "input" && animating)) return;
      if (index === 0) jobs.shift();
      else jobs.splice(index, 1);
      if (job.kind === "operation") {
        busy = true;
        void job.start().then(() => {
          busy = false;
          pump();
        });
        return;
      }
      const input: DispatchInput = job.input;
      let delivery: Promise<boolean>;
      try {
        if (input.type === "release") {
          if (!pressed.delete(input.id)) continue;
        } else if (
          (input.type === "press" && pressed.has(input.id)) ||
          options.accepts?.(job.input) === false
        )
          continue;
        else if (input.type === "press") pressed.add(input.id);
        busy = true;
        delivery = options.deliver(job.input);
      } catch (error) {
        fail(error);
        return;
      }
      void delivery.then(animates => {
        busy = false;
        if (animates) animating = true;
        pump();
      }, fail);
      return;
    }
  }

  return {
    push(input) {
      if (closed || failure) return false;
      const value: DispatchInput = input;
      if (value.type === "release") {
        const { id } = value;
        if (
          !pressed.has(id) &&
          waiting(item => item.type === "press" && item.id === id) === 0
        )
          return false;
      } else if (
        paused ||
        waiting(() => true) >= MAX_QUEUED_INPUTS ||
        (value.type === "tick"
          ? waiting(item => item.type === "tick") > 0
          : animating)
      )
        return false;
      jobs.push({ kind: "input", input });
      pump();
      return true;
    },
    run<R>(operation: () => Promise<R>) {
      const { promise, resolve, reject } = Promise.withResolvers<R>();
      if (failure) reject(failure.error);
      else if (closed) reject(new Error("The input dispatcher is closed"));
      else {
        jobs.push({
          kind: "operation",
          async start() {
            try {
              resolve(await operation());
            } catch (error) {
              reject(error);
            }
          },
          cancel: reject
        });
        pump();
      }
      return promise;
    },
    setPaused(value) {
      paused = value;
      pump();
    },
    setAnimating(value) {
      animating = value;
      pump();
    },
    get pending() {
      return waiting(() => true);
    },
    get failed() {
      return failure !== undefined;
    },
    dispose() {
      if (closed) return;
      closed = true;
      const error = new Error("The input dispatcher is closed");
      for (const job of jobs.splice(0))
        if (job.kind === "operation") job.cancel(error);
    }
  };
}
