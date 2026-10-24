import { beforeEach, describe, expect, mock, test } from "bun:test";
import type {
  CapsuleVirusRendererFrame,
  CapsuleVirusRendererIntent
} from "../src/renderer/pixi/types";
import type { CapsuleVirusState } from "../src/rulesets/capsule-virus";

type FakeEvent = Record<string, unknown>;
type Listener = (event: FakeEvent) => void;

let gamepads: (Gamepad | null)[] = [];

function fakeGamepad(index: number, pressed: readonly number[]): Gamepad {
  return {
    index,
    axes: [0, 0],
    buttons: Array.from({ length: 16 }, (_, buttonIndex) => ({
      pressed: pressed.includes(buttonIndex)
    }))
  } as unknown as Gamepad;
}
async function rejection(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
  throw new Error("Expected promise to reject");
}
class FakeContainer {
  readonly children: FakeContainer[] = [];
  readonly scale = { set: () => undefined };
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
  rect(): this {
    return this;
  }
  circle(): this {
    return this;
  }
  moveTo(): this {
    return this;
  }
  lineTo(): this {
    return this;
  }
  fill(): this {
    return this;
  }
  stroke(): this {
    return this;
  }
}
class FakeCanvas {
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly attributes: Record<string, string> = {};
  readonly listeners = new Map<string, Set<Listener>>();
  parent: FakeTarget | null = null;
  focusCount = 0;
  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }
  addEventListener(type: string, listener: Listener): void {
    const listeners = this.listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }
  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }
  dispatch(type: string, event: FakeEvent = {}): void {
    for (const listener of this.listeners.get(type) ?? [])
      listener({ preventDefault: () => undefined, ...event });
  }
  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
  getBoundingClientRect(): DOMRect {
    return { left: 0, top: 0, width: 384, height: 768 } as DOMRect;
  }
  setPointerCapture(): void {}
  releasePointerCapture(): void {}
  focus(): void {
    this.focusCount += 1;
  }
  remove(): void {
    if (!this.parent) return;
    this.parent.canvases.splice(this.parent.canvases.indexOf(this), 1);
    this.parent = null;
  }
}
class FakeTarget {
  readonly canvases: FakeCanvas[] = [];
  clientWidth = 500;
  clientHeight = 900;
  append(canvas: FakeCanvas): void {
    canvas.parent = this;
    this.canvases.push(canvas);
  }
}
class FakeTicker {
  readonly listeners = new Set<(ticker: { deltaMS: number }) => void>();
  startCount = 0;
  stopCount = 0;
  add(listener: (ticker: { deltaMS: number }) => void): void {
    this.listeners.add(listener);
  }
  remove(listener: (ticker: { deltaMS: number }) => void): void {
    this.listeners.delete(listener);
  }
  start(): void {
    this.startCount += 1;
  }
  stop(): void {
    this.stopCount += 1;
  }
  tick(deltaMS: number): void {
    for (const listener of this.listeners) listener({ deltaMS });
  }
}
class FakeApplication {
  readonly canvas = new FakeCanvas();
  readonly stage = new FakeContainer();
  readonly ticker = new FakeTicker();
  readonly resizeCalls: [number, number][] = [];
  readonly renderer = {
    resize: (width: number, height: number) =>
      this.resizeCalls.push([width, height])
  };
  destroyCount = 0;
  async init(): Promise<void> {}
  destroy(): void {
    this.destroyCount += 1;
    this.canvas.remove();
  }
}
class UninitializedApplication {
  async init(): Promise<void> {
    throw new Error("init failed");
  }
  get canvas(): never {
    throw new Error("canvas unavailable before initialization");
  }
}
class FakeResizeObserver {
  static fail = false;
  constructor(
    readonly callback: (
      entries: { contentRect: { width: number; height: number } }[]
    ) => void
  ) {}
  observe(): void {
    if (FakeResizeObserver.fail) throw new Error("observe failed");
  }
  disconnect(): void {}
}
class FakeMediaQuery {
  matches = false;
  readonly listeners = new Set<Listener>();
  addEventListener(_type: string, listener: Listener): void {
    this.listeners.add(listener);
  }
  removeEventListener(_type: string, listener: Listener): void {
    this.listeners.delete(listener);
  }
}
await mock.module("pixi.js", () => ({
  Application: class {},
  Container: FakeContainer,
  Graphics: FakeGraphics
}));
await mock.module("pixi.js/unsafe-eval", () => ({}));
// Bun must install the Pixi module fake before loading the renderer.
const { PixiCapsuleVirusRenderer } =
  await import("../src/renderer/pixi/capsule-virus-renderer");

const theme = {
  schemaVersion: 4,
  palettes: {
    diskFlipping: {
      board: "#111111",
      grid: "#222222",
      darkDisk: "#333333",
      lightDisk: "#444444",
      legalMove: "#555555"
    },
    fallingBlocks: {
      background: "#111111",
      grid: "#222222",
      ghost: "#333333",
      pieces: {
        bar: "#111111",
        square: "#222222",
        tee: "#333333",
        "skew-left": "#444444",
        "skew-right": "#555555",
        "hook-left": "#666666",
        "hook-right": "#777777"
      }
    },
    microTactics: {
      background: "#111111",
      grid: "#222222",
      plainTerrain: "#333333",
      roughTerrain: "#444444",
      wallTerrain: "#555555",
      playerOneUnit: "#666666",
      playerTwoUnit: "#777777",
      selection: "#888888",
      movement: "#999999",
      attack: "#aaaaaa",
      defeated: "#bbbbbb"
    },
    matchThree: {
      background: "#101010",
      grid: "#202020",
      focus: "#303030",
      selection: "#404040",
      clear: "#505050",
      shuffle: "#606060",
      pieces: {
        red: "#aa0000",
        orange: "#bb4400",
        yellow: "#cccc00",
        green: "#00aa00",
        blue: "#0000aa",
        purple: "#880088"
      }
    },
    capsuleVirus: {
      background: "#111111",
      grid: "#222222",
      focus: "#ffffff",
      link: "#dddddd",
      virus: "#000000",
      clear: "#ffffff",
      gravity: "#00ffff",
      pieces: { red: "#ff0000", yellow: "#ffff00", blue: "#0000ff" }
    }
  }
} as const;
const makeState = (
  revision: number,
  status: "playing" | "won" | "lost" = "playing",
  hasActive = true
): CapsuleVirusState => ({
  schemaVersion: 1,
  board: Array.from({ length: 16 }, () =>
    Array.from({ length: 8 }, () => null)
  ),
  active:
    status === "playing" && hasActive
      ? {
          capsuleIndex: revision,
          orientation: 0,
          origin: { x: 3, y: 0 },
          colors: ["red", "blue"]
        }
      : null,
  bag: { generation: 0, remaining: [] },
  nextCapsuleIndex: revision + 1,
  virusCount: revision + 1,
  groundedSinceTick: null,
  status
});
const frame = (
  revision: number,
  status: "playing" | "won" | "lost" = "playing",
  hasActive = true
): CapsuleVirusRendererFrame => ({
  revision,
  snapshot: {
    revision,
    state: makeState(revision, status, hasActive)
  } as CapsuleVirusRendererFrame["snapshot"]
});
let media: FakeMediaQuery;
beforeEach(() => {
  FakeResizeObserver.fail = false;
  globalThis.ResizeObserver =
    FakeResizeObserver as unknown as typeof ResizeObserver;
  media = new FakeMediaQuery();
  globalThis.matchMedia = (() => media) as unknown as typeof matchMedia;
  gamepads = [];
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { getGamepads: () => gamepads }
  });
});
async function mounted(hasActive = true) {
  const application = new FakeApplication();
  const renderer = new PixiCapsuleVirusRenderer(
    theme,
    () => application as never
  );
  const target = new FakeTarget();
  const intents: CapsuleVirusRendererIntent[] = [];
  await renderer.mount(target as unknown as HTMLElement, {
    onIntent: intent => intents.push(intent)
  });
  renderer.syncFrame(frame(0, "playing", hasActive));
  return { application, renderer, target, intents };
}

describe("Pixi Capsule/Virus renderer", () => {
  test("mounts exactly one authoritative application canvas without a canvas HUD", async () => {
    const { application, target } = await mounted();
    expect(target.canvases).toHaveLength(1);
    expect(application.stage.children).toHaveLength(3);
    expect(application.canvas.attributes.role).toBe("application");
    expect(application.canvas.attributes.tabindex).toBe("0");
    expect(application.canvas.attributes["aria-label"]).toContain("1 viruses");
    expect(application.canvas.attributes["aria-describedby"]).toBe(
      "capsule-board-help capsule-board-state record-mode-status"
    );
    expect(application.canvas.style.touchAction).toBe("pan-y");
  });

  test("keeps the initial pre-spawn board noninteractive", async () => {
    const { application, intents } = await mounted(false);
    expect(application.canvas.attributes.role).toBe("img");
    expect(application.canvas.attributes.tabindex).toBe("-1");
    expect(application.canvas.attributes["aria-label"]).toContain(
      "Waiting for the next active capsule"
    );
    application.canvas.dispatch("keydown", { code: "Space" });
    expect(intents).toHaveLength(0);
  });

  test("emits revision-stamped keyboard intents and leaves touch to visible controls", async () => {
    const { application, intents } = await mounted();
    application.canvas.dispatch("keydown", { code: "ArrowLeft" });
    application.canvas.dispatch("keydown", { code: "ArrowLeft", repeat: true });
    application.canvas.dispatch("pointerdown", {
      pointerId: 2,
      button: 0,
      clientX: 10,
      clientY: 300
    });
    expect(intents).toEqual([{ kind: "move", revision: 0, deltaX: -1 }]);
    expect(application.canvas.listenerCount("pointerdown")).toBe(0);
  });

  test("baselines held gamepad controls across mount, resume, and device changes", async () => {
    gamepads = [fakeGamepad(0, [1])];
    const { application, renderer, intents } = await mounted();
    application.ticker.tick(16);
    expect(intents).toHaveLength(0);

    gamepads = [fakeGamepad(0, [])];
    application.ticker.tick(16);
    gamepads = [fakeGamepad(0, [1])];
    application.ticker.tick(16);
    expect(intents).toEqual([{ kind: "hard-drop", revision: 0 }]);

    renderer.suspend();
    renderer.resume();
    application.ticker.tick(16);
    expect(intents).toHaveLength(1);
    gamepads = [fakeGamepad(0, [])];
    application.ticker.tick(16);
    gamepads = [fakeGamepad(0, [1])];
    application.ticker.tick(16);
    expect(intents).toHaveLength(2);

    gamepads = [fakeGamepad(1, [1])];
    application.ticker.tick(16);
    expect(intents).toHaveLength(2);
  });

  test("keeps the latest authority and ignores stale frames", async () => {
    const { application, renderer, intents } = await mounted();
    renderer.syncFrame(frame(2));
    renderer.syncFrame(frame(1));
    application.canvas.dispatch("keydown", { code: "Space" });
    expect(intents.at(-1)).toEqual({ kind: "hard-drop", revision: 2 });
    expect(application.canvas.attributes["aria-label"]).toContain("3 viruses");
  });

  test("only an unsuspended playing board is interactive", async () => {
    const { application, renderer, intents } = await mounted();
    renderer.suspend();
    expect(application.canvas.attributes.role).toBe("img");
    expect(application.canvas.attributes.tabindex).toBe("-1");
    expect(application.canvas.attributes["aria-label"]).toContain(
      "presentation is suspended"
    );
    application.canvas.dispatch("keydown", { code: "Space" });
    expect(intents).toHaveLength(0);
    renderer.resume();
    expect(application.canvas.attributes.role).toBe("application");
    renderer.syncFrame(frame(1, "won"));
    expect(application.canvas.attributes.role).toBe("img");
    expect(application.canvas.attributes["aria-label"]).toContain("Game won");
    application.canvas.dispatch("keydown", { code: "Space" });
    expect(intents).toHaveLength(0);
  });

  test("resizes, skips animation, and honors reduced motion without authority callbacks", async () => {
    const { application, renderer, intents } = await mounted();
    renderer.resize(500, 600);
    expect(application.resizeCalls.at(-1)).toEqual([300, 600]);
    renderer.resize(100, 200);
    expect(application.resizeCalls.at(-1)).toEqual([100, 200]);
    renderer.setAnimationMode("accelerated");
    renderer.consumeEvents([
      {
        order: 0,
        revision: 1,
        tick: 1,
        event: { schemaVersion: 1, kind: "game-won", virusCount: 0 }
      }
    ]);
    renderer.syncFrame(frame(1, "won"));
    media.matches = true;
    for (const listener of media.listeners) listener({ matches: true });
    renderer.skipAnimations();
    renderer.skipAnimations();
    application.ticker.tick(10_000);
    expect(application.canvas.attributes["aria-label"]).toContain("Game won");
    expect(intents).toHaveLength(0);
  });

  test("preserves pre-init errors without teardown and permits retry", async () => {
    const second = new FakeApplication();
    const applications = [new UninitializedApplication(), second];
    const renderer = new PixiCapsuleVirusRenderer(
      theme,
      () => applications.shift()! as never
    );
    const target = new FakeTarget();
    expect(
      (
        await rejection(
          renderer.mount(target as unknown as HTMLElement, {
            onIntent: () => undefined
          })
        )
      ).message
    ).toBe("init failed");
    expect(target.canvases).toHaveLength(0);
    await renderer.mount(target as unknown as HTMLElement, {
      onIntent: () => undefined
    });
    expect(target.canvases).toHaveLength(1);
    renderer.dispose();
    expect(second.destroyCount).toBe(1);
  });

  test("rolls back post-init failure and disposes every hook idempotently", async () => {
    const first = new FakeApplication();
    const second = new FakeApplication();
    const applications = [first, second];
    const renderer = new PixiCapsuleVirusRenderer(
      theme,
      () => applications.shift()! as never
    );
    const target = new FakeTarget();
    FakeResizeObserver.fail = true;
    expect(
      (
        await rejection(
          renderer.mount(target as unknown as HTMLElement, {
            onIntent: () => undefined
          })
        )
      ).message
    ).toBe("observe failed");
    expect(first.destroyCount).toBe(1);
    FakeResizeObserver.fail = false;
    await renderer.mount(target as unknown as HTMLElement, {
      onIntent: () => undefined
    });
    renderer.dispose();
    renderer.dispose();
    expect(second.destroyCount).toBe(1);
    expect(target.canvases).toHaveLength(0);
    expect(second.ticker.listeners.size).toBe(0);
    expect(media.listeners.size).toBe(0);
    expect(second.canvas.listenerCount("keydown")).toBe(0);
  });
});
