import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { DomainEvent } from "@meshwork/core";
import type {
  MatchThreeRendererFrame,
  MatchThreeRendererIntent
} from "../src/renderer/pixi/types";
import type {
  MatchThreeBoard,
  MatchThreeEvent
} from "../src/rulesets/match-three";
import { MATCH_THREE_STAGE_DURATION_MS } from "../src/renderer/pixi/match-three-presentation";

type FakeEvent = Record<string, unknown>;
type Listener = (event: FakeEvent) => void;
class FakeContainer {
  readonly children: FakeContainer[] = [];
  readonly position = { set: () => undefined };
  readonly scale = { set: () => undefined };
  readonly label: string;
  constructor(options: { label?: string } = {}) {
    this.label = options.label ?? "";
  }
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
  readonly rectangles: {
    x: number;
    y: number;
    width: number;
    height: number;
  }[] = [];
  readonly circles: { x: number; y: number; radius: number }[] = [];
  readonly fills: unknown[] = [];
  rect(x: number, y: number, width: number, height: number): this {
    this.rectangles.push({ x, y, width, height });
    return this;
  }
  circle(x: number, y: number, radius: number): this {
    this.circles.push({ x, y, radius });
    return this;
  }
  moveTo(): this {
    return this;
  }
  lineTo(): this {
    return this;
  }
  fill(style: unknown): this {
    this.fills.push(style);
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
  readonly listeners = new Map<string, Set<Listener>>();
  parent: FakeTarget | null = null;
  focusCount = 0;
  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }
  addEventListener(type: string, listener: Listener): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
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
    return { left: 0, top: 0, width: 640, height: 640 } as DOMRect;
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
  clientWidth = 700;
  clientHeight = 600;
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
  failInit = false;
  async init(): Promise<void> {
    if (this.failInit) throw new Error("init failed");
  }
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
  disconnectCount = 0;
  constructor(
    readonly callback: (
      entries: { contentRect: { width: number; height: number } }[]
    ) => void
  ) {}
  observe(): void {
    if (FakeResizeObserver.fail) throw new Error("observe failed");
  }
  disconnect(): void {
    this.disconnectCount += 1;
  }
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
  Graphics: FakeGraphics,
  Text: FakeText
}));
await mock.module("pixi.js/unsafe-eval", () => ({}));
// Import after Bun installs the Pixi module fake.
const { PixiMatchThreeRenderer } =
  await import("../src/renderer/pixi/match-three-renderer");

const colors = ["red", "orange", "yellow", "green", "blue", "purple"] as const;
const makeBoard = (offset = 0): MatchThreeBoard =>
  Array.from({ length: 8 }, (_, y) =>
    Array.from(
      { length: 8 },
      (_, x) => colors[(x + y + offset) % colors.length]!
    )
  );
const frame = (
  revision = 0,
  score = 0,
  status: "playing" | "finished" = "playing",
  board: MatchThreeBoard = makeBoard()
): MatchThreeRendererFrame => ({
  revision,
  snapshot: {
    revision,
    state: {
      schemaVersion: 1,
      board,
      score,
      movesRemaining: 20 - revision,
      targetScore: 1000,
      status,
      result: status === "finished" ? "won" : null
    }
  } as MatchThreeRendererFrame["snapshot"]
});
const theme = {
  schemaVersion: 3,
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
    }
  }
} as const;
let media: FakeMediaQuery;
beforeEach(() => {
  FakeResizeObserver.fail = false;
  globalThis.ResizeObserver =
    FakeResizeObserver as unknown as typeof ResizeObserver;
  media = new FakeMediaQuery();
  globalThis.matchMedia = (() => media) as unknown as typeof matchMedia;
});

async function mounted() {
  const application = new FakeApplication();
  const renderer = new PixiMatchThreeRenderer(
    theme,
    () => application as never
  );
  const target = new FakeTarget();
  const intents: MatchThreeRendererIntent[] = [];
  await renderer.mount(target as unknown as HTMLElement, {
    onIntent: intent => intents.push(intent)
  });
  renderer.syncFrame(frame());
  return { application, renderer, target, intents };
}
const pointer = (pointerId: number, clientX: number, clientY: number) => ({
  pointerId,
  button: 0,
  clientX,
  clientY
});
const envelope = (
  order: number,
  event: MatchThreeEvent
): DomainEvent<MatchThreeEvent> => ({ order, revision: 1, tick: 0, event });
const layer = (application: FakeApplication, label: string) =>
  application.stage.children.find(child => child.label === label)!;
const pieces = (application: FakeApplication, label: string) =>
  layer(application, label).children.map(child => {
    const graphics = child as FakeGraphics;
    const { x, y } = graphics.circles[0]!;
    return { x, y, color: graphics.fills[0] };
  });

describe("Pixi Match Three renderer", () => {
  test("mounts a focusable application canvas with dynamic board context", async () => {
    const { application } = await mounted();
    expect(application.canvas.attributes.role).toBe("application");
    expect(application.canvas.attributes.tabindex).toBe("0");
    expect(application.canvas.style.touchAction).toBe("none");
    expect(application.stage.children.map(child => child.label)).toEqual([
      "board",
      "pieces",
      "moving-pieces",
      "effects"
    ]);
    expect(application.canvas.attributes["aria-label"]).toContain(
      "Focused cell 1, 1, red"
    );
    expect(application.canvas.attributes["aria-label"]).toContain(
      "Score 0. 20 moves remaining. Status playing"
    );
    expect(application.canvas.attributes["aria-label"]).toContain("arrow keys");
  });

  test("emits the same revision-stamped swap for click-click, drag, and keyboard", async () => {
    const { application, renderer, intents } = await mounted();
    const canvas = application.canvas;
    canvas.dispatch("pointerdown", pointer(1, 360, 40));
    canvas.dispatch("pointerup", pointer(1, 360, 40));
    canvas.dispatch("pointerdown", pointer(2, 440, 40));
    canvas.dispatch("pointerup", pointer(2, 440, 40));
    expect(intents[0]).toEqual({
      kind: "swap",
      revision: 0,
      from: { x: 4, y: 0 },
      to: { x: 5, y: 0 }
    });
    canvas.dispatch("pointerdown", pointer(3, 360, 40));
    canvas.dispatch("pointermove", pointer(3, 440, 40));
    canvas.dispatch("pointerup", pointer(3, 440, 40));
    expect(intents[1]).toEqual(intents[0]);
    renderer.syncFrame(frame(1));
    canvas.dispatch("keydown", { key: "ArrowLeft" });
    canvas.dispatch("keydown", { key: "Enter" });
    canvas.dispatch("keydown", { key: "ArrowRight" });
    canvas.dispatch("keydown", { key: " ", code: "Space" });
    expect(intents[2]).toEqual({
      kind: "swap",
      revision: 1,
      from: { x: 4, y: 0 },
      to: { x: 5, y: 0 }
    });
  });

  test("prevents diagonal, outside, same-cell, and double submission", async () => {
    const { application, intents } = await mounted();
    const canvas = application.canvas;
    canvas.dispatch("pointerdown", pointer(1, 40, 40));
    canvas.dispatch("pointermove", pointer(1, 120, 120));
    canvas.dispatch("pointerup", pointer(1, 120, 120));
    canvas.dispatch("pointerdown", pointer(2, 40, 40));
    canvas.dispatch("pointerup", pointer(2, 40, 40));
    canvas.dispatch("pointerdown", pointer(3, 40, 40));
    canvas.dispatch("pointerup", pointer(3, 40, 40));
    canvas.dispatch("pointerdown", pointer(4, 40, 40));
    canvas.dispatch("pointermove", pointer(4, 800, 40));
    canvas.dispatch("pointerup", pointer(4, 800, 40));
    canvas.dispatch("pointerup", pointer(4, 120, 40));
    canvas.dispatch("keydown", { key: "Enter" });
    canvas.dispatch("keydown", { key: "Escape" });
    canvas.dispatch("keydown", { key: "ArrowRight" });
    canvas.dispatch("keydown", { key: " ", code: "Space" });
    expect(intents).toHaveLength(0);
  });

  test("keeps the latest authoritative frame available while events remain queued", async () => {
    const { application, renderer } = await mounted();
    renderer.consumeEvents([
      {
        order: 0,
        revision: 1,
        tick: 0,
        event: {
          schemaVersion: 1,
          kind: "swap-committed",
          from: { x: 4, y: 0, color: "blue" },
          to: { x: 5, y: 0, color: "purple" }
        }
      },
      {
        order: 1,
        revision: 1,
        tick: 0,
        event: {
          schemaVersion: 1,
          kind: "board-stabilized",
          board: makeBoard(1),
          score: 160,
          movesRemaining: 19
        }
      }
    ]);
    renderer.syncFrame(frame(1, 160, "playing", makeBoard(1)));
    expect(application.canvas.attributes["aria-label"]).toContain(
      "Score 160. 19 moves remaining"
    );
    expect(application.ticker.listeners.size).toBe(1);
  });

  test("draws both swapped pieces between cells above a fixed background without duplicates", async () => {
    const { application, renderer } = await mounted();
    const background = layer(application, "board").children[0];
    const finalBoard = makeBoard().map(row => [...row]);
    finalBoard[0]![0] = "orange";
    finalBoard[0]![1] = "red";
    renderer.consumeEvents([
      envelope(0, {
        schemaVersion: 1,
        kind: "swap-committed",
        from: { x: 0, y: 0, color: "red" },
        to: { x: 1, y: 0, color: "orange" }
      })
    ]);
    renderer.syncFrame(frame(1, 0, "playing", finalBoard));
    expect(pieces(application, "pieces")).toHaveLength(62);
    expect(pieces(application, "moving-pieces")).toEqual([
      { x: 40, y: 40, color: "#aa0000" },
      { x: 120, y: 40, color: "#bb4400" }
    ]);
    application.ticker.tick(MATCH_THREE_STAGE_DURATION_MS.swap / 4);
    expect(pieces(application, "moving-pieces")).toEqual([
      { x: 52.5, y: 40, color: "#aa0000" },
      { x: 107.5, y: 40, color: "#bb4400" }
    ]);
    expect(
      pieces(application, "pieces").some(
        piece => piece.y === 40 && (piece.x === 40 || piece.x === 120)
      )
    ).toBe(false);
    for (const label of ["pieces", "moving-pieces"])
      expect(
        layer(application, label).children.every(
          child => (child as FakeGraphics).rectangles.length === 0
        )
      ).toBe(true);
    expect(layer(application, "board").children).toEqual([background!]);
    application.ticker.tick(MATCH_THREE_STAGE_DURATION_MS.swap * 0.75);
    expect(pieces(application, "moving-pieces")).toHaveLength(0);
    expect(pieces(application, "pieces")).toHaveLength(64);
    expect(
      pieces(application, "pieces")
        .filter(piece => piece.y === 40 && piece.x < 160)
        .map(({ x, color }) => ({ x, color }))
    ).toEqual([
      { x: 40, color: "#bb4400" },
      { x: 120, color: "#aa0000" }
    ]);
    renderer.dispose();
  });

  test("draws survivors falling and refills entering through the top edge in order", async () => {
    const { application, renderer } = await mounted();
    const source = makeBoard();
    const finalBoard: MatchThreeBoard = source.map((row, y) =>
      row.map((color, x) =>
        x === 0
          ? y === 0
            ? "blue"
            : y === 1
              ? "green"
              : source[y - 2]![0]!
          : color
      )
    );
    renderer.consumeEvents([
      envelope(0, { schemaVersion: 1, kind: "cascade-started", depth: 1 }),
      envelope(1, {
        schemaVersion: 1,
        kind: "cells-cleared",
        depth: 1,
        cells: [
          { x: 0, y: 6, color: source[6]![0]! },
          { x: 0, y: 7, color: source[7]![0]! }
        ]
      }),
      envelope(2, {
        schemaVersion: 1,
        kind: "pieces-fallen",
        depth: 1,
        movements: Array.from({ length: 6 }, (_, y) => ({
          color: source[y]![0]!,
          from: { x: 0, y },
          to: { x: 0, y: y + 2 }
        }))
      }),
      envelope(3, {
        schemaVersion: 1,
        kind: "pieces-refilled",
        depth: 1,
        cells: [
          { x: 0, y: 1, color: "green" },
          { x: 0, y: 0, color: "blue" }
        ]
      }),
      envelope(4, {
        schemaVersion: 1,
        kind: "cascade-completed",
        depth: 1,
        board: finalBoard
      }),
      envelope(5, {
        schemaVersion: 1,
        kind: "board-stabilized",
        board: finalBoard,
        score: 60,
        movesRemaining: 19
      })
    ]);
    renderer.syncFrame(frame(1, 60, "playing", finalBoard));
    application.ticker.tick(
      MATCH_THREE_STAGE_DURATION_MS.clear +
        MATCH_THREE_STAGE_DURATION_MS.fall / 4
    );
    const falling = pieces(application, "moving-pieces");
    expect(falling).toHaveLength(6);
    expect(falling.map(piece => piece.y)).toEqual([
      65, 145, 225, 305, 385, 465
    ]);
    expect(pieces(application, "pieces").every(piece => piece.x !== 40)).toBe(
      true
    );
    application.ticker.tick(MATCH_THREE_STAGE_DURATION_MS.fall * 0.75);
    expect(
      pieces(application, "moving-pieces").map(({ y, color }) => ({
        y,
        color
      }))
    ).toEqual([
      { y: -40, color: "#00aa00" },
      { y: -120, color: "#0000aa" }
    ]);
    application.ticker.tick(MATCH_THREE_STAGE_DURATION_MS.refill * 0.75);
    const incoming = pieces(application, "moving-pieces").sort(
      (left, right) => left.y - right.y
    );
    expect(incoming.map(({ y, color }) => ({ y, color }))).toEqual([
      { y: 15, color: "#0000aa" },
      { y: 95, color: "#00aa00" }
    ]);
    expect(
      pieces(application, "pieces").some(
        piece => piece.x === 40 && piece.y < 160
      )
    ).toBe(false);
    application.ticker.tick(MATCH_THREE_STAGE_DURATION_MS.refill / 4);
    expect(pieces(application, "moving-pieces")).toHaveLength(0);
    expect(pieces(application, "pieces")).toHaveLength(64);
    expect(
      pieces(application, "pieces")
        .filter(piece => piece.x === 40 && piece.y < 160)
        .map(({ y, color }) => ({ y, color }))
    ).toEqual([
      { y: 40, color: "#0000aa" },
      { y: 120, color: "#00aa00" }
    ]);
    renderer.dispose();
  });

  test("keeps in-flight geometry on rapid frames, suspension, and resize, then skips on reduced motion", async () => {
    const { application, renderer } = await mounted();
    const firstBoard = makeBoard().map(row => [...row]);
    firstBoard[0]![0] = "orange";
    firstBoard[0]![1] = "red";
    const finalBoard = firstBoard.map(row => [...row]);
    finalBoard[0]![1] = "yellow";
    finalBoard[0]![2] = "red";
    renderer.consumeEvents([
      envelope(0, {
        schemaVersion: 1,
        kind: "swap-committed",
        from: { x: 0, y: 0, color: "red" },
        to: { x: 1, y: 0, color: "orange" }
      })
    ]);
    renderer.syncFrame(frame(1, 0, "playing", firstBoard));
    application.ticker.tick(MATCH_THREE_STAGE_DURATION_MS.swap / 4);
    const inFlight = pieces(application, "moving-pieces");
    renderer.consumeEvents([
      envelope(1, {
        schemaVersion: 1,
        kind: "swap-committed",
        from: { x: 1, y: 0, color: "red" },
        to: { x: 2, y: 0, color: "yellow" }
      })
    ]);
    renderer.syncFrame(frame(2, 0, "playing", finalBoard));
    renderer.resize(320, 320);
    renderer.suspend();
    application.ticker.tick(10_000);
    expect(pieces(application, "moving-pieces")).toEqual(inFlight);
    renderer.resume();
    renderer.setAnimationMode("accelerated");
    application.ticker.tick(MATCH_THREE_STAGE_DURATION_MS.swap / 4);
    expect(
      pieces(application, "moving-pieces").map(({ x, color }) => ({
        x,
        color
      }))
    ).toEqual([
      { x: 132.5, color: "#aa0000" },
      { x: 187.5, color: "#cccc00" }
    ]);
    for (const listener of media.listeners) listener({ matches: true });
    expect(pieces(application, "moving-pieces")).toHaveLength(0);
    expect(
      pieces(application, "pieces")
        .filter(piece => piece.y === 40 && piece.x < 240)
        .map(({ x, color }) => ({ x, color }))
    ).toEqual([
      { x: 40, color: "#bb4400" },
      { x: 120, color: "#cccc00" },
      { x: 200, color: "#aa0000" }
    ]);
    renderer.dispose();
    application.ticker.tick(10_000);
    expect(application.stage.children).toHaveLength(0);
    expect(application.ticker.listeners.size).toBe(0);
  });

  test("removes dead application semantics from a finished board", async () => {
    const { application, renderer } = await mounted();
    renderer.syncFrame(frame(1, 1_000, "finished"));
    expect(application.canvas.attributes.role).toBe("img");
    expect(application.canvas.attributes.tabindex).toBe("-1");
    expect(application.canvas.attributes["aria-label"]).toContain(
      "Match Three board, finished"
    );
    expect(application.canvas.attributes["aria-label"]).not.toContain(
      "arrow keys"
    );
  });

  test("suspension freezes animation and input, then resume restores both", async () => {
    const { application, renderer, intents } = await mounted();
    renderer.suspend();
    expect(application.canvas.attributes.role).toBe("img");
    expect(application.canvas.attributes.tabindex).toBe("-1");
    expect(application.canvas.attributes["aria-label"]).toContain(
      "Interaction is unavailable"
    );
    application.canvas.dispatch("pointerdown", pointer(1, 360, 40));
    application.canvas.dispatch("pointerup", pointer(1, 440, 40));
    application.ticker.tick(10_000);
    expect(intents).toHaveLength(0);
    expect(application.ticker.stopCount).toBeGreaterThan(0);
    renderer.resume();
    expect(application.canvas.attributes.role).toBe("application");
    expect(application.canvas.attributes.tabindex).toBe("0");
    expect(application.canvas.attributes["aria-label"]).toContain("arrow keys");
    expect(application.ticker.startCount).toBe(1);
  });

  test("supports resize, skipped and reduced-motion convergence idempotently", async () => {
    const { application, renderer } = await mounted();
    renderer.resize(500, 300);
    expect(application.resizeCalls.at(-1)).toEqual([300, 300]);
    renderer.setAnimationMode("skipped");
    renderer.skipAnimations();
    renderer.skipAnimations();
    media.matches = true;
    for (const listener of media.listeners) listener({ matches: true });
    expect(application.ticker.listeners.size).toBe(1);
  });

  test("preserves the initialization error and permits retry before Pixi owns a canvas", async () => {
    const second = new FakeApplication();
    const applications = [new UninitializedApplication(), second];
    const renderer = new PixiMatchThreeRenderer(
      theme,
      () => applications.shift()! as never
    );
    const target = new FakeTarget();
    const firstMount = renderer.mount(target as unknown as HTMLElement, {
      onIntent: () => undefined
    });
    expect(firstMount).rejects.toThrow("init failed");
    await firstMount.catch(() => undefined);
    expect(target.canvases).toHaveLength(0);

    await renderer.mount(target as unknown as HTMLElement, {
      onIntent: () => undefined
    });
    expect(target.canvases).toHaveLength(1);
    renderer.dispose();
    expect(second.destroyCount).toBe(1);
  });

  test("rolls back mount failure, permits retry, and cleans every owned hook once", async () => {
    const first = new FakeApplication();
    const second = new FakeApplication();
    const applications = [first, second];
    const renderer = new PixiMatchThreeRenderer(
      theme,
      () => applications.shift()! as never
    );
    const target = new FakeTarget();
    const finalBoard = makeBoard().map(row => [...row]);
    finalBoard[0]![0] = "orange";
    finalBoard[0]![1] = "red";
    renderer.syncFrame(frame());
    renderer.consumeEvents([
      envelope(0, {
        schemaVersion: 1,
        kind: "swap-committed",
        from: { x: 0, y: 0, color: "red" },
        to: { x: 1, y: 0, color: "orange" }
      })
    ]);
    renderer.syncFrame(frame(1, 0, "playing", finalBoard));
    FakeResizeObserver.fail = true;
    expect(
      renderer.mount(target as unknown as HTMLElement, {
        onIntent: () => undefined
      })
    ).rejects.toThrow("observe failed");
    expect(first.destroyCount).toBe(1);
    FakeResizeObserver.fail = false;
    await renderer.mount(target as unknown as HTMLElement, {
      onIntent: () => undefined
    });
    expect(target.canvases).toHaveLength(1);
    expect(pieces(second, "moving-pieces")).toHaveLength(0);
    expect(pieces(second, "pieces")).toHaveLength(64);
    expect(pieces(second, "pieces").slice(0, 2)).toEqual([
      { x: 40, y: 40, color: "#bb4400" },
      { x: 120, y: 40, color: "#aa0000" }
    ]);
    renderer.consumeEvents([
      envelope(1, {
        schemaVersion: 1,
        kind: "swap-committed",
        from: { x: 0, y: 0, color: "orange" },
        to: { x: 1, y: 0, color: "red" }
      })
    ]);
    renderer.syncFrame(frame(2));
    second.ticker.tick(MATCH_THREE_STAGE_DURATION_MS.swap / 4);
    expect(pieces(second, "moving-pieces")).toEqual([
      { x: 52.5, y: 40, color: "#bb4400" },
      { x: 107.5, y: 40, color: "#aa0000" }
    ]);
    renderer.dispose();
    renderer.dispose();
    expect(second.destroyCount).toBe(1);
    expect(target.canvases).toHaveLength(0);
    expect(second.ticker.listeners.size).toBe(0);
    expect(media.listeners.size).toBe(0);
    for (const type of [
      "pointerdown",
      "pointermove",
      "pointerup",
      "pointercancel",
      "keydown"
    ])
      expect(second.canvas.listenerCount(type)).toBe(0);
  });
});
