export type LogicalTickRequest = (nextTick: number) => void;

export interface LogicalTickSchedulingAdapters<Handle> {
  readonly setInterval: (callback: () => void, intervalMs: number) => Handle;
  readonly clearInterval: (handle: Handle) => void;
}

export interface LogicalTickDriverOptions<Handle> {
  readonly intervalMs: number;
  readonly initialNextTick: number;
  readonly requestTick: LogicalTickRequest;
  readonly scheduling?: LogicalTickSchedulingAdapters<Handle>;
}

export type BrowserIntervalHandle = number;

const DEFAULT_SCHEDULING: LogicalTickSchedulingAdapters<BrowserIntervalHandle> =
  {
    setInterval: (callback, intervalMs) =>
      window.setInterval(callback, intervalMs),
    clearInterval: handle => window.clearInterval(handle)
  };

function assertPositiveSafeInteger(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive safe integer`);
  }
}

type DriverState = "idle" | "running" | "paused" | "disposed";

/**
 * Requests one logical tick per scheduler callback. The scheduler controls only
 * cadence: elapsed time and wall-clock values never enter the tick sequence.
 */
export class LogicalTickDriver<Handle = BrowserIntervalHandle> {
  readonly #intervalMs: number;
  readonly #requestTick: LogicalTickRequest;
  readonly #scheduling: LogicalTickSchedulingAdapters<Handle> | undefined;
  #nextTick: number | null;
  #ownedInterval:
    | { readonly scheduling: "default"; readonly handle: BrowserIntervalHandle }
    | {
        readonly scheduling: "custom";
        readonly adapters: LogicalTickSchedulingAdapters<Handle>;
        readonly handle: Handle;
      }
    | null = null;
  #state: DriverState = "idle";

  constructor(options: LogicalTickDriverOptions<Handle>) {
    assertPositiveSafeInteger(options.intervalMs, "intervalMs");
    assertPositiveSafeInteger(options.initialNextTick, "initialNextTick");
    if (typeof options.requestTick !== "function") {
      throw new TypeError("requestTick must be a function");
    }

    this.#intervalMs = options.intervalMs;
    this.#nextTick = options.initialNextTick;
    this.#requestTick = options.requestTick;
    this.#scheduling = options.scheduling;
  }

  get nextTick(): number | null {
    return this.#nextTick;
  }

  get running(): boolean {
    return this.#state === "running";
  }

  get disposed(): boolean {
    return this.#state === "disposed";
  }

  start(): void {
    if (this.#state === "disposed" || this.#state === "running") return;
    this.#schedule();
  }

  pause(): void {
    if (this.#state !== "running") return;
    this.#state = "paused";
    this.#releaseInterval();
  }

  resume(): void {
    if (this.#state !== "paused") return;
    this.#schedule();
  }

  resetNextTick(nextTick: number): void {
    assertPositiveSafeInteger(nextTick, "nextTick");
    if (this.#state === "running") {
      throw new Error("Cannot reset the next logical tick while running");
    }
    if (this.#state === "disposed") {
      throw new Error("Cannot reset a disposed logical tick driver");
    }
    this.#nextTick = nextTick;
  }

  dispose(): void {
    if (this.#state === "disposed") return;
    this.#state = "disposed";
    this.#releaseInterval();
  }

  #schedule(): void {
    if (this.#nextTick === null) {
      throw new RangeError("Logical tick sequence is exhausted");
    }
    if (this.#scheduling === undefined) {
      this.#ownedInterval = {
        scheduling: "default",
        handle: DEFAULT_SCHEDULING.setInterval(
          () => this.#requestNextTick(),
          this.#intervalMs
        )
      };
    } else {
      const scheduling = this.#scheduling;
      this.#ownedInterval = {
        scheduling: "custom",
        adapters: scheduling,
        handle: scheduling.setInterval(
          () => this.#requestNextTick(),
          this.#intervalMs
        )
      };
    }
    this.#state = "running";
  }

  #requestNextTick(): void {
    if (this.#state !== "running") return;

    const tick = this.#nextTick;
    if (tick === null) return;

    if (tick === Number.MAX_SAFE_INTEGER) {
      this.#nextTick = null;
      this.#state = "paused";
      this.#releaseInterval();
    } else {
      this.#nextTick = tick + 1;
    }

    try {
      this.#requestTick(tick);
    } catch (error) {
      if (!this.disposed) this.#state = "paused";
      try {
        this.#releaseInterval();
      } catch {
        // Preserve the request failure while relinquishing local ownership.
      }
      throw error;
    }
  }

  #releaseInterval(): void {
    const ownedInterval = this.#ownedInterval;
    if (ownedInterval === null) return;
    this.#ownedInterval = null;
    if (ownedInterval.scheduling === "default") {
      DEFAULT_SCHEDULING.clearInterval(ownedInterval.handle);
    } else {
      ownedInterval.adapters.clearInterval(ownedInterval.handle);
    }
  }
}
