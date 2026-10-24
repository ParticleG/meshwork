import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, type Ticker } from "pixi.js";
import type { DomainEvent } from "@meshwork/core";
import {
  mapCapsuleVirusGamepadSnapshot,
  mapCapsuleVirusKeyboardCode,
  type CapsuleVirusGamepadSnapshot
} from "../../input/capsule-virus";
import type {
  CapsuleVirusColor,
  CapsuleVirusCommand,
  CapsuleVirusEvent,
  CapsuleVirusState
} from "../../rulesets/capsule-virus";
import {
  advanceCapsuleVirusPresentation,
  convergeCapsuleVirusPresentation,
  createCapsuleVirusPresentation,
  enqueueCapsuleVirusStages,
  stageCapsuleVirusEvents,
  type CapsuleVirusPresentation
} from "./capsule-virus-presentation";
import {
  requireCapsuleVirusTheme,
  type MeshworkResourceTheme,
  type MeshworkResourceThemeV4
} from "./resource-theme";
import type {
  CapsuleVirusAnimationMode,
  CapsuleVirusRenderer,
  CapsuleVirusRendererCallbacks,
  CapsuleVirusRendererFrame,
  CapsuleVirusRendererIntent
} from "./types";

const BOARD_WIDTH = 8;
const BOARD_HEIGHT = 16;
const CELL_SIZE = 48;
const LOGICAL_WIDTH = BOARD_WIDTH * CELL_SIZE;
const LOGICAL_HEIGHT = BOARD_HEIGHT * CELL_SIZE;
const MAX_RENDER_WIDTH = 768;

interface CapsuleVirusLayers {
  readonly board: Container;
  readonly pieces: Container;
  readonly effects: Container;
}
const EMPTY_GAMEPAD: CapsuleVirusGamepadSnapshot = Object.freeze({
  axes: Object.freeze([]),
  buttons: Object.freeze([])
});

export class PixiCapsuleVirusRenderer implements CapsuleVirusRenderer {
  readonly #theme: MeshworkResourceThemeV4;
  readonly #applicationFactory: () => Application;
  #application: Application | null = null;
  #layers: CapsuleVirusLayers | null = null;
  #callbacks: CapsuleVirusRendererCallbacks | null = null;
  #frame: CapsuleVirusRendererFrame | null = null;
  #presentation: CapsuleVirusPresentation | null = null;
  #previousGamepad: CapsuleVirusGamepadSnapshot = EMPTY_GAMEPAD;
  #previousGamepadIndex: number | null = null;
  #needsGamepadBaseline = true;
  #animationMode: CapsuleVirusAnimationMode = "full";
  #reducedMotion = false;
  #mediaQuery: MediaQueryList | null = null;
  #mediaListener: ((event: MediaQueryListEvent) => void) | null = null;
  #resizeObserver: ResizeObserver | null = null;
  #tickerListener: ((ticker: Ticker) => void) | null = null;
  #keyDownListener: ((event: KeyboardEvent) => void) | null = null;
  #mounted = false;
  #initialized = false;
  #suspended = false;
  #disposed = false;

  constructor(
    theme: MeshworkResourceTheme,
    applicationFactory: () => Application = () => new Application()
  ) {
    this.#theme = requireCapsuleVirusTheme(theme);
    this.#applicationFactory = applicationFactory;
  }

  async mount(
    target: HTMLElement,
    callbacks: CapsuleVirusRendererCallbacks
  ): Promise<void> {
    if (this.#disposed) throw new Error("Cannot mount a disposed renderer");
    if (this.#mounted) throw new Error("Renderer is already mounted");
    this.#mounted = true;
    this.#callbacks = callbacks;
    let application: Application | null = null;
    try {
      application = this.#applicationFactory();
      this.#application = application;
      await application.init({
        width: LOGICAL_WIDTH,
        height: LOGICAL_HEIGHT,
        antialias: true,
        autoDensity: true,
        background: this.#theme.palettes.capsuleVirus.background,
        resolution: Math.min(globalThis.devicePixelRatio || 1, 2)
      });
      this.#initialized = true;
      if (this.#disposed) {
        this.#teardown(application);
        return;
      }
      const layers: CapsuleVirusLayers = {
        board: new Container({ label: "board" }),
        pieces: new Container({ label: "pieces" }),
        effects: new Container({ label: "effects" })
      };
      this.#layers = layers;
      application.stage.addChild(layers.board, layers.pieces, layers.effects);
      this.#drawBoard();
      const canvas = application.canvas;
      canvas.dataset.testid = "capsule-virus-canvas";
      canvas.style.display = "block";
      canvas.style.maxWidth = "100%";
      canvas.style.touchAction = "pan-y";
      canvas.setAttribute(
        "aria-describedby",
        "capsule-board-help capsule-board-state record-mode-status"
      );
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
        this.#presentation = createCapsuleVirusPresentation(
          this.#frame.snapshot.state,
          this.#presentation?.lastEventOrder ?? null
        );
        this.#render();
      }
      this.#updateAccessibility();
      if (this.#suspended) application.ticker.stop();
    } catch (error) {
      this.#callbacks = null;
      if (application && this.#initialized) this.#teardown(application);
      else {
        if (application && this.#application === application)
          this.#application = null;
        this.#mounted = false;
      }
      throw error;
    }
  }

  syncFrame(frame: CapsuleVirusRendererFrame): void {
    if (this.#disposed) return;
    if (
      !Number.isSafeInteger(frame.revision) ||
      frame.revision !== frame.snapshot.revision
    )
      throw new Error("Renderer frame revision does not match its snapshot");
    if (this.#frame && frame.revision < this.#frame.revision) return;
    this.#frame = frame;
    if (this.#presentation === null)
      this.#presentation = createCapsuleVirusPresentation(frame.snapshot.state);
    else if (this.#presentation.queue.length === 0)
      this.#presentation = convergeCapsuleVirusPresentation(
        this.#presentation,
        frame.snapshot.state
      );
    this.#updateAccessibility();
    this.#render();
  }

  consumeEvents(events: readonly DomainEvent<CapsuleVirusEvent>[]): void {
    if (this.#disposed || events.length === 0) return;
    const frame = this.#frame;
    if (!frame)
      throw new Error(
        "Cannot consume Capsule/Virus events before an initial frame"
      );
    const staged = stageCapsuleVirusEvents(
      events,
      this.#presentation?.lastEventOrder ?? null
    );
    if (this.#presentation === null)
      this.#presentation = createCapsuleVirusPresentation(frame.snapshot.state);
    this.#presentation = enqueueCapsuleVirusStages(this.#presentation, staged);
    if (this.#effectiveMode() === "skipped")
      this.#presentation = convergeCapsuleVirusPresentation(
        this.#presentation,
        frame.snapshot.state
      );
    this.#render();
  }

  setAnimationMode(mode: CapsuleVirusAnimationMode): void {
    if (this.#disposed) return;
    if (mode !== "full" && mode !== "accelerated" && mode !== "skipped")
      throw new TypeError("Unknown Capsule/Virus animation mode");
    this.#animationMode = mode;
    if (mode === "skipped") this.skipAnimations();
  }
  skipAnimations(): void {
    if (this.#disposed || this.#presentation === null) return;
    this.#presentation = this.#frame
      ? convergeCapsuleVirusPresentation(
          this.#presentation,
          this.#frame.snapshot.state
        )
      : advanceCapsuleVirusPresentation(this.#presentation, 0, "skipped");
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
    const availableWidth = Math.min(width, height / 2);
    const renderWidth = Math.max(
      1,
      Math.round(Math.min(MAX_RENDER_WIDTH, availableWidth))
    );
    const renderHeight = renderWidth * 2;
    application.renderer.resize(renderWidth, renderHeight);
    application.stage.scale.set(renderWidth / LOGICAL_WIDTH);
    application.canvas.style.width = `${renderWidth}px`;
    application.canvas.style.height = `${renderHeight}px`;
  }
  suspend(): void {
    if (this.#disposed || this.#suspended) return;
    this.#suspended = true;
    this.#previousGamepad = EMPTY_GAMEPAD;
    this.#previousGamepadIndex = null;
    this.#needsGamepadBaseline = true;
    if (this.#initialized) this.#application?.ticker.stop();
    this.#updateAccessibility();
  }
  resume(): void {
    if (this.#disposed || !this.#suspended) return;
    this.#suspended = false;
    if (this.#initialized) this.#application?.ticker.start();
    this.#updateAccessibility();
  }
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#callbacks = null;
    this.#previousGamepad = EMPTY_GAMEPAD;
    this.#previousGamepadIndex = null;
    this.#needsGamepadBaseline = true;
    const application = this.#application;
    if (application && this.#initialized) this.#teardown(application);
    this.#frame = null;
    this.#presentation = null;
  }

  #effectiveMode(): CapsuleVirusAnimationMode {
    return this.#reducedMotion ? "skipped" : this.#animationMode;
  }
  #tick(elapsedMs: number): void {
    if (this.#disposed || this.#suspended) return;
    this.#pollGamepad();
    if (!this.#presentation || this.#presentation.queue.length === 0) return;
    this.#presentation = advanceCapsuleVirusPresentation(
      this.#presentation,
      elapsedMs,
      this.#effectiveMode()
    );
    if (this.#presentation.queue.length === 0 && this.#frame)
      this.#presentation = convergeCapsuleVirusPresentation(
        this.#presentation,
        this.#frame.snapshot.state
      );
    this.#render();
  }
  #drawBoard(): void {
    const layer = this.#layers?.board;
    if (!layer) return;
    const palette = this.#theme.palettes.capsuleVirus;
    const graphics = new Graphics()
      .rect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT)
      .fill(palette.background);
    for (let x = 0; x <= BOARD_WIDTH; x += 1)
      graphics.moveTo(x * CELL_SIZE, 0).lineTo(x * CELL_SIZE, LOGICAL_HEIGHT);
    for (let y = 0; y <= BOARD_HEIGHT; y += 1)
      graphics.moveTo(0, y * CELL_SIZE).lineTo(LOGICAL_WIDTH, y * CELL_SIZE);
    graphics.stroke({ color: palette.grid, width: 2 });
    graphics
      .rect(2, 2, LOGICAL_WIDTH - 4, LOGICAL_HEIGHT - 4)
      .stroke({ color: palette.focus, width: 3 });
    layer.addChild(graphics);
  }
  #render(): void {
    const layers = this.#layers;
    const state = this.#presentation?.visualState;
    if (!layers || !state) return;
    this.#clear(layers.pieces);
    this.#clear(layers.effects);
    for (let y = 0; y < BOARD_HEIGHT; y += 1)
      for (let x = 0; x < BOARD_WIDTH; x += 1) {
        const cell = state.board[y]?.[x];
        if (cell)
          layers.pieces.addChild(
            this.#piece(x, y, cell.color, cell.kind === "virus")
          );
      }
    const positions = new Map<
      string,
      { readonly x: number; readonly y: number }
    >();
    for (let y = 0; y < BOARD_HEIGHT; y += 1)
      for (let x = 0; x < BOARD_WIDTH; x += 1) {
        const cell = state.board[y]?.[x];
        if (cell) positions.set(cell.id, { x, y });
      }
    const links = new Graphics();
    for (let y = 0; y < BOARD_HEIGHT; y += 1)
      for (let x = 0; x < BOARD_WIDTH; x += 1) {
        const cell = state.board[y]?.[x];
        if (!cell?.partnerId || cell.id >= cell.partnerId) continue;
        const partner = positions.get(cell.partnerId);
        if (!partner) continue;
        links
          .moveTo((x + 0.5) * CELL_SIZE, (y + 0.5) * CELL_SIZE)
          .lineTo((partner.x + 0.5) * CELL_SIZE, (partner.y + 0.5) * CELL_SIZE)
          .stroke({
            color: this.#theme.palettes.capsuleVirus.link,
            width: 8
          });
      }
    layers.effects.addChild(links);
    if (state.active) {
      const [a, b] = activeCells(state);
      layers.pieces.addChild(this.#piece(a.x, a.y, a.color, false));
      layers.pieces.addChild(this.#piece(b.x, b.y, b.color, false));
      layers.effects.addChild(
        new Graphics()
          .moveTo((a.x + 0.5) * CELL_SIZE, (a.y + 0.5) * CELL_SIZE)
          .lineTo((b.x + 0.5) * CELL_SIZE, (b.y + 0.5) * CELL_SIZE)
          .stroke({ color: this.#theme.palettes.capsuleVirus.link, width: 8 })
      );
    }
    const stage = this.#presentation?.queue[0];
    if (stage) layers.effects.addChild(this.#stageEffect(stage.event));
  }
  #piece(
    x: number,
    y: number,
    color: CapsuleVirusColor,
    virus: boolean
  ): Graphics {
    const palette = this.#theme.palettes.capsuleVirus;
    const centerX = (x + 0.5) * CELL_SIZE;
    const centerY = (y + 0.5) * CELL_SIZE;
    const radius = CELL_SIZE * (virus ? 0.3 : 0.38);
    const markRadius = CELL_SIZE * 0.14;
    const graphics = new Graphics()
      .circle(centerX, centerY, radius)
      .fill(palette.pieces[color]);
    if (virus) graphics.stroke({ color: palette.virus, width: 5, alpha: 0.9 });
    if (color === "red")
      graphics
        .moveTo(centerX - markRadius, centerY)
        .lineTo(centerX + markRadius, centerY);
    else if (color === "yellow")
      graphics
        .moveTo(centerX, centerY - markRadius)
        .lineTo(centerX, centerY + markRadius);
    else
      graphics
        .moveTo(centerX - markRadius, centerY - markRadius)
        .lineTo(centerX + markRadius, centerY + markRadius)
        .moveTo(centerX + markRadius, centerY - markRadius)
        .lineTo(centerX - markRadius, centerY + markRadius);
    graphics.stroke({ color: palette.background, width: 4 });
    return graphics;
  }
  #stageEffect(event: CapsuleVirusEvent): Graphics {
    const graphics = new Graphics();
    const palette = this.#theme.palettes.capsuleVirus;
    if (event.kind === "cells-cleared")
      for (const cell of event.cells)
        graphics
          .circle(
            (cell.x + 0.5) * CELL_SIZE,
            (cell.y + 0.5) * CELL_SIZE,
            CELL_SIZE * 0.44
          )
          .stroke({ color: palette.clear, width: 5 });
    else if (event.kind === "gravity-applied")
      for (const movement of event.movements)
        graphics
          .moveTo(
            (movement.from.x + 0.5) * CELL_SIZE,
            (movement.from.y + 0.5) * CELL_SIZE
          )
          .lineTo(
            (movement.to.x + 0.5) * CELL_SIZE,
            (movement.to.y + 0.5) * CELL_SIZE
          )
          .stroke({ color: palette.gravity, width: 4 });
    else if (event.kind === "links-severed")
      for (const link of event.links)
        graphics
          .circle(
            (link.survivor.x + 0.5) * CELL_SIZE,
            (link.survivor.y + 0.5) * CELL_SIZE,
            CELL_SIZE * 0.43
          )
          .stroke({ color: palette.link, width: 4 });
    return graphics;
  }
  #clear(layer: Container): void {
    layer.removeChildren().forEach(child => child.destroy());
  }
  #installInput(canvas: HTMLCanvasElement): void {
    this.#keyDownListener = event => {
      if (!this.#canInput() || event.repeat) return;
      const command = mapCapsuleVirusKeyboardCode(event.code || event.key);
      if (!command) return;
      event.preventDefault();
      this.#emitCommand(command);
    };
    canvas.addEventListener("keydown", this.#keyDownListener);
  }
  #removeInput(canvas: HTMLCanvasElement): void {
    if (this.#keyDownListener)
      canvas.removeEventListener("keydown", this.#keyDownListener);
    this.#keyDownListener = null;
  }
  #pollGamepad(): void {
    if (
      !this.#canInput() ||
      typeof navigator === "undefined" ||
      typeof navigator.getGamepads !== "function"
    )
      return;
    const gamepad = Array.from(navigator.getGamepads()).find(
      (candidate): candidate is Gamepad => candidate !== null
    );
    const current: CapsuleVirusGamepadSnapshot = gamepad
      ? Object.freeze({
          axes: Object.freeze(Array.from(gamepad.axes)),
          buttons: Object.freeze(
            Array.from(gamepad.buttons, button => button.pressed)
          )
        })
      : EMPTY_GAMEPAD;
    const gamepadIndex = gamepad?.index ?? null;
    if (
      this.#needsGamepadBaseline ||
      gamepadIndex !== this.#previousGamepadIndex
    ) {
      this.#previousGamepad = current;
      this.#previousGamepadIndex = gamepadIndex;
      this.#needsGamepadBaseline = false;
      return;
    }
    for (const command of mapCapsuleVirusGamepadSnapshot(
      current,
      this.#previousGamepad
    ))
      this.#emitCommand(command);
    this.#previousGamepad = current;
    this.#previousGamepadIndex = gamepadIndex;
  }
  #emitCommand(command: CapsuleVirusCommand): void {
    const frame = this.#frame;
    const callback = this.#callbacks?.onIntent;
    if (!frame || !callback || !this.#canInput()) return;
    let intent: CapsuleVirusRendererIntent;
    switch (command.kind) {
      case "move":
        intent = Object.freeze({
          kind: "move",
          revision: frame.revision,
          deltaX: command.deltaX
        });
        break;
      case "rotate":
        intent = Object.freeze({
          kind: "rotate",
          revision: frame.revision,
          direction: command.direction
        });
        break;
      case "soft-drop":
        intent = Object.freeze({ kind: "soft-drop", revision: frame.revision });
        break;
      case "hard-drop":
        intent = Object.freeze({ kind: "hard-drop", revision: frame.revision });
        break;
    }
    callback(intent);
  }
  #canInput(): boolean {
    return (
      !this.#disposed &&
      !this.#suspended &&
      this.#frame?.snapshot.state.status === "playing" &&
      this.#frame.snapshot.state.active !== null &&
      this.#callbacks !== null
    );
  }
  #updateAccessibility(): void {
    const canvas = this.#initialized ? this.#application?.canvas : null;
    if (!canvas) return;
    const state = this.#frame?.snapshot.state;
    const interactive = this.#canInput();
    canvas.setAttribute("role", interactive ? "application" : "img");
    canvas.setAttribute("tabindex", interactive ? "0" : "-1");
    const prefix = `Capsule/Virus board. ${state?.virusCount ?? 0} viruses.`;
    let detail: string;
    if (state === undefined)
      detail = "The game has not started. Interaction is unavailable.";
    else if (state.status === "won")
      detail = "Game won. All viruses are cleared. Interaction is unavailable.";
    else if (state.status === "lost")
      detail =
        "Game lost because the spawn is blocked. Interaction is unavailable.";
    else if (this.#suspended)
      detail = "The presentation is suspended. Interaction is unavailable.";
    else if (state.active === null)
      detail =
        "Waiting for the next active capsule. Interaction is temporarily unavailable.";
    else
      detail =
        "Use Left and Right to move, Up or X to rotate clockwise, Z to rotate counterclockwise, Down to soft drop, and Space to hard drop.";
    canvas.setAttribute("aria-label", `${prefix} ${detail}`);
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

function activeCells(
  state: CapsuleVirusState
): readonly [
  { readonly x: number; readonly y: number; readonly color: CapsuleVirusColor },
  { readonly x: number; readonly y: number; readonly color: CapsuleVirusColor }
] {
  const active = state.active!;
  const offsets = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1]
  ] as const;
  const offset = offsets[active.orientation];
  return Object.freeze([
    Object.freeze({
      x: active.origin.x,
      y: active.origin.y,
      color: active.colors[0]
    }),
    Object.freeze({
      x: active.origin.x + offset[0],
      y: active.origin.y + offset[1],
      color: active.colors[1]
    })
  ]);
}

export function createCapsuleVirusPixiRenderer(
  theme: MeshworkResourceTheme
): CapsuleVirusRenderer {
  return new PixiCapsuleVirusRenderer(theme);
}
