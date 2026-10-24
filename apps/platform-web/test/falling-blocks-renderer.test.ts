import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { DomainEvent, Snapshot } from "@meshwork/core";
import type {
  FallingBlocksEvent,
  FallingBlocksSchedulerPayload,
  FallingBlocksState
} from "../src/rulesets/falling-blocks";

class FakeContainer {
  readonly label: string;
  static instances: FakeContainer[] = [];
  readonly children: FakeContainer[] = [];
  readonly position = { set: () => undefined };
  readonly scale = { set: () => undefined };
  alpha = 1;
  destroyCalls = 0;

  constructor(options?: { label?: string }) {
    this.label = options?.label ?? "display";
    FakeContainer.instances.push(this);
  }

  addChild(...children: FakeContainer[]): this {
    this.children.push(...children);
    return this;
  }

  removeChildren(): FakeContainer[] {
    return this.children.splice(0);
  }

  destroy(): void {
    this.destroyCalls += 1;
    this.removeChildren().forEach(child => child.destroy());
  }
}

class FakeGraphics extends FakeContainer {
  static fillInputs: unknown[] = [];
  static strokeInputs: unknown[] = [];

  roundRect(): this {
    return this;
  }
  rect(): this {
    return this;
  }
  moveTo(): this {
    return this;
  }
  lineTo(): this {
    return this;
  }
  fill(value?: unknown): this {
    FakeGraphics.fillInputs.push(value);
    return this;
  }
  stroke(value?: unknown): this {
    FakeGraphics.strokeInputs.push(value);
    return this;
  }
}

class FakeText extends FakeContainer {}

// The renderer is imported after registering the isolated Pixi module fake.
await mock.module("pixi.js", () => ({
  Application: class {},
  Container: FakeContainer,
  Graphics: FakeGraphics,
  Text: FakeText
}));
await mock.module("pixi.js/unsafe-eval", () => ({}));

const { PixiFallingBlocksRenderer } =
  await import("../src/renderer/pixi/falling-blocks-renderer");

type TickListener = (ticker: { deltaMS: number }) => void;

class FakeTicker {
  listener: TickListener | null = null;
  addCalls = 0;
  removeCalls = 0;
  startCalls = 0;
  stopCalls = 0;

  add(listener: TickListener): void {
    this.addCalls += 1;
    this.listener = listener;
  }

  remove(listener: TickListener): void {
    expect(this.listener).toBe(listener);
    this.removeCalls += 1;
    this.listener = null;
  }

  start(): void {
    this.startCalls += 1;
  }

  stop(): void {
    this.stopCalls += 1;
  }

  frame(deltaMS: number): void {
    this.listener?.({ deltaMS });
  }
}

class FakeCanvas {
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly attributes: Record<string, string> = {};
  parent: FakeTarget | null = null;

  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }

  remove(): void {
    if (!this.parent) return;
    const index = this.parent.canvases.indexOf(this);
    if (index >= 0) this.parent.canvases.splice(index, 1);
    this.parent = null;
  }
}

class FakeTarget {
  readonly canvases: FakeCanvas[] = [];
  clientWidth = 360;
  clientHeight = 720;
  throwOnAppend = false;

  append(canvas: FakeCanvas): void {
    if (this.throwOnAppend) throw new Error("append failed");
    canvas.parent = this;
    this.canvases.push(canvas);
  }
}

class FakeApplication {
  readonly canvas = new FakeCanvas();
  readonly stage = new FakeContainer({ label: "stage" });
  readonly ticker = new FakeTicker();
  readonly resizeCalls: [number, number][] = [];
  readonly renderer = {
    resize: (width: number, height: number) => {
      this.resizeCalls.push([width, height]);
    }
  };
  initCalls = 0;
  destroyCalls = 0;
  destroyArguments: unknown[] | null = null;
  initOptions: unknown = null;

  async init(options: unknown): Promise<void> {
    this.initCalls += 1;
    this.initOptions = options;
  }

  destroy(...args: unknown[]): void {
    this.destroyCalls += 1;
    this.destroyArguments = args;
    this.canvas.remove();
  }
}

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  disconnectCalls = 0;
  observeCalls = 0;

  constructor(
    readonly callback: (
      entries: { contentRect: { width: number; height: number } }[]
    ) => void
  ) {
    FakeResizeObserver.instances.push(this);
  }

  observe(): void {
    this.observeCalls += 1;
  }

  disconnect(): void {
    this.disconnectCalls += 1;
  }
}

function snapshot(
  occupied: readonly { x: number; y: number }[] = []
): Snapshot<FallingBlocksState, FallingBlocksSchedulerPayload> {
  const board = Array.from({ length: 20 }, () =>
    Array<FallingBlocksState["board"][number][number]>(10).fill(null)
  );
  for (const cell of occupied) board[cell.y]![cell.x] = "tee";
  return {
    state: {
      schemaVersion: 1,
      board,
      active: null,
      bag: { remaining: [], generation: 0 },
      score: occupied.length,
      lines: 0,
      groundedSinceTick: null,
      status: "playing"
    }
  } as unknown as Snapshot<FallingBlocksState, FallingBlocksSchedulerPayload>;
}

function event(
  order: number,
  value: FallingBlocksEvent
): DomainEvent<FallingBlocksEvent> {
  return { order, revision: 1, tick: 1, event: value };
}

beforeEach(() => {
  FakeResizeObserver.instances = [];
  FakeContainer.instances = [];
  FakeGraphics.fillInputs = [];
  FakeGraphics.strokeInputs = [];
  globalThis.ResizeObserver =
    FakeResizeObserver as unknown as typeof ResizeObserver;
});

describe("PixiFallingBlocksRenderer", () => {
  test("keeps authoritative snapshot rendering independent from delayed effects", async () => {
    const application = new FakeApplication();
    const renderer = new PixiFallingBlocksRenderer(() => application as never);
    const target = new FakeTarget();
    const first = snapshot([{ x: 1, y: 19 }]);
    const second = snapshot([
      { x: 2, y: 18 },
      { x: 3, y: 18 }
    ]);
    const authorityBefore = structuredClone(second.state);

    await renderer.mount(target as unknown as HTMLElement);
    renderer.syncSnapshot(first);
    renderer.consumeEvents([
      event(4, {
        schemaVersion: 1,
        kind: "locked",
        piece: "tee",
        cells: [{ x: 1, y: 19 }]
      })
    ]);
    renderer.syncSnapshot(second);

    const settled = application.stage.children.find(
      child => child.label === "settled"
    );
    const effects = application.stage.children.find(
      child => child.label === "effects"
    );
    expect(settled?.children).toHaveLength(2);
    expect(effects?.children).toHaveLength(1);
    application.ticker.frame(10_000);
    expect(settled?.children).toHaveLength(2);
    expect(effects?.children).toHaveLength(0);
    expect(second.state).toEqual(authorityBefore);
  });

  test("enforces event order without blocking later snapshot sync", async () => {
    const application = new FakeApplication();
    const renderer = new PixiFallingBlocksRenderer(() => application as never);
    await renderer.mount(new FakeTarget() as unknown as HTMLElement);
    renderer.consumeEvents([
      event(1, {
        schemaVersion: 1,
        kind: "rows-cleared",
        rows: [19]
      })
    ]);
    expect(() =>
      renderer.consumeEvents([
        event(3, {
          schemaVersion: 1,
          kind: "scored",
          delta: 100,
          total: 100
        })
      ])
    ).toThrow("Renderer received events out of order");

    renderer.syncSnapshot(snapshot([{ x: 0, y: 19 }]));
    const settled = application.stage.children.find(
      child => child.label === "settled"
    );
    expect(settled?.children).toHaveLength(1);
  });

  test("resizes deterministically within the board aspect ratio", async () => {
    const application = new FakeApplication();
    const renderer = new PixiFallingBlocksRenderer(() => application as never);
    await renderer.mount(new FakeTarget() as unknown as HTMLElement);

    renderer.resize(1_000, 1_000);
    renderer.resize(1_000, 1_000);

    expect(application.resizeCalls.slice(-2)).toEqual([
      [500, 1_000],
      [500, 1_000]
    ]);
  });

  test("suspend and resume are idempotent and pause presentation time", async () => {
    const application = new FakeApplication();
    const renderer = new PixiFallingBlocksRenderer(() => application as never);
    await renderer.mount(new FakeTarget() as unknown as HTMLElement);
    renderer.consumeEvents([
      event(1, {
        schemaVersion: 1,
        kind: "rows-cleared",
        rows: [19]
      })
    ]);
    const effects = application.stage.children.find(
      child => child.label === "effects"
    );

    renderer.suspend();
    renderer.suspend();
    application.ticker.frame(10_000);
    expect(effects?.children).toHaveLength(1);
    expect(application.ticker.stopCalls).toBe(1);

    renderer.resume();
    renderer.resume();
    application.ticker.frame(10_000);
    expect(effects?.children).toHaveLength(0);
    expect(application.ticker.startCalls).toBe(1);
  });

  test("rolls mount failures back and allows a clean retry", async () => {
    const failedApplication = new FakeApplication();
    const retryApplication = new FakeApplication();
    const applications = [failedApplication, retryApplication];
    const renderer = new PixiFallingBlocksRenderer(
      () => applications.shift() as never
    );
    const failingTarget = new FakeTarget();
    failingTarget.throwOnAppend = true;

    const failedMount = renderer.mount(failingTarget as unknown as HTMLElement);
    expect(failedMount).rejects.toThrow("append failed");
    await failedMount.catch(() => undefined);
    expect(failedApplication.destroyCalls).toBe(1);
    expect(failedApplication.stage.children).toHaveLength(0);
    expect(
      FakeContainer.instances
        .filter(container => container.label !== "stage")
        .every(container => container.destroyCalls === 1)
    ).toBe(true);

    const target = new FakeTarget();
    await renderer.mount(target as unknown as HTMLElement);
    expect(target.canvases).toHaveLength(1);
    const duplicateMount = renderer.mount(target as unknown as HTMLElement);
    expect(duplicateMount).rejects.toThrow("Renderer is already mounted");
    await duplicateMount.catch(() => undefined);
    expect(target.canvases).toHaveLength(1);
  });

  test("disposes canvas, ticker, observer, and display resources exactly once", async () => {
    const application = new FakeApplication();
    const renderer = new PixiFallingBlocksRenderer(() => application as never);
    const target = new FakeTarget();
    await renderer.mount(target as unknown as HTMLElement);
    const layers = [...application.stage.children];

    renderer.dispose();
    renderer.dispose();

    expect(target.canvases).toHaveLength(0);
    expect(application.ticker.addCalls).toBe(1);
    expect(application.ticker.removeCalls).toBe(1);
    expect(application.ticker.stopCalls).toBe(1);
    expect(application.destroyCalls).toBe(1);
    expect(application.destroyArguments).toEqual([
      { removeView: true },
      { children: false, texture: true, textureSource: true }
    ]);
    expect(FakeResizeObserver.instances[0]?.disconnectCalls).toBe(1);
    expect(layers.every(layer => layer.destroyCalls === 1)).toBe(true);
  });

  test("passes distinct validated theme colors to Pixi drawing inputs", async () => {
    const plain = {
      schemaVersion: 1,
      palettes: {
        diskFlipping: {
          board: "#477a55",
          grid: "#31583d",
          darkDisk: "#263238",
          lightDisk: "#f4f1e8",
          legalMove: "#a8c7ae"
        },
        fallingBlocks: {
          background: "#20252b",
          grid: "#343b43",
          ghost: "#8b949e",
          pieces: {
            bar: "#4ea5b9",
            square: "#c7b84d",
            tee: "#8a68a6",
            "skew-left": "#b85d62",
            "skew-right": "#5d9f68",
            "hook-left": "#5876a3",
            "hook-right": "#c78945"
          }
        }
      }
    } as const;
    const contrast = {
      ...plain,
      palettes: {
        ...plain.palettes,
        fallingBlocks: {
          background: "#000000",
          grid: "#ffffff",
          ghost: "#ffe600",
          pieces: {
            ...plain.palettes.fallingBlocks.pieces,
            tee: "#d400ff"
          }
        }
      }
    } as const;

    const plainApplication = new FakeApplication();
    const plainRenderer = new PixiFallingBlocksRenderer(
      () => plainApplication as never,
      plain
    );
    await plainRenderer.mount(new FakeTarget() as unknown as HTMLElement);
    plainRenderer.syncSnapshot(snapshot([{ x: 1, y: 1 }]));
    const plainInputs = JSON.stringify({
      init: plainApplication.initOptions,
      fills: FakeGraphics.fillInputs,
      strokes: FakeGraphics.strokeInputs
    });

    FakeGraphics.fillInputs = [];
    FakeGraphics.strokeInputs = [];
    const contrastApplication = new FakeApplication();
    const contrastRenderer = new PixiFallingBlocksRenderer(
      () => contrastApplication as never,
      contrast
    );
    await contrastRenderer.mount(new FakeTarget() as unknown as HTMLElement);
    contrastRenderer.syncSnapshot(snapshot([{ x: 1, y: 1 }]));
    const contrastInputs = JSON.stringify({
      init: contrastApplication.initOptions,
      fills: FakeGraphics.fillInputs,
      strokes: FakeGraphics.strokeInputs
    });

    expect(plainInputs).toContain("#20252b");
    expect(plainInputs).toContain("#8a68a6");
    expect(contrastInputs).toContain("#000000");
    expect(contrastInputs).toContain("#d400ff");
    expect(contrastInputs).not.toBe(plainInputs);
  });
});
