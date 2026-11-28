import { describe, expect, test } from "bun:test";
import {
  SHAKE_COOLDOWN_MS,
  attachShake,
  attachTilt,
  captureNeutral,
  requestMotionPermission,
  screenTilt
} from "../src/input/devices/motion";
import type { ControlEvent, InputSettings } from "../src/input/types";
import { dispatch, fakeEnvironment, recorder } from "./input-devices-fixtures";

type TiltSettings = Pick<
  InputSettings,
  "tiltThreshold" | "tiltDeadZone" | "tiltNeutral"
>;

function tiltSetup(overrides: Partial<TiltSettings> = {}) {
  const fake = fakeEnvironment();
  const record = recorder();
  const dispose = attachTilt({
    emit: record.emit,
    now: fake.now,
    settings: {
      tiltThreshold: 15,
      tiltDeadZone: 5,
      tiltNeutral: { beta: 0, gamma: 0 },
      ...overrides
    },
    environment: fake.environment
  });
  const orient = (beta: number | null, gamma: number | null): void => {
    dispatch(fake.window, "deviceorientation", { alpha: 0, beta, gamma });
  };
  return { fake, ...record, dispose, orient };
}

const tilt = (
  kind: ControlEvent["kind"],
  direction: "left" | "right" | "forward" | "back",
  at = 0
): ControlEvent => ({ kind, control: { device: "tilt", direction }, at });

describe("screen-relative tilt", () => {
  const orientation = { beta: -20, gamma: 10 };
  const neutral = { beta: 0, gamma: 0 };

  test("rotates device angles into screen terms for every quarter turn", () => {
    expect(screenTilt(orientation, neutral, 0)).toEqual({
      right: 10,
      forward: 20
    });
    expect(screenTilt(orientation, neutral, 90)).toEqual({
      right: -20,
      forward: 10
    });
    expect(screenTilt(orientation, neutral, 180)).toEqual({
      right: -10,
      forward: -20
    });
    expect(screenTilt(orientation, neutral, 270)).toEqual({
      right: 20,
      forward: -10
    });
    expect(screenTilt(orientation, neutral, -90)).toEqual(
      screenTilt(orientation, neutral, 270)
    );
  });

  test("measures from the calibrated neutral across the ±180° seam", () => {
    expect(
      screenTilt({ beta: 50, gamma: -25 }, { beta: 40, gamma: -10 }, 0)
    ).toEqual({ right: -15, forward: -10 });
    expect(
      screenTilt({ beta: 170, gamma: 5 }, { beta: -170, gamma: 0 }, 0)
    ).toEqual({ right: 5, forward: 20 });
  });
});

describe("tilt adapter", () => {
  test("holds at the threshold and releases below the dead zone", () => {
    const { fake, take, orient } = tiltSetup();
    const steps: [number, ControlEvent[]][] = [
      [14, []],
      [15, [tilt("down", "right")]],
      [11, []],
      [10, []],
      [9.5, [tilt("up", "right")]],
      [-16, [tilt("down", "left")]]
    ];
    for (const [gamma, expected] of steps) {
      orient(0, gamma);
      expect(take()).toEqual(expected);
    }
    fake.advance(8);
    orient(0, 20);
    expect(take()).toEqual([tilt("up", "left", 8), tilt("down", "right", 8)]);
  });

  test("forward tips the top edge away, back towards the user", () => {
    const { take, orient } = tiltSetup();
    orient(-15, 0);
    expect(take()).toEqual([tilt("down", "forward")]);
    orient(20, 0);
    expect(take()).toEqual([tilt("up", "forward"), tilt("down", "back")]);
  });

  test("follows the screen orientation and the calibrated neutral", () => {
    const { fake, take, orient } = tiltSetup({
      tiltNeutral: { beta: 40, gamma: 0 }
    });
    orient(40, 0);
    expect(take()).toEqual([]);
    orient(20, 0);
    expect(take()).toEqual([tilt("down", "forward")]);
    fake.screen.orientation.angle = 90;
    orient(60, 0);
    expect(take()).toEqual([tilt("up", "forward"), tilt("down", "right")]);
  });

  test("a dead zone past the threshold still releases at neutral", () => {
    const { take, orient } = tiltSetup({ tiltThreshold: 10, tiltDeadZone: 30 });
    orient(0, 12);
    orient(0, 1);
    expect(take()).toEqual([tilt("down", "right")]);
    orient(0, 0);
    expect(take()).toEqual([tilt("up", "right")]);
  });

  test("ignores events without orientation data", () => {
    const { take, orient } = tiltSetup();
    orient(null, 30);
    orient(Number.NaN, 30);
    expect(take()).toEqual([]);
  });

  test("disposing releases held directions and detaches", () => {
    const { fake, take, dispose, orient } = tiltSetup();
    orient(-20, 20);
    take();
    fake.advance(3);
    dispose();
    expect(take()).toEqual([tilt("up", "right", 3), tilt("up", "forward", 3)]);
    orient(0, -40);
    expect(take()).toEqual([]);
    expect(fake.window.listeners).toBe(0);
  });
});

describe("shake adapter", () => {
  function shakeSetup() {
    const fake = fakeEnvironment();
    const record = recorder();
    const dispose = attachShake({
      emit: record.emit,
      now: fake.now,
      settings: { shakeThreshold: 18 },
      environment: fake.environment
    });
    const move = (
      acceleration: {
        x: number | null;
        y: number | null;
        z: number | null;
      } | null,
      accelerationIncludingGravity: {
        x: number;
        y: number;
        z: number;
      } | null = null
    ): void => {
      dispatch(fake.window, "devicemotion", {
        acceleration,
        accelerationIncludingGravity,
        interval: 16
      });
    };
    return { fake, ...record, dispose, move };
  }
  const shake = (at: number): ControlEvent => ({
    kind: "impulse",
    control: { device: "shake" },
    at
  });

  test("an acceleration magnitude reaching the threshold is a shake", () => {
    const { take, move } = shakeSetup();
    move({ x: 10, y: 10, z: 10 });
    move({ x: 12, y: 12, z: 0 });
    expect(take()).toEqual([]);
    move({ x: 15, y: 10, z: 0 });
    expect(take()).toEqual([shake(0)]);
  });

  test("shakes within the cooldown count once", () => {
    const { fake, take, move } = shakeSetup();
    move({ x: 30, y: 0, z: 0 });
    fake.advance(SHAKE_COOLDOWN_MS - 1);
    move({ x: 30, y: 0, z: 0 });
    fake.advance(1);
    move({ x: 30, y: 0, z: 0 });
    expect(take()).toEqual([shake(0), shake(SHAKE_COOLDOWN_MS)]);
  });

  test("without full linear acceleration, gravity is removed from the total", () => {
    const { fake, take, move } = shakeSetup();
    move(null, { x: 0, y: 0, z: 9.81 });
    // An incomplete linear reading is not trusted, even when it is large.
    move({ x: 40, y: null, z: 0 }, { x: 0, y: 9.81, z: 0 });
    move({ x: null, y: null, z: null }, null);
    move(null, null);
    expect(take()).toEqual([]);
    move(null, { x: 0, y: 0, z: 29.81 });
    fake.advance(SHAKE_COOLDOWN_MS);
    move({ x: null, y: 0, z: 0 }, { x: 0, y: -30, z: 0 });
    expect(take()).toEqual([shake(0), shake(SHAKE_COOLDOWN_MS)]);
  });

  test("disposing detaches", () => {
    const { fake, take, dispose, move } = shakeSetup();
    dispose();
    move({ x: 30, y: 0, z: 0 });
    expect(take()).toEqual([]);
    expect(fake.window.listeners).toBe(0);
  });
});

describe("motion permission", () => {
  test("is unsupported without the sensor APIs", async () => {
    expect(await requestMotionPermission({})).toBe("unsupported");
  });

  test("is granted where no request is needed", async () => {
    const scope = {
      DeviceOrientationEvent: class {},
      DeviceMotionEvent: class {}
    };
    expect(await requestMotionPermission(scope)).toBe("granted");
  });

  test("requests both APIs within the calling gesture", async () => {
    const calls: string[] = [];
    const api = (name: string, answer: string) => ({
      requestPermission: () => {
        calls.push(name);
        return Promise.resolve(answer);
      }
    });
    const pending = requestMotionPermission({
      DeviceOrientationEvent: api("orientation", "granted"),
      DeviceMotionEvent: api("motion", "granted")
    });
    expect(calls).toEqual(["orientation", "motion"]);
    expect(await pending).toBe("granted");
  });

  test("is denied when any request is refused or rejected", async () => {
    const grant = { requestPermission: () => Promise.resolve("granted") };
    expect(
      await requestMotionPermission({
        DeviceOrientationEvent: grant,
        DeviceMotionEvent: {
          requestPermission: () => Promise.resolve("denied")
        }
      })
    ).toBe("denied");
    expect(
      await requestMotionPermission({
        DeviceOrientationEvent: {
          requestPermission: () =>
            Promise.reject(new DOMException("No gesture", "NotAllowedError"))
        },
        DeviceMotionEvent: grant
      })
    ).toBe("denied");
  });
});

describe("tilt calibration", () => {
  test("captures the next reported orientation", async () => {
    const fake = fakeEnvironment();
    const pending = captureNeutral(fake.environment);
    dispatch(fake.window, "deviceorientation", { beta: null, gamma: null });
    dispatch(fake.window, "deviceorientation", { beta: 32.5, gamma: -4 });
    expect(await pending).toEqual({ beta: 32.5, gamma: -4 });
    expect(fake.window.listeners).toBe(0);
    expect(fake.pendingTimers()).toBe(0);
  });

  test("gives up when no orientation arrives in time", async () => {
    const fake = fakeEnvironment();
    const pending = captureNeutral(fake.environment, 500);
    fake.advance(499);
    fake.advance(1);
    expect(await pending).toBeUndefined();
    expect(fake.window.listeners).toBe(0);
  });
});
