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
  MICRO_TACTICS_APPROVAL,
  createInitialMicroTacticsState,
  findMovementPath,
  listEffectTargets,
  listReachableLocations,
  resolveApprovedMicroTacticsRules,
  validateMicroTacticsConfig,
  type MicroTacticsApproval,
  type MicroTacticsCommand,
  type MicroTacticsConfig,
  type MicroTacticsEffectTarget,
  type MicroTacticsEvent,
  type MicroTacticsMovementPath,
  type MicroTacticsPhase,
  type MicroTacticsReachableLocation,
  type MicroTacticsResult,
  type MicroTacticsState
} from "../../rulesets/micro-tactics";
import type {
  MicroTacticsProjectionMode,
  MicroTacticsRenderer,
  MicroTacticsRendererFactory,
  MicroTacticsRendererFrame,
  MicroTacticsRendererIntent
} from "../../renderer/pixi";
import {
  ReplayPlayback,
  type ReplayPlaybackController,
  type ReplayPlaybackSource
} from "../records/replay-playback";

export type MicroTacticsHostLifecycle =
  | "idle"
  | "starting"
  | "running"
  | "suspended"
  | "disposed"
  | "error";

export interface MicroTacticsHostView {
  readonly lifecycle: MicroTacticsHostLifecycle;
  readonly revision: number | null;
  readonly projection: MicroTacticsProjectionMode;
  readonly turnNumber: number;
  readonly activePlayerId: string | null;
  readonly phase: MicroTacticsPhase | null;
  readonly activeUnitId: string | null;
  readonly selectedEffectId: string | null;
  readonly status: "not-started" | "playing" | "finished" | "error";
  readonly result: MicroTacticsResult | null;
  readonly reachableLocations: readonly MicroTacticsReachableLocation[];
  readonly pathPreview: MicroTacticsMovementPath | null;
  readonly effectTargets: readonly MicroTacticsEffectTarget[];
  readonly error: string | null;
}

export type MicroTacticsHostViewListener = (view: MicroTacticsHostView) => void;

export type MicroTacticsSession = ReferenceSession<
  MicroTacticsState,
  MicroTacticsCommand,
  MicroTacticsEvent
>;

export interface MicroTacticsGameHostOptions {
  readonly seed?: number;
  readonly approval?: MicroTacticsApproval;
  readonly initialSession?: MicroTacticsSession;
  readonly replay?: ReplayPlaybackSource<
    MicroTacticsState,
    MicroTacticsCommand,
    MicroTacticsEvent
  >;
  readonly initialProjection?: MicroTacticsProjectionMode;
  readonly startSuspended?: boolean;
}

export const MICRO_TACTICS_DEFAULT_SEED = 0x4d54_4734;

function projectionForConfig(
  config: MicroTacticsConfig,
  requested?: MicroTacticsProjectionMode
): MicroTacticsProjectionMode {
  const projection =
    requested ??
    (config.topology.kind === "hex" ? "hex" : "square-orthographic");
  if (config.topology.kind === "hex" && projection !== "hex")
    throw new TypeError("Hex Micro Tactics requires the hex projection");
  if (
    config.topology.kind === "square" &&
    projection !== "square-orthographic" &&
    projection !== "square-isometric"
  )
    throw new TypeError("Square Micro Tactics requires a square projection");
  if (config.topology.kind === "graph")
    throw new TypeError(
      "Micro Tactics presentation does not support graph topology"
    );
  return projection;
}

function emptyView(
  projection: MicroTacticsProjectionMode,
  lifecycle: MicroTacticsHostLifecycle = "idle"
): MicroTacticsHostView {
  return Object.freeze({
    lifecycle,
    revision: null,
    projection,
    turnNumber: 0,
    activePlayerId: null,
    phase: null,
    activeUnitId: null,
    selectedEffectId: null,
    status: lifecycle === "error" ? "error" : "not-started",
    result: null,
    reachableLocations: Object.freeze([]),
    pathPreview: null,
    effectTargets: Object.freeze([]),
    error: null
  });
}

function isDataObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  return Object.values(Object.getOwnPropertyDescriptors(value)).every(
    descriptor => "value" in descriptor && descriptor.enumerable
  );
}

function hasExactKeys(
  value: Record<string, unknown>,
  expected: readonly string[]
): boolean {
  const keys = Reflect.ownKeys(value);
  return (
    keys.length === expected.length &&
    keys.every(key => typeof key === "string") &&
    expected.every(key => keys.includes(key))
  );
}

function parseRendererIntent(
  value: unknown
): MicroTacticsRendererIntent | null {
  if (!isDataObject(value)) return null;
  if (value.kind !== "location" && value.kind !== "hover-location") return null;
  if (!hasExactKeys(value, ["kind", "revision", "locationId"])) return null;
  if (
    typeof value.revision !== "number" ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 0 ||
    Object.is(value.revision, -0)
  )
    return null;
  if (
    value.kind === "location" &&
    (typeof value.locationId !== "string" || value.locationId.length === 0)
  )
    return null;
  if (
    value.kind === "hover-location" &&
    value.locationId !== null &&
    (typeof value.locationId !== "string" || value.locationId.length === 0)
  )
    return null;
  return value as unknown as MicroTacticsRendererIntent;
}

interface DerivedPresentation {
  readonly frame: MicroTacticsRendererFrame;
  readonly view: MicroTacticsHostView;
}

export class MicroTacticsGameHost {
  #rendererFactory: MicroTacticsRendererFactory;
  readonly #config: MicroTacticsConfig;
  readonly #seed: number;
  readonly #approval: MicroTacticsApproval;
  #initialSession: MicroTacticsSession | null;
  readonly #replaySource: MicroTacticsGameHostOptions["replay"];
  #replayPlayback: ReplayPlaybackController | null = null;
  readonly #listeners = new Set<MicroTacticsHostViewListener>();
  readonly #disposedRenderers = new WeakSet<MicroTacticsRenderer>();
  #session: MicroTacticsSession | null = null;
  #renderer: MicroTacticsRenderer | null = null;
  #mountingRenderer: MicroTacticsRenderer | null = null;
  #replacementRenderer: MicroTacticsRenderer | null = null;
  #target: HTMLElement | null = null;
  #projection: MicroTacticsProjectionMode;
  #selectedEffectId: string | null = null;
  #hoverLocationId: string | null = null;
  #view: MicroTacticsHostView;
  #size: Readonly<{ width: number; height: number }> | null = null;
  #replacementTail: Promise<void> = Promise.resolve();
  #generation = 0;
  #suspended: boolean;
  #disposed = false;

  constructor(
    rendererFactory: MicroTacticsRendererFactory,
    config: MicroTacticsConfig,
    options: MicroTacticsGameHostOptions = {}
  ) {
    validateMicroTacticsConfig(config);
    this.#config = freezeJson(cloneJson(config));
    this.#projection = projectionForConfig(
      this.#config,
      options.initialProjection
    );
    this.#rendererFactory = rendererFactory;
    this.#seed = options.seed ?? MICRO_TACTICS_DEFAULT_SEED;
    this.#approval = options.approval ?? MICRO_TACTICS_APPROVAL;
    this.#initialSession = options.initialSession ?? null;
    this.#replaySource = options.replay;
    this.#suspended = options.startSuspended ?? false;
    this.#view = emptyView(this.#projection);
    if (this.#initialSession)
      this.#assertSessionDefinition(this.#initialSession);
  }

  get view(): MicroTacticsHostView {
    return this.#view;
  }

  get replayPlayback(): ReplayPlaybackController | null {
    return this.#replayPlayback;
  }

  get currentSnapshot(): Snapshot<MicroTacticsState> | null {
    return this.#session?.snapshot() ?? null;
  }

  get currentTranscript(): ReplayTranscript<
    MicroTacticsState,
    MicroTacticsCommand,
    MicroTacticsEvent
  > | null {
    return this.#session?.transcript() ?? null;
  }

  subscribe(listener: MicroTacticsHostViewListener): () => void {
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
      this.#setView(emptyView(this.#projection, "starting"));
      try {
        this.#createAuthority();
      } catch (error) {
        this.#setErrorView(error);
        throw error;
      }
    }

    const generation = ++this.#generation;
    this.#releaseRenderers();
    let renderer: MicroTacticsRenderer;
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
      if (this.#size) renderer.resize(this.#size.width, this.#size.height);
      if (this.#suspended) renderer.suspend();
      const snapshot = this.#session?.snapshot();
      if (!snapshot) throw new Error("Micro Tactics authority is unavailable");
      this.#publishSnapshot(snapshot, Object.freeze([]), null);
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
    const target = this.#target;
    if (!target)
      throw new Error("Cannot restart before the host has a mount target");
    ++this.#generation;
    this.#releaseRenderers();
    this.#session = null;
    this.#selectedEffectId = null;
    this.#hoverLocationId = null;
    this.#setView(emptyView(this.#projection, "starting"));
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

  replaceRendererFactory(factory: MicroTacticsRendererFactory): Promise<void> {
    return this.#replaceRenderer(factory, this.#projection, true);
  }

  setProjection(projection: MicroTacticsProjectionMode): Promise<void> {
    this.#assertUsable();
    projectionForConfig(this.#config, projection);
    if (projection === this.#projection) return Promise.resolve();
    return this.#replaceRenderer(this.#rendererFactory, projection, false);
  }

  submitIntent(value: unknown): boolean {
    if (
      this.#disposed ||
      this.#replaySource ||
      this.#suspended ||
      this.#view.lifecycle !== "running"
    )
      return false;
    const intent = parseRendererIntent(value);
    if (!intent) return false;
    const session = this.#session;
    if (!session) return false;
    const snapshot = session.snapshot();
    if (
      intent.revision !== snapshot.revision ||
      this.#view.revision !== snapshot.revision ||
      snapshot.state.status !== "playing"
    )
      return false;
    if (intent.kind === "hover-location")
      return this.#previewPath(snapshot, intent.locationId);
    return this.#submitLocation(snapshot, intent.locationId);
  }

  selectEffect(effectId: string): boolean {
    if (
      this.#disposed ||
      this.#replaySource ||
      this.#suspended ||
      this.#view.lifecycle !== "running" ||
      typeof effectId !== "string" ||
      effectId.length === 0
    )
      return false;
    const snapshot = this.#session?.snapshot();
    if (
      !snapshot ||
      snapshot.revision !== this.#view.revision ||
      snapshot.state.phase !== "act" ||
      snapshot.state.activeUnitId === null
    )
      return false;
    const activeUnit = snapshot.state.units.find(
      unit => unit.id === snapshot.state.activeUnitId
    );
    if (!activeUnit?.effectIds.includes(effectId)) return false;
    this.#selectedEffectId = effectId;
    this.#hoverLocationId = null;
    this.#publishSnapshot(snapshot, Object.freeze([]), null);
    return true;
  }

  skipPhase(): boolean {
    if (
      this.#disposed ||
      this.#replaySource ||
      this.#suspended ||
      this.#view.lifecycle !== "running"
    )
      return false;
    const snapshot = this.#session?.snapshot();
    if (!snapshot || snapshot.revision !== this.#view.revision) return false;
    const state = snapshot.state;
    if (
      state.activePlayerId === null ||
      state.activeUnitId === null ||
      (state.phase !== "move" && state.phase !== "act")
    )
      return false;
    return this.#transition(
      snapshot,
      state.phase === "move"
        ? {
            schemaVersion: 1,
            kind: "skip-move",
            turnNumber: state.turnNumber,
            playerId: state.activePlayerId,
            unitId: state.activeUnitId
          }
        : {
            schemaVersion: 1,
            kind: "skip-act",
            turnNumber: state.turnNumber,
            playerId: state.activePlayerId,
            unitId: state.activeUnitId
          }
    );
  }

  endTurn(): boolean {
    if (
      this.#disposed ||
      this.#replaySource ||
      this.#suspended ||
      this.#view.lifecycle !== "running"
    )
      return false;
    const snapshot = this.#session?.snapshot();
    if (!snapshot || snapshot.revision !== this.#view.revision) return false;
    const state = snapshot.state;
    if (state.activePlayerId === null || state.phase !== "end-turn")
      return false;
    return this.#transition(snapshot, {
      schemaVersion: 1,
      kind: "end-turn",
      turnNumber: state.turnNumber,
      playerId: state.activePlayerId
    });
  }

  suspend(): void {
    if (this.#disposed || this.#suspended) return;
    this.#suspended = true;
    this.#replayPlayback?.suspend("host");
    try {
      this.#renderer?.suspend();
    } catch (error) {
      this.#failRenderer(this.#renderer, error);
      return;
    }
    const snapshot = this.#session?.snapshot();
    if (snapshot) this.#publishSnapshot(snapshot, Object.freeze([]), null);
  }

  resume(): void {
    if (this.#disposed || !this.#suspended) return;
    this.#suspended = false;
    this.#replayPlayback?.resume("host");
    try {
      this.#renderer?.resume();
    } catch (error) {
      this.#failRenderer(this.#renderer, error);
      return;
    }
    const snapshot = this.#session?.snapshot();
    if (snapshot) this.#publishSnapshot(snapshot, Object.freeze([]), null);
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
    this.#replayPlayback?.dispose();
    this.#replayPlayback = null;
    this.#session = null;
    this.#target = null;
    this.#listeners.clear();
    this.#setView(emptyView(this.#projection, "disposed"));
  }

  #submitLocation(
    snapshot: Snapshot<MicroTacticsState>,
    locationId: string
  ): boolean {
    const state = snapshot.state;
    const playerId = state.activePlayerId;
    if (playerId === null) return false;
    if (state.phase === "select") {
      const occupancy = state.occupancy.find(
        candidate => candidate.locationId === locationId
      );
      const unit = state.units.find(
        candidate => candidate.id === occupancy?.unitId
      );
      if (!unit || unit.status !== "living" || unit.playerId !== playerId)
        return false;
      return this.#transition(snapshot, {
        schemaVersion: 1,
        kind: "activate-unit",
        turnNumber: state.turnNumber,
        playerId,
        unitId: unit.id
      });
    }
    const unitId = state.activeUnitId;
    if (unitId === null) return false;
    const activeLocationId = state.occupancy.find(
      occupancy => occupancy.unitId === unitId
    )?.locationId;
    if (state.phase === "move") {
      if (locationId === activeLocationId) return this.skipPhase();
      const reachable = listReachableLocations(state, unitId).some(
        candidate => candidate.locationId === locationId
      );
      if (!reachable) return false;
      return this.#transition(snapshot, {
        schemaVersion: 1,
        kind: "move-unit",
        turnNumber: state.turnNumber,
        playerId,
        unitId,
        destinationId: locationId
      });
    }
    if (state.phase === "act") {
      if (locationId === activeLocationId) return this.skipPhase();
      const effectId = this.#selectedEffectId;
      if (effectId === null) return false;
      const target = listEffectTargets(state, unitId, effectId).some(
        candidate => candidate.locationId === locationId
      );
      if (!target) return false;
      return this.#transition(snapshot, {
        schemaVersion: 1,
        kind: "use-effect",
        turnNumber: state.turnNumber,
        playerId,
        unitId,
        effectId,
        targetLocationId: locationId
      });
    }
    return locationId === activeLocationId ? this.endTurn() : false;
  }

  #previewPath(
    snapshot: Snapshot<MicroTacticsState>,
    locationId: string | null
  ): boolean {
    const state = snapshot.state;
    const unitId = state.activeUnitId;
    const path =
      state.phase === "move" && unitId !== null && locationId !== null
        ? findMovementPath(state, unitId, locationId)
        : null;
    const nextHover = path === null ? null : locationId;
    if (nextHover === this.#hoverLocationId && this.#view.pathPreview === path)
      return path !== null || locationId === null;
    this.#hoverLocationId = nextHover;
    this.#publishSnapshot(snapshot, Object.freeze([]), null);
    return path !== null || locationId === null;
  }

  #transition(
    before: Snapshot<MicroTacticsState>,
    value: MicroTacticsCommand
  ): boolean {
    const session = this.#session;
    if (
      !session ||
      this.#replaySource ||
      session.snapshot().revision !== before.revision ||
      this.#view.revision !== before.revision
    )
      return false;
    const result = session.transition(command(before.nextSequence, value));
    if (!result.accepted) return false;
    this.#hoverLocationId = null;
    const snapshot = session.snapshot();
    this.#publishSnapshot(snapshot, result.events, null);
    return true;
  }

  #publishSnapshot(
    snapshot: Snapshot<MicroTacticsState>,
    events: readonly DomainEvent<MicroTacticsEvent>[],
    error: string | null
  ): void {
    if (this.#disposed) return;
    const presentation = this.#derivePresentation(snapshot, error);
    const renderer = this.#renderer;
    if (renderer) {
      try {
        renderer.consumeEvents(events);
        renderer.syncFrame(presentation.frame);
      } catch (cause) {
        this.#failRenderer(renderer, cause);
        return;
      }
    }
    this.#setView(presentation.view);
  }

  #derivePresentation(
    snapshot: Snapshot<MicroTacticsState>,
    error: string | null,
    projection = this.#projection
  ): DerivedPresentation {
    const state = snapshot.state;
    const activeUnit =
      state.activeUnitId === null
        ? undefined
        : state.units.find(unit => unit.id === state.activeUnitId);
    if (state.phase !== "act" || !activeUnit) {
      this.#selectedEffectId = null;
    } else if (
      this.#selectedEffectId === null ||
      !activeUnit.effectIds.includes(this.#selectedEffectId)
    ) {
      this.#selectedEffectId = activeUnit.effectIds[0] ?? null;
    }
    const reachableLocations =
      state.phase === "move" && state.activeUnitId !== null
        ? listReachableLocations(state, state.activeUnitId)
        : Object.freeze([]);
    const pathPreview =
      state.phase === "move" &&
      state.activeUnitId !== null &&
      this.#hoverLocationId !== null
        ? findMovementPath(state, state.activeUnitId, this.#hoverLocationId)
        : null;
    if (pathPreview === null) this.#hoverLocationId = null;
    const effectTargets =
      state.phase === "act" &&
      state.activeUnitId !== null &&
      this.#selectedEffectId !== null
        ? listEffectTargets(state, state.activeUnitId, this.#selectedEffectId)
        : Object.freeze([]);
    const lifecycle: MicroTacticsHostLifecycle = this.#suspended
      ? "suspended"
      : error === null
        ? "running"
        : "error";
    const frame: MicroTacticsRendererFrame = Object.freeze({
      revision: snapshot.revision,
      projection,
      snapshot,
      selectedEffectId: this.#selectedEffectId,
      reachableLocations,
      pathPreview,
      effectTargets
    });
    const view: MicroTacticsHostView = Object.freeze({
      lifecycle,
      revision: snapshot.revision,
      projection,
      turnNumber: state.turnNumber,
      activePlayerId: state.activePlayerId,
      phase: state.phase,
      activeUnitId: state.activeUnitId,
      selectedEffectId: this.#selectedEffectId,
      status: error === null ? state.status : "error",
      result: state.result,
      reachableLocations,
      pathPreview,
      effectTargets,
      error
    });
    return Object.freeze({ frame, view });
  }

  #replaceRenderer(
    factory: MicroTacticsRendererFactory,
    projection: MicroTacticsProjectionMode,
    updateFactory: boolean
  ): Promise<void> {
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
      const candidate = factory();
      const before = this.#session.snapshot();
      const beforeRecordCount = this.#session.transcript().records.length;
      this.#replacementRenderer = candidate;
      this.#replayPlayback?.suspend("replacement");
      try {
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
          current.hash !== before.hash ||
          this.#session.transcript().records.length !== beforeRecordCount
        )
          throw new Error("Renderer replacement changed authoritative state");
        const presentation = this.#derivePresentation(
          current,
          null,
          projection
        );
        candidate.syncFrame(presentation.frame);
        if (this.#size) candidate.resize(this.#size.width, this.#size.height);
        if (this.#suspended) candidate.suspend();
        this.#renderer = candidate;
        this.#replacementRenderer = null;
        this.#projection = projection;
        if (updateFactory) this.#rendererFactory = factory;
        this.#disposeRenderer(prior);
        this.#setView(presentation.view);
      } catch (error) {
        if (this.#replacementRenderer === candidate)
          this.#replacementRenderer = null;
        this.#disposeRenderer(candidate);
        throw error;
      } finally {
        this.#replayPlayback?.resume("replacement");
      }
    });
    this.#replacementTail = replacement.catch(() => undefined);
    return replacement;
  }

  #callbacksFor(
    owner: MicroTacticsRenderer,
    generation: number
  ): Readonly<{ onIntent: (intent: MicroTacticsRendererIntent) => void }> {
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
          this.#selectedEffectId = null;
          this.#hoverLocationId = null;
          if (remountTarget)
            void this.start(remountTarget).catch(error =>
              this.#setErrorView(error)
            );
          else
            this.#publishSnapshot(session.snapshot(), Object.freeze([]), null);
        },
        onTransition: (result, snapshot) => {
          this.#hoverLocationId = null;
          this.#publishSnapshot(snapshot, result.events, null);
        }
      });
      if (this.#suspended) this.#replayPlayback.suspend("host");
      return;
    }
    if (consumeInitial && this.#initialSession) {
      this.#session = this.#initialSession;
      this.#initialSession = null;
      return;
    }
    const rules = resolveApprovedMicroTacticsRules(this.#approval);
    this.#session = createSession({
      initialState: createInitialMicroTacticsState(this.#config),
      rng: createRngState(this.#seed),
      rules
    });
  }

  #assertSessionDefinition(session: MicroTacticsSession): void {
    const expected = createInitialMicroTacticsState(this.#config);
    const actual = session.transcript().initialSnapshot.state;
    if (canonicalHash(expected) !== canonicalHash(actual))
      throw new Error(
        "Restored Micro Tactics session has different rules defaults"
      );
  }

  #failRenderer(renderer: MicroTacticsRenderer | null, error: unknown): void {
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
          ...emptyView(this.#projection, "error"),
          status: "error" as const,
          error: message
        })
      );
      return;
    }
    this.#setView(this.#derivePresentation(snapshot, message).view);
  }

  #setView(view: MicroTacticsHostView): void {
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

  #disposeRenderer(renderer: MicroTacticsRenderer | null): void {
    if (!renderer || this.#disposedRenderers.has(renderer)) return;
    this.#disposedRenderers.add(renderer);
    try {
      renderer.dispose();
    } catch {
      // Presentation ownership is relinquished even when cleanup fails.
    }
  }

  #assertUsable(): void {
    if (this.#disposed) throw new Error("Micro Tactics host is disposed");
  }
}

export type { MicroTacticsProjectionMode } from "../../renderer/pixi";
