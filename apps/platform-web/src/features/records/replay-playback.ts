import {
  canonicalSerialize,
  type JsonValue,
  type ReferenceSession,
  type ReplayRecord,
  type ReplayTranscript,
  type Snapshot,
  type TransitionResult
} from "@meshwork/core";

export interface ReplayPlaybackSource<
  S extends JsonValue,
  C extends JsonValue,
  E extends JsonValue,
  P extends JsonValue = JsonValue
> {
  readonly createSession: () => ReferenceSession<S, C, E, P>;
  readonly transcript: ReplayTranscript<S, C, E, P>;
}

export interface ReplayPlaybackView {
  readonly status: "paused" | "playing" | "completed" | "error";
  readonly index: number;
  readonly total: number;
  readonly error: string | null;
}

export interface ReplayPlaybackController {
  readonly view: ReplayPlaybackView;
  subscribe(listener: (view: ReplayPlaybackView) => void): () => void;
  start(): void;
  play(): void;
  pause(): void;
  restart(): void;
  suspend(reason: string): void;
  resume(reason: string): void;
  dispose(): void;
}

export interface ReplayPlaybackScheduling {
  readonly setTimeout: (callback: () => void, delayMs: number) => number;
  readonly clearTimeout: (handle: number) => void;
}

interface ReplayPlaybackOptions<
  S extends JsonValue,
  C extends JsonValue,
  E extends JsonValue,
  P extends JsonValue
> {
  readonly source: ReplayPlaybackSource<S, C, E, P>;
  readonly onReset: (session: ReferenceSession<S, C, E, P>) => void;
  readonly onTransition: (
    result: TransitionResult<S, C, E, P>,
    snapshot: Snapshot<S, P>
  ) => void;
  readonly scheduling?: ReplayPlaybackScheduling;
  readonly intervalMs?: number;
}

const BROWSER_SCHEDULING: ReplayPlaybackScheduling = {
  setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
  clearTimeout: handle => window.clearTimeout(handle)
};

/** Presentation cadence never produces inputs: each callback consumes one recorded input. */
export class ReplayPlayback<
  S extends JsonValue,
  C extends JsonValue,
  E extends JsonValue,
  P extends JsonValue = JsonValue
> implements ReplayPlaybackController {
  readonly #options: ReplayPlaybackOptions<S, C, E, P>;
  readonly #scheduling: ReplayPlaybackScheduling;
  readonly #intervalMs: number;
  readonly #listeners = new Set<(view: ReplayPlaybackView) => void>();
  readonly #suspensions = new Set<string>();
  #session: ReferenceSession<S, C, E, P>;
  #index = 0;
  #timer: number | null = null;
  #generation = 0;
  #started = false;
  #playing = false;
  #disposed = false;
  #error: string | null = null;
  #view: ReplayPlaybackView;

  constructor(options: ReplayPlaybackOptions<S, C, E, P>) {
    this.#options = options;
    this.#scheduling = options.scheduling ?? BROWSER_SCHEDULING;
    this.#intervalMs = options.intervalMs ?? 500;
    if (!Number.isSafeInteger(this.#intervalMs) || this.#intervalMs <= 0)
      throw new RangeError("Replay intervalMs must be a positive safe integer");
    this.#session = this.#createInitialSession();
    this.#view = this.#nextView();
    options.onReset(this.#session);
  }

  get session(): ReferenceSession<S, C, E, P> {
    return this.#session;
  }

  get view(): ReplayPlaybackView {
    return this.#view;
  }

  subscribe(listener: (view: ReplayPlaybackView) => void): () => void {
    if (this.#disposed) return () => undefined;
    this.#listeners.add(listener);
    this.#notify(listener);
    return () => this.#listeners.delete(listener);
  }

  start(): void {
    if (this.#disposed || this.#started) return;
    this.#started = true;
    this.play();
  }

  play(): void {
    if (this.#disposed || this.#error || this.#complete()) return;
    this.#playing = true;
    this.#publish();
    this.#schedule();
  }

  pause(): void {
    if (this.#disposed) return;
    this.#playing = false;
    this.#cancelTimer();
    this.#publish();
  }

  restart(): void {
    if (this.#disposed) return;
    this.#cancelTimer();
    this.#playing = false;
    try {
      this.#session = this.#createInitialSession();
      this.#index = 0;
      this.#error = null;
      this.#options.onReset(this.#session);
      this.#started = true;
      this.#playing = true;
      this.#publish();
      this.#schedule();
    } catch (error) {
      this.#fail(error);
    }
  }

  suspend(reason: string): void {
    if (this.#disposed) return;
    this.#suspensions.add(reason);
    this.#cancelTimer();
    this.#publish();
  }

  resume(reason: string): void {
    if (this.#disposed || !this.#suspensions.delete(reason)) return;
    this.#publish();
    this.#schedule();
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#playing = false;
    this.#cancelTimer();
    this.#listeners.clear();
    this.#suspensions.clear();
  }

  #createInitialSession(): ReferenceSession<S, C, E, P> {
    const session = this.#options.source.createSession();
    const initial = canonicalSerialize(session.snapshot());
    if (
      initial !==
      canonicalSerialize(this.#options.source.transcript.initialSnapshot)
    )
      throw new Error("Replay initial state differs from the verified record");
    if (
      this.#options.source.transcript.records.length === 0 &&
      initial !==
        canonicalSerialize(this.#options.source.transcript.finalSnapshot)
    )
      throw new Error(
        "Empty replay final state differs from its initial state"
      );
    return session;
  }

  #complete(): boolean {
    return this.#index === this.#options.source.transcript.records.length;
  }

  #runnable(): boolean {
    return (
      !this.#disposed &&
      this.#playing &&
      !this.#error &&
      this.#suspensions.size === 0 &&
      !this.#complete()
    );
  }

  #schedule(): void {
    if (!this.#runnable() || this.#timer !== null) return;
    const generation = this.#generation;
    this.#timer = this.#scheduling.setTimeout(() => {
      if (generation !== this.#generation || !this.#runnable()) return;
      ++this.#generation;
      this.#timer = null;
      this.#step();
    }, this.#intervalMs);
  }

  #step(): void {
    try {
      const expected = this.#options.source.transcript.records[this.#index]!;
      const result = this.#session.transition(expected.input);
      const actual: ReplayRecord<C, E> = result.accepted
        ? {
            input: result.input,
            accepted: true,
            reason: null,
            details: null,
            revisionHash: result.current.hash,
            events: result.events
          }
        : {
            input: result.input,
            accepted: false,
            reason: result.reason,
            details: result.details,
            revisionHash: result.revision.hash,
            events: result.events
          };
      if (canonicalSerialize(actual) !== canonicalSerialize(expected))
        throw new Error(`Replay diverged at input ${this.#index + 1}`);
      this.#index += 1;
      const snapshot = this.#session.snapshot();
      if (
        this.#complete() &&
        canonicalSerialize(snapshot) !==
          canonicalSerialize(this.#options.source.transcript.finalSnapshot)
      )
        throw new Error("Replay final state differs from the verified result");
      this.#options.onTransition(result, snapshot);
      this.#publish();
      this.#schedule();
    } catch (error) {
      this.#fail(error);
    }
  }

  #cancelTimer(): void {
    ++this.#generation;
    if (this.#timer === null) return;
    const timer = this.#timer;
    this.#timer = null;
    this.#scheduling.clearTimeout(timer);
  }

  #nextView(): ReplayPlaybackView {
    return Object.freeze({
      status: this.#error
        ? "error"
        : this.#complete()
          ? "completed"
          : this.#playing && this.#suspensions.size === 0
            ? "playing"
            : "paused",
      index: this.#index,
      total: this.#options.source.transcript.records.length,
      error: this.#error
    });
  }

  #publish(): void {
    this.#view = this.#nextView();
    for (const listener of this.#listeners) this.#notify(listener);
  }

  #notify(listener: (view: ReplayPlaybackView) => void): void {
    try {
      listener(this.#view);
    } catch {
      this.#listeners.delete(listener);
    }
  }

  #fail(error: unknown): void {
    this.#playing = false;
    this.#cancelTimer();
    this.#error =
      error instanceof Error ? error.message : "Replay playback failed";
    this.#publish();
  }
}
