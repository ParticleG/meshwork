import { beforeEach, describe, expect, mock, test } from "bun:test";
import {
  createHexTopology,
  createRngState,
  createSession,
  createSquareTopology,
  hexLocationId,
  squareLocationId
} from "@meshwork/core";
import {
  createInitialMicroTacticsState,
  MICRO_TACTICS_APPROVAL,
  resolveApprovedMicroTacticsRules
} from "../src/rulesets/micro-tactics";
import type {
  MicroTacticsRendererFrame,
  MicroTacticsRendererIntent
} from "../src/renderer/pixi/types";
import { axialHexRadius2Config } from "./rulesets/micro-tactics/fixtures";

type FakeListener = (event: {
  readonly key?: string;
  readonly button?: number;
  readonly pointerId?: number;
  readonly clientX?: number;
  readonly clientY?: number;
  preventDefault?: () => void;
}) => void;

class FakeContainer {
  readonly children: FakeContainer[] = [];
  readonly position = { set: () => undefined };
  readonly scale = { set: () => undefined };
  readonly anchor = { set: () => undefined };

  addChild(...children: FakeContainer[]): this {
    this.children.push(...children);
    return this;
  }

  removeChildren(): FakeContainer[] {
    return this.children.splice(0);
  }

  destroy(): void {
    this.removeChildren().forEach(child => child.destroy());
  }
}

class FakeGraphics extends FakeContainer {
  moveTo(): this {
    return this;
  }
  lineTo(): this {
    return this;
  }
  circle(): this {
    return this;
  }
  fill(): this {
    return this;
  }
  stroke(): this {
    return this;
  }
}

class FakeText extends FakeContainer {}

class FakeCanvas {
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly attributes: Record<string, string> = {};
  readonly listeners = new Map<string, Set<FakeListener>>();
  parent: FakeTarget | null = null;

  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }

  addEventListener(type: string, listener: FakeListener): void {
    let listeners = this.listeners.get(type);
    if (!listeners) {
      listeners = new Set();
      this.listeners.set(type, listeners);
    }
    listeners.add(listener);
  }

  removeEventListener(type: string, listener: FakeListener): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatch(type: string, event: Parameters<FakeListener>[0] = {}): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }

  getBoundingClientRect(): DOMRect {
    return {
      left: 0,
      top: 0,
      width: 640,
      height: 640
    } as DOMRect;
  }

  setPointerCapture(): void {}
  releasePointerCapture(): void {}

  remove(): void {
    if (!this.parent) return;
    const index = this.parent.canvases.indexOf(this);
    if (index >= 0) this.parent.canvases.splice(index, 1);
    this.parent = null;
  }
}

class FakeTarget {
  readonly canvases: FakeCanvas[] = [];
  clientWidth = 640;
  clientHeight = 640;

  append(canvas: FakeCanvas): void {
    canvas.parent = this;
    this.canvases.push(canvas);
  }
}

class FakeApplication {
  readonly canvas = new FakeCanvas();
  readonly stage = new FakeContainer();
  readonly ticker = {
    start: () => undefined,
    stop: () => undefined
  };
  readonly renderer = { resize: () => undefined };

  async init(): Promise<void> {}

  destroy(): void {
    this.canvas.remove();
  }
}

class FakeResizeObserver {
  static throwOnObserve = false;

  constructor(
    readonly callback: (
      entries: { contentRect: { width: number; height: number } }[]
    ) => void
  ) {}

  observe(): void {
    if (FakeResizeObserver.throwOnObserve)
      throw new Error("resize observation failed");
  }

  disconnect(): void {}
}

await mock.module("pixi.js", () => ({
  Application: class {},
  Container: FakeContainer,
  Graphics: FakeGraphics,
  Text: FakeText
}));
await mock.module("pixi.js/unsafe-eval", () => ({}));
// Pixi must be imported after Bun installs the module fake.

const { createMicroTacticsProjectionAdapter, PixiMicroTacticsRenderer } =
  await import("../src/renderer/pixi/micro-tactics-renderer");

const theme = {
  schemaVersion: 2,
  palettes: {
    diskFlipping: {
      board: "#176b48",
      grid: "#0b3323",
      darkDisk: "#15191d",
      lightDisk: "#f3efe2",
      legalMove: "#ffd166"
    },
    fallingBlocks: {
      background: "#111726",
      grid: "#283148",
      ghost: "#ffffff",
      pieces: {
        bar: "#54d7e8",
        square: "#f5cf45",
        tee: "#b978e8",
        "skew-left": "#69d66f",
        "skew-right": "#ef6461",
        "hook-left": "#5f83e8",
        "hook-right": "#ee9848"
      }
    },
    microTactics: {
      background: "#18212b",
      grid: "#526170",
      plainTerrain: "#607d58",
      roughTerrain: "#7d704f",
      wallTerrain: "#505761",
      playerOneUnit: "#dce7f5",
      playerTwoUnit: "#e4a35a",
      selection: "#f2d15d",
      movement: "#59a4d8",
      attack: "#d66161",
      defeated: "#862d35"
    }
  }
} as const;

function rendererFrame(): MicroTacticsRendererFrame {
  const session = createSession({
    initialState: createInitialMicroTacticsState(axialHexRadius2Config),
    rng: createRngState(41),
    rules: resolveApprovedMicroTacticsRules(MICRO_TACTICS_APPROVAL)
  });
  const snapshot = session.snapshot();
  return {
    revision: snapshot.revision,
    projection: "hex",
    snapshot,
    selectedEffectId: null,
    reachableLocations: [],
    pathPreview: null,
    effectTargets: []
  };
}

beforeEach(() => {
  FakeResizeObserver.throwOnObserve = false;
  globalThis.ResizeObserver =
    FakeResizeObserver as unknown as typeof ResizeObserver;
});

describe("Micro Tactics projection adapters", () => {
  test("round-trips every axial hex anchor through logical picking", () => {
    const coordinates = [
      { q: -1, r: 0 },
      { q: 0, r: -1 },
      { q: 0, r: 0 },
      { q: 0, r: 1 },
      { q: 1, r: 0 }
    ];
    const topology = createHexTopology(coordinates);
    const adapter = createMicroTacticsProjectionAdapter(topology, "hex");

    expect(adapter.cells.map(cell => cell.locationId)).toEqual(
      coordinates.map(hexLocationId)
    );
    for (const cell of adapter.cells)
      expect(adapter.pick(cell.anchor)).toBe(cell.locationId);
    expect(adapter.pick({ x: -100, y: -100 })).toBeNull();

    const center = adapter.cells.find(
      cell => cell.locationId === hexLocationId({ q: 0, r: 0 })
    )!;
    const right = adapter.cells.find(
      cell => cell.locationId === hexLocationId({ q: 1, r: 0 })
    )!;
    const sharedVertices = center.polygon.filter(vertex =>
      right.polygon.some(
        candidate =>
          Math.hypot(candidate.x - vertex.x, candidate.y - vertex.y) < 1e-7
      )
    );
    expect(sharedVertices).toHaveLength(2);
    const sharedEdgeMidpoint = {
      x: (sharedVertices[0]!.x + sharedVertices[1]!.x) / 2,
      y: (sharedVertices[0]!.y + sharedVertices[1]!.y) / 2
    };
    const expectedOwner =
      adapter.cells.indexOf(center) < adapter.cells.indexOf(right)
        ? center.locationId
        : right.locationId;
    expect(adapter.pick(sharedEdgeMidpoint)).toBe(expectedOwner);
  });

  test("orthographic and isometric adapters preserve square logical identity", () => {
    const topology = createSquareTopology(4, 3);
    const orthographic = createMicroTacticsProjectionAdapter(
      topology,
      "square-orthographic"
    );
    const isometric = createMicroTacticsProjectionAdapter(
      topology,
      "square-isometric"
    );
    const expected = Array.from({ length: 3 }, (_, y) =>
      Array.from({ length: 4 }, (_, x) => squareLocationId({ x, y }))
    ).flat();

    expect(orthographic.cells.map(cell => cell.locationId)).toEqual(expected);
    expect(isometric.cells.map(cell => cell.locationId)).toEqual(expected);
    for (const locationId of expected) {
      const orthographicCell = orthographic.cells.find(
        cell => cell.locationId === locationId
      )!;
      const isometricCell = isometric.cells.find(
        cell => cell.locationId === locationId
      )!;
      expect(orthographic.pick(orthographicCell.anchor)).toBe(locationId);
      expect(isometric.pick(isometricCell.anchor)).toBe(locationId);
    }
    expect(
      isometric.cells.find(cell => cell.locationId === "square:0,0")!.polygon
    ).not.toEqual(
      orthographic.cells.find(cell => cell.locationId === "square:0,0")!.polygon
    );
  });

  test("rejects projection and topology mismatches", () => {
    const square = createSquareTopology(2, 2);
    const hex = createHexTopology([{ q: 0, r: 0 }]);

    expect(() => createMicroTacticsProjectionAdapter(square, "hex")).toThrow(
      "Hex projection requires a hex topology"
    );
    expect(() =>
      createMicroTacticsProjectionAdapter(hex, "square-isometric")
    ).toThrow("Square projection requires a square topology");
  });
});

describe("PixiMicroTacticsRenderer keyboard lifecycle", () => {
  test("mounts a focusable canvas and emits revision-stamped keyboard intents", async () => {
    const application = new FakeApplication();
    const renderer = new PixiMicroTacticsRenderer(
      theme,
      () => application as never
    );
    const target = new FakeTarget();
    const intents: MicroTacticsRendererIntent[] = [];
    const frame = rendererFrame();

    await renderer.mount(target as unknown as HTMLElement, {
      onIntent: intent => intents.push(intent)
    });
    renderer.syncFrame(frame);
    const canvas = application.canvas;

    expect(canvas.attributes.role).toBe("application");
    expect(canvas.attributes.tabindex).toBe("0");
    expect(canvas.attributes["aria-label"]).toContain(
      "Focused location hex:-2,0"
    );
    expect(canvas.attributes["aria-label"]).toContain("plain terrain");

    canvas.dispatch("focus");
    let prevented = false;
    canvas.dispatch("keydown", {
      key: "ArrowRight",
      preventDefault: () => {
        prevented = true;
      }
    });
    expect(prevented).toBe(true);
    expect(intents.at(-1)).toEqual({
      kind: "hover-location",
      revision: frame.revision,
      locationId: "hex:-1,0"
    });
    expect(canvas.attributes["aria-label"]).toContain(
      "Focused location hex:-1,0"
    );

    for (const key of ["Enter", " "]) {
      canvas.dispatch("keydown", { key, preventDefault: () => undefined });
      expect(intents.at(-1)).toEqual({
        kind: "location",
        revision: frame.revision,
        locationId: "hex:-1,0"
      });
    }
    canvas.dispatch("keydown", {
      key: "Escape",
      preventDefault: () => undefined
    });
    expect(intents.at(-1)).toEqual({
      kind: "hover-location",
      revision: frame.revision,
      locationId: null
    });
  });

  test("removes pointer, keyboard, and focus listeners on disposal", async () => {
    const application = new FakeApplication();
    const renderer = new PixiMicroTacticsRenderer(
      theme,
      () => application as never
    );
    const target = new FakeTarget();
    const intents: MicroTacticsRendererIntent[] = [];
    await renderer.mount(target as unknown as HTMLElement, {
      onIntent: intent => intents.push(intent)
    });
    renderer.syncFrame(rendererFrame());
    const canvas = application.canvas;
    canvas.dispatch("focus");
    const before = intents.length;

    renderer.dispose();
    renderer.dispose();

    for (const type of [
      "pointerdown",
      "pointermove",
      "pointerup",
      "pointercancel",
      "pointerleave",
      "wheel",
      "keydown",
      "focus",
      "blur"
    ])
      expect(canvas.listenerCount(type)).toBe(0);
    expect(target.canvases).toHaveLength(0);
    canvas.dispatch("keydown", {
      key: "Enter",
      preventDefault: () => undefined
    });
    expect(intents).toHaveLength(before);
  });

  test("cleans listeners from a failed mount before a clean remount", async () => {
    const failedApplication = new FakeApplication();
    const retryApplication = new FakeApplication();
    const applications = [failedApplication, retryApplication];
    const renderer = new PixiMicroTacticsRenderer(
      theme,
      () => applications.shift() as never
    );
    FakeResizeObserver.throwOnObserve = true;

    const failedMount = renderer.mount(
      new FakeTarget() as unknown as HTMLElement,
      { onIntent: () => undefined }
    );
    expect(failedMount).rejects.toThrow("resize observation failed");
    await failedMount.catch(() => undefined);
    expect(failedApplication.canvas.listenerCount("keydown")).toBe(0);
    expect(failedApplication.canvas.listenerCount("focus")).toBe(0);
    expect(failedApplication.canvas.listenerCount("pointerdown")).toBe(0);

    FakeResizeObserver.throwOnObserve = false;
    await renderer.mount(new FakeTarget() as unknown as HTMLElement, {
      onIntent: () => undefined
    });
    expect(retryApplication.canvas.listenerCount("keydown")).toBe(1);
    expect(retryApplication.canvas.listenerCount("focus")).toBe(1);
    renderer.dispose();
  });
});
