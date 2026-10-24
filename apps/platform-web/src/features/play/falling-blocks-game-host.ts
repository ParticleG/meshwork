import {
  command,
  createRngState,
  createSession,
  logicalTick,
  type DeterministicRules,
  type DomainEvent,
  type ReferenceSession,
  type ReplayTranscript,
  type Snapshot
} from "@meshwork/core";
import {
  FALLING_BLOCKS_APPROVAL as LEGACY_APPROVAL,
  createInitialFallingBlocksScheduler as createLegacyScheduler,
  createInitialFallingBlocksState as createLegacyState,
  resolveFallingBlocksRules as resolveLegacyRules
} from "../../rulesets/falling-blocks";
import {
  FALLING_BLOCKS_APPROVAL,
  createInitialFallingBlocksScheduler,
  createInitialFallingBlocksState,
  resolveFallingBlocksRules,
  type FallingBlocksPiece,
  type FallingBlocksSchedulerPayload
} from "../../rulesets/falling-blocks-v2";
import type {
  FallingBlocksRuntimeApproval as FallingBlocksApproval,
  FallingBlocksRuntimeCommand as FallingBlocksCommand,
  FallingBlocksRuntimeEvent as FallingBlocksEvent,
  FallingBlocksRuntimeRules as FallingBlocksRules,
  FallingBlocksRuntimeState as FallingBlocksState
} from "../../rulesets/falling-blocks-runtime";
import {
  ReplayPlayback,
  type ReplayPlaybackController,
  type ReplayPlaybackScheduling,
  type ReplayPlaybackSource
} from "../records/replay-playback";
import type {
  FallingBlocksRenderer,
  FallingBlocksRendererFactory
} from "../../renderer/pixi";
import {
  LogicalTickDriver,
  type LogicalTickSchedulingAdapters
} from "./logical-tick-driver";

export type FallingBlocksHostLifecycle =
  | "idle"
  | "starting"
  | "running"
  | "suspended"
  | "disposed"
  | "error";

export interface FallingBlocksHostView {
  readonly lifecycle: FallingBlocksHostLifecycle;
  readonly revision: number | null;
  readonly logicalTick: number;
  readonly score: number;
  readonly lines: number;
  readonly rulesVersion: 1 | 2;
  readonly nextPieces: readonly FallingBlocksPiece[];
  readonly heldPiece: FallingBlocksPiece | null;
  readonly canHold: boolean;
  readonly status: "not-started" | "playing" | "game-over" | "error";
  readonly error: string | null;
}

export type FallingBlocksHostViewListener = (
  view: FallingBlocksHostView
) => void;

export type FallingBlocksSession = ReferenceSession<
  FallingBlocksState,
  FallingBlocksCommand,
  FallingBlocksEvent,
  FallingBlocksSchedulerPayload
>;

export interface FallingBlocksGameHostOptions<Handle = number> {
  readonly seed?: number;
  readonly startSuspended?: boolean;
  readonly tickIntervalMs?: number;
  readonly approval?: FallingBlocksApproval;
  readonly resolveRules?: (
    approval: FallingBlocksApproval
  ) => FallingBlocksRules;
  readonly scheduling?: LogicalTickSchedulingAdapters<Handle>;
  readonly initialSession?: FallingBlocksSession;
  readonly replay?: ReplayPlaybackSource<
    FallingBlocksState,
    FallingBlocksCommand,
    FallingBlocksEvent,
    FallingBlocksSchedulerPayload
  >;
  readonly replayScheduling?: ReplayPlaybackScheduling;
}

const IDLE_VIEW: FallingBlocksHostView = Object.freeze({
  lifecycle: "idle",
  revision: null,
  logicalTick: 0,
  score: 0,
  lines: 0,
  rulesVersion: 2,
  nextPieces: Object.freeze([]),
  heldPiece: null,
  canHold: false,
  status: "not-started",
  error: null
});

export const FALLING_BLOCKS_DEFAULT_SEED = 0x4632_4742;
const DEFAULT_TICK_INTERVAL_MS = 500;

export class FallingBlocksGameHost<Handle = number> {
  #rendererFactory: FallingBlocksRendererFactory;
  readonly #options: Required<
    Pick<FallingBlocksGameHostOptions<Handle>, "seed" | "tickIntervalMs">
  > &
    Omit<
      FallingBlocksGameHostOptions<Handle>,
      "seed" | "tickIntervalMs" | "initialSession"
    >;
  #initialSession: FallingBlocksSession | null;
  readonly #listeners = new Set<FallingBlocksHostViewListener>();
  readonly #suspensionReasons = new Set<string>();
  readonly #disposedRenderers = new WeakSet<FallingBlocksRenderer>();
  #session: FallingBlocksSession | null = null;
  #tickDriver: LogicalTickDriver<Handle> | null = null;
  #replayPlayback: ReplayPlayback<
    FallingBlocksState,
    FallingBlocksCommand,
    FallingBlocksEvent,
    FallingBlocksSchedulerPayload
  > | null = null;
  #renderer: FallingBlocksRenderer | null = null;
  #mountingRenderer: FallingBlocksRenderer | null = null;
  #replacementRenderer: FallingBlocksRenderer | null = null;
  #replacementTail: Promise<void> = Promise.resolve();
  #target: HTMLElement | null = null;
  #generation = 0;
  #disposed = false;
  #view: FallingBlocksHostView = IDLE_VIEW;
  #size: Readonly<{ width: number; height: number }> | null = null;

  constructor(
    rendererFactory: FallingBlocksRendererFactory,
    options: FallingBlocksGameHostOptions<Handle> = {}
  ) {
    this.#rendererFactory = rendererFactory;
    const { initialSession, startSuspended = false, ...rest } = options;
    this.#options = {
      ...rest,
      seed: options.seed ?? FALLING_BLOCKS_DEFAULT_SEED,
      tickIntervalMs: options.tickIntervalMs ?? DEFAULT_TICK_INTERVAL_MS
    };
    if (startSuspended) this.#suspensionReasons.add("start");
    this.#initialSession = initialSession ?? null;
  }

  get view(): FallingBlocksHostView {
    return this.#view;
  }

  get replayPlayback(): ReplayPlaybackController | null {
    return this.#replayPlayback;
  }

  get currentSnapshot(): Snapshot<
    FallingBlocksState,
    FallingBlocksSchedulerPayload
  > | null {
    return this.#session?.snapshot() ?? null;
  }

  get currentTranscript(): ReplayTranscript<
    FallingBlocksState,
    FallingBlocksCommand,
    FallingBlocksEvent,
    FallingBlocksSchedulerPayload
  > | null {
    return this.#session?.transcript() ?? null;
  }

  subscribe(listener: FallingBlocksHostViewListener): () => void {
    if (this.#disposed) return () => undefined;
    this.#listeners.add(listener);
    try {
      listener(this.#view);
    } catch {
      this.#listeners.delete(listener);
    }
    return () => this.#listeners.delete(listener);
  }

  async start(target: HTMLElement): Promise<void> {
    this.#assertUsable();
    this.#target = target;
    const firstLaunch = this.#session === null;
    if (firstLaunch) {
      this.#setView({ ...IDLE_VIEW, lifecycle: "starting" });
      try {
        this.#createAuthority();
      } catch (error) {
        this.#setView({
          ...IDLE_VIEW,
          lifecycle: "error",
          status: "error",
          error: this.#errorMessage(error)
        });
        this.#releaseAuthority();
        throw error;
      }
    }
    this.#replayPlayback?.suspend("renderer");
    const generation = ++this.#generation;
    this.#releaseRenderers();
    let renderer: FallingBlocksRenderer;
    try {
      renderer = this.#rendererFactory();
    } catch (error) {
      this.#recordPresentationFailure(error);
      return;
    }
    this.#mountingRenderer = renderer;

    try {
      await renderer.mount(target);
      if (
        this.#disposed ||
        generation !== this.#generation ||
        this.#mountingRenderer !== renderer
      ) {
        this.#disposeRenderer(renderer);
        return;
      }
      this.#mountingRenderer = null;
      this.#renderer = renderer;
      const snapshot = this.#session?.snapshot();
      if (snapshot) renderer.syncSnapshot(snapshot);
      if (this.#size) renderer.resize(this.#size.width, this.#size.height);
      if (this.#suspensionReasons.size > 0) renderer.suspend();
      this.#publish(null);
      this.#replayPlayback?.start();
      this.#replayPlayback?.resume("renderer");
    } catch (error) {
      if (generation !== this.#generation || this.#disposed) {
        this.#disposeRenderer(renderer);
        return;
      }
      this.#failRenderer(renderer, error);
    }
  }

  async restart(): Promise<void> {
    this.#assertUsable();
    if (this.#replayPlayback) {
      this.#replayPlayback.restart();
      return;
    }
    const target = this.#target;
    if (!target)
      throw new Error("Cannot restart before the host has a mount target");
    ++this.#generation;
    this.#releaseRenderers();
    this.#releaseAuthority();
    this.#setView({ ...IDLE_VIEW, lifecycle: "starting" });
    try {
      this.#createAuthority(false);
    } catch (error) {
      this.#setView({
        ...IDLE_VIEW,
        lifecycle: "error",
        status: "error",
        error: this.#errorMessage(error)
      });
      this.#releaseAuthority();
      throw error;
    }
    await this.start(target);
  }

  replaceRendererFactory(factory: FallingBlocksRendererFactory): Promise<void> {
    const generation = this.#generation;
    const target = this.#target;
    if (this.#disposed || !target || !this.#session || !this.#renderer) {
      return Promise.reject(
        new Error("Cannot replace the renderer before the host is running")
      );
    }

    const replacement = this.#replacementTail.then(async () => {
      if (
        this.#disposed ||
        generation !== this.#generation ||
        this.#target !== target ||
        !this.#session ||
        !this.#renderer
      ) {
        throw new Error("Renderer replacement lost host ownership");
      }
      const prior = this.#renderer;
      const candidate = factory();
      this.#replacementRenderer = candidate;
      try {
        await candidate.mount(target);
        if (
          this.#disposed ||
          generation !== this.#generation ||
          this.#replacementRenderer !== candidate ||
          this.#renderer !== prior ||
          !this.#session
        ) {
          throw new Error("Renderer replacement lost host ownership");
        }
        candidate.syncSnapshot(this.#session.snapshot());
        if (this.#size) candidate.resize(this.#size.width, this.#size.height);
        if (this.#suspensionReasons.size > 0) candidate.suspend();
        this.#renderer = candidate;
        this.#replacementRenderer = null;
        this.#rendererFactory = factory;
        this.#disposeRenderer(prior);
      } catch (error) {
        if (this.#replacementRenderer === candidate)
          this.#replacementRenderer = null;
        this.#disposeRenderer(candidate);
        throw error;
      }
    });
    this.#replacementTail = replacement.catch(() => undefined);
    return replacement;
  }

  submitCommand(value: FallingBlocksCommand): boolean {
    if (
      this.#disposed ||
      this.#options.replay !== undefined ||
      this.#suspensionReasons.size > 0 ||
      this.#view.lifecycle !== "running"
    ) {
      return false;
    }
    const session = this.#session;
    if (!session || session.snapshot().state.status !== "playing") return false;
    const result = session.transition(
      command(session.snapshot().nextSequence, value)
    );
    this.#present(result.events);
    this.#pauseTerminalCadence();
    this.#publish();
    return result.accepted;
  }

  suspend(reason = "manual"): void {
    if (this.#disposed) return;
    const normalizedReason = this.#reason(reason);
    if (this.#suspensionReasons.has(normalizedReason)) return;
    const wasRunning = this.#suspensionReasons.size === 0;
    this.#suspensionReasons.add(normalizedReason);
    this.#replayPlayback?.suspend(normalizedReason);
    if (!wasRunning || !this.#session) return;
    this.#tickDriver?.pause();
    try {
      this.#renderer?.suspend();
    } catch (error) {
      this.#failRenderer(this.#renderer, error);
    }
    this.#publish();
  }

  resume(reason = "manual"): void {
    if (this.#disposed) return;
    const normalizedReason = this.#reason(reason);
    if (!this.#suspensionReasons.delete(normalizedReason)) return;
    this.#replayPlayback?.resume(normalizedReason);
    if (this.#suspensionReasons.size > 0 || !this.#session) return;
    if (this.#session.snapshot().state.status === "playing")
      this.#tickDriver?.resume();
    try {
      this.#renderer?.resume();
    } catch (error) {
      this.#failRenderer(this.#renderer, error);
    }
    this.#publish();
  }

  resize(width: number, height: number): void {
    if (this.#disposed || !Number.isFinite(width) || !Number.isFinite(height))
      return;
    if (width <= 0 || height <= 0) return;
    this.#size = Object.freeze({ width, height });
    try {
      this.#renderer?.resize(width, height);
    } catch (error) {
      this.#failRenderer(this.#renderer, error);
    }
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    ++this.#generation;
    this.#releaseRenderers();
    this.#releaseAuthority();
    this.#target = null;
    this.#suspensionReasons.clear();
    this.#listeners.clear();
    this.#setView({ ...IDLE_VIEW, lifecycle: "disposed" });
  }

  #createAuthority(consumeInitial = true): void {
    if (this.#options.replay) {
      const playback = new ReplayPlayback({
        source: this.#options.replay,
        ...(this.#options.replayScheduling
          ? { scheduling: this.#options.replayScheduling }
          : {}),
        intervalMs: this.#options.tickIntervalMs,
        onReset: session => {
          const remount = this.#session !== null;
          this.#session = session;
          this.#publish();
          if (remount && this.#target)
            void this.start(this.#target).catch(error =>
              this.#recordPresentationFailure(error)
            );
        },
        onTransition: result => {
          this.#present(result.events);
          this.#publish();
        }
      });
      this.#replayPlayback = playback;
      for (const reason of this.#suspensionReasons) playback.suspend(reason);
      return;
    }
    let session: FallingBlocksSession;
    if (consumeInitial && this.#initialSession) {
      session = this.#initialSession;
      this.#initialSession = null;
    } else {
      const approval = this.#options.approval ?? FALLING_BLOCKS_APPROVAL;
      const legacy =
        approval.implementationId === LEGACY_APPROVAL.implementationId;
      const rules = this.#options.resolveRules
        ? this.#options.resolveRules(approval)
        : approval.implementationId === LEGACY_APPROVAL.implementationId
          ? resolveLegacyRules(approval)
          : resolveFallingBlocksRules(approval);
      // Exact approval chooses both the implementation and its initial schema.
      session = createSession<
        FallingBlocksState,
        FallingBlocksCommand,
        FallingBlocksEvent,
        FallingBlocksSchedulerPayload
      >({
        initialState: legacy
          ? createLegacyState()
          : createInitialFallingBlocksState(),
        rng: createRngState(this.#options.seed),
        scheduler: legacy
          ? createLegacyScheduler()
          : createInitialFallingBlocksScheduler(),
        rules: rules as DeterministicRules<
          FallingBlocksState,
          FallingBlocksCommand,
          FallingBlocksEvent,
          FallingBlocksSchedulerPayload
        >
      });
    }
    this.#session = session;
    const snapshot = session.snapshot();
    const driver = new LogicalTickDriver<Handle>({
      intervalMs: this.#options.tickIntervalMs,
      initialNextTick: snapshot.logicalTick + 1,
      requestTick: tick => this.#requestTick(tick),
      ...(this.#options.scheduling
        ? { scheduling: this.#options.scheduling }
        : {})
    });
    this.#tickDriver = driver;
    if (
      this.#suspensionReasons.size === 0 &&
      snapshot.state.status === "playing"
    ) {
      driver.start();
    }
    this.#publish();
  }

  #requestTick(tick: number): void {
    if (this.#disposed || this.#suspensionReasons.size > 0) return;
    const session = this.#session;
    if (!session) return;
    if (session.snapshot().state.status !== "playing") {
      this.#tickDriver?.pause();
      return;
    }
    const result = session.transition(
      logicalTick(session.snapshot().nextSequence, tick)
    );
    this.#present(result.events);
    this.#pauseTerminalCadence();
    this.#publish();
  }

  #pauseTerminalCadence(): void {
    if (this.#session?.snapshot().state.status === "game-over")
      this.#tickDriver?.pause();
  }

  #present(events: readonly DomainEvent<FallingBlocksEvent>[]): void {
    const renderer = this.#renderer;
    if (!renderer) return;
    try {
      renderer.consumeEvents(events);
      const snapshot = this.#session?.snapshot();
      if (snapshot) renderer.syncSnapshot(snapshot);
    } catch (error) {
      this.#failRenderer(renderer, error);
    }
  }

  #publish(clearError?: null): void {
    const snapshot = this.#session?.snapshot();
    if (!snapshot || this.#disposed) return;
    const lifecycle =
      this.#suspensionReasons.size > 0 ? "suspended" : "running";
    this.#setView(
      Object.freeze({
        lifecycle,
        revision: snapshot.revision,
        logicalTick: snapshot.logicalTick,
        score: snapshot.state.score,
        lines: snapshot.state.lines,
        status: snapshot.state.status,
        rulesVersion: snapshot.state.schemaVersion,
        nextPieces:
          snapshot.state.schemaVersion === 2
            ? snapshot.state.next
            : Object.freeze([]),
        heldPiece:
          snapshot.state.schemaVersion === 2 ? snapshot.state.held : null,
        canHold:
          snapshot.state.schemaVersion === 2 &&
          snapshot.state.status === "playing" &&
          snapshot.state.active !== null &&
          !snapshot.state.holdUsed,
        error: clearError === null ? null : this.#view.error
      })
    );
  }

  #failRenderer(renderer: FallingBlocksRenderer | null, error: unknown): void {
    if (!renderer) return;
    if (this.#renderer === renderer) this.#renderer = null;
    if (this.#mountingRenderer === renderer) this.#mountingRenderer = null;
    this.#disposeRenderer(renderer);
    this.#recordPresentationFailure(error);
  }

  #recordPresentationFailure(error: unknown): void {
    const message = this.#errorMessage(error);
    const snapshot = this.#session?.snapshot();
    if (!snapshot || this.#disposed) return;
    this.#setView(
      Object.freeze({
        ...this.#view,
        lifecycle: this.#suspensionReasons.size > 0 ? "suspended" : "running",
        revision: snapshot.revision,
        logicalTick: snapshot.logicalTick,
        score: snapshot.state.score,
        lines: snapshot.state.lines,
        status: snapshot.state.status,
        error: message
      })
    );
  }

  #setView(view: FallingBlocksHostView): void {
    this.#view = Object.freeze(view);
    for (const listener of this.#listeners) {
      try {
        listener(this.#view);
      } catch {
        this.#listeners.delete(listener);
      }
    }
  }

  #releaseAuthority(): void {
    this.#replayPlayback?.dispose();
    this.#replayPlayback = null;
    this.#tickDriver?.dispose();
    this.#tickDriver = null;
    this.#session = null;
  }

  #releaseRenderers(): void {
    this.#disposeRenderer(this.#renderer);
    this.#disposeRenderer(this.#mountingRenderer);
    this.#disposeRenderer(this.#replacementRenderer);
    this.#renderer = null;
    this.#mountingRenderer = null;
    this.#replacementRenderer = null;
  }

  #disposeRenderer(renderer: FallingBlocksRenderer | null): void {
    if (!renderer || this.#disposedRenderers.has(renderer)) return;
    this.#disposedRenderers.add(renderer);
    try {
      renderer.dispose();
    } catch {
      // Ownership is relinquished even when presentation cleanup fails.
    }
  }

  #assertUsable(): void {
    if (this.#disposed) throw new Error("Falling-blocks host is disposed");
  }

  #reason(reason: string): string {
    if (reason.length === 0)
      throw new TypeError("Suspension reason must not be empty");
    return reason;
  }

  #errorMessage(error: unknown): string {
    try {
      return error instanceof Error ? error.message : String(error);
    } catch {
      return "Presentation failed";
    }
  }
}
