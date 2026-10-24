import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Text } from "pixi.js";
import {
  squareLocationId,
  topologyNeighbors,
  type DomainEvent,
  type HexTopology,
  type SquareTopology,
  type Topology
} from "@meshwork/core";
import type { MicroTacticsEvent } from "../../rulesets/micro-tactics";
import {
  requireMicroTacticsTheme,
  type MeshworkResourceTheme,
  type MeshworkResourceThemeWithMicro
} from "./resource-theme";
import { createSquareProjection, type Point2 } from "./square-projection";
import type {
  MicroTacticsProjectionMode,
  MicroTacticsRenderer,
  MicroTacticsRendererCallbacks,
  MicroTacticsRendererFrame
} from "./types";

const LOGICAL_SIZE = 640;
const BOARD_PADDING = 44;
const MIN_RENDER_SIZE = 240;
const MAX_RENDER_SIZE = 960;
const MIN_CAMERA_ZOOM = 0.65;
const MAX_CAMERA_ZOOM = 2.5;
const DRAG_THRESHOLD = 4;

export interface MicroTacticsProjectedCell {
  readonly locationId: string;
  readonly anchor: Point2;
  readonly polygon: readonly Point2[];
  readonly depth: number;
}

export interface MicroTacticsProjectionAdapter {
  readonly mode: MicroTacticsProjectionMode;
  readonly cells: readonly MicroTacticsProjectedCell[];
  pick(point: Point2): string | null;
}

function point(x: number, y: number): Point2 {
  return Object.freeze({ x, y });
}

function cell(
  locationId: string,
  anchor: Point2,
  polygon: readonly Point2[],
  depth: number
): MicroTacticsProjectedCell {
  return Object.freeze({
    locationId,
    anchor,
    polygon: Object.freeze(polygon),
    depth
  });
}

function pointInPolygon(value: Point2, polygon: readonly Point2[]): boolean {
  const boundaryEpsilon = 1e-9;
  let inside = false;
  for (
    let current = 0, previous = polygon.length - 1;
    current < polygon.length;
    previous = current++
  ) {
    const a = polygon[current]!;
    const b = polygon[previous]!;
    const deltaX = b.x - a.x;
    const deltaY = b.y - a.y;
    const cross = (value.x - a.x) * deltaY - (value.y - a.y) * deltaX;
    const segmentScale = Math.max(1, Math.hypot(deltaX, deltaY));
    if (
      Math.abs(cross) <= boundaryEpsilon * segmentScale &&
      value.x >= Math.min(a.x, b.x) - boundaryEpsilon &&
      value.x <= Math.max(a.x, b.x) + boundaryEpsilon &&
      value.y >= Math.min(a.y, b.y) - boundaryEpsilon &&
      value.y <= Math.max(a.y, b.y) + boundaryEpsilon
    )
      return true;
    const crosses =
      a.y > value.y !== b.y > value.y &&
      value.x < (deltaX * (value.y - a.y)) / deltaY + a.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

function createHexAdapter(
  topology: HexTopology
): MicroTacticsProjectionAdapter {
  const unitCenters = topology.cells.map(source => ({
    source,
    x: Math.sqrt(3) * (source.q + source.r / 2),
    y: 1.5 * source.r
  }));
  const unitCorners = Array.from({ length: 6 }, (_, index) => {
    const angle = ((30 + index * 60) * Math.PI) / 180;
    return { x: Math.cos(angle), y: Math.sin(angle) };
  });
  let minimumX = Infinity;
  let maximumX = -Infinity;
  let minimumY = Infinity;
  let maximumY = -Infinity;
  for (const center of unitCenters) {
    for (const corner of unitCorners) {
      minimumX = Math.min(minimumX, center.x + corner.x);
      maximumX = Math.max(maximumX, center.x + corner.x);
      minimumY = Math.min(minimumY, center.y + corner.y);
      maximumY = Math.max(maximumY, center.y + corner.y);
    }
  }
  const available = LOGICAL_SIZE - BOARD_PADDING * 2;
  const radius = Math.min(
    available / (maximumX - minimumX),
    available / (maximumY - minimumY)
  );
  const offsetX = (LOGICAL_SIZE - (minimumX + maximumX) * radius) / 2;
  const offsetY = (LOGICAL_SIZE - (minimumY + maximumY) * radius) / 2;
  const cells = unitCenters.map((center, index) => {
    const anchor = point(
      center.x * radius + offsetX,
      center.y * radius + offsetY
    );
    return cell(
      center.source.id,
      anchor,
      unitCorners.map(corner =>
        point(anchor.x + corner.x * radius, anchor.y + corner.y * radius)
      ),
      center.source.r * topology.cells.length + center.source.q + index
    );
  });
  const frozenCells = Object.freeze(cells);
  return Object.freeze({
    mode: "hex" as const,
    cells: frozenCells,
    pick(value: Point2): string | null {
      for (const candidate of frozenCells) {
        if (pointInPolygon(value, candidate.polygon))
          return candidate.locationId;
      }
      return null;
    }
  });
}

function createSquareAdapter(
  topology: SquareTopology,
  mode: Exclude<MicroTacticsProjectionMode, "hex">
): MicroTacticsProjectionAdapter {
  const available = LOGICAL_SIZE - BOARD_PADDING * 2;
  const isometric = mode === "square-isometric";
  const tileWidth = isometric
    ? (available * 2) / (topology.width + topology.height)
    : Math.min(available / topology.width, available / topology.height);
  const tileHeight = isometric ? tileWidth / 2 : tileWidth;
  const origin = isometric
    ? point(
        BOARD_PADDING + topology.height * (tileWidth / 2),
        (LOGICAL_SIZE - (topology.width + topology.height) * (tileHeight / 2)) /
          2 +
          tileHeight / 2
      )
    : point(
        (LOGICAL_SIZE - (topology.width - 1) * tileWidth) / 2,
        (LOGICAL_SIZE - (topology.height - 1) * tileHeight) / 2
      );
  const projection = createSquareProjection({
    kind: isometric ? "isometric" : "orthographic",
    width: topology.width,
    height: topology.height,
    tileWidth,
    tileHeight,
    origin
  });
  const cells: MicroTacticsProjectedCell[] = [];
  for (let y = 0; y < topology.height; y += 1) {
    for (let x = 0; x < topology.width; x += 1) {
      const projected = projection.projectCell({ x, y });
      cells.push(
        cell(
          squareLocationId({ x, y }),
          projected.anchor,
          projected.polygon,
          projected.depth
        )
      );
    }
  }
  const frozenCells = Object.freeze(cells);
  return Object.freeze({
    mode,
    cells: frozenCells,
    pick(value: Point2): string | null {
      const coordinate = projection.pickCell(value);
      return coordinate === null ? null : squareLocationId(coordinate);
    }
  });
}

export function createMicroTacticsProjectionAdapter(
  topology: Topology,
  mode: MicroTacticsProjectionMode
): MicroTacticsProjectionAdapter {
  if (mode === "hex") {
    if (topology.kind !== "hex")
      throw new TypeError("Hex projection requires a hex topology");
    return createHexAdapter(topology);
  }
  if (topology.kind !== "square")
    throw new TypeError("Square projection requires a square topology");
  return createSquareAdapter(topology, mode);
}

interface RendererLayers {
  readonly camera: Container;
  readonly terrain: Container;
  readonly overlays: Container;
  readonly units: Container;
  readonly effects: Container;
  readonly hud: Container;
}

interface PointerDrag {
  readonly pointerId: number;
  readonly startClientX: number;
  readonly startClientY: number;
  lastClientX: number;
  lastClientY: number;
  dragged: boolean;
}

export class PixiMicroTacticsRenderer implements MicroTacticsRenderer {
  readonly #applicationFactory: () => Application;
  readonly #theme: MeshworkResourceThemeWithMicro;
  #application: Application | null = null;
  #layers: RendererLayers | null = null;
  #callbacks: MicroTacticsRendererCallbacks | null = null;
  #frame: MicroTacticsRendererFrame | null = null;
  #adapter: MicroTacticsProjectionAdapter | null = null;
  #resizeObserver: ResizeObserver | null = null;
  #lastEventOrder: number | null = null;
  #effectLocationIds: readonly string[] = Object.freeze([]);
  #pointerDrag: PointerDrag | null = null;
  #hoveredLocationId: string | null = null;
  #hoveredRevision: number | null = null;
  #focusedLocationId: string | null = null;
  #cameraX = 0;
  #cameraY = 0;
  #cameraZoom = 1;
  #mounted = false;
  #initialized = false;
  #suspended = false;
  #disposed = false;
  #pointerDownListener: ((event: PointerEvent) => void) | null = null;
  #pointerMoveListener: ((event: PointerEvent) => void) | null = null;
  #pointerUpListener: ((event: PointerEvent) => void) | null = null;
  #pointerLeaveListener: ((event: PointerEvent) => void) | null = null;
  #wheelListener: ((event: WheelEvent) => void) | null = null;
  #keyDownListener: ((event: KeyboardEvent) => void) | null = null;
  #focusListener: (() => void) | null = null;
  #blurListener: (() => void) | null = null;

  constructor(
    theme: MeshworkResourceTheme,
    applicationFactory: () => Application = () => new Application()
  ) {
    this.#theme = requireMicroTacticsTheme(theme);
    this.#applicationFactory = applicationFactory;
  }

  async mount(
    target: HTMLElement,
    callbacks: MicroTacticsRendererCallbacks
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
        background: this.#theme.palettes.microTactics.background,
        resolution: Math.min(globalThis.devicePixelRatio || 1, 2)
      });
      this.#initialized = true;
      if (this.#disposed) {
        this.#teardownApplication(application);
        return;
      }

      const terrain = new Container({ label: "terrain" });
      const overlays = new Container({ label: "overlays" });
      const units = new Container({ label: "units" });
      const effects = new Container({ label: "effects" });
      const camera = new Container({ label: "camera" });
      const hud = new Container({ label: "hud" });
      camera.addChild(terrain, overlays, units, effects);
      this.#layers = { camera, terrain, overlays, units, effects, hud };
      application.stage.addChild(camera, hud);
      this.#applyCamera();

      const canvas = application.canvas;
      canvas.dataset.testid = "micro-tactics-canvas";
      canvas.setAttribute("aria-label", "Micro Tactics board");
      canvas.setAttribute("role", "application");
      canvas.setAttribute("tabindex", "0");
      canvas.style.display = "block";
      canvas.style.maxWidth = "100%";
      canvas.style.touchAction = "none";
      target.append(canvas);
      this.#installPointerListeners(canvas);
      this.#installKeyboardListeners(canvas);

      this.#resizeObserver = new ResizeObserver(entries => {
        const entry = entries.at(-1);
        if (entry)
          this.resize(entry.contentRect.width, entry.contentRect.height);
      });
      this.#resizeObserver.observe(target);
      this.resize(target.clientWidth, target.clientHeight);
      if (this.#frame) this.#renderFrame();
      if (this.#suspended) application.ticker.stop();
    } catch (error) {
      this.#callbacks = null;
      this.#resizeObserver?.disconnect();
      this.#resizeObserver = null;
      this.#removePointerListeners(application.canvas);
      this.#removeKeyboardListeners(application.canvas);
      this.#teardownApplication(application);
      throw error;
    }
  }

  syncFrame(frame: MicroTacticsRendererFrame): void {
    if (this.#disposed) return;
    if (frame.revision !== frame.snapshot.revision)
      throw new Error("Renderer frame revision does not match its snapshot");
    this.#adapter = createMicroTacticsProjectionAdapter(
      frame.snapshot.state.topology,
      frame.projection
    );
    this.#frame = frame;
    this.#reconcileFocusedLocation();
    this.#updateAccessibleLabel();
    if (this.#layers) this.#renderFrame();
  }

  consumeEvents(events: readonly DomainEvent<MicroTacticsEvent>[]): void {
    if (this.#disposed || events.length === 0) return;
    const locations = new Set<string>();
    for (const envelope of events) {
      if (
        this.#lastEventOrder !== null &&
        envelope.order !== this.#lastEventOrder + 1
      ) {
        throw new Error("Renderer received events out of order");
      }
      this.#lastEventOrder = envelope.order;
      if (envelope.event.kind === "effect-applied")
        locations.add(envelope.event.affectedLocationId);
      if (envelope.event.kind === "unit-defeated")
        locations.add(envelope.event.locationId);
    }
    this.#effectLocationIds = Object.freeze([...locations]);
    if (this.#layers) this.#renderEffects();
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
    const measured = Math.min(width, height);
    const size = Math.round(
      Math.min(
        MAX_RENDER_SIZE,
        Math.max(MIN_RENDER_SIZE, measured || MIN_RENDER_SIZE)
      )
    );
    const application = this.#application;
    if (!application) return;
    application.renderer.resize(size, size);
    application.stage.scale.set(size / LOGICAL_SIZE);
    application.canvas.style.width = `${size}px`;
    application.canvas.style.height = `${size}px`;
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
    this.#callbacks = null;
    this.#pointerDrag = null;
    this.#resizeObserver?.disconnect();
    this.#resizeObserver = null;
    const application = this.#application;
    if (application && this.#initialized) {
      this.#removePointerListeners(application.canvas);
      this.#removeKeyboardListeners(application.canvas);
      this.#teardownApplication(application);
    }
    this.#application = null;
    this.#layers = null;
    this.#adapter = null;
    this.#frame = null;
    this.#focusedLocationId = null;
    this.#hoveredLocationId = null;
    this.#hoveredRevision = null;
  }

  #renderFrame(): void {
    const frame = this.#frame;
    const adapter = this.#adapter;
    const layers = this.#layers;
    if (!frame || !adapter || !layers) return;
    this.#clear(layers.terrain);
    this.#clear(layers.overlays);
    this.#clear(layers.units);
    this.#clear(layers.hud);

    const projectedById = new Map(
      adapter.cells.map(projected => [projected.locationId, projected])
    );
    const terrainById = new Map(
      frame.snapshot.state.terrain.map(terrain => [terrain.locationId, terrain])
    );
    const terrainGraphics = new Graphics();
    for (const projected of [...adapter.cells].sort(
      (left, right) => left.depth - right.depth
    )) {
      const terrain = terrainById.get(projected.locationId)!;
      this.#pathPolygon(terrainGraphics, projected.polygon);
      terrainGraphics.fill(
        terrain.kind === "plain"
          ? this.#theme.palettes.microTactics.plainTerrain
          : terrain.kind === "rough"
            ? this.#theme.palettes.microTactics.roughTerrain
            : this.#theme.palettes.microTactics.wallTerrain
      );
      this.#pathPolygon(terrainGraphics, projected.polygon);
      terrainGraphics.stroke({
        color: this.#theme.palettes.microTactics.grid,
        width: 2
      });
    }
    layers.terrain.addChild(terrainGraphics);

    const reachable = new Set(
      frame.reachableLocations.map(location => location.locationId)
    );
    const path = new Set(frame.pathPreview?.path ?? []);
    const targets = new Set(
      frame.effectTargets.map(target => target.locationId)
    );
    const selectedLocationId = frame.snapshot.state.occupancy.find(
      occupancy => occupancy.unitId === frame.snapshot.state.activeUnitId
    )?.locationId;
    const overlays = new Graphics();
    for (const projected of adapter.cells) {
      let color: string | null = null;
      let alpha = 0;
      if (reachable.has(projected.locationId)) {
        color = this.#theme.palettes.microTactics.movement;
        alpha = 0.22;
      }
      if (targets.has(projected.locationId)) {
        color = this.#theme.palettes.microTactics.attack;
        alpha = 0.3;
      }
      if (path.has(projected.locationId)) {
        color = this.#theme.palettes.microTactics.movement;
        alpha = 0.55;
      }
      if (selectedLocationId === projected.locationId) {
        color = this.#theme.palettes.microTactics.selection;
        alpha = 0.5;
      }
      if (color !== null) {
        this.#pathPolygon(overlays, projected.polygon);
        overlays.fill({ color, alpha });
        this.#pathPolygon(overlays, projected.polygon);
        overlays.stroke({ color, width: 4, alpha: Math.min(1, alpha + 0.35) });
      }
    }
    layers.overlays.addChild(overlays);

    const unitById = new Map(
      frame.snapshot.state.units.map(unit => [unit.id, unit])
    );
    for (const occupancy of frame.snapshot.state.occupancy) {
      const unit = unitById.get(occupancy.unitId);
      const projected = projectedById.get(occupancy.locationId);
      if (!unit || !projected) continue;
      const playerIndex = frame.snapshot.state.turnOrder.indexOf(unit.playerId);
      const radius = this.#cellRadius(projected) * 0.52;
      const graphic = new Graphics()
        .circle(projected.anchor.x, projected.anchor.y, radius)
        .fill(
          playerIndex % 2 === 0
            ? this.#theme.palettes.microTactics.playerOneUnit
            : this.#theme.palettes.microTactics.playerTwoUnit
        )
        .stroke({
          color: this.#theme.palettes.microTactics.grid,
          width: 3
        });
      layers.units.addChild(graphic);
      const hp = new Text({
        text: `${unit.hp}/${unit.maxHp}`,
        style: {
          fill: this.#theme.palettes.microTactics.background,
          fontFamily: "sans-serif",
          fontSize: Math.max(10, radius * 0.45),
          fontWeight: "bold"
        }
      });
      hp.anchor.set(0.5);
      hp.position.set(projected.anchor.x, projected.anchor.y);
      layers.units.addChild(hp);
    }

    const state = frame.snapshot.state;
    const status = new Text({
      text:
        state.status === "finished"
          ? "Finished"
          : `Turn ${state.turnNumber} · ${state.activePlayerId ?? "-"} · ${state.phase}`,
      style: {
        fill: this.#theme.palettes.microTactics.selection,
        fontFamily: "sans-serif",
        fontSize: 18,
        fontWeight: "bold"
      }
    });
    status.position.set(12, 10);
    layers.hud.addChild(status);
    this.#renderEffects();
  }

  #renderEffects(): void {
    const layers = this.#layers;
    const adapter = this.#adapter;
    if (!layers || !adapter) return;
    this.#clear(layers.effects);
    const locations = new Set(this.#effectLocationIds);
    const effects = new Graphics();
    for (const projected of adapter.cells) {
      if (!locations.has(projected.locationId)) continue;
      this.#pathPolygon(effects, projected.polygon);
      effects.fill({
        color: this.#theme.palettes.microTactics.attack,
        alpha: 0.58
      });
      this.#pathPolygon(effects, projected.polygon);
      effects.stroke({
        color: this.#theme.palettes.microTactics.defeated,
        width: 5,
        alpha: 0.9
      });
    }
    layers.effects.addChild(effects);
  }

  #installPointerListeners(canvas: HTMLCanvasElement): void {
    this.#pointerDownListener = event => {
      if (this.#disposed || this.#suspended || event.button !== 0) return;
      this.#pointerDrag = {
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        lastClientX: event.clientX,
        lastClientY: event.clientY,
        dragged: false
      };
      canvas.setPointerCapture?.(event.pointerId);
    };
    this.#pointerMoveListener = event => {
      if (this.#disposed || this.#suspended) return;
      const drag = this.#pointerDrag;
      if (drag?.pointerId === event.pointerId) {
        const totalX = event.clientX - drag.startClientX;
        const totalY = event.clientY - drag.startClientY;
        if (Math.hypot(totalX, totalY) >= DRAG_THRESHOLD) drag.dragged = true;
        if (drag.dragged) {
          const bounds = canvas.getBoundingClientRect();
          const logicalScale = LOGICAL_SIZE / Math.max(1, bounds.width);
          this.#cameraX += (event.clientX - drag.lastClientX) * logicalScale;
          this.#cameraY += (event.clientY - drag.lastClientY) * logicalScale;
          this.#applyCamera();
        }
        drag.lastClientX = event.clientX;
        drag.lastClientY = event.clientY;
      }
      const locationId = this.#pickClientPoint(
        event.clientX,
        event.clientY,
        canvas
      );
      if (locationId !== null) this.#setFocusedLocation(locationId);
      this.#emitHover(locationId);
    };
    this.#pointerUpListener = event => {
      const drag = this.#pointerDrag;
      if (!drag || drag.pointerId !== event.pointerId) return;
      this.#pointerDrag = null;
      canvas.releasePointerCapture?.(event.pointerId);
      if (this.#disposed || this.#suspended || drag.dragged) return;
      const locationId = this.#pickClientPoint(
        event.clientX,
        event.clientY,
        canvas
      );
      const revision = this.#frame?.revision;
      if (locationId !== null) this.#setFocusedLocation(locationId);
      if (locationId !== null && revision !== undefined)
        this.#callbacks?.onIntent({ kind: "location", revision, locationId });
    };
    this.#pointerLeaveListener = event => {
      if (this.#pointerDrag?.pointerId === event.pointerId)
        this.#pointerDrag = null;
      this.#emitHover(null);
    };
    this.#wheelListener = event => {
      if (this.#disposed || this.#suspended) return;
      event.preventDefault();
      const bounds = canvas.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) return;
      const logical = point(
        ((event.clientX - bounds.left) / bounds.width) * LOGICAL_SIZE,
        ((event.clientY - bounds.top) / bounds.height) * LOGICAL_SIZE
      );
      const before = point(
        (logical.x - this.#cameraX) / this.#cameraZoom,
        (logical.y - this.#cameraY) / this.#cameraZoom
      );
      const factor = Math.exp(-event.deltaY * 0.0015);
      this.#cameraZoom = Math.min(
        MAX_CAMERA_ZOOM,
        Math.max(MIN_CAMERA_ZOOM, this.#cameraZoom * factor)
      );
      this.#cameraX = logical.x - before.x * this.#cameraZoom;
      this.#cameraY = logical.y - before.y * this.#cameraZoom;
      this.#applyCamera();
      this.#emitHover(
        this.#pickClientPoint(event.clientX, event.clientY, canvas)
      );
    };
    canvas.addEventListener("pointerdown", this.#pointerDownListener);
    canvas.addEventListener("pointermove", this.#pointerMoveListener);
    canvas.addEventListener("pointerup", this.#pointerUpListener);
    canvas.addEventListener("pointercancel", this.#pointerLeaveListener);
    canvas.addEventListener("pointerleave", this.#pointerLeaveListener);
    canvas.addEventListener("wheel", this.#wheelListener, { passive: false });
  }

  #removePointerListeners(canvas: HTMLCanvasElement): void {
    if (this.#pointerDownListener)
      canvas.removeEventListener("pointerdown", this.#pointerDownListener);
    if (this.#pointerMoveListener)
      canvas.removeEventListener("pointermove", this.#pointerMoveListener);
    if (this.#pointerUpListener)
      canvas.removeEventListener("pointerup", this.#pointerUpListener);
    if (this.#pointerLeaveListener) {
      canvas.removeEventListener("pointercancel", this.#pointerLeaveListener);
      canvas.removeEventListener("pointerleave", this.#pointerLeaveListener);
    }
    if (this.#wheelListener)
      canvas.removeEventListener("wheel", this.#wheelListener);
    this.#pointerDownListener = null;
    this.#pointerMoveListener = null;
    this.#pointerUpListener = null;
    this.#pointerLeaveListener = null;
    this.#wheelListener = null;
  }

  #installKeyboardListeners(canvas: HTMLCanvasElement): void {
    this.#keyDownListener = event => {
      if (this.#disposed || this.#suspended) return;
      const direction =
        event.key === "ArrowLeft"
          ? point(-1, 0)
          : event.key === "ArrowRight"
            ? point(1, 0)
            : event.key === "ArrowUp"
              ? point(0, -1)
              : event.key === "ArrowDown"
                ? point(0, 1)
                : null;
      if (direction) {
        const next = this.#directionalNeighbor(direction);
        if (next !== null) {
          event.preventDefault();
          this.#setFocusedLocation(next);
          this.#emitHover(next);
        }
        return;
      }
      if (
        event.key === "Enter" ||
        event.key === " " ||
        event.key === "Spacebar"
      ) {
        const revision = this.#frame?.revision;
        const locationId = this.#focusedLocationId;
        if (revision === undefined || locationId === null) return;
        event.preventDefault();
        this.#callbacks?.onIntent({ kind: "location", revision, locationId });
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        this.#emitHover(null);
      }
    };
    this.#focusListener = () => {
      if (this.#disposed || this.#suspended) return;
      this.#reconcileFocusedLocation();
      this.#updateAccessibleLabel(canvas);
      this.#emitHover(this.#focusedLocationId);
    };
    this.#blurListener = () => {
      if (!this.#disposed) this.#emitHover(null);
    };
    canvas.addEventListener("keydown", this.#keyDownListener);
    canvas.addEventListener("focus", this.#focusListener);
    canvas.addEventListener("blur", this.#blurListener);
  }

  #removeKeyboardListeners(canvas: HTMLCanvasElement): void {
    if (this.#keyDownListener)
      canvas.removeEventListener("keydown", this.#keyDownListener);
    if (this.#focusListener)
      canvas.removeEventListener("focus", this.#focusListener);
    if (this.#blurListener)
      canvas.removeEventListener("blur", this.#blurListener);
    this.#keyDownListener = null;
    this.#focusListener = null;
    this.#blurListener = null;
  }

  #directionalNeighbor(direction: Point2): string | null {
    const frame = this.#frame;
    const adapter = this.#adapter;
    const currentId = this.#focusedLocationId;
    if (!frame || !adapter || currentId === null) return null;
    const current = adapter.cells.find(cell => cell.locationId === currentId);
    if (!current) return null;
    let bestId: string | null = null;
    let bestAlignment = -Infinity;
    for (const neighbor of topologyNeighbors(
      frame.snapshot.state.topology,
      currentId
    )) {
      const projected = adapter.cells.find(
        cell => cell.locationId === neighbor.locationId
      );
      if (!projected) continue;
      const deltaX = projected.anchor.x - current.anchor.x;
      const deltaY = projected.anchor.y - current.anchor.y;
      const distance = Math.hypot(deltaX, deltaY);
      if (distance === 0) continue;
      const alignment =
        (deltaX * direction.x + deltaY * direction.y) / distance;
      if (alignment <= 0 || alignment <= bestAlignment) continue;
      bestAlignment = alignment;
      bestId = projected.locationId;
    }
    return bestId;
  }

  #reconcileFocusedLocation(): void {
    const frame = this.#frame;
    const adapter = this.#adapter;
    if (!frame || !adapter) {
      this.#focusedLocationId = null;
      return;
    }
    if (
      this.#focusedLocationId !== null &&
      adapter.cells.some(cell => cell.locationId === this.#focusedLocationId)
    )
      return;
    const activeUnitId = frame.snapshot.state.activeUnitId;
    const activeLocationId =
      activeUnitId === null
        ? null
        : (frame.snapshot.state.occupancy.find(
            occupancy => occupancy.unitId === activeUnitId
          )?.locationId ?? null);
    this.#focusedLocationId =
      activeLocationId ?? adapter.cells[0]?.locationId ?? null;
  }

  #setFocusedLocation(locationId: string): void {
    if (
      this.#adapter?.cells.some(cell => cell.locationId === locationId) !== true
    )
      return;
    this.#focusedLocationId = locationId;
    this.#updateAccessibleLabel();
  }

  #updateAccessibleLabel(
    canvas: HTMLCanvasElement | null = this.#application?.canvas ?? null
  ): void {
    if (!canvas) return;
    const frame = this.#frame;
    const locationId = this.#focusedLocationId;
    if (!frame || locationId === null) {
      canvas.setAttribute(
        "aria-label",
        "Micro Tactics board. Use arrow keys to explore locations."
      );
      return;
    }
    const state = frame.snapshot.state;
    const terrain = state.terrain.find(
      candidate => candidate.locationId === locationId
    );
    const occupancy = state.occupancy.find(
      candidate => candidate.locationId === locationId
    );
    const unit = state.units.find(
      candidate => candidate.id === occupancy?.unitId
    );
    const occupant = unit
      ? `${unit.id}, ${unit.playerId}, ${unit.hp} of ${unit.maxHp} health`
      : "empty";
    canvas.setAttribute(
      "aria-label",
      `Micro Tactics board. Focused location ${locationId}, ${terrain?.kind ?? "unknown"} terrain, ${occupant}. Turn ${state.turnNumber}, ${state.activePlayerId ?? "no active player"}, ${state.phase} phase. Use arrow keys to explore, Enter or Space to choose, and Escape to clear the preview.`
    );
  }

  #pickClientPoint(
    clientX: number,
    clientY: number,
    canvas: HTMLCanvasElement
  ): string | null {
    const adapter = this.#adapter;
    if (!adapter) return null;
    const bounds = canvas.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return null;
    const screenX = ((clientX - bounds.left) / bounds.width) * LOGICAL_SIZE;
    const screenY = ((clientY - bounds.top) / bounds.height) * LOGICAL_SIZE;
    return adapter.pick(
      point(
        (screenX - this.#cameraX) / this.#cameraZoom,
        (screenY - this.#cameraY) / this.#cameraZoom
      )
    );
  }

  #emitHover(locationId: string | null): void {
    const revision = this.#frame?.revision;
    if (
      locationId === this.#hoveredLocationId &&
      revision === this.#hoveredRevision
    )
      return;
    this.#hoveredLocationId = locationId;
    this.#hoveredRevision = revision ?? null;
    if (revision !== undefined)
      this.#callbacks?.onIntent({
        kind: "hover-location",
        revision,
        locationId
      });
  }

  #applyCamera(): void {
    const camera = this.#layers?.camera;
    if (!camera) return;
    camera.position.set(this.#cameraX, this.#cameraY);
    camera.scale.set(this.#cameraZoom);
  }

  #pathPolygon(graphics: Graphics, polygon: readonly Point2[]): void {
    const first = polygon[0];
    if (!first) return;
    graphics.moveTo(first.x, first.y);
    for (let index = 1; index < polygon.length; index += 1) {
      const current = polygon[index]!;
      graphics.lineTo(current.x, current.y);
    }
    graphics.lineTo(first.x, first.y);
  }

  #cellRadius(projected: MicroTacticsProjectedCell): number {
    return Math.min(
      ...projected.polygon.map(candidate =>
        Math.hypot(
          candidate.x - projected.anchor.x,
          candidate.y - projected.anchor.y
        )
      )
    );
  }

  #clear(container: Container): void {
    container.removeChildren().forEach(child => child.destroy());
  }

  #teardownApplication(application: Application): void {
    application.ticker.stop();
    application.stage.removeChildren();
    this.#layers?.camera.destroy({ children: true });
    this.#layers?.hud.destroy({ children: true });
    this.#layers = null;
    application.destroy(
      { removeView: true },
      { children: false, texture: true, textureSource: true }
    );
    if (this.#application === application) this.#application = null;
    this.#initialized = false;
    this.#mounted = false;
  }
}

export function createMicroTacticsRenderer(
  theme: MeshworkResourceTheme
): MicroTacticsRenderer {
  return new PixiMicroTacticsRenderer(theme);
}

export type {
  MicroTacticsProjectionMode,
  MicroTacticsRenderer,
  MicroTacticsRendererCallbacks,
  MicroTacticsRendererFactory,
  MicroTacticsRendererFrame
} from "./types";
