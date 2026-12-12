import { describe, expect, test } from "bun:test";
import {
  attachTouchControls,
  hitTouchControl
} from "../src/input/devices/touch-controls";
import type { ControlEvent, TouchControl } from "../src/input/types";
import {
  FakeTarget,
  dispatch,
  fakeEnvironment,
  pointer,
  recorder
} from "./input-devices-fixtures";

const layout: TouchControl[] = [
  {
    id: "left",
    label: "Left",
    portrait: { x: 0, y: 0, width: 50, height: 50 },
    landscape: { x: 0, y: 0, width: 25, height: 100 }
  },
  {
    id: "right",
    label: "Right",
    portrait: { x: 50, y: 0, width: 50, height: 50 },
    landscape: { x: 25, y: 0, width: 25, height: 100 }
  },
  {
    id: "fire",
    label: "Fire",
    portrait: { x: 25, y: 50, width: 50, height: 50 },
    landscape: { x: 75, y: 50, width: 25, height: 50 }
  }
];
/** Viewport points inside the container at left 100, top 50, 200 × 100. */
const LEFT = { clientX: 110, clientY: 60 };
const RIGHT = { clientX: 160, clientY: 60 };
const FIRE = { clientX: 260, clientY: 120 };
const BETWEEN = { clientX: 220, clientY: 60 };

function setup(emitted?: (event: ControlEvent) => void) {
  const fake = fakeEnvironment();
  const container = new FakeTarget();
  container.rect = { left: 100, top: 50, width: 200, height: 100 };
  const record = recorder();
  const dispose = attachTouchControls(container, {
    emit: event => {
      record.emit(event);
      emitted?.(event);
    },
    now: fake.now,
    controls: layout,
    environment: fake.environment
  });
  return { fake, container, ...record, dispose };
}

const touch = (
  kind: ControlEvent["kind"],
  control: string,
  at = 0
): ControlEvent => ({ kind, control: { device: "touch", control }, at });

describe("touch control hit-testing", () => {
  const box = { left: 100, top: 50, width: 200, height: 100 };

  test("maps viewport points to percent of the container", () => {
    expect(hitTouchControl(layout, box, 110, 60)?.id).toBe("left");
    expect(hitTouchControl(layout, box, 160, 60)?.id).toBe("right");
    expect(hitTouchControl(layout, box, 299, 149)?.id).toBe("fire");
    expect(hitTouchControl(layout, box, 99, 60)).toBeUndefined();
    expect(hitTouchControl(layout, box, 300, 140)).toBeUndefined();
    expect(hitTouchControl(layout, box, 260, 90)).toBeUndefined();
  });

  test("picks the rect of the container's orientation", () => {
    const portrait = { left: 0, top: 0, width: 100, height: 200 };
    // The same percentage point lands on different controls in each orientation.
    expect(hitTouchControl(layout, portrait, 30, 50)?.id).toBe("left");
    expect(hitTouchControl(layout, box, 160, 75)?.id).toBe("right");
    // A square container counts as portrait.
    expect(
      hitTouchControl(layout, { ...box, width: 100, height: 100 }, 130, 75)?.id
    ).toBe("left");
  });

  test("a later control is on top; an empty box hits nothing", () => {
    const stacked: TouchControl[] = [
      {
        id: "big",
        label: "Big",
        portrait: { x: 0, y: 0, width: 50, height: 50 },
        landscape: { x: 0, y: 0, width: 50, height: 50 }
      },
      {
        id: "small",
        label: "Small",
        portrait: { x: 10, y: 10, width: 10, height: 10 },
        landscape: { x: 10, y: 10, width: 10, height: 10 }
      }
    ];
    const square = { left: 0, top: 0, width: 100, height: 100 };
    expect(hitTouchControl(stacked, square, 15, 15)?.id).toBe("small");
    expect(hitTouchControl(stacked, square, 5, 5)?.id).toBe("big");
    expect(
      hitTouchControl(stacked, { ...square, width: 0 }, 5, 5)
    ).toBeUndefined();
  });
});

describe("touch controls adapter", () => {
  test("a pointer on a control holds it until lifted, with capture", () => {
    const { fake, container, events } = setup();
    pointer(container, "pointerdown", { pointerId: 4, ...LEFT });
    expect(container.captured.has(4)).toBe(true);
    fake.advance(30);
    pointer(container, "pointerup", { pointerId: 4, ...LEFT });
    expect(events).toEqual([touch("down", "left"), touch("up", "left", 30)]);
  });

  test("tracks the controls of a portrait stage; a miss is left alone", () => {
    const { container, take } = setup();
    container.rect = { left: 0, top: 0, width: 100, height: 200 };
    pointer(container, "pointerdown", {
      pointerId: 3,
      clientX: 10,
      clientY: 10
    });
    expect(container.captured.has(3)).toBe(true);
    pointer(container, "pointerup", { pointerId: 3, clientX: 10, clientY: 10 });
    expect(take()).toEqual([touch("down", "left"), touch("up", "left")]);
    pointer(container, "pointerdown", {
      pointerId: 4,
      clientX: 10,
      clientY: 150
    });
    expect(container.captured.has(4)).toBe(false);
    expect(take()).toEqual([]);
  });

  test("sliding between controls releases one and presses the next", () => {
    const { fake, container, take } = setup();
    pointer(container, "pointerdown", LEFT);
    take();
    fake.advance(5);
    pointer(container, "pointermove", RIGHT);
    expect(take()).toEqual([touch("up", "left", 5), touch("down", "right", 5)]);
    pointer(container, "pointermove", { clientX: 170, clientY: 100 });
    expect(take()).toEqual([]);
    pointer(container, "pointermove", BETWEEN);
    expect(take()).toEqual([touch("up", "right", 5)]);
    pointer(container, "pointermove", LEFT);
    expect(take()).toEqual([touch("down", "left", 5)]);
    pointer(container, "pointerup", LEFT);
    expect(take()).toEqual([touch("up", "left", 5)]);
  });

  test("several pointers hold several controls", () => {
    const { container, take } = setup();
    pointer(container, "pointerdown", { pointerId: 1, ...LEFT });
    pointer(container, "pointerdown", { pointerId: 2, ...FIRE });
    expect(take()).toEqual([touch("down", "left"), touch("down", "fire")]);
    pointer(container, "pointerup", { pointerId: 1, ...LEFT });
    expect(take()).toEqual([touch("up", "left")]);
    pointer(container, "pointerup", { pointerId: 2, ...FIRE });
    expect(take()).toEqual([touch("up", "fire")]);
  });

  test("a control held by two pointers stays down until both leave", () => {
    const { container, take } = setup();
    pointer(container, "pointerdown", { pointerId: 1, ...LEFT });
    pointer(container, "pointerdown", {
      pointerId: 2,
      clientX: 120,
      clientY: 80
    });
    expect(take()).toEqual([touch("down", "left")]);
    pointer(container, "pointermove", { pointerId: 1, ...RIGHT });
    expect(take()).toEqual([touch("down", "right")]);
    pointer(container, "pointerup", { pointerId: 2 });
    expect(take()).toEqual([touch("up", "left")]);
    pointer(container, "pointerup", { pointerId: 1 });
    expect(take()).toEqual([touch("up", "right")]);
  });

  test("pointers starting between controls are left alone", () => {
    const { container, take } = setup();
    pointer(container, "pointerdown", BETWEEN);
    pointer(container, "pointermove", LEFT);
    pointer(container, "pointerup", LEFT);
    expect(take()).toEqual([]);
    expect(container.captured.size).toBe(0);
  });

  test("cancel and lost capture release; a descendant's capture does not", () => {
    const { container, take } = setup();
    pointer(container, "pointerdown", { pointerId: 1, ...LEFT });
    pointer(container, "pointercancel", { pointerId: 1 });
    pointer(container, "pointerdown", { pointerId: 2, ...LEFT });
    pointer(container, "lostpointercapture", { pointerId: 2 });
    expect(take().map(event => event.kind)).toEqual([
      "down",
      "up",
      "down",
      "up"
    ]);
    pointer(container, "pointerdown", { pointerId: 3, ...LEFT });
    pointer(
      container,
      "lostpointercapture",
      { pointerId: 3 },
      new EventTarget()
    );
    expect(take().map(event => event.kind)).toEqual(["down"]);
    pointer(container, "pointerup", { pointerId: 3 });
    expect(take().map(event => event.kind)).toEqual(["up"]);
  });

  test("a mouse presses with its primary button only", () => {
    const { container, take } = setup();
    pointer(container, "pointerdown", {
      pointerType: "mouse",
      button: 2,
      buttons: 2,
      ...LEFT
    });
    expect(take()).toEqual([]);
    pointer(container, "pointerdown", { pointerType: "mouse", ...LEFT });
    pointer(container, "pointermove", {
      pointerType: "mouse",
      button: 2,
      buttons: 3,
      ...LEFT
    });
    expect(take()).toEqual([touch("down", "left")]);
    pointer(container, "pointermove", {
      pointerType: "mouse",
      button: 0,
      buttons: 2,
      ...LEFT
    });
    expect(take()).toEqual([touch("up", "left")]);
  });

  test("leaving the page releases every held control", () => {
    const { fake, container, take } = setup();
    pointer(container, "pointerdown", { pointerId: 1, ...LEFT });
    pointer(container, "pointerdown", { pointerId: 2, ...FIRE });
    take();
    fake.document.setVisibility("hidden");
    expect(take()).toEqual([touch("up", "left"), touch("up", "fire")]);
    pointer(container, "pointerup", { pointerId: 1 });
    dispatch(fake.window, "blur", {});
    expect(take()).toEqual([]);
  });

  test("disposing releases held controls and detaches", () => {
    const { fake, container, take, dispose } = setup();
    pointer(container, "pointerdown", LEFT);
    take();
    dispose();
    expect(take()).toEqual([touch("up", "left")]);
    pointer(container, "pointerdown", { pointerId: 2, ...FIRE });
    expect(take()).toEqual([]);
    expect(container.listeners).toBe(0);
    expect(fake.window.listeners).toBe(0);
    expect(fake.document.listeners).toBe(0);
  });

  test("disposing from inside the emit callback stops a slide", () => {
    let dispose = (): void => {};
    const {
      container,
      take,
      dispose: stop
    } = setup(event => {
      if (event.kind === "up") dispose();
    });
    dispose = stop;
    pointer(container, "pointerdown", LEFT);
    pointer(container, "pointermove", RIGHT);
    expect(take()).toEqual([touch("down", "left"), touch("up", "left")]);
    expect(container.listeners).toBe(0);
  });
});
