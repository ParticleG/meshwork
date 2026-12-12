import { describe, expect, test } from "bun:test";
import { attachGamepad } from "../src/input/devices/gamepad";
import type { Control, ControlEvent } from "../src/input/types";
import { fakeEnvironment, pad, recorder } from "./input-devices-fixtures";

function setup(axisThreshold = 0.5, emitted?: (event: ControlEvent) => void) {
  const fake = fakeEnvironment();
  const record = recorder();
  const dispose = attachGamepad({
    emit: event => {
      record.emit(event);
      emitted?.(event);
    },
    now: fake.now,
    axisThreshold,
    environment: fake.environment
  });
  return { fake, ...record, dispose };
}

const button = (index: number): Control => ({ device: "pad", button: index });
const axis = (index: number, direction: -1 | 1): Control => ({
  device: "axis",
  axis: index,
  direction
});

describe("gamepad adapter", () => {
  test("polls every animation frame and merges pads", () => {
    const { fake, take } = setup();
    fake.pads.push(pad([]), pad([]));
    fake.frame();
    fake.advance(16);
    fake.pads[0] = pad([0]);
    fake.frame();
    expect(take()).toEqual([{ kind: "down", control: button(0), at: 16 }]);
    fake.pads[1] = pad([0]);
    fake.frame();
    fake.pads[0] = pad([]);
    fake.frame();
    expect(take()).toEqual([]);
    fake.advance(16);
    fake.pads[1] = pad([]);
    fake.frame();
    expect(take()).toEqual([{ kind: "up", control: button(0), at: 32 }]);
    expect(fake.pendingFrames()).toBe(1);
  });

  test("controls active on the first frame count only after a release", () => {
    const { fake, take } = setup();
    fake.pads.push(pad([3], [0.9]));
    fake.frame();
    fake.frame();
    expect(take()).toEqual([]);
    fake.pads[0] = pad([], [0]);
    fake.frame();
    expect(take()).toEqual([]);
    fake.pads[0] = pad([3], [0.9]);
    fake.frame();
    expect(take()).toEqual([
      { kind: "down", control: button(3), at: 0 },
      { kind: "down", control: axis(0, 1), at: 0 }
    ]);
  });

  test("an axis direction holds at the threshold and releases 0.1 below it", () => {
    const { fake, take } = setup(0.5);
    fake.pads.push(pad([], [0]));
    fake.frame();
    const steps: [number, ControlEvent["kind"] | undefined][] = [
      [0.49, undefined],
      [0.5, "down"],
      [0.45, undefined],
      [0.4, undefined],
      [0.39, "up"],
      [0.45, undefined],
      [0.5, "down"]
    ];
    for (const [value, kind] of steps) {
      fake.pads[0] = pad([], [value]);
      fake.frame();
      expect(take().map(event => event.kind)).toEqual(kind ? [kind] : []);
    }
    fake.pads[0] = pad([], [-0.7]);
    fake.frame();
    expect(take()).toEqual([
      { kind: "up", control: axis(0, 1), at: 0 },
      { kind: "down", control: axis(0, -1), at: 0 }
    ]);
  });

  test("the lowest threshold still releases at rest", () => {
    const { fake, take } = setup(0.1);
    fake.pads.push(pad([], [0, 0]));
    fake.frame();
    fake.pads[0] = pad([], [0, -0.1]);
    fake.frame();
    expect(take()).toEqual([{ kind: "down", control: axis(1, -1), at: 0 }]);
    fake.pads[0] = pad([], [0, -0.02]);
    fake.frame();
    expect(take()).toEqual([]);
    fake.pads[0] = pad([], [0, 0]);
    fake.frame();
    expect(take()).toEqual([{ kind: "up", control: axis(1, -1), at: 0 }]);
  });

  test("reports buttons 0..63 and axes 0..15 only", () => {
    const { fake, take } = setup();
    fake.pads.push(pad([]));
    fake.frame();
    const axes = Array.from({ length: 17 }, () => 0);
    axes[15] = -1;
    axes[16] = 1;
    fake.pads[0] = pad([63, 64, 65], axes);
    fake.frame();
    expect(take().map(event => event.control)).toEqual([
      button(63),
      axis(15, -1)
    ]);
  });

  test("releases come before presses within a frame and share its time", () => {
    const { fake, take } = setup();
    fake.pads.push(pad([]));
    fake.frame();
    fake.pads[0] = pad([2]);
    fake.frame();
    take();
    fake.advance(16);
    fake.pads[0] = pad([1]);
    fake.frame();
    expect(take()).toEqual([
      { kind: "up", control: button(2), at: 16 },
      { kind: "down", control: button(1), at: 16 }
    ]);
  });

  test("blocked gamepad access reads as no pads", () => {
    const fake = fakeEnvironment();
    const { events, emit } = recorder();
    let blocked = false;
    attachGamepad({
      emit,
      now: fake.now,
      axisThreshold: 0.5,
      environment: {
        ...fake.environment,
        getGamepads: () => {
          if (blocked) throw new DOMException("Blocked", "SecurityError");
          return fake.pads;
        }
      }
    });
    fake.pads.push(pad([]));
    fake.frame();
    fake.pads[0] = pad([0]);
    fake.frame();
    blocked = true;
    fake.frame();
    expect(events.map(event => event.kind)).toEqual(["down", "up"]);
    expect(fake.pendingFrames()).toBe(1);
  });

  test("stopping cancels polling and releases held controls", () => {
    const { fake, take, dispose } = setup();
    fake.pads.push(pad([]));
    fake.frame();
    fake.pads[0] = pad([5], [0, 0.8]);
    fake.frame();
    take();
    fake.advance(40);
    dispose();
    dispose();
    expect(take()).toEqual([
      { kind: "up", control: button(5), at: 40 },
      { kind: "up", control: axis(1, 1), at: 40 }
    ]);
    expect(fake.pendingFrames()).toBe(0);
    fake.pads[0] = pad([]);
    fake.frame();
    expect(take()).toEqual([]);
  });

  test("stopping from inside the emit callback ends the frame", () => {
    let dispose = (): void => {};
    const {
      fake,
      take,
      dispose: stop
    } = setup(0.5, event => {
      if (event.kind === "down") dispose();
    });
    dispose = stop;
    fake.pads.push(pad([]));
    fake.frame();
    fake.pads[0] = pad([0, 1]);
    fake.frame();
    expect(take()).toEqual([
      { kind: "down", control: button(0), at: 0 },
      { kind: "up", control: button(0), at: 0 }
    ]);
    expect(fake.pendingFrames()).toBe(0);
  });

  test("without the Gamepad API nothing polls", () => {
    const fake = fakeEnvironment();
    const { events, emit } = recorder();
    const dispose = attachGamepad({
      emit,
      now: fake.now,
      axisThreshold: 0.5,
      environment: { ...fake.environment, getGamepads: undefined }
    });
    expect(fake.pendingFrames()).toBe(0);
    dispose();
    expect(events).toEqual([]);
  });
});
