import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, type Ticker } from "pixi.js";
import type { DomainEvent } from "@meshwork/core";
import {
  areMatchThreeCellsAdjacent,
  createMatchThreeInputState,
  moveMatchThreeFocus,
  reduceMatchThreeInput,
  type MatchThreeInputState
} from "../../input/match-three";
import type {
  MatchThreeColor,
  MatchThreeEvent
} from "../../rulesets/match-three";
import {
  advanceMatchThreePresentation,
  convergeMatchThreePresentation,
  createMatchThreePresentation,
  enqueueMatchThreeStages,
  sampleMatchThreePieces,
  stageMatchThreeEvents,
  type MatchThreePresentation
} from "./match-three-presentation";
import { mapCanvasPointToCell } from "./pointer";
import {
  requireMatchThreeTheme,
  type MeshworkResourceTheme,
  type MeshworkResourceThemeWithMatch
} from "./resource-theme";
import type {
  BoardCoordinate,
  MatchThreeAnimationMode,
  MatchThreeRenderer,
  MatchThreeRendererCallbacks,
  MatchThreeRendererFrame,
  MatchThreeRendererIntent
} from "./types";

const LOGICAL_SIZE = 640;
const MAX_RENDER_SIZE = 960;
const MIN_RENDER_SIZE = 240;
const CELL_SIZE = LOGICAL_SIZE / 8;
const DRAG_THRESHOLD = 5;

interface MatchThreeLayers {
  readonly board: Container;
  readonly pieces: Container;
  readonly movingPieces: Container;
  readonly effects: Container;
}
interface PointerGesture {
  readonly pointerId: number;
  readonly start: BoardCoordinate;
  readonly clientX: number;
  readonly clientY: number;
  moved: boolean;
}

export class PixiMatchThreeRenderer implements MatchThreeRenderer {
  readonly #theme: MeshworkResourceThemeWithMatch;
  readonly #applicationFactory: () => Application;
  #application: Application | null = null;
  #layers: MatchThreeLayers | null = null;
  #callbacks: MatchThreeRendererCallbacks | null = null;
  #frame: MatchThreeRendererFrame | null = null;
  #presentation: MatchThreePresentation | null = null;
  #input: MatchThreeInputState = createMatchThreeInputState();
  #pointer: PointerGesture | null = null;
  #animationMode: MatchThreeAnimationMode = "full";
  #reducedMotion = false;
  #mediaQuery: MediaQueryList | null = null;
  #mediaListener: ((event: MediaQueryListEvent) => void) | null = null;
  #resizeObserver: ResizeObserver | null = null;
  #tickerListener: ((ticker: Ticker) => void) | null = null;
  #mounted = false;
  #initialized = false;
  #suspended = false;
  #disposed = false;
  #pointerDownListener: ((event: PointerEvent) => void) | null = null;
  #pointerMoveListener: ((event: PointerEvent) => void) | null = null;
  #pointerUpListener: ((event: PointerEvent) => void) | null = null;
  #pointerCancelListener: ((event: PointerEvent) => void) | null = null;
  #keyDownListener: ((event: KeyboardEvent) => void) | null = null;

  constructor(
    theme: MeshworkResourceTheme,
    applicationFactory: () => Application = () => new Application()
  ) {
    this.#theme = requireMatchThreeTheme(theme);
    this.#applicationFactory = applicationFactory;
  }

  async mount(
    target: HTMLElement,
    callbacks: MatchThreeRendererCallbacks
  ): Promise<void> {
    if (this.#disposed) throw new Error("Cannot mount a disposed renderer");
    if (this.#mounted) throw new Error("Renderer is already mounted");
    this.#mounted = true;
    this.#callbacks = callbacks;
    const application = this.#applicationFactory();
    this.#application = application;
    try {
      await application.init({
        width: LOGICAL_SIZE,
        height: LOGICAL_SIZE,
        antialias: true,
        autoDensity: true,
        background: this.#theme.palettes.matchThree.background,
        resolution: Math.min(globalThis.devicePixelRatio || 1, 2)
      });
      this.#initialized = true;
      if (this.#disposed) {
        this.#teardown(application);
        return;
      }
      const layers: MatchThreeLayers = {
        board: new Container({ label: "board" }),
        pieces: new Container({ label: "pieces" }),
        movingPieces: new Container({ label: "moving-pieces" }),
        effects: new Container({ label: "effects" })
      };
      this.#layers = layers;
      application.stage.addChild(
        layers.board,
        layers.pieces,
        layers.movingPieces,
        layers.effects
      );
      this.#drawBoard();
      const canvas = application.canvas;
      canvas.dataset.testid = "match-three-canvas";
      canvas.setAttribute("role", "application");
      canvas.setAttribute("tabindex", "0");
      canvas.style.display = "block";
      canvas.style.maxWidth = "100%";
      canvas.style.touchAction = "none";
      target.append(canvas);
      this.#installInput(canvas);
      this.#installReducedMotion();
      this.#tickerListener = ticker => this.#tick(ticker.deltaMS);
      application.ticker.add(this.#tickerListener);
      this.#resizeObserver = new ResizeObserver(entries => {
        const entry = entries.at(-1);
        if (entry)
          this.resize(entry.contentRect.width, entry.contentRect.height);
      });
      this.#resizeObserver.observe(target);
      this.resize(target.clientWidth, target.clientHeight);
      if (this.#frame) {
        this.#presentation = createMatchThreePresentation(
          this.#frame.snapshot.state.board,
          this.#presentation?.lastEventOrder ?? null
        );
        this.#render();
      }
      this.#updateAccessibleLabel();
      if (this.#suspended) application.ticker.stop();
    } catch (error) {
      this.#callbacks = null;
      if (this.#initialized) this.#teardown(application);
      else {
        if (this.#application === application) this.#application = null;
        this.#mounted = false;
      }
      throw error;
    }
  }

  syncFrame(frame: MatchThreeRendererFrame): void {
    if (this.#disposed) return;
    if (frame.revision !== frame.snapshot.revision)
      throw new Error("Renderer frame revision does not match its snapshot");
    this.#frame = frame;
    if (this.#presentation === null)
      this.#presentation = createMatchThreePresentation(
        frame.snapshot.state.board
      );
    else if (this.#presentation.queue.length === 0)
      this.#presentation = convergeMatchThreePresentation(
        this.#presentation,
        frame.snapshot.state.board
      );
    this.#updateAccessibleLabel();
    this.#render();
  }

  consumeEvents(events: readonly DomainEvent<MatchThreeEvent>[]): void {
    if (this.#disposed || events.length === 0) return;
    const lastOrder = this.#presentation?.lastEventOrder ?? null;
    const staged = stageMatchThreeEvents(events, lastOrder);
    if (this.#presentation === null) {
      const frame = this.#frame;
      if (!frame)
        throw new Error(
          "Cannot consume Match Three events before an initial frame"
        );
      this.#presentation = createMatchThreePresentation(
        frame.snapshot.state.board,
        lastOrder
      );
    }
    this.#presentation = enqueueMatchThreeStages(this.#presentation, staged);
    if (this.#effectiveMode() === "skipped")
      this.#presentation = advanceMatchThreePresentation(
        this.#presentation,
        0,
        "skipped"
      );
    this.#render();
  }

  setAnimationMode(mode: MatchThreeAnimationMode): void {
    if (this.#disposed) return;
    if (mode !== "full" && mode !== "accelerated" && mode !== "skipped")
      throw new TypeError("Unknown Match Three animation mode");
    this.#animationMode = mode;
    if (mode === "skipped") this.skipAnimations();
  }

  skipAnimations(): void {
    if (this.#disposed || this.#presentation === null) return;
    this.#presentation = this.#frame
      ? convergeMatchThreePresentation(
          this.#presentation,
          this.#frame.snapshot.state.board
        )
      : advanceMatchThreePresentation(this.#presentation, 0, "skipped");
    this.#render();
  }

  resize(width: number, height: number): void {
    if (
      this.#disposed ||
      !this.#initialized ||
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width <= 0 ||
      height <= 0
    )
      return;
    const application = this.#application;
    if (!application) return;
    const size = Math.round(
      Math.min(
        MAX_RENDER_SIZE,
        Math.max(MIN_RENDER_SIZE, Math.min(width, height))
      )
    );
    application.renderer.resize(size, size);
    application.stage.scale.set(size / LOGICAL_SIZE);
    application.canvas.style.width = `${size}px`;
    application.canvas.style.height = `${size}px`;
  }

  suspend(): void {
    if (this.#disposed || this.#suspended) return;
    this.#suspended = true;
    this.#pointer = null;
    if (this.#initialized) this.#application?.ticker.stop();
    this.#updateAccessibleLabel();
  }
  resume(): void {
    if (this.#disposed || !this.#suspended) return;
    this.#suspended = false;
    if (this.#initialized) this.#application?.ticker.start();
    this.#updateAccessibleLabel();
  }
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#callbacks = null;
    this.#pointer = null;
    const application = this.#application;
    if (application && this.#initialized) this.#teardown(application);
    this.#frame = null;
    this.#presentation = null;
  }

  #effectiveMode(): MatchThreeAnimationMode {
    return this.#reducedMotion ? "skipped" : this.#animationMode;
  }
  #tick(elapsedMs: number): void {
    if (
      this.#disposed ||
      this.#suspended ||
      this.#presentation === null ||
      this.#presentation.queue.length === 0
    )
      return;
    this.#presentation = advanceMatchThreePresentation(
      this.#presentation,
      elapsedMs,
      this.#effectiveMode()
    );
    if (this.#presentation.queue.length === 0 && this.#frame)
      this.#presentation = convergeMatchThreePresentation(
        this.#presentation,
        this.#frame.snapshot.state.board
      );
    this.#render();
  }

  #drawBoard(): void {
    const layer = this.#layers?.board;
    if (!layer) return;
    const graphics = new Graphics()
      .rect(0, 0, LOGICAL_SIZE, LOGICAL_SIZE)
      .fill(this.#theme.palettes.matchThree.background);
    for (let index = 0; index <= 8; index += 1) {
      graphics
        .moveTo(index * CELL_SIZE, 0)
        .lineTo(index * CELL_SIZE, LOGICAL_SIZE);
      graphics
        .moveTo(0, index * CELL_SIZE)
        .lineTo(LOGICAL_SIZE, index * CELL_SIZE);
    }
    graphics.stroke({ color: this.#theme.palettes.matchThree.grid, width: 2 });
    layer.addChild(graphics);
  }

  #render(): void {
    const layers = this.#layers;
    const presentation = this.#presentation;
    if (!layers || !presentation) return;
    this.#clear(layers.pieces);
    this.#clear(layers.movingPieces);
    this.#clear(layers.effects);
    const pieces = sampleMatchThreePieces(presentation);
    for (const piece of pieces.stationary)
      layers.pieces.addChild(this.#piece(piece.x, piece.y, piece.color));
    for (const piece of pieces.moving)
      layers.movingPieces.addChild(this.#piece(piece.x, piece.y, piece.color));
    const selected = this.#input.selected;
    const focused = this.#input.focused;
    const overlay = new Graphics();
    if (selected)
      overlay
        .rect(
          selected.x * CELL_SIZE + 3,
          selected.y * CELL_SIZE + 3,
          CELL_SIZE - 6,
          CELL_SIZE - 6
        )
        .stroke({ color: this.#theme.palettes.matchThree.selection, width: 5 });
    overlay
      .rect(
        focused.x * CELL_SIZE + 6,
        focused.y * CELL_SIZE + 6,
        CELL_SIZE - 12,
        CELL_SIZE - 12
      )
      .stroke({ color: this.#theme.palettes.matchThree.focus, width: 3 });
    const stage = presentation.queue[0];
    if (stage) {
      const progress =
        stage.durationMs === 0
          ? 1
          : Math.min(1, presentation.elapsedMs / stage.durationMs);
      if (stage.kind === "clear")
        for (const cell of stage.cells)
          overlay
            .circle(
              (cell.x + 0.5) * CELL_SIZE,
              (cell.y + 0.5) * CELL_SIZE,
              CELL_SIZE * (0.48 - progress * 0.2)
            )
            .stroke({
              color: this.#theme.palettes.matchThree.clear,
              width: 5,
              alpha: 1 - progress * 0.5
            });
      else if (stage.kind === "shuffle")
        overlay.rect(0, 0, LOGICAL_SIZE, LOGICAL_SIZE).fill({
          color: this.#theme.palettes.matchThree.shuffle,
          alpha: 0.12 + progress * 0.18
        });
      else if (stage.kind === "finish")
        overlay.rect(0, 0, LOGICAL_SIZE, LOGICAL_SIZE).fill({
          color: this.#theme.palettes.matchThree.selection,
          alpha: 0.08 + progress * 0.2
        });
    }
    layers.effects.addChild(overlay);
  }

  #piece(x: number, y: number, color: MatchThreeColor): Graphics {
    return new Graphics()
      .circle((x + 0.5) * CELL_SIZE, (y + 0.5) * CELL_SIZE, CELL_SIZE * 0.36)
      .fill(this.#theme.palettes.matchThree.pieces[color])
      .stroke({
        color: this.#theme.palettes.matchThree.grid,
        width: 2,
        alpha: 0.55
      });
  }
  #clear(layer: Container): void {
    layer.removeChildren().forEach(child => child.destroy());
  }

  #installInput(canvas: HTMLCanvasElement): void {
    this.#pointerDownListener = event => {
      if (!this.#canInput() || event.button !== 0) return;
      const cell = this.#cellAt(canvas, event);
      if (!cell) return;
      this.#pointer = {
        pointerId: event.pointerId,
        start: cell,
        clientX: event.clientX,
        clientY: event.clientY,
        moved: false
      };
      canvas.setPointerCapture(event.pointerId);
      canvas.focus();
      event.preventDefault();
    };
    this.#pointerMoveListener = event => {
      if (!this.#pointer || event.pointerId !== this.#pointer.pointerId) return;
      if (
        Math.hypot(
          event.clientX - this.#pointer.clientX,
          event.clientY - this.#pointer.clientY
        ) >= DRAG_THRESHOLD
      )
        this.#pointer.moved = true;
    };
    this.#pointerUpListener = event => {
      const gesture = this.#pointer;
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      this.#pointer = null;
      try {
        canvas.releasePointerCapture(event.pointerId);
      } catch {}
      if (!this.#canInput()) return;
      const end = this.#cellAt(canvas, event);
      if (!end) return;
      event.preventDefault();
      if (gesture.moved && areMatchThreeCellsAdjacent(gesture.start, end)) {
        const cleared = reduceMatchThreeInput(this.#input, {
          kind: "cancel"
        }).state;
        this.#input = reduceMatchThreeInput(cleared, {
          kind: "focus",
          coordinate: end
        }).state;
        this.#emitSwap(gesture.start, end);
        this.#updateAccessibleLabel();
        this.#render();
      } else if (!gesture.moved) this.#activate(end);
    };
    this.#pointerCancelListener = event => {
      if (this.#pointer?.pointerId !== event.pointerId) return;
      this.#pointer = null;
      try {
        canvas.releasePointerCapture(event.pointerId);
      } catch {}
    };
    this.#keyDownListener = event => {
      if (!this.#canInput()) return;
      const moved = moveMatchThreeFocus(this.#input.focused, event.key);
      if (moved) {
        event.preventDefault();
        this.#input = reduceMatchThreeInput(this.#input, {
          kind: "focus",
          coordinate: moved
        }).state;
        this.#updateAccessibleLabel();
        this.#render();
        return;
      }
      if (
        event.key === "Enter" ||
        event.key === " " ||
        event.code === "Space"
      ) {
        event.preventDefault();
        this.#activate(this.#input.focused);
      } else if (event.key === "Escape") {
        event.preventDefault();
        this.#input = reduceMatchThreeInput(this.#input, {
          kind: "cancel"
        }).state;
        this.#updateAccessibleLabel();
        this.#render();
      }
    };
    canvas.addEventListener("pointerdown", this.#pointerDownListener);
    canvas.addEventListener("pointermove", this.#pointerMoveListener);
    canvas.addEventListener("pointerup", this.#pointerUpListener);
    canvas.addEventListener("pointercancel", this.#pointerCancelListener);
    canvas.addEventListener("keydown", this.#keyDownListener);
  }

  #removeInput(canvas: HTMLCanvasElement): void {
    if (this.#pointerDownListener)
      canvas.removeEventListener("pointerdown", this.#pointerDownListener);
    if (this.#pointerMoveListener)
      canvas.removeEventListener("pointermove", this.#pointerMoveListener);
    if (this.#pointerUpListener)
      canvas.removeEventListener("pointerup", this.#pointerUpListener);
    if (this.#pointerCancelListener)
      canvas.removeEventListener("pointercancel", this.#pointerCancelListener);
    if (this.#keyDownListener)
      canvas.removeEventListener("keydown", this.#keyDownListener);
    this.#pointerDownListener =
      this.#pointerMoveListener =
      this.#pointerUpListener =
      this.#pointerCancelListener =
        null;
    this.#keyDownListener = null;
  }
  #cellAt(
    canvas: HTMLCanvasElement,
    event: Pick<PointerEvent, "clientX" | "clientY">
  ): BoardCoordinate | null {
    const bounds = canvas.getBoundingClientRect();
    return mapCanvasPointToCell(event, {
      left: bounds.left,
      top: bounds.top,
      width: bounds.width,
      height: bounds.height
    });
  }
  #activate(cell: BoardCoordinate): void {
    const result = reduceMatchThreeInput(this.#input, {
      kind: "activate",
      coordinate: cell
    });
    this.#input = result.state;
    if (result.swap) this.#emitSwap(result.swap.from, result.swap.to);
    this.#updateAccessibleLabel();
    this.#render();
  }
  #emitSwap(from: BoardCoordinate, to: BoardCoordinate): void {
    const frame = this.#frame;
    const callback = this.#callbacks?.onIntent;
    if (!frame || !callback || !areMatchThreeCellsAdjacent(from, to)) return;
    const intent: MatchThreeRendererIntent = Object.freeze({
      kind: "swap",
      revision: frame.revision,
      from: Object.freeze({ ...from }),
      to: Object.freeze({ ...to })
    });
    callback(intent);
  }
  #canInput(): boolean {
    return (
      !this.#disposed &&
      !this.#suspended &&
      this.#frame?.snapshot.state.status === "playing" &&
      this.#callbacks !== null
    );
  }

  #updateAccessibleLabel(): void {
    const canvas = this.#application?.canvas;
    if (!canvas) return;
    const state = this.#frame?.snapshot.state;
    const interactive = !this.#suspended && state?.status === "playing";
    canvas.setAttribute("role", interactive ? "application" : "img");
    canvas.setAttribute("tabindex", interactive ? "0" : "-1");
    if (!interactive) {
      const mode =
        state?.status === "finished" ? "finished" : "read-only or suspended";
      canvas.setAttribute(
        "aria-label",
        `Match Three board, ${mode}. Score ${state?.score ?? 0}. ${state?.movesRemaining ?? 0} moves remaining. Status ${state?.status ?? "not started"}. Interaction is unavailable.`
      );
      return;
    }
    const focus = this.#input.focused;
    const color = state?.board[focus.y]?.[focus.x] ?? "unknown";
    const selected = this.#input.selected
      ? ` Selected cell ${this.#input.selected.x + 1}, ${this.#input.selected.y + 1}.`
      : "";
    canvas.setAttribute(
      "aria-label",
      `Match Three board. Focused cell ${focus.x + 1}, ${focus.y + 1}, ${color}. Score ${state?.score ?? 0}. ${state?.movesRemaining ?? 0} moves remaining. Status ${state?.status ?? "not started"}.${selected} Use arrow keys to move, Enter or Space to select and swap, Escape to cancel.`
    );
  }

  #installReducedMotion(): void {
    if (typeof globalThis.matchMedia !== "function") return;
    const query = globalThis.matchMedia("(prefers-reduced-motion: reduce)");
    this.#mediaQuery = query;
    this.#reducedMotion = query.matches;
    this.#mediaListener = event => {
      this.#reducedMotion = event.matches;
      if (event.matches) this.skipAnimations();
    };
    query.addEventListener("change", this.#mediaListener);
    if (this.#reducedMotion) this.skipAnimations();
  }
  #removeReducedMotion(): void {
    if (this.#mediaQuery && this.#mediaListener)
      this.#mediaQuery.removeEventListener("change", this.#mediaListener);
    this.#mediaQuery = null;
    this.#mediaListener = null;
  }

  #teardown(application: Application): void {
    this.#resizeObserver?.disconnect();
    this.#resizeObserver = null;
    this.#removeReducedMotion();
    this.#removeInput(application.canvas);
    if (this.#tickerListener) {
      application.ticker.remove(this.#tickerListener);
      this.#tickerListener = null;
    }
    application.ticker.stop();
    application.stage.removeChildren();
    if (this.#layers) {
      this.#layers.board.destroy({ children: true });
      this.#layers.pieces.destroy({ children: true });
      this.#layers.movingPieces.destroy({ children: true });
      this.#layers.effects.destroy({ children: true });
      this.#layers = null;
    }
    application.destroy(
      { removeView: true },
      { children: false, texture: true, textureSource: true }
    );
    if (this.#application === application) this.#application = null;
    this.#initialized = false;
    this.#mounted = false;
  }
}

export function createMatchThreePixiRenderer(
  theme: MeshworkResourceTheme
): MatchThreeRenderer {
  return new PixiMatchThreeRenderer(theme);
}
