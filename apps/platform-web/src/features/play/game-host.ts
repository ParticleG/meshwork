import {
  command,
  createRngState,
  createSession,
  type ReferenceSession,
  type ReplayTranscript,
  type Snapshot
} from "@meshwork/core";
import {
  DISK_FLIPPING_APPROVAL,
  createInitialDiskFlippingState,
  createPlacementCommand,
  listLegalMoves,
  resolveDiskFlippingRules,
  type DiskFlippingCommand,
  type DiskFlippingEvent,
  type DiskFlippingResult,
  type DiskFlippingState
} from "../../rulesets/disk-flipping";
import type {
  DiskFlippingRenderer,
  DiskFlippingRendererFactory
} from "../../renderer/pixi";
import {
  ReplayPlayback,
  type ReplayPlaybackController,
  type ReplayPlaybackSource
} from "../records/replay-playback";

export type GameHostLifecycle =
  | "idle"
  | "starting"
  | "running"
  | "suspended"
  | "error";

export interface GameHostView {
  readonly lifecycle: GameHostLifecycle;
  readonly revision: number | null;
  readonly activePlayer: "dark" | "light" | null;
  readonly darkScore: number;
  readonly lightScore: number;
  readonly status: "not-started" | "playing" | "finished" | "error";
  readonly result: DiskFlippingResult | null;
  readonly legalMoves: readonly { readonly x: number; readonly y: number }[];
  readonly error: string | null;
}

export type GameHostViewListener = (view: GameHostView) => void;

export type DiskFlippingSession = ReferenceSession<
  DiskFlippingState,
  DiskFlippingCommand,
  DiskFlippingEvent
>;

export interface DiskFlippingGameHostOptions {
  readonly seed?: number;
  readonly initialSession?: DiskFlippingSession;
  readonly replay?: ReplayPlaybackSource<
    DiskFlippingState,
    DiskFlippingCommand,
    DiskFlippingEvent
  >;
}

const IDLE_VIEW: GameHostView = Object.freeze({
  lifecycle: "idle",
  revision: null,
  activePlayer: null,
  darkScore: 0,
  lightScore: 0,
  status: "not-started",
  result: null,
  legalMoves: Object.freeze([]),
  error: null
});

export const DISK_FLIPPING_DEFAULT_SEED = 0x4d45_5348;

export class DiskFlippingGameHost {
  #rendererFactory: DiskFlippingRendererFactory;
  readonly #options: Required<Pick<DiskFlippingGameHostOptions, "seed">>;
  #initialSession: DiskFlippingSession | null;
  readonly #replaySource: DiskFlippingGameHostOptions["replay"];
  #replayPlayback: ReplayPlaybackController | null = null;
  readonly #listeners = new Set<GameHostViewListener>();
  #renderer: DiskFlippingRenderer | null = null;
  #replacementRenderer: DiskFlippingRenderer | null = null;
  readonly #disposedRenderers = new WeakSet<DiskFlippingRenderer>();
  #session: DiskFlippingSession | null = null;
  #target: HTMLElement | null = null;
  #abortController: AbortController | null = null;
  #generation = 0;
  #inputTail: Promise<void> = Promise.resolve();
  #view: GameHostView = IDLE_VIEW;
  #suspended = false;

  constructor(
    rendererFactory: DiskFlippingRendererFactory,
    options: DiskFlippingGameHostOptions = {}
  ) {
    this.#rendererFactory = rendererFactory;
    this.#options = {
      seed: options.seed ?? DISK_FLIPPING_DEFAULT_SEED
    };
    this.#initialSession = options.initialSession ?? null;
    this.#replaySource = options.replay;
  }

  get view(): GameHostView {
    return this.#view;
  }

  get replayPlayback(): ReplayPlaybackController | null {
    return this.#replayPlayback;
  }

  get currentSnapshot(): Snapshot<DiskFlippingState> | null {
    return this.#session?.snapshot() ?? null;
  }

  get currentTranscript(): ReplayTranscript<
    DiskFlippingState,
    DiskFlippingCommand,
    DiskFlippingEvent
  > | null {
    return this.#session?.transcript() ?? null;
  }

  subscribe(listener: GameHostViewListener): () => void {
    this.#listeners.add(listener);
    try {
      listener(this.#view);
    } catch {
      this.#listeners.delete(listener);
    }
    return () => this.#listeners.delete(listener);
  }

  async start(target: HTMLElement): Promise<void> {
    this.#releaseRenderers();
    const generation = ++this.#generation;
    const abortController = new AbortController();
    this.#abortController = abortController;
    this.#target = target;
    this.#setView({ ...IDLE_VIEW, lifecycle: "starting" });

    let renderer: DiskFlippingRenderer | null = null;
    try {
      if (!this.#session) this.#createAuthority();
      const session = this.#session;
      if (!session) throw new Error("Disk-flipping authority was not created");
      renderer = this.#rendererFactory();
      this.#renderer = renderer;
      await renderer.mount(target, {
        onCell: coordinate => {
          if (
            this.#generation !== generation ||
            abortController.signal.aborted ||
            this.#renderer !== renderer ||
            this.#view.lifecycle !== "running"
          ) {
            return;
          }
          const displayedRevision = this.#view.revision;
          this.#inputTail = this.#inputTail
            .then(() =>
              this.#submitPlacement(
                coordinate.x,
                coordinate.y,
                displayedRevision,
                generation,
                abortController.signal
              )
            )
            .catch(error => {
              this.#handlePresentationFailure(error, generation);
            });
        }
      });

      if (
        this.#generation !== generation ||
        abortController.signal.aborted ||
        this.#renderer !== renderer
      ) {
        this.#disposeRenderer(renderer);
        return;
      }
      renderer.syncSnapshot(session.snapshot());
      if (this.#suspended) renderer.suspend();
      this.#publishSnapshot();
      this.#replayPlayback?.start();
      this.#replayPlayback?.resume("renderer");
    } catch (error) {
      if (this.#generation !== generation || abortController.signal.aborted) {
        this.#disposeRenderer(renderer);
        return;
      }
      this.#handlePresentationFailure(error, generation);
      throw error;
    }
  }

  async restart(): Promise<void> {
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
    this.#createAuthority(false);
    await this.start(target);
  }

  replaceRendererFactory(factory: DiskFlippingRendererFactory): Promise<void> {
    const generation = this.#generation;
    const target = this.#target;
    if (!target || !this.#session || !this.#renderer)
      return Promise.reject(
        new Error("Cannot replace the renderer before the host is running")
      );

    const replacement = this.#inputTail.then(async () => {
      if (
        generation !== this.#generation ||
        !this.#session ||
        !this.#renderer ||
        this.#target !== target
      ) {
        throw new Error("Renderer replacement lost host ownership");
      }
      const prior = this.#renderer;
      this.#replayPlayback?.suspend("replacement");
      let candidate: DiskFlippingRenderer | null = null;
      try {
        candidate = factory();
        this.#replacementRenderer = candidate;
        await candidate.mount(target, {
          onCell: coordinate => {
            if (
              generation !== this.#generation ||
              this.#renderer !== candidate ||
              this.#view.lifecycle !== "running"
            ) {
              return;
            }
            const displayedRevision = this.#view.revision;
            const signal = this.#abortController?.signal;
            if (!signal) return;
            this.#inputTail = this.#inputTail
              .then(() =>
                this.#submitPlacement(
                  coordinate.x,
                  coordinate.y,
                  displayedRevision,
                  generation,
                  signal
                )
              )
              .catch(error => {
                this.#handlePresentationFailure(error, generation);
              });
          }
        });
        if (
          generation !== this.#generation ||
          this.#replacementRenderer !== candidate ||
          this.#renderer !== prior ||
          !this.#session
        ) {
          throw new Error("Renderer replacement lost host ownership");
        }
        candidate.syncSnapshot(this.#session.snapshot());
        if (this.#suspended) candidate.suspend();
        this.#renderer = candidate;
        this.#replacementRenderer = null;
        this.#rendererFactory = factory;
        this.#disposeRenderer(prior);
      } catch (error) {
        if (this.#replacementRenderer === candidate)
          this.#replacementRenderer = null;
        this.#disposeRenderer(candidate);
        throw error;
      } finally {
        this.#replayPlayback?.resume("replacement");
      }
    });
    this.#inputTail = replacement.catch(() => undefined);
    return replacement;
  }

  suspend(): void {
    if (this.#suspended) return;
    this.#suspended = true;
    this.#replayPlayback?.suspend("host");
    if (this.#view.lifecycle !== "running") return;
    const generation = this.#generation;
    try {
      this.#renderer?.suspend();
      this.#publishSnapshot();
    } catch (error) {
      this.#handlePresentationFailure(error, generation);
    }
  }

  resume(): void {
    if (!this.#suspended) return;
    this.#suspended = false;
    this.#replayPlayback?.resume("host");
    if (this.#view.lifecycle !== "suspended") return;
    const generation = this.#generation;
    try {
      this.#renderer?.resume();
      this.#publishSnapshot();
    } catch (error) {
      this.#handlePresentationFailure(error, generation);
    }
  }

  unload(): void {
    ++this.#generation;
    this.#releaseOwnedResources();
    this.#target = null;
    this.#suspended = false;
    this.#setView(IDLE_VIEW);
  }

  async #submitPlacement(
    x: number,
    y: number,
    displayedRevision: number | null,
    generation: number,
    signal: AbortSignal
  ): Promise<void> {
    if (this.#replaySource || signal.aborted || generation !== this.#generation)
      return;
    const session = this.#session;
    const renderer = this.#renderer;
    if (!session || !renderer || this.#view.lifecycle !== "running") return;
    const before = session.snapshot();
    if (displayedRevision === null || before.revision !== displayedRevision)
      return;
    const player = before.state.activePlayer;
    if (!player) return;

    const input = command(
      before.nextSequence,
      createPlacementCommand(player, x, y)
    );
    const transition = session.transition(input);
    if (signal.aborted || generation !== this.#generation) return;
    const snapshot = session.snapshot();
    renderer.consumeEvents(transition.events);
    renderer.syncSnapshot(snapshot);
    this.#publishSnapshot();
  }

  #publishSnapshot(): void {
    const snapshot = this.#session?.snapshot();
    if (!snapshot) return;
    this.#setView(
      this.#snapshotView(
        snapshot,
        this.#suspended ? "suspended" : "running",
        null
      )
    );
  }

  #snapshotView(
    snapshot: Snapshot<DiskFlippingState>,
    lifecycle: "running" | "suspended" | "error",
    error: string | null
  ): GameHostView {
    let darkScore = 0;
    let lightScore = 0;
    for (const row of snapshot.state.board) {
      for (const cell of row) {
        if (cell === "dark") darkScore += 1;
        if (cell === "light") lightScore += 1;
      }
    }
    const legalMoves = listLegalMoves(snapshot.state).map(move =>
      Object.freeze({ x: move.x, y: move.y })
    );
    return Object.freeze({
      lifecycle,
      revision: snapshot.revision,
      activePlayer: snapshot.state.activePlayer,
      darkScore,
      lightScore,
      status: lifecycle === "error" ? "error" : snapshot.state.status,
      result: snapshot.state.result,
      legalMoves: Object.freeze(legalMoves),
      error
    });
  }

  #setView(view: GameHostView): void {
    this.#view = Object.freeze(view);
    for (const listener of this.#listeners) {
      try {
        listener(this.#view);
      } catch {
        this.#listeners.delete(listener);
      }
    }
  }

  #handlePresentationFailure(error: unknown, generation: number): void {
    if (generation !== this.#generation) return;
    this.#replayPlayback?.suspend("renderer");
    let snapshot: Snapshot<DiskFlippingState> | null = null;
    try {
      snapshot = this.#session?.snapshot() ?? null;
    } catch {
      // The last published view remains the safest serializable fallback.
    }
    ++this.#generation;
    this.#releaseRenderers();
    const message = this.#errorMessage(error);
    let errorView: GameHostView = {
      ...this.#view,
      lifecycle: "error",
      status: "error",
      error: message
    };
    if (snapshot) {
      try {
        errorView = this.#snapshotView(snapshot, "error", message);
      } catch {
        errorView = { ...errorView, revision: snapshot.revision };
      }
    }
    this.#setView(errorView);
  }

  #errorMessage(error: unknown): string {
    try {
      return error instanceof Error ? error.message : String(error);
    } catch {
      return "Presentation failed";
    }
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
              this.#handlePresentationFailure(error, this.#generation)
            );
          else this.#publishSnapshot();
        },
        onTransition: (result, snapshot) => {
          this.#renderer?.consumeEvents(result.events);
          this.#renderer?.syncSnapshot(snapshot);
          this.#setView(
            this.#snapshotView(
              snapshot,
              this.#suspended ? "suspended" : "running",
              null
            )
          );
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
    const rules = resolveDiskFlippingRules(DISK_FLIPPING_APPROVAL);
    this.#session = createSession({
      initialState: createInitialDiskFlippingState(),
      rng: createRngState(this.#options.seed),
      rules
    });
  }
  #disposeRenderer(renderer: DiskFlippingRenderer | null): void {
    if (!renderer || this.#disposedRenderers.has(renderer)) return;
    this.#disposedRenderers.add(renderer);
    try {
      renderer.dispose();
    } catch {
      // Disposal is best-effort after presentation ownership has been revoked.
    }
  }

  #releaseRenderers(): void {
    this.#replayPlayback?.suspend("renderer");
    this.#abortController?.abort();
    this.#abortController = null;
    this.#disposeRenderer(this.#renderer);
    this.#disposeRenderer(this.#replacementRenderer);
    this.#renderer = null;
    this.#replacementRenderer = null;
    this.#inputTail = Promise.resolve();
  }

  #releaseOwnedResources(): void {
    this.#releaseRenderers();
    this.#replayPlayback?.dispose();
    this.#replayPlayback = null;
    this.#session = null;
  }
}
