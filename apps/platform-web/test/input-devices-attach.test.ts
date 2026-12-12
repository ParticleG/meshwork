import { describe, expect, test } from "bun:test";
import { attachDevices, type DeviceSet } from "../src/input/devices/index";
import {
  DEFAULT_INPUT_SETTINGS,
  type Control,
  type ControlEvent,
  type InputSettings,
  type TouchControl
} from "../src/input/types";
import {
  FakeTarget,
  dispatch,
  fakeEnvironment,
  key,
  pad,
  pointer,
  recorder
} from "./input-devices-fixtures";

/** One on-screen control covering the left quarter of the 200 × 100 target in landscape. */
const controls: TouchControl[] = [
  {
    id: "jump",
    label: "Jump",
    portrait: { x: 0, y: 0, width: 100, height: 25 },
    landscape: { x: 0, y: 0, width: 25, height: 100 }
  }
];

function setup(
  devices: (target: FakeTarget) => DeviceSet,
  options: {
    settings?: InputSettings;
    consume?: (control: Control) => boolean;
    ignore?: (event: PointerEvent) => boolean;
  } = {}
) {
  const fake = fakeEnvironment();
  const target = new FakeTarget();
  const record = recorder();
  const dispose = attachDevices(target, {
    emit: record.emit,
    now: fake.now,
    settings: options.settings ?? DEFAULT_INPUT_SETTINGS,
    consume: options.consume ?? (() => false),
    devices: devices(target),
    environment: fake.environment,
    ...(options.ignore ? { ignore: options.ignore } : {})
  });
  return { fake, target, ...record, dispose };
}

const event = (
  kind: ControlEvent["kind"],
  control: Control,
  at = 0
): ControlEvent => ({ kind, control, at });

describe("attachDevices", () => {
  test("attaches only the selected devices", () => {
    const { fake, target, take, dispose } = setup(() => ({ keyboard: true }));
    key(target, "keydown", "KeyA");
    pointer(target, "pointerdown", { pointerType: "mouse" });
    pointer(target, "pointerdown", { pointerId: 2 });
    pointer(target, "pointerup", { pointerId: 2 });
    dispatch(fake.window, "deviceorientation", { beta: -40, gamma: 40 });
    dispatch(fake.window, "devicemotion", {
      acceleration: { x: 50, y: 0, z: 0 },
      accelerationIncludingGravity: null
    });
    expect(fake.pendingFrames()).toBe(0);
    expect(take()).toEqual([event("down", { device: "key", code: "KeyA" })]);
    dispose();
    expect(take()).toEqual([event("up", { device: "key", code: "KeyA" })]);
  });

  test("pointers starting on an on-screen control belong to it alone", () => {
    const button = new EventTarget();
    const { target, take } = setup(
      target => ({
        mouse: true,
        gestures: true,
        touch: { container: target, controls }
      }),
      { ignore: pressed => pressed.target === button }
    );
    const jump: Control = { device: "touch", control: "jump" };
    const onControl = { clientX: 10, clientY: 10 };
    const elsewhere = { clientX: 120, clientY: 50 };

    pointer(target, "pointerdown", onControl);
    pointer(target, "pointerup", onControl);
    expect(take()).toEqual([event("down", jump), event("up", jump)]);

    pointer(target, "pointerdown", elsewhere);
    pointer(target, "pointerup", elsewhere);
    expect(take()).toEqual([
      event("impulse", { device: "gesture", gesture: "tap" })
    ]);

    pointer(target, "pointerdown", elsewhere, button);
    pointer(target, "pointerup", elsewhere);
    expect(take()).toEqual([]);

    pointer(target, "pointerdown", { pointerType: "mouse", ...onControl });
    pointer(target, "pointerup", { pointerType: "mouse", ...onControl });
    expect(take()).toEqual([event("down", jump), event("up", jump)]);

    pointer(target, "pointerdown", { pointerType: "mouse", ...elsewhere });
    pointer(target, "pointerup", { pointerType: "mouse", ...elsewhere });
    expect(take()).toEqual([
      event("down", { device: "mouse", button: 0 }),
      event("up", { device: "mouse", button: 0 })
    ]);
  });

  test("the profile's thresholds reach the adapters", () => {
    const { fake, target, take } = setup(
      () => ({ gamepad: true, gestures: true, tilt: true, shake: true }),
      {
        settings: {
          ...DEFAULT_INPUT_SETTINGS,
          axisThreshold: 0.8,
          swipeDistance: 100,
          tiltThreshold: 40,
          shakeThreshold: 30
        }
      }
    );
    fake.pads.push(pad([], [0]));
    fake.frame();
    fake.pads[0] = pad([], [0.7]);
    fake.frame();
    pointer(target, "pointerdown", {});
    pointer(target, "pointermove", { clientX: 60 });
    dispatch(fake.window, "deviceorientation", { beta: 0, gamma: 35 });
    dispatch(fake.window, "devicemotion", {
      acceleration: { x: 25, y: 0, z: 0 },
      accelerationIncludingGravity: null
    });
    expect(take()).toEqual([]);
    fake.pads[0] = pad([], [0.8]);
    fake.frame();
    pointer(target, "pointermove", { clientX: 100 });
    dispatch(fake.window, "deviceorientation", { beta: 0, gamma: 40 });
    dispatch(fake.window, "devicemotion", {
      acceleration: { x: 30, y: 0, z: 0 },
      accelerationIncludingGravity: null
    });
    expect(take()).toEqual([
      event("down", { device: "axis", axis: 0, direction: 1 }),
      event("impulse", { device: "gesture", gesture: "swipe-right" }),
      event("down", { device: "tilt", direction: "right" }),
      event("impulse", { device: "shake" })
    ]);
  });

  test("consume decides which defaults are suppressed", () => {
    const { target } = setup(() => ({ keyboard: true, mouse: true }), {
      consume: control => control.device === "key" || control.device === "wheel"
    });
    expect(key(target, "keydown", "Space").defaultPrevented).toBe(true);
    expect(
      dispatch(target, "wheel", { deltaX: 0, deltaY: 3 }).defaultPrevented
    ).toBe(true);
    expect(dispatch(target, "contextmenu", {}).defaultPrevented).toBe(false);
  });

  test("disposing detaches every adapter and releases held controls", () => {
    const { fake, target, take, dispose } = setup(target => ({
      keyboard: true,
      gamepad: true,
      mouse: true,
      gestures: true,
      tilt: true,
      shake: true,
      touch: { container: target, controls }
    }));
    fake.pads.push(pad([]));
    fake.frame();
    key(target, "keydown", "KeyA");
    pointer(target, "pointerdown", {
      pointerType: "mouse",
      button: 1,
      buttons: 4,
      clientX: 150
    });
    pointer(target, "pointerdown", { pointerId: 9, clientX: 10 });
    fake.pads[0] = pad([0]);
    fake.frame();
    dispatch(fake.window, "deviceorientation", { beta: 0, gamma: 30 });
    take();
    fake.advance(7);
    dispose();
    dispose();
    expect(take()).toEqual([
      event("up", { device: "key", code: "KeyA" }, 7),
      event("up", { device: "mouse", button: 1 }, 7),
      event("up", { device: "touch", control: "jump" }, 7),
      event("up", { device: "pad", button: 0 }, 7),
      event("up", { device: "tilt", direction: "right" }, 7)
    ]);
    expect(target.listeners).toBe(0);
    expect(fake.window.listeners).toBe(0);
    expect(fake.document.listeners).toBe(0);
    expect(fake.pendingFrames()).toBe(0);
    expect(fake.pendingTimers()).toBe(0);
  });
});
