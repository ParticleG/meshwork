import {
  canonicalHash,
  cloneJson,
  command,
  createRngState,
  createSession,
  freezeJson,
  type DomainEvent,
  type ReferenceSession,
  type ReplayTranscript,
  type Snapshot
} from "@meshwork/core";
import {
  MATCH_THREE_APPROVAL,
  createInitialMatchThreeState,
  createSwapCommand,
  resolveApprovedMatchThreeRules,
  swapCreatesMatch,
  validateMatchThreeConfig,
  type MatchThreeApproval,
  type MatchThreeCommand,
  type MatchThreeConfig,
  type MatchThreeEvent,
  type MatchThreeResult,
  type MatchThreeState
} from "../../rulesets/match-three";
import type {
  CreateMatchThreeRenderer,
  MatchThreeAnimationMode,
  MatchThreeRenderer,
  MatchThreeRendererFrame,
  MatchThreeRendererIntent
} from "../../renderer/pixi";
import {
  ReplayPlayback,
  type ReplayPlaybackController,
  type ReplayPlaybackSource
} from "../records/replay-playback";

export type MatchThreeHostLifecycle =
  | "idle"
  | "starting"
  | "running"
  | "suspended"
  | "disposed"
  | "error";

export interface MatchThreeHostView {
  readonly lifecycle: MatchThreeHostLifecycle;
  readonly revision: number | null;
  readonly score: number;
  readonly movesRemaining: number;
  readonly targetScore: number;
  readonly status: "not-started" | "playing" | "finished" | "error";
  readonly result: MatchThreeResult | null;
  readonly error: string | null;
}

export type MatchThreeHostViewListener = (view: MatchThreeHostView) => void;

export type MatchThreeSession = ReferenceSession<
  MatchThreeState,
  MatchThreeCommand,
  MatchThreeEvent
>;

export interface MatchThreeGameHostOptions {
  readonly seed?: number;
  readonly approval?: MatchThreeApproval;
  readonly initialSession?: MatchThreeSession;
  readonly replay?: ReplayPlaybackSource<
    MatchThreeState,
    MatchThreeCommand,
    MatchThreeEvent
  >;
  readonly initialAnimationMode?: MatchThreeAnimationMode;
  readonly readOnly?: boolean;
  readonly startSuspended?: boolean;
}

export const MATCH_THREE_DEFAULT_SEED = 8;
const EMPTY_MATCH_THREE_EVENTS: readonly DomainEvent<MatchThreeEvent>[] =
  Object.freeze([]);

function emptyView(
  lifecycle: MatchThreeHostLifecycle = "idle"
): MatchThreeHostView {
  return Object.freeze({
    lifecycle,
    revision: null,
    score: 0,
    movesRemaining: 0,
    targetScore: 0,
    status: lifecycle === "error" ? "error" : "not-started",
    result: null,
    error: null
  });
}

function exactDataObject(
  value: unknown,
  keys: readonly string[]
): Record<string, unknown> | null {
  try {
    if (value === null || typeof value !== "object" || Array.isArray(value))
      return null;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return null;
    const actual = Reflect.ownKeys(value);
    if (
      actual.length !== keys.length ||
      actual.some(key => typeof key !== "string") ||
      keys.some(key => !actual.includes(key))
    )
      return null;
    const captured: Record<string, unknown> = Object.create(null);
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (
        descriptor === undefined ||
        !descriptor.enumerable ||
        !("value" in descriptor)
      )
        return null;
      captured[key] = descriptor.value;
    }
    return captured;
  } catch {
    return null;
  }
}

function safeCoordinate(
  value: unknown,
  width: number,
  height: number
): Readonly<{ x: number; y: number }> | null {
  const captured = exactDataObject(value, ["x", "y"]);
  if (!captured) return null;
  const { x, y } = captured;
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    !Number.isSafeInteger(x) ||
    !Number.isSafeInteger(y) ||
    Object.is(x, -0) ||
    Object.is(y, -0) ||
    x < 0 ||
    y < 0 ||
    x >= width ||
    y >= height
  )
    return null;
  return Object.freeze({ x, y });
}

function captureRendererIntent(
  value: unknown,
  width: number,
  height: number
): MatchThreeRendererIntent | null {
  const captured = exactDataObject(value, ["kind", "revision", "from", "to"]);
  if (!captured || captured.kind !== "swap") return null;
  const revision = captured.revision;
  if (
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    Object.is(revision, -0) ||
    revision < 0
  )
    return null;
  const from = safeCoordinate(captured.from, width, height);
  const to = safeCoordinate(captured.to, width, height);
  if (!from || !to || Math.abs(from.x - to.x) + Math.abs(from.y - to.y) !== 1)
    return null;
  return Object.freeze({ kind: "swap", revision, from, to });
}

function isAnimationMode(value: unknown): value is MatchThreeAnimationMode {
  return value === "full" || value === "accelerated" || value === "skipped";
}

interface DerivedPresentation {
  readonly frame: MatchThreeRendererFrame;
  readonly view: MatchThreeHostView;
}

export class MatchThreeGameHost {
  #rendererFactory: CreateMatchThreeRenderer;
  readonly #config: MatchThreeConfig;
  readonly #seed: number;
  readonly #approval: MatchThreeApproval;
  #initialSession: MatchThreeSession | null;
  readonly #replaySource: MatchThreeGameHostOptions["replay"];
  #replayPlayback: ReplayPlaybackController | null = null;
  readonly #listeners = new Set<MatchThreeHostViewListener>();
  readonly #disposedRenderers = new WeakSet<MatchThreeRenderer>();
  #session: MatchThreeSession | null = null;
  #replacementGeneration: number | null = null;
  #renderer: MatchThreeRenderer | null = null;
  #mountingRenderer: MatchThreeRenderer | null = null;
  #replacementRenderer: MatchThreeRenderer | null = null;
  #target: HTMLElement | null = null;
  #view: MatchThreeHostView;
  #size: Readonly<{ width: number; height: number }> | null = null;
  #replacementTail: Promise<void> = Promise.resolve();
  #generation = 0;
  #rendererOperationDepth = 0;
  #animationMode: MatchThreeAnimationMode;
  readonly #readOnly: boolean;
  #suspended: boolean;
  #disposed = false;

  constructor(
    rendererFactory: CreateMatchThreeRenderer,
    config: MatchThreeConfig,
    options: MatchThreeGameHostOptions = {}
  ) {
    validateMatchThreeConfig(config);
    this.#config = freezeJson(cloneJson(config));
    this.#rendererFactory = rendererFactory;
    this.#seed = options.seed ?? MATCH_THREE_DEFAULT_SEED;
    this.#approval = options.approval ?? MATCH_THREE_APPROVAL;
    this.#initialSession = options.initialSession ?? null;
    this.#replaySource = options.replay;
    this.#animationMode = options.initialAnimationMode ?? "full";
    if (!isAnimationMode(this.#animationMode))
      throw new TypeError("Unknown Match Three animation mode");
    this.#readOnly =
      options.replay !== undefined || (options.readOnly ?? false);
    this.#suspended =
      (this.#readOnly && !options.replay) || (options.startSuspended ?? false);
    this.#view = emptyView();
    if (this.#initialSession)
      this.#assertSessionDefinition(this.#initialSession);
  }

  get view(): MatchThreeHostView {
    return this.#view;
  }

  get replayPlayback(): ReplayPlaybackController | null {
    return this.#replayPlayback;
  }

  get animationMode(): MatchThreeAnimationMode {
    return this.#animationMode;
  }

  get currentSnapshot(): Snapshot<MatchThreeState> | null {
    return this.#session?.snapshot() ?? null;
  }

  get currentTranscript(): ReplayTranscript<
    MatchThreeState,
    MatchThreeCommand,
    MatchThreeEvent
  > | null {
    return this.#session?.transcript() ?? null;
  }

  subscribe(listener: MatchThreeHostViewListener): () => void {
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
    if (!this.#session) {
      this.#setView(emptyView("starting"));
      try {
        this.#createAuthority();
      } catch (error) {
        this.#setErrorView(error);
        throw error;
      }
    }

    const generation = ++this.#generation;
    this.#releaseRenderers();
    let renderer: MatchThreeRenderer;
    try {
      renderer = this.#rendererFactory();
    } catch (error) {
      this.#setErrorView(error);
      throw error;
    }
    this.#mountingRenderer = renderer;
    try {
      await renderer.mount(target, this.#callbacksFor(renderer, generation));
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
      this.#rendererOperationDepth += 1;
      try {
        renderer.setAnimationMode(this.#animationMode);
        if (this.#size) renderer.resize(this.#size.width, this.#size.height);
        if (this.#suspended) renderer.suspend();
      } finally {
        this.#rendererOperationDepth -= 1;
      }
      const snapshot = this.#session?.snapshot();
      if (!snapshot) throw new Error("Match Three authority is unavailable");
      this.#publishSnapshot(snapshot, EMPTY_MATCH_THREE_EVENTS, null);
      this.#replayPlayback?.start();
      this.#replayPlayback?.resume("renderer");
    } catch (error) {
      if (generation !== this.#generation || this.#disposed) {
        this.#disposeRenderer(renderer);
        return;
      }
      this.#failRenderer(renderer, error);
      throw error;
    }
  }

  async restart(): Promise<void> {
    this.#assertUsable();
    if (this.#replayPlayback) {
      this.#replayPlayback.restart();
      return;
    }
    if (this.#readOnly) throw new Error("Cannot restart a read-only replay");
    const target = this.#target;
    if (!target)
      throw new Error("Cannot restart before the host has a mount target");
    ++this.#generation;
    this.#releaseRenderers();
    this.#session = null;
    this.#setView(emptyView("starting"));
    this.#createAuthority(false);
    await this.start(target);
  }

  async retryPresentation(): Promise<void> {
    this.#assertUsable();
    const target = this.#target;
    if (!target || !this.#session)
      throw new Error(
        "Cannot retry presentation before the authoritative session exists"
      );
    await this.start(target);
  }

  replaceRendererFactory(factory: CreateMatchThreeRenderer): Promise<void> {
    const generation = this.#generation;
    const target = this.#target;
    if (this.#disposed || !target || !this.#session || !this.#renderer)
      return Promise.reject(
        new Error("Cannot replace the renderer before the host is running")
      );
    const replacement = this.#replacementTail.then(async () => {
      if (
        this.#disposed ||
        generation !== this.#generation ||
        this.#target !== target ||
        !this.#session ||
        !this.#renderer
      )
        throw new Error("Renderer replacement lost host ownership");
      const prior = this.#renderer;
      this.#replayPlayback?.suspend("replacement");
      const beforeHash = this.#session.snapshot().hash;
      const beforeRecordCount = this.#session.transcript().records.length;
      this.#replacementGeneration = generation;
      try {
        const candidate = factory();
        this.#replacementRenderer = candidate;
        await candidate.mount(
          target,
          this.#callbacksFor(candidate, generation)
        );
        if (
          this.#disposed ||
          generation !== this.#generation ||
          this.#replacementRenderer !== candidate ||
          this.#renderer !== prior ||
          !this.#session
        )
          throw new Error("Renderer replacement lost host ownership");
        const current = this.#session.snapshot();
        if (
          current.hash !== beforeHash ||
          this.#session.transcript().records.length !== beforeRecordCount
        )
          throw new Error("Renderer replacement changed authoritative state");
        const presentation = this.#derivePresentation(current, null);
        candidate.setAnimationMode(this.#animationMode);
        candidate.syncFrame(presentation.frame);
        if (this.#size) candidate.resize(this.#size.width, this.#size.height);
        if (this.#suspended) candidate.suspend();
        if (
          this.#session.snapshot().hash !== beforeHash ||
          this.#session.transcript().records.length !== beforeRecordCount
        )
          throw new Error("Renderer replacement changed authoritative state");
        this.#renderer = candidate;
        this.#replacementRenderer = null;
        this.#rendererFactory = factory;
        this.#disposeRenderer(prior);
        this.#setView(presentation.view);
      } catch (error) {
        const rejected = this.#replacementRenderer;
        this.#replacementRenderer = null;
        this.#disposeRenderer(rejected);
        throw error;
      } finally {
        this.#replayPlayback?.resume("replacement");
        if (this.#replacementGeneration === generation)
          this.#replacementGeneration = null;
      }
    });
    this.#replacementTail = replacement.catch(() => undefined);
    return replacement;
  }

  submitIntent(value: unknown): boolean {
    if (
      this.#disposed ||
      this.#readOnly ||
      this.#renderer === null ||
      this.#mountingRenderer !== null ||
      this.#replacementGeneration === this.#generation ||
      this.#rendererOperationDepth !== 0 ||
      this.#suspended ||
      this.#view.lifecycle !== "running"
    )
      return false;
    const session = this.#session;
    if (!session) return false;
    const snapshot = session.snapshot();
    const intent = captureRendererIntent(
      value,
      snapshot.state.board[0]?.length ?? 0,
      snapshot.state.board.length
    );
    if (
      !intent ||
      intent.revision !== snapshot.revision ||
      this.#view.revision !== snapshot.revision ||
      snapshot.state.status !== "playing" ||
      !swapCreatesMatch(snapshot.state.board, intent.from, intent.to)
    )
      return false;
    const result = session.transition(
      command(snapshot.nextSequence, createSwapCommand(intent.from, intent.to))
    );
    if (!result.accepted) return false;
    const finalSnapshot = session.snapshot();
    this.#publishSnapshot(finalSnapshot, result.events, null);
    return true;
  }

  setAnimationMode(mode: MatchThreeAnimationMode): void {
    this.#assertUsable();
    if (!isAnimationMode(mode))
      throw new TypeError("Unknown Match Three animation mode");
    this.#animationMode = mode;
    const renderer = this.#renderer;
    if (!renderer) return;
    this.#rendererOperationDepth += 1;
    try {
      renderer.setAnimationMode(mode);
    } catch (error) {
      this.#failRenderer(renderer, error);
    } finally {
      this.#rendererOperationDepth -= 1;
    }
  }

  skipAnimations(): void {
    if (this.#disposed) return;
    const renderer = this.#renderer;
    if (!renderer) return;
    this.#rendererOperationDepth += 1;
    try {
      renderer.skipAnimations();
    } catch (error) {
      this.#failRenderer(renderer, error);
    } finally {
      this.#rendererOperationDepth -= 1;
    }
  }

  suspend(): void {
    if (this.#disposed || this.#suspended) return;
    this.#suspended = true;
    this.#replayPlayback?.suspend("host");
    const renderer = this.#renderer;
    if (renderer) this.#rendererOperationDepth += 1;
    try {
      renderer?.suspend();
    } catch (error) {
      this.#failRenderer(renderer, error);
      return;
    } finally {
      if (renderer) this.#rendererOperationDepth -= 1;
    }
    const snapshot = this.#session?.snapshot();
    if (snapshot)
      this.#publishSnapshot(
        snapshot,
        EMPTY_MATCH_THREE_EVENTS,
        this.#view.error
      );
  }

  resume(): void {
    if (
      this.#disposed ||
      (this.#readOnly && !this.#replaySource) ||
      !this.#suspended
    )
      return;
    this.#suspended = false;
    this.#replayPlayback?.resume("host");
    const renderer = this.#renderer;
    if (renderer) this.#rendererOperationDepth += 1;
    try {
      renderer?.resume();
    } catch (error) {
      this.#failRenderer(renderer, error);
      return;
    } finally {
      if (renderer) this.#rendererOperationDepth -= 1;
    }
    const snapshot = this.#session?.snapshot();
    if (snapshot)
      this.#publishSnapshot(
        snapshot,
        EMPTY_MATCH_THREE_EVENTS,
        this.#view.error
      );
  }

  resize(width: number, height: number): void {
    if (
      this.#disposed ||
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width <= 0 ||
      height <= 0
    )
      return;
    this.#size = Object.freeze({ width, height });
    const renderer = this.#renderer;
    if (renderer) this.#rendererOperationDepth += 1;
    try {
      renderer?.resize(width, height);
    } catch (error) {
      this.#failRenderer(renderer, error);
    } finally {
      if (renderer) this.#rendererOperationDepth -= 1;
    }
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    ++this.#generation;
    this.#releaseRenderers();
    this.#replayPlayback?.dispose();
    this.#replayPlayback = null;
    this.#session = null;
    this.#target = null;
    this.#listeners.clear();
    this.#view = emptyView("disposed");
  }

  #publishSnapshot(
    snapshot: Snapshot<MatchThreeState>,
    events: readonly DomainEvent<MatchThreeEvent>[],
    error: string | null
  ): void {
    if (this.#disposed) return;
    const presentation = this.#derivePresentation(snapshot, error);
    const renderer = this.#renderer;
    if (renderer) {
      this.#rendererOperationDepth += 1;
      try {
        renderer.consumeEvents(events);
        renderer.syncFrame(presentation.frame);
      } catch (cause) {
        this.#failRenderer(renderer, cause);
        return;
      } finally {
        this.#rendererOperationDepth -= 1;
      }
    }
    this.#setView(presentation.view);
  }

  #derivePresentation(
    snapshot: Snapshot<MatchThreeState>,
    error: string | null
  ): DerivedPresentation {
    const state = snapshot.state;
    const lifecycle: MatchThreeHostLifecycle =
      error !== null ? "error" : this.#suspended ? "suspended" : "running";
    return Object.freeze({
      frame: Object.freeze({ revision: snapshot.revision, snapshot }),
      view: Object.freeze({
        lifecycle,
        revision: snapshot.revision,
        score: state.score,
        movesRemaining: state.movesRemaining,
        targetScore: state.targetScore,
        status: error === null ? state.status : "error",
        result: state.result,
        error
      })
    });
  }

  #callbacksFor(
    owner: MatchThreeRenderer,
    generation: number
  ): Readonly<{ onIntent: (intent: MatchThreeRendererIntent) => void }> {
    return Object.freeze({
      onIntent: intent => {
        if (
          this.#disposed ||
          generation !== this.#generation ||
          this.#renderer !== owner ||
          this.#view.lifecycle !== "running"
        )
          return;
        this.submitIntent(intent);
      }
    });
  }

  #createAuthority(consumeInitial = true): void {
    if (this.#replaySource) {
      this.#replayPlayback = new ReplayPlayback({
        source: this.#replaySource,
        onReset: session => {
          const remountTarget = this.#session ? this.#target : null;
          this.#session = session;
          if (remountTarget)
            void this.start(remountTarget).catch(error =>
              this.#setErrorView(error)
            );
          else
            this.#publishSnapshot(
              session.snapshot(),
              EMPTY_MATCH_THREE_EVENTS,
              null
            );
        },
        onTransition: (result, snapshot) =>
          this.#publishSnapshot(snapshot, result.events, null)
      });
      if (this.#suspended) this.#replayPlayback.suspend("host");
      return;
    }
    const rules = resolveApprovedMatchThreeRules(this.#approval);
    if (consumeInitial && this.#initialSession) {
      this.#session = this.#initialSession;
      this.#initialSession = null;
      return;
    }
    this.#session = createSession({
      initialState: createInitialMatchThreeState(this.#config),
      rng: createRngState(this.#seed),
      rules
    });
  }

  #assertSessionDefinition(session: MatchThreeSession): void {
    const expected = createInitialMatchThreeState(this.#config);
    const actual = session.transcript().initialSnapshot.state;
    if (canonicalHash(expected) !== canonicalHash(actual))
      throw new Error(
        "Restored Match Three session has different rules defaults"
      );
  }

  #failRenderer(renderer: MatchThreeRenderer | null, error: unknown): void {
    if (!renderer) return;
    if (this.#renderer === renderer) this.#renderer = null;
    if (this.#mountingRenderer === renderer) this.#mountingRenderer = null;
    if (this.#replacementRenderer === renderer)
      this.#replacementRenderer = null;
    this.#disposeRenderer(renderer);
    this.#setErrorView(error);
  }

  #setErrorView(error: unknown): void {
    this.#replayPlayback?.suspend("renderer");
    let message = "Presentation failed";
    try {
      message = error instanceof Error ? error.message : String(error);
    } catch {
      // Keep the serializable fallback.
    }
    const snapshot = this.#session?.snapshot();
    if (!snapshot) {
      this.#setView(
        Object.freeze({
          ...emptyView("error"),
          status: "error" as const,
          error: message
        })
      );
      return;
    }
    this.#setView(this.#derivePresentation(snapshot, message).view);
  }

  #setView(view: MatchThreeHostView): void {
    this.#view = Object.freeze(view);
    for (const listener of this.#listeners) {
      try {
        listener(this.#view);
      } catch {
        this.#listeners.delete(listener);
      }
    }
  }

  #releaseRenderers(): void {
    this.#replayPlayback?.suspend("renderer");
    this.#disposeRenderer(this.#renderer);
    this.#disposeRenderer(this.#mountingRenderer);
    this.#disposeRenderer(this.#replacementRenderer);
    this.#renderer = null;
    this.#mountingRenderer = null;
    this.#replacementRenderer = null;
  }

  #disposeRenderer(renderer: MatchThreeRenderer | null): void {
    if (!renderer || this.#disposedRenderers.has(renderer)) return;
    this.#disposedRenderers.add(renderer);
    try {
      renderer.dispose();
    } catch {
      // Presentation ownership is relinquished even when cleanup fails.
    }
  }

  #assertUsable(): void {
    if (this.#disposed) throw new Error("Match Three host is disposed");
  }
}

export type { MatchThreeAnimationMode } from "../../renderer/pixi";
