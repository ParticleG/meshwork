import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Text, type Ticker } from "pixi.js";
import type { DomainEvent, JsonValue, Snapshot } from "@meshwork/core";
import {
  type FallingBlocksPiece,
  type FallingBlocksSchedulerPayload
} from "../../rulesets/falling-blocks-v2";
import {
  getFallingBlocksActiveCells,
  type FallingBlocksRuntimeEvent as FallingBlocksEvent,
  type FallingBlocksRuntimeState as FallingBlocksState
} from "../../rulesets/falling-blocks-runtime";
import {
  advanceFallingBlocksEffects,
  enqueueFallingBlocksEffects,
  stageFallingBlocksEvents,
  type FallingBlocksPresentationEffect
} from "./falling-blocks-presentation";
import {
  DEFAULT_MESHWORK_RESOURCE_THEME,
  parseMeshworkResourceTheme,
  type MeshworkResourceTheme
} from "./resource-theme";
import type { FallingBlocksRenderer } from "./types";

const LOGICAL_WIDTH = 360;
const LOGICAL_HEIGHT = 720;
const MAX_SCALE = 2;

interface FallingBlocksLayers {
  readonly board: Container;
  readonly settled: Container;
  readonly active: Container;
  readonly effects: Container;
  readonly overlay: Container;
}

export class PixiFallingBlocksRenderer implements FallingBlocksRenderer {
  readonly #applicationFactory: () => Application;
  #application: Application | null = null;
  #layers: FallingBlocksLayers | null = null;
  #resizeObserver: ResizeObserver | null = null;
  readonly #theme: MeshworkResourceTheme;
  #latestSnapshot: Snapshot<
    FallingBlocksState,
    FallingBlocksSchedulerPayload
  > | null = null;
  #effects: readonly FallingBlocksPresentationEffect[] = [];
  #lastEventOrder: number | null = null;
  #tickerListener: ((ticker: Ticker) => void) | null = null;
  #suspended = false;
  #disposed = false;
  #mounted = false;
  #initialized = false;

  constructor(
    applicationFactory: () => Application = () => new Application(),
    theme: MeshworkResourceTheme = DEFAULT_MESHWORK_RESOURCE_THEME
  ) {
    this.#applicationFactory = applicationFactory;
    this.#theme = parseMeshworkResourceTheme(theme as unknown as JsonValue);
  }

  async mount(target: HTMLElement): Promise<void> {
    if (this.#disposed) throw new Error("Cannot mount a disposed renderer");
    if (this.#mounted) throw new Error("Renderer is already mounted");

    this.#mounted = true;
    const application = this.#applicationFactory();
    this.#application = application;

    try {
      await application.init({
        width: LOGICAL_WIDTH,
        height: LOGICAL_HEIGHT,
        antialias: true,
        autoDensity: true,
        background: this.#theme.palettes.fallingBlocks.background,
        resolution: Math.min(globalThis.devicePixelRatio || 1, 2)
      });
      this.#initialized = true;

      if (this.#disposed) {
        this.#teardownApplication(application);
        return;
      }

      const layers: FallingBlocksLayers = {
        board: new Container({ label: "board" }),
        settled: new Container({ label: "settled" }),
        active: new Container({ label: "active" }),
        effects: new Container({ label: "effects" }),
        overlay: new Container({ label: "overlay" })
      };
      this.#layers = layers;
      application.stage.addChild(
        layers.board,
        layers.settled,
        layers.active,
        layers.effects,
        layers.overlay
      );
      this.#drawBoard();

      const canvas = application.canvas;
      canvas.dataset.testid = "falling-blocks-canvas";
      canvas.setAttribute("aria-label", "Falling Blocks board");
      canvas.setAttribute("role", "img");
      canvas.style.display = "block";
      canvas.style.maxWidth = "100%";
      canvas.style.touchAction = "none";
      target.append(canvas);

      this.#tickerListener = ticker => this.#onTicker(ticker.deltaMS);
      application.ticker.add(this.#tickerListener);
      this.#resizeObserver = new ResizeObserver(entries => {
        const entry = entries.at(-1);
        if (entry)
          this.resize(entry.contentRect.width, entry.contentRect.height);
      });
      this.#resizeObserver.observe(target);
      this.resize(target.clientWidth, target.clientHeight);

      if (this.#latestSnapshot) this.#renderSnapshot(this.#latestSnapshot);
      this.#renderEffects();
      if (this.#suspended) application.ticker.stop();
    } catch (error) {
      try {
        this.#teardownApplication(application);
      } catch {
        this.#resizeObserver?.disconnect();
        this.#resizeObserver = null;
        this.#layers = null;
        this.#application = null;
        this.#initialized = false;
      }
      if (!this.#disposed) this.#mounted = false;
      throw error;
    }
  }

  syncSnapshot(
    snapshot: Snapshot<FallingBlocksState, FallingBlocksSchedulerPayload>
  ): void {
    if (this.#disposed) return;
    this.#latestSnapshot = snapshot;
    if (this.#layers) this.#renderSnapshot(snapshot);
  }

  consumeEvents(events: readonly DomainEvent<FallingBlocksEvent>[]): void {
    if (this.#disposed || events.length === 0) return;
    const presentation = stageFallingBlocksEvents(events, this.#lastEventOrder);
    this.#lastEventOrder = presentation.lastEventOrder;
    this.#effects = enqueueFallingBlocksEffects(
      this.#effects,
      presentation.effects
    );
    if (this.#layers) this.#renderEffects();
  }

  resize(width: number, height: number): void {
    if (this.#disposed) return;
    const application = this.#application;
    if (!application || !this.#initialized) return;
    const availableWidth = width > 0 ? width : LOGICAL_WIDTH;
    const availableHeight = height > 0 ? height : LOGICAL_HEIGHT;
    const scale = Math.min(
      MAX_SCALE,
      availableWidth / LOGICAL_WIDTH,
      availableHeight / LOGICAL_HEIGHT
    );
    const renderWidth = Math.max(1, Math.round(LOGICAL_WIDTH * scale));
    const renderHeight = Math.max(1, Math.round(LOGICAL_HEIGHT * scale));
    application.renderer.resize(renderWidth, renderHeight);
    application.stage.scale.set(
      renderWidth / LOGICAL_WIDTH,
      renderHeight / LOGICAL_HEIGHT
    );
    application.canvas.style.width = `${renderWidth}px`;
    application.canvas.style.height = `${renderHeight}px`;
  }

  suspend(): void {
    if (this.#disposed || this.#suspended) return;
    this.#suspended = true;
    if (this.#initialized) this.#application?.ticker.stop();
  }

  resume(): void {
    if (this.#disposed || !this.#suspended) return;
    this.#suspended = false;
    if (this.#initialized) this.#application?.ticker.start();
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    const application = this.#application;
    if (application && this.#initialized)
      this.#teardownApplication(application);
    this.#latestSnapshot = null;
    this.#effects = [];
  }

  #drawBoard(): void {
    const layer = this.#layers?.board;
    if (!layer) return;
    const background = new Graphics()
      .roundRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT, 8)
      .fill(this.#theme.palettes.fallingBlocks.background);
    const grid = new Graphics();
    const cellSize = LOGICAL_WIDTH / 10;
    for (let x = 0; x <= 10; x += 1) {
      grid.moveTo(x * cellSize, 0).lineTo(x * cellSize, LOGICAL_HEIGHT);
    }
    for (let y = 0; y <= 20; y += 1) {
      grid.moveTo(0, y * cellSize).lineTo(LOGICAL_WIDTH, y * cellSize);
    }
    grid.stroke({
      color: this.#theme.palettes.fallingBlocks.grid,
      width: 1,
      alpha: 0.7
    });
    layer.addChild(background, grid);
  }

  #renderSnapshot(
    snapshot: Snapshot<FallingBlocksState, FallingBlocksSchedulerPayload>
  ): void {
    const layers = this.#layers;
    if (!layers) return;
    this.#clearLayer(layers.settled);
    this.#clearLayer(layers.active);
    this.#clearLayer(layers.overlay);

    const state = snapshot.state;
    const rows = state.board.length;
    const columns = state.board[0]?.length ?? 0;
    if (rows === 0 || columns === 0) return;
    const cellSize = LOGICAL_WIDTH / columns;

    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < columns; x += 1) {
        const piece = state.board[y]?.[x];
        if (piece)
          layers.settled.addChild(this.#pieceCell(x, y, cellSize, piece));
      }
    }

    if (state.active) {
      for (const cell of getFallingBlocksActiveCells(state)) {
        layers.active.addChild(
          this.#pieceCell(cell.x, cell.y, cellSize, state.active.piece)
        );
      }
    }

    const status = new Text({
      text:
        state.status === "game-over"
          ? `Game over · ${state.score}`
          : `${state.score} · ${state.lines} lines`,
      style: {
        fill: 0xf4f7ff,
        fontFamily: "sans-serif",
        fontSize: 16,
        fontWeight: "600"
      }
    });
    status.position.set(10, 8);
    layers.overlay.addChild(status);
  }

  #pieceCell(
    x: number,
    y: number,
    cellSize: number,
    piece: FallingBlocksPiece
  ): Graphics {
    const inset = 2;
    return new Graphics()
      .roundRect(
        x * cellSize + inset,
        y * cellSize + inset,
        cellSize - inset * 2,
        cellSize - inset * 2,
        5
      )
      .fill(this.#theme.palettes.fallingBlocks.pieces[piece])
      .stroke({ color: 0xffffff, width: 1, alpha: 0.28 });
  }

  #onTicker(elapsedMs: number): void {
    if (this.#disposed || this.#suspended || this.#effects.length === 0) return;
    const previousLength = this.#effects.length;
    this.#effects = advanceFallingBlocksEffects(this.#effects, elapsedMs);
    if (this.#effects.length !== previousLength) this.#renderEffects();
    const layer = this.#layers?.effects;
    if (!layer) return;
    const remaining = Math.max(
      0,
      ...this.#effects.map(effect => effect.remainingMs)
    );
    layer.alpha = Math.min(1, remaining / 140);
  }

  #renderEffects(): void {
    const layer = this.#layers?.effects;
    if (!layer) return;
    this.#clearLayer(layer);
    layer.alpha = 1;
    const cellSize = LOGICAL_WIDTH / 10;

    for (const effect of this.#effects) {
      const highlight = new Graphics();
      if (effect.kind === "lock") {
        for (const cell of effect.cells) {
          highlight
            .roundRect(
              cell.x * cellSize + 1,
              cell.y * cellSize + 1,
              cellSize - 2,
              cellSize - 2,
              5
            )
            .stroke({
              color: this.#theme.palettes.fallingBlocks.ghost,
              width: 3,
              alpha: 0.8
            });
        }
      } else {
        for (const row of effect.rows) {
          highlight.rect(0, row * cellSize, LOGICAL_WIDTH, cellSize).fill({
            color: this.#theme.palettes.fallingBlocks.ghost,
            alpha: 0.5
          });
        }
      }
      layer.addChild(highlight);
    }
  }

  #clearLayer(layer: Container): void {
    layer.removeChildren().forEach(child => child.destroy());
  }

  #teardownApplication(application: Application): void {
    this.#resizeObserver?.disconnect();
    this.#resizeObserver = null;
    if (this.#tickerListener) {
      application.ticker.remove(this.#tickerListener);
      this.#tickerListener = null;
    }
    application.ticker.stop();
    application.stage.removeChildren();
    if (this.#layers) {
      this.#layers.board.destroy({ children: true });
      this.#layers.settled.destroy({ children: true });
      this.#layers.active.destroy({ children: true });
      this.#layers.effects.destroy({ children: true });
      this.#layers.overlay.destroy({ children: true });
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

export function createPixiFallingBlocksRenderer(
  theme: MeshworkResourceTheme = DEFAULT_MESHWORK_RESOURCE_THEME
): FallingBlocksRenderer {
  return new PixiFallingBlocksRenderer(() => new Application(), theme);
}
