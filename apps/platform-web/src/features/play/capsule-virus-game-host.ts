import {
  canonicalHash,
  cloneJson,
  command,
  createRngState,
  createSession,
  freezeJson,
  logicalTick,
  replay,
  type DomainEvent,
  type ReferenceSession,
  type ReplayTranscript,
  type Snapshot
} from "@meshwork/core";
import {
  CAPSULE_VIRUS_APPROVAL,
  canApplyCapsuleVirusCommand,
  createHardDropCommand,
  createInitialCapsuleVirusScheduler,
  createInitialCapsuleVirusState,
  createMoveCommand,
  createRotateCommand,
  createSoftDropCommand,
  resolveApprovedCapsuleVirusRules,
  validateCapsuleVirusConfig,
  type CapsuleVirusApproval,
  type CapsuleVirusCommand,
  type CapsuleVirusConfig,
  type CapsuleVirusEvent,
  type CapsuleVirusRules,
  type CapsuleVirusSchedulerPayload,
  type CapsuleVirusState,
  type CapsuleVirusStatus
} from "../../rulesets/capsule-virus";
import type {
  CapsuleVirusAnimationMode,
  CapsuleVirusRenderer,
  CapsuleVirusRendererFrame,
  CapsuleVirusRendererIntent,
  CreateCapsuleVirusRenderer
} from "../../renderer/pixi";
import {
  LogicalTickDriver,
  type LogicalTickSchedulingAdapters
} from "./logical-tick-driver";
import {
  ReplayPlayback,
  type ReplayPlaybackController,
  type ReplayPlaybackSource
} from "../records/replay-playback";

export type CapsuleVirusHostLifecycle =
  | "idle"
  | "starting"
  | "running"
  | "suspended"
  | "disposed"
  | "error";

export interface CapsuleVirusHostView {
  readonly lifecycle: CapsuleVirusHostLifecycle;
  readonly revision: number | null;
  readonly logicalTick: number;
  readonly virusCount: number;
  readonly capsuleHalves: number;
  readonly status: CapsuleVirusStatus | "not-started" | "error";
  readonly error: string | null;
}

export type CapsuleVirusHostViewListener = (view: CapsuleVirusHostView) => void;

export type CapsuleVirusSession = ReferenceSession<
  CapsuleVirusState,
  CapsuleVirusCommand,
  CapsuleVirusEvent,
  CapsuleVirusSchedulerPayload
>;

export interface CapsuleVirusGameHostOptions<Handle = number> {
  readonly seed?: number;
  readonly approval?: CapsuleVirusApproval;
  readonly resolveRules?: (approval: CapsuleVirusApproval) => CapsuleVirusRules;
  readonly initialSession?: CapsuleVirusSession;
  readonly replay?: ReplayPlaybackSource<
    CapsuleVirusState,
    CapsuleVirusCommand,
    CapsuleVirusEvent,
    CapsuleVirusSchedulerPayload
  >;
  readonly initialAnimationMode?: CapsuleVirusAnimationMode;
  readonly readOnly?: boolean;
  readonly startSuspended?: boolean;
  readonly tickIntervalMs?: number;
  readonly scheduling?: LogicalTickSchedulingAdapters<Handle>;
}

export const CAPSULE_VIRUS_DEFAULT_SEED = 0x4356_4736;
const DEFAULT_TICK_INTERVAL_MS = 500;
const EMPTY_CAPSULE_VIRUS_EVENTS: readonly DomainEvent<CapsuleVirusEvent>[] =
  Object.freeze([]);

function emptyView(
  lifecycle: CapsuleVirusHostLifecycle = "idle"
): CapsuleVirusHostView {
  return Object.freeze({
    lifecycle,
    revision: null,
    logicalTick: 0,
    virusCount: 0,
    capsuleHalves: 0,
    status: lifecycle === "error" ? "error" : "not-started",
    error: null
  });
}

function captureDataObject(value: unknown): Record<string, unknown> | null {
  try {
    if (value === null || typeof value !== "object" || Array.isArray(value))
      return null;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return null;
    const keys = Reflect.ownKeys(value);
    if (keys.some(key => typeof key !== "string")) return null;
    const captured: Record<string, unknown> = Object.create(null);
    for (const key of keys as string[]) {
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

function hasExactKeys(
  captured: Record<string, unknown>,
  expected: readonly string[]
): boolean {
  const actual = Object.keys(captured);
  return (
    actual.length === expected.length &&
    expected.every(key => Object.hasOwn(captured, key))
  );
}

function captureRendererIntent(
  value: unknown
): CapsuleVirusRendererIntent | null {
  const captured = captureDataObject(value);
  if (!captured || typeof captured.kind !== "string") return null;
  const revision = captured.revision;
  if (
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    Object.is(revision, -0) ||
    revision < 0
  )
    return null;
  if (
    captured.kind === "move" &&
    hasExactKeys(captured, ["kind", "revision", "deltaX"]) &&
    (captured.deltaX === -1 || captured.deltaX === 1)
  )
    return Object.freeze({ kind: "move", revision, deltaX: captured.deltaX });
  if (
    captured.kind === "rotate" &&
    hasExactKeys(captured, ["kind", "revision", "direction"]) &&
    (captured.direction === "clockwise" ||
      captured.direction === "counterclockwise")
  )
    return Object.freeze({
      kind: "rotate",
      revision,
      direction: captured.direction
    });
  if (
    captured.kind === "soft-drop" &&
    hasExactKeys(captured, ["kind", "revision"])
  )
    return Object.freeze({ kind: "soft-drop", revision });
  if (
    captured.kind === "hard-drop" &&
    hasExactKeys(captured, ["kind", "revision"])
  )
    return Object.freeze({ kind: "hard-drop", revision });
  return null;
}

function commandForIntent(
  intent: CapsuleVirusRendererIntent
): CapsuleVirusCommand {
  if (intent.kind === "move") return createMoveCommand(intent.deltaX);
  if (intent.kind === "rotate") return createRotateCommand(intent.direction);
  if (intent.kind === "soft-drop") return createSoftDropCommand();
  return createHardDropCommand();
}

function isAnimationMode(value: unknown): value is CapsuleVirusAnimationMode {
  return value === "full" || value === "accelerated" || value === "skipped";
}

function capsuleHalfCount(state: CapsuleVirusState): number {
  let count = state.active === null ? 0 : 2;
  for (const row of state.board)
    for (const cell of row) if (cell?.kind === "capsule") count += 1;
  return count;
}

interface DerivedPresentation {
  readonly frame: CapsuleVirusRendererFrame;
  readonly view: CapsuleVirusHostView;
}

export class CapsuleVirusGameHost<Handle = number> {
  #rendererFactory: CreateCapsuleVirusRenderer;
  readonly #config: CapsuleVirusConfig;
  readonly #seed: number;
  readonly #approval: CapsuleVirusApproval;
  readonly #resolveRules: (approval: CapsuleVirusApproval) => CapsuleVirusRules;
  readonly #tickIntervalMs: number;
  readonly #scheduling: LogicalTickSchedulingAdapters<Handle> | undefined;
  #initialSession: CapsuleVirusSession | null;
  readonly #replaySource: CapsuleVirusGameHostOptions<Handle>["replay"];
  #replayPlayback: ReplayPlaybackController | null = null;
  readonly #listeners = new Set<CapsuleVirusHostViewListener>();
  readonly #suspensionReasons = new Set<string>();
  readonly #disposedRenderers = new WeakSet<CapsuleVirusRenderer>();
  #session: CapsuleVirusSession | null = null;
  #tickDriver: LogicalTickDriver<Handle> | null = null;
  #renderer: CapsuleVirusRenderer | null = null;
  #mountingRenderer: CapsuleVirusRenderer | null = null;
  #replacementRenderer: CapsuleVirusRenderer | null = null;
  #replacementGeneration: number | null = null;
  #target: HTMLElement | null = null;
  #view: CapsuleVirusHostView = emptyView();
  #size: Readonly<{ width: number; height: number }> | null = null;
  #replacementTail: Promise<void> = Promise.resolve();
  #generation = 0;
  #authorityGeneration = 0;
  #rendererOperationDepth = 0;
  #animationMode: CapsuleVirusAnimationMode;
  readonly #readOnly: boolean;
  #disposed = false;

  constructor(
    rendererFactory: CreateCapsuleVirusRenderer,
    config: CapsuleVirusConfig,
    options: CapsuleVirusGameHostOptions<Handle> = {}
  ) {
    validateCapsuleVirusConfig(config);
    this.#config = freezeJson(cloneJson(config));
    this.#rendererFactory = rendererFactory;
    this.#seed = options.seed ?? CAPSULE_VIRUS_DEFAULT_SEED;
    this.#approval = options.approval ?? CAPSULE_VIRUS_APPROVAL;
    this.#resolveRules =
      options.resolveRules ?? resolveApprovedCapsuleVirusRules;
    this.#tickIntervalMs = options.tickIntervalMs ?? DEFAULT_TICK_INTERVAL_MS;
    this.#scheduling = options.scheduling;
    this.#initialSession = null;
    this.#replaySource = options.replay;
    this.#animationMode = options.initialAnimationMode ?? "full";
    if (!isAnimationMode(this.#animationMode))
      throw new TypeError("Unknown Capsule / Virus animation mode");
    if (
      !Number.isSafeInteger(this.#tickIntervalMs) ||
      this.#tickIntervalMs <= 0
    )
      throw new RangeError("tickIntervalMs must be a positive safe integer");
    this.#readOnly =
      options.replay !== undefined || (options.readOnly ?? false);
    if (this.#readOnly && !options.replay)
      this.#suspensionReasons.add("read-only");
    else if (options.startSuspended ?? false)
      this.#suspensionReasons.add("manual");
    if (options.initialSession) {
      const rules = this.#resolveRules(this.#approval);
      const transcript = options.initialSession.transcript();
      this.#assertSessionDefinition(transcript);
      this.#initialSession = replay(transcript, rules);
    }
  }

  get view(): CapsuleVirusHostView {
    return this.#view;
  }

  get replayPlayback(): ReplayPlaybackController | null {
    return this.#replayPlayback;
  }

  get animationMode(): CapsuleVirusAnimationMode {
    return this.#animationMode;
  }

  get currentSnapshot(): Snapshot<
    CapsuleVirusState,
    CapsuleVirusSchedulerPayload
  > | null {
    return this.#session?.snapshot() ?? null;
  }

  get currentTranscript(): ReplayTranscript<
    CapsuleVirusState,
    CapsuleVirusCommand,
    CapsuleVirusEvent,
    CapsuleVirusSchedulerPayload
  > | null {
    return this.#session?.transcript() ?? null;
  }

  subscribe(listener: CapsuleVirusHostViewListener): () => void {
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
        this.#setAuthorityError(error);
        this.#releaseAuthority();
        throw error;
      }
    }

    const generation = ++this.#generation;
    this.#releaseRenderers();
    let renderer: CapsuleVirusRenderer;
    try {
      renderer = this.#rendererFactory();
    } catch (error) {
      this.#recordPresentationFailure(error);
      return;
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
        if (this.#suspensionReasons.size > 0) renderer.suspend();
      } finally {
        this.#rendererOperationDepth -= 1;
      }
      const snapshot = this.#session?.snapshot();
      if (!snapshot)
        throw new Error("Capsule / Virus authority is unavailable");
      this.#publishSnapshot(snapshot, EMPTY_CAPSULE_VIRUS_EVENTS, null);
      this.#replayPlayback?.start();
      this.#replayPlayback?.resume("renderer");
      if (
        !this.#readOnly &&
        this.#suspensionReasons.size === 0 &&
        snapshot.state.status === "playing"
      )
        this.#tickDriver?.resume();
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
    if (this.#readOnly) throw new Error("Cannot restart a read-only replay");
    const target = this.#target;
    if (!target)
      throw new Error("Cannot restart before the host has a mount target");
    ++this.#generation;
    this.#releaseRenderers();
    this.#releaseAuthority();
    this.#setView(emptyView("starting"));
    try {
      this.#createAuthority(false);
    } catch (error) {
      this.#setAuthorityError(error);
      this.#releaseAuthority();
      throw error;
    }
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

  replaceRendererFactory(factory: CreateCapsuleVirusRenderer): Promise<void> {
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
      const session = this.#session;
      this.#replayPlayback?.suspend("replacement");
      const beforeHash = session.snapshot().hash;
      const beforeTranscriptHash = canonicalHash(session.transcript());
      const cadenceWasRunning = this.#tickDriver?.running ?? false;
      this.#tickDriver?.pause();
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
          this.#session !== session
        )
          throw new Error("Renderer replacement lost host ownership");
        if (
          session.snapshot().hash !== beforeHash ||
          canonicalHash(session.transcript()) !== beforeTranscriptHash
        )
          throw new Error("Renderer replacement changed authoritative state");
        const current = session.snapshot();
        const presentation = this.#derivePresentation(current, null);
        candidate.setAnimationMode(this.#animationMode);
        candidate.consumeEvents(EMPTY_CAPSULE_VIRUS_EVENTS);
        candidate.syncFrame(presentation.frame);
        if (this.#size) candidate.resize(this.#size.width, this.#size.height);
        if (this.#suspensionReasons.size > 0) candidate.suspend();
        if (
          session.snapshot().hash !== beforeHash ||
          canonicalHash(session.transcript()) !== beforeTranscriptHash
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
        if (
          cadenceWasRunning &&
          generation === this.#generation &&
          this.#suspensionReasons.size === 0 &&
          this.#session?.snapshot().state.status === "playing"
        )
          this.#tickDriver?.resume();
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
      this.#suspensionReasons.size > 0 ||
      this.#view.lifecycle !== "running"
    )
      return false;
    const session = this.#session;
    if (!session) return false;
    const snapshot = session.snapshot();
    const intent = captureRendererIntent(value);
    if (
      !intent ||
      intent.revision !== snapshot.revision ||
      this.#view.revision !== snapshot.revision ||
      snapshot.state.status !== "playing"
    )
      return false;
    const nextCommand = commandForIntent(intent);
    if (!canApplyCapsuleVirusCommand(snapshot.state, nextCommand)) return false;
    const result = session.transition(
      command(snapshot.nextSequence, nextCommand)
    );
    if (!result.accepted) return false;
    const finalSnapshot = session.snapshot();
    this.#publishSnapshot(
      finalSnapshot,
      result.events,
      this.#renderer ? null : this.#view.error
    );
    this.#pauseTerminalCadence();
    return true;
  }

  setAnimationMode(mode: CapsuleVirusAnimationMode): void {
    this.#assertUsable();
    if (!isAnimationMode(mode))
      throw new TypeError("Unknown Capsule / Virus animation mode");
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

  suspend(reason = "manual"): boolean {
    if (this.#disposed) return false;
    const normalizedReason = this.#reason(reason);
    if (this.#suspensionReasons.has(normalizedReason)) return false;
    const wasRunning = this.#suspensionReasons.size === 0;
    this.#suspensionReasons.add(normalizedReason);
    this.#replayPlayback?.suspend(normalizedReason);
    if (wasRunning) {
      this.#tickDriver?.pause();
      const renderer = this.#renderer;
      if (renderer) this.#rendererOperationDepth += 1;
      try {
        renderer?.suspend();
      } catch (error) {
        this.#failRenderer(renderer, error);
      } finally {
        if (renderer) this.#rendererOperationDepth -= 1;
      }
    }
    const snapshot = this.#session?.snapshot();
    if (snapshot)
      this.#publishSnapshot(
        snapshot,
        EMPTY_CAPSULE_VIRUS_EVENTS,
        this.#view.error
      );
    return true;
  }

  resume(reason = "manual"): boolean {
    if (this.#disposed) return false;
    const normalizedReason = this.#reason(reason);
    if (this.#readOnly && !this.#replaySource) {
      if (normalizedReason === "manual" || normalizedReason === "read-only")
        return false;
      return this.#suspensionReasons.delete(normalizedReason);
    }
    if (!this.#suspensionReasons.delete(normalizedReason)) return false;
    this.#replayPlayback?.resume(normalizedReason);
    if (
      this.#suspensionReasons.size > 0 ||
      !this.#session ||
      this.#replacementGeneration === this.#generation
    )
      return true;
    if (this.#session.snapshot().state.status === "playing")
      this.#tickDriver?.resume();
    const renderer = this.#renderer;
    if (renderer) this.#rendererOperationDepth += 1;
    try {
      renderer?.resume();
    } catch (error) {
      this.#failRenderer(renderer, error);
      return true;
    } finally {
      if (renderer) this.#rendererOperationDepth -= 1;
    }
    const snapshot = this.#session.snapshot();
    this.#publishSnapshot(
      snapshot,
      EMPTY_CAPSULE_VIRUS_EVENTS,
      this.#view.error
    );
    return true;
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
    this.#releaseAuthority();
    this.#target = null;
    this.#suspensionReasons.clear();
    this.#listeners.clear();
    this.#view = emptyView("disposed");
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
              this.#recordPresentationFailure(error)
            );
          else
            this.#publishSnapshot(
              session.snapshot(),
              EMPTY_CAPSULE_VIRUS_EVENTS,
              null
            );
        },
        onTransition: (result, snapshot) =>
          this.#publishSnapshot(snapshot, result.events, null)
      });
      for (const reason of this.#suspensionReasons)
        this.#replayPlayback.suspend(reason);
      return;
    }
    let session: CapsuleVirusSession;
    if (consumeInitial && this.#initialSession) {
      session = this.#initialSession;
      this.#initialSession = null;
    } else {
      const rules = this.#resolveRules(this.#approval);
      session = createSession({
        initialState: createInitialCapsuleVirusState(this.#config),
        rng: createRngState(this.#seed),
        scheduler: createInitialCapsuleVirusScheduler(),
        rules
      });
    }
    this.#session = session;
    const snapshot = session.snapshot();
    const authorityGeneration = ++this.#authorityGeneration;
    this.#tickDriver = new LogicalTickDriver<Handle>({
      intervalMs: this.#tickIntervalMs,
      initialNextTick: snapshot.logicalTick + 1,
      requestTick: tick => this.#requestTick(tick, authorityGeneration),
      ...(this.#scheduling ? { scheduling: this.#scheduling } : {})
    });
    if (
      !this.#readOnly &&
      this.#suspensionReasons.size === 0 &&
      snapshot.state.status === "playing"
    )
      this.#tickDriver.start();
    this.#publishSnapshot(snapshot, EMPTY_CAPSULE_VIRUS_EVENTS, null);
  }

  #requestTick(tick: number, authorityGeneration: number): void {
    if (
      this.#disposed ||
      this.#readOnly ||
      authorityGeneration !== this.#authorityGeneration ||
      this.#suspensionReasons.size > 0 ||
      this.#replacementGeneration === this.#generation
    )
      return;
    const session = this.#session;
    if (!session) return;
    if (session.snapshot().state.status !== "playing") {
      this.#tickDriver?.pause();
      return;
    }
    const result = session.transition(
      logicalTick(session.snapshot().nextSequence, tick)
    );
    if (!result.accepted) return;
    const snapshot = session.snapshot();
    this.#publishSnapshot(
      snapshot,
      result.events,
      this.#renderer ? null : this.#view.error
    );
    this.#pauseTerminalCadence();
  }

  #pauseTerminalCadence(): void {
    if (this.#session?.snapshot().state.status !== "playing")
      this.#tickDriver?.pause();
  }

  #publishSnapshot(
    snapshot: Snapshot<CapsuleVirusState, CapsuleVirusSchedulerPayload>,
    events: readonly DomainEvent<CapsuleVirusEvent>[],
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
    snapshot: Snapshot<CapsuleVirusState, CapsuleVirusSchedulerPayload>,
    error: string | null
  ): DerivedPresentation {
    const state = snapshot.state;
    const lifecycle: CapsuleVirusHostLifecycle =
      error !== null
        ? "error"
        : this.#suspensionReasons.size > 0
          ? "suspended"
          : "running";
    return Object.freeze({
      frame: Object.freeze({ revision: snapshot.revision, snapshot }),
      view: Object.freeze({
        lifecycle,
        revision: snapshot.revision,
        logicalTick: snapshot.logicalTick,
        virusCount: state.virusCount,
        capsuleHalves: capsuleHalfCount(state),
        status: error === null ? state.status : "error",
        error
      })
    });
  }

  #callbacksFor(
    owner: CapsuleVirusRenderer,
    generation: number
  ): Readonly<{ onIntent: (intent: CapsuleVirusRendererIntent) => void }> {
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

  #assertSessionDefinition(
    transcript: ReplayTranscript<
      CapsuleVirusState,
      CapsuleVirusCommand,
      CapsuleVirusEvent,
      CapsuleVirusSchedulerPayload
    >
  ): void {
    const initial = transcript.initialSnapshot;
    if (
      canonicalHash(createInitialCapsuleVirusState(this.#config)) !==
        canonicalHash(initial.state) ||
      canonicalHash(createRngState(this.#seed)) !==
        canonicalHash(initial.rng) ||
      canonicalHash(createInitialCapsuleVirusScheduler()) !==
        canonicalHash(initial.scheduler) ||
      initial.revision !== 0 ||
      initial.logicalTick !== 0 ||
      initial.nextSequence !== 0 ||
      initial.nextEventOrder !== 0
    )
      throw new Error(
        "Restored Capsule / Virus session has different rules defaults"
      );
  }

  #failRenderer(renderer: CapsuleVirusRenderer | null, error: unknown): void {
    if (!renderer) return;
    if (this.#renderer === renderer) this.#renderer = null;
    if (this.#mountingRenderer === renderer) this.#mountingRenderer = null;
    if (this.#replacementRenderer === renderer)
      this.#replacementRenderer = null;
    this.#disposeRenderer(renderer);
    this.#recordPresentationFailure(error);
  }

  #recordPresentationFailure(error: unknown): void {
    this.#replayPlayback?.suspend("renderer");
    const snapshot = this.#session?.snapshot();
    if (!snapshot || this.#disposed) return;
    this.#setView(
      this.#derivePresentation(snapshot, this.#errorMessage(error)).view
    );
  }

  #setAuthorityError(error: unknown): void {
    this.#setView(
      Object.freeze({
        ...emptyView("error"),
        status: "error" as const,
        error: this.#errorMessage(error)
      })
    );
  }

  #setView(view: CapsuleVirusHostView): void {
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
    ++this.#authorityGeneration;
    this.#replayPlayback?.dispose();
    this.#replayPlayback = null;
    this.#tickDriver?.dispose();
    this.#tickDriver = null;
    this.#session = null;
  }

  #releaseRenderers(): void {
    this.#replayPlayback?.suspend("renderer");
    this.#disposeRenderer(this.#renderer);
    this.#disposeRenderer(this.#mountingRenderer);
    this.#disposeRenderer(this.#replacementRenderer);
    this.#renderer = null;
    this.#mountingRenderer = null;
    this.#replacementRenderer = null;
    this.#replacementGeneration = null;
  }

  #disposeRenderer(renderer: CapsuleVirusRenderer | null): void {
    if (!renderer || this.#disposedRenderers.has(renderer)) return;
    this.#disposedRenderers.add(renderer);
    try {
      renderer.dispose();
    } catch {
      // Presentation ownership is relinquished even when cleanup fails.
    }
  }

  #assertUsable(): void {
    if (this.#disposed) throw new Error("Capsule / Virus host is disposed");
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

export type { CapsuleVirusAnimationMode } from "../../renderer/pixi";
