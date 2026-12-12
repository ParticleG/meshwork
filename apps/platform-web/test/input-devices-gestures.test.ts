import { describe, expect, test } from "bun:test";
import { attachGestures } from "../src/input/devices/gestures";
import type { Gesture } from "../src/runtime/scene";
import type { ControlEvent } from "../src/input/types";
import {
  FakeTarget,
  dispatch,
  fakeEnvironment,
  pointer,
  recorder,
  type PointerFields
} from "./input-devices-fixtures";

const settings = { swipeDistance: 40, longPressMs: 450, doubleTapMs: 300 };

function setup(ignore?: (event: PointerEvent) => boolean) {
  const fake = fakeEnvironment();
  const target = new FakeTarget();
  const record = recorder();
  const dispose = attachGestures(target, {
    emit: record.emit,
    now: fake.now,
    settings,
    environment: fake.environment,
    ...(ignore ? { ignore } : {})
  });
  /** One contact pressed at a point and lifted after `ms`. */
  const tap = (ms = 50, fields: PointerFields = {}): void => {
    pointer(target, "pointerdown", fields);
    fake.advance(ms);
    pointer(target, "pointerup", fields);
  };
  return { fake, target, ...record, dispose, tap };
}

const impulse = (gesture: Gesture, at: number): ControlEvent => ({
  kind: "impulse",
  control: { device: "gesture", gesture },
  at
});
const longPress = (kind: "down" | "up", at: number): ControlEvent => ({
  kind,
  control: { device: "gesture", gesture: "long-press" },
  at
});

describe("gesture adapter", () => {
  test("a contact lifted in place is a tap, reported at the lift", () => {
    const { fake, target, events } = setup();
    pointer(target, "pointerdown", { clientX: 50, clientY: 50 });
    fake.advance(100);
    pointer(target, "pointermove", { clientX: 56, clientY: 58 });
    pointer(target, "pointerup", { clientX: 56, clientY: 58 });
    expect(events).toEqual([impulse("tap", 100)]);
    expect(fake.pendingTimers()).toBe(0);
  });

  test("a second tap starting within doubleTapMs adds a double tap", () => {
    const { fake, take, tap } = setup();
    tap(50);
    expect(take()).toEqual([impulse("tap", 50)]);
    fake.advance(300);
    tap(50);
    expect(take()).toEqual([impulse("tap", 400), impulse("double-tap", 400)]);
    fake.advance(100);
    tap(50);
    expect(take()).toEqual([impulse("tap", 550)]);
    fake.advance(301);
    tap(50);
    expect(take()).toEqual([impulse("tap", 901)]);
  });

  test("another gesture between taps breaks a double tap", () => {
    const { fake, target, take, tap } = setup();
    tap(50);
    pointer(target, "pointerdown", {});
    pointer(target, "pointermove", { clientX: 60 });
    pointer(target, "pointerup", { clientX: 60 });
    fake.advance(10);
    tap(10);
    expect(take()).toEqual([
      impulse("tap", 50),
      impulse("swipe-right", 50),
      impulse("tap", 70)
    ]);
  });

  test("holding still for longPressMs holds a long press until the lift", () => {
    const { fake, target, take } = setup();
    pointer(target, "pointerdown", { clientX: 10, clientY: 10 });
    fake.advance(449);
    expect(take()).toEqual([]);
    fake.advance(1);
    expect(take()).toEqual([longPress("down", 450)]);
    pointer(target, "pointermove", { clientX: 90, clientY: 10 });
    fake.advance(100);
    pointer(target, "pointerup", { clientX: 90, clientY: 10 });
    expect(take()).toEqual([longPress("up", 550)]);
  });

  test("leaving the slop cancels the long press and the tap", () => {
    const { fake, target, take } = setup();
    pointer(target, "pointerdown", { clientX: 10, clientY: 10 });
    pointer(target, "pointermove", { clientX: 21, clientY: 10 });
    expect(fake.pendingTimers()).toBe(0);
    fake.advance(1000);
    pointer(target, "pointerup", { clientX: 10, clientY: 10 });
    expect(take()).toEqual([]);
  });

  test("a swipe fires once when the travel reaches swipeDistance", () => {
    const { fake, target, take } = setup();
    pointer(target, "pointerdown", { clientX: 100, clientY: 100 });
    fake.advance(30);
    pointer(target, "pointermove", { clientX: 139, clientY: 100 });
    expect(take()).toEqual([]);
    pointer(target, "pointermove", { clientX: 140, clientY: 100 });
    pointer(target, "pointermove", { clientX: 220, clientY: 100 });
    pointer(target, "pointerup", { clientX: 220, clientY: 100 });
    expect(take()).toEqual([impulse("swipe-right", 30)]);
  });

  test("the dominant axis decides the swipe direction", () => {
    const { target, take } = setup();
    const moves: [number, number, Gesture][] = [
      [-50, 10, "swipe-left"],
      [10, -60, "swipe-up"],
      [5, 45, "swipe-down"],
      [30, -45, "swipe-up"],
      [40, 40, "swipe-right"]
    ];
    for (const [dx, dy, gesture] of moves) {
      pointer(target, "pointerdown", { clientX: 100, clientY: 100 });
      pointer(target, "pointermove", {
        clientX: 100 + dx,
        clientY: 100 + dy
      });
      pointer(target, "pointerup", { clientX: 100 + dx, clientY: 100 + dy });
      expect(take()).toEqual([impulse(gesture, 0)]);
    }
  });

  test("two contacts lifted quickly in place are a two-finger tap", () => {
    const { fake, target, take } = setup();
    pointer(target, "pointerdown", { pointerId: 1, clientX: 10 });
    fake.advance(20);
    pointer(target, "pointerdown", { pointerId: 2, clientX: 80 });
    fake.advance(80);
    pointer(target, "pointerup", { pointerId: 1, clientX: 10 });
    expect(take()).toEqual([]);
    fake.advance(20);
    pointer(target, "pointerup", { pointerId: 2, clientX: 80 });
    fake.advance(1000);
    expect(take()).toEqual([impulse("two-finger-tap", 120)]);
  });

  test("slow, moving or three-finger contacts are no two-finger tap", () => {
    const { fake, target, take } = setup();
    pointer(target, "pointerdown", { pointerId: 1 });
    pointer(target, "pointerdown", { pointerId: 2 });
    fake.advance(450);
    pointer(target, "pointerup", { pointerId: 1 });
    pointer(target, "pointerup", { pointerId: 2 });
    pointer(target, "pointerdown", { pointerId: 3 });
    pointer(target, "pointerdown", { pointerId: 4 });
    pointer(target, "pointermove", { pointerId: 4, clientY: 30 });
    pointer(target, "pointerup", { pointerId: 3 });
    pointer(target, "pointerup", { pointerId: 4, clientY: 30 });
    for (const pointerId of [5, 6, 7])
      pointer(target, "pointerdown", { pointerId });
    for (const pointerId of [5, 6, 7])
      pointer(target, "pointerup", { pointerId });
    expect(take()).toEqual([]);
  });

  test("a second contact during a long press does not end it", () => {
    const { fake, target, take } = setup();
    pointer(target, "pointerdown", { pointerId: 1 });
    fake.advance(450);
    pointer(target, "pointerdown", { pointerId: 2 });
    pointer(target, "pointerup", { pointerId: 2 });
    expect(take()).toEqual([longPress("down", 450)]);
    fake.advance(50);
    pointer(target, "pointerup", { pointerId: 1 });
    expect(take()).toEqual([longPress("up", 500)]);
  });

  test("ignored contacts take no part, other contacts still gesture", () => {
    const control = new EventTarget();
    const { fake, target, take, tap } = setup(
      event => event.target === control
    );
    pointer(target, "pointerdown", { pointerId: 1 }, control);
    fake.advance(1000);
    tap(50, { pointerId: 2 });
    pointer(target, "pointerup", { pointerId: 1 });
    expect(take()).toEqual([impulse("tap", 1050)]);
  });

  test("mouse pointers are ignored and pens gesture like touch", () => {
    const { take, tap } = setup();
    tap(50, { pointerType: "mouse" });
    expect(take()).toEqual([]);
    tap(50, { pointerType: "pen" });
    expect(take()).toEqual([impulse("tap", 100)]);
  });

  test("a cancelled contact fires nothing and ends a long press", () => {
    const { fake, target, take } = setup();
    pointer(target, "pointerdown", {});
    pointer(target, "pointercancel", {});
    pointer(target, "pointerdown", {});
    fake.advance(450);
    pointer(target, "pointercancel", {});
    expect(take()).toEqual([longPress("down", 450), longPress("up", 450)]);
    expect(fake.pendingTimers()).toBe(0);
  });

  test("leaving the page ends a long press and forgets the gesture", () => {
    const { fake, target, take } = setup();
    pointer(target, "pointerdown", {});
    fake.advance(450);
    dispatch(fake.window, "blur", {});
    pointer(target, "pointerup", {});
    expect(take()).toEqual([longPress("down", 450), longPress("up", 450)]);
  });

  test("disposing ends a long press, clears the timer and detaches", () => {
    const { fake, target, take, dispose, tap } = setup();
    pointer(target, "pointerdown", { pointerId: 1 });
    fake.advance(450);
    dispose();
    expect(take()).toEqual([longPress("down", 450), longPress("up", 450)]);
    tap(50);
    expect(take()).toEqual([]);
    expect(fake.pendingTimers()).toBe(0);
    expect(target.listeners).toBe(0);
    expect(fake.window.listeners).toBe(0);
    expect(fake.document.listeners).toBe(0);
  });

  test("disposing before the long press fires leaves no timer behind", () => {
    const { fake, target, take, dispose } = setup();
    pointer(target, "pointerdown", {});
    dispose();
    fake.advance(1000);
    expect(take()).toEqual([]);
    expect(fake.pendingTimers()).toBe(0);
  });
});
