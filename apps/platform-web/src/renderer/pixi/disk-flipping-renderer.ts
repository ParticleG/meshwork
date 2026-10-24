import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Text } from "pixi.js";
import type { DomainEvent, JsonValue, Snapshot } from "@meshwork/core";
import type {
  DiskFlippingEvent,
  DiskFlippingState
} from "../../rulesets/disk-flipping";
import { mapCanvasPointToCell } from "./pointer";
import { stageDiskFlippingEvents } from "./disk-flipping-presentation";
import {
  DEFAULT_MESHWORK_RESOURCE_THEME,
  parseMeshworkResourceTheme,
  type MeshworkResourceTheme
} from "./resource-theme";
import type {
  DiskFlippingRenderer,
  DiskFlippingRendererCallbacks
} from "./types";

const LOGICAL_SIZE = 640;
const CELL_SIZE = LOGICAL_SIZE / 8;
const MIN_RENDER_SIZE = 240;
const MAX_RENDER_SIZE = 960;

export class PixiDiskFlippingRenderer implements DiskFlippingRenderer {
  readonly #application = new Application();
  readonly #boardLayer = new Container({ label: "board" });
  readonly #entityLayer = new Container({ label: "entities" });
  readonly #effectLayer = new Container({ label: "effects" });
  readonly #overlayLayer = new Container({ label: "overlay" });
  readonly #theme: MeshworkResourceTheme;
  #callbacks: DiskFlippingRendererCallbacks | null = null;
  #resizeObserver: ResizeObserver | null = null;
  #pointerListener: ((event: PointerEvent) => void) | null = null;
  #lastEventOrder: number | null = null;
  #mounted = false;
  #initialized = false;
  #disposed = false;

  constructor(theme: MeshworkResourceTheme = DEFAULT_MESHWORK_RESOURCE_THEME) {
    this.#theme = parseMeshworkResourceTheme(theme as unknown as JsonValue);
  }

  async mount(
    target: HTMLElement,
    callbacks: DiskFlippingRendererCallbacks
  ): Promise<void> {
    if (this.#disposed) throw new Error("Cannot mount a disposed renderer");
    if (this.#mounted) throw new Error("Renderer is already mounted");
    this.#mounted = true;
    this.#callbacks = callbacks;

    await this.#application.init({
      width: LOGICAL_SIZE,
      height: LOGICAL_SIZE,
      antialias: true,
      background: this.#theme.palettes.diskFlipping.board,
      autoDensity: true,
      resolution: Math.min(globalThis.devicePixelRatio || 1, 2)
    });
    this.#initialized = true;

    if (this.#disposed) {
      this.#application.destroy(
        { removeView: true },
        { children: true, texture: true, textureSource: true }
      );
      return;
    }

    const canvas = this.#application.canvas;
    canvas.dataset.testid = "disk-flipping-canvas";
    canvas.setAttribute("aria-label", "Disk Flipping board");
    canvas.setAttribute("role", "application");
    canvas.style.display = "block";
    canvas.style.maxWidth = "100%";
    canvas.style.touchAction = "none";
    target.append(canvas);

    this.#application.stage.addChild(
      this.#boardLayer,
      this.#entityLayer,
      this.#effectLayer,
      this.#overlayLayer
    );
    this.#drawBoard();

    this.#pointerListener = event => {
      if (this.#disposed || !this.#callbacks) return;
      const coordinate = mapCanvasPointToCell(
        event,
        canvas.getBoundingClientRect()
      );
      if (coordinate) this.#callbacks.onCell(coordinate);
    };
    canvas.addEventListener("pointerdown", this.#pointerListener);

    this.#resizeObserver = new ResizeObserver(entries => {
      const entry = entries.at(-1);
      if (entry) this.resize(entry.contentRect.width, entry.contentRect.height);
    });
    this.#resizeObserver.observe(target);
    this.resize(target.clientWidth, target.clientHeight);
  }

  syncSnapshot(snapshot: Snapshot<DiskFlippingState>): void {
    if (this.#disposed) return;
    this.#entityLayer.removeChildren().forEach(child => child.destroy());
    const state = snapshot.state;
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        const cell = state.board[y]?.[x];
        if (!cell) continue;
        const disk = new Graphics()
          .circle(
            x * CELL_SIZE + CELL_SIZE / 2,
            y * CELL_SIZE + CELL_SIZE / 2,
            CELL_SIZE * 0.38
          )
          .fill(
            cell === "dark"
              ? this.#theme.palettes.diskFlipping.darkDisk
              : this.#theme.palettes.diskFlipping.lightDisk
          );
        disk.stroke({
          color:
            cell === "dark"
              ? this.#theme.palettes.diskFlipping.grid
              : this.#theme.palettes.diskFlipping.grid,
          width: 2
        });
        this.#entityLayer.addChild(disk);
      }
    }

    this.#overlayLayer.removeChildren().forEach(child => child.destroy());
    const status = new Text({
      text:
        state.status === "finished"
          ? "Finished"
          : `${state.activePlayer === "dark" ? "Dark" : "Light"} to move`,
      style: { fill: 0xffffff, fontFamily: "sans-serif", fontSize: 18 }
    });
    status.position.set(10, 8);
    this.#overlayLayer.addChild(status);
  }

  consumeEvents(events: readonly DomainEvent<DiskFlippingEvent>[]): void {
    if (this.#disposed || events.length === 0) return;
    const presentation = stageDiskFlippingEvents(events, this.#lastEventOrder);

    const highlight =
      presentation.flippedCells.length > 0 ? new Graphics() : null;
    for (const cell of presentation.flippedCells) {
      highlight!
        .rect(
          cell.x * CELL_SIZE + 4,
          cell.y * CELL_SIZE + 4,
          CELL_SIZE - 8,
          CELL_SIZE - 8
        )
        .stroke({
          color: this.#theme.palettes.diskFlipping.legalMove,
          width: 4,
          alpha: 0.9
        });
    }

    this.#effectLayer.removeChildren().forEach(child => child.destroy());
    if (highlight) this.#effectLayer.addChild(highlight);
    this.#lastEventOrder = presentation.lastEventOrder;
  }

  resize(width: number, height: number): void {
    if (this.#disposed || !this.#initialized) return;
    const availableHeight = height > 0 ? height : width;
    const measured = Math.min(width, availableHeight);
    const size = Math.round(
      Math.min(
        MAX_RENDER_SIZE,
        Math.max(MIN_RENDER_SIZE, measured || MIN_RENDER_SIZE)
      )
    );
    this.#application.renderer.resize(size, size);
    this.#application.stage.scale.set(size / LOGICAL_SIZE);
    this.#application.canvas.style.width = `${size}px`;
    this.#application.canvas.style.height = `${size}px`;
  }

  suspend(): void {
    if (!this.#disposed && this.#initialized) this.#application.ticker.stop();
  }

  resume(): void {
    if (!this.#disposed && this.#initialized) this.#application.ticker.start();
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#callbacks = null;
    this.#resizeObserver?.disconnect();
    this.#resizeObserver = null;
    if (!this.#initialized) return;

    const canvas = this.#application.canvas;
    if (this.#pointerListener) {
      canvas.removeEventListener("pointerdown", this.#pointerListener);
      this.#pointerListener = null;
    }
    this.#application.ticker.stop();
    this.#application.stage.removeChildren();
    this.#boardLayer.destroy({ children: true });
    this.#entityLayer.destroy({ children: true });
    this.#effectLayer.destroy({ children: true });
    this.#overlayLayer.destroy({ children: true });
    this.#application.destroy(
      { removeView: true },
      { children: false, texture: true, textureSource: true }
    );
  }

  #drawBoard(): void {
    const board = new Graphics()
      .rect(0, 0, LOGICAL_SIZE, LOGICAL_SIZE)
      .fill(this.#theme.palettes.diskFlipping.board);
    for (let index = 0; index <= 8; index += 1) {
      const offset = index * CELL_SIZE;
      board
        .moveTo(offset, 0)
        .lineTo(offset, LOGICAL_SIZE)
        .moveTo(0, offset)
        .lineTo(LOGICAL_SIZE, offset);
    }
    board.stroke({ color: this.#theme.palettes.diskFlipping.grid, width: 2 });
    this.#boardLayer.addChild(board);
  }
}

export function createPixiDiskFlippingRenderer(
  theme: MeshworkResourceTheme = DEFAULT_MESHWORK_RESOURCE_THEME
): DiskFlippingRenderer {
  return new PixiDiskFlippingRenderer(theme);
}
