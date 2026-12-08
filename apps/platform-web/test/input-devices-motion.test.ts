import { describe, expect, test } from "bun:test";
import {
  SHAKE_COOLDOWN_MS,
  attachShake,
  attachTilt,
  captureNeutral,
  requestMotionPermission,
  screenPose,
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

function expectAngles<T extends Record<string, number>>(
  actual: T,
  expected: T
): void {
  for (const [name, value] of Object.entries(expected))
    expect(actual[name]).toBeCloseTo(value, 9);
}

describe("screen-relative tilt", () => {
  const flat = { beta: 0, gamma: 0 };

  test("rotates device angles into screen terms for every quarter turn", () => {
    const pitched = { beta: -20, gamma: 0 };
    const rolled = { beta: 0, gamma: 10 };
    const cases: [number, [number, number], [number, number]][] = [
      [0, [0, 20], [10, 0]],
      [90, [-20, 0], [0, 10]],
      [180, [0, -20], [-10, 0]],
      [270, [20, 0], [0, -10]],
      [-90, [20, 0], [0, -10]]
    ];
    for (const [angle, [right, forward], [rollRight, rollForward]] of cases) {
      expectAngles(screenTilt(pitched, flat, angle), { right, forward });
      expectAngles(screenTilt(rolled, flat, angle), {
        right: rollRight,
        forward: rollForward
      });
    }
  });

  test("measures from the calibrated neutral across the ±180° seam", () => {
    expectAngles(
      screenTilt({ beta: 50, gamma: 0 }, { beta: 40, gamma: 0 }, 0),
      { right: 0, forward: -10 }
    );
    expectAngles(
      screenTilt({ beta: 170, gamma: 0 }, { beta: -170, gamma: 0 }, 0),
      { right: 0, forward: 20 }
    );
  });

  test("an upright device with an unstable gamma does not lean", () => {
    const neutral = { beta: 85, gamma: 0 };
    for (const gamma of [-89, -60, 60, 89])
      expect(
        Math.abs(screenTilt({ beta: 89, gamma }, neutral, 0).right)
      ).toBeLessThan(2);
    // Turning it like a steering wheel does.
    expect(
      screenTilt({ beta: 60, gamma: 89 }, neutral, 0).right
    ).toBeGreaterThan(25);
  });

  test("a screen on its side reports no pitch", () => {
    expect(screenTilt({ beta: 5, gamma: 88 }, flat, 0).forward).toBe(0);
  });

  test("a pose is the same in every screen orientation", () => {
    expectAngles(screenPose({ beta: 32.5, gamma: -4 }, 0), {
      beta: 32.5,
      gamma: -4
    });
    // Held at 40° in landscape, the device itself reports a roll.
    expectAngles(screenPose({ beta: 0, gamma: -40 }, 90), {
      beta: 40,
      gamma: 0
    });
    expectAngles(screenPose({ beta: 0, gamma: 40 }, 270), {
      beta: 40,
      gamma: 0
    });
  });
});

describe("tilt adapter", () => {
  test("holds at the threshold and releases below the dead zone", () => {
    const { fake, take, orient } = tiltSetup();
    const steps: [number, ControlEvent[]][] = [
      [14, []],
      [15.5, [tilt("down", "right")]],
      [11, []],
      [10.5, []],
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
    orient(-15.5, 0);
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
    // The same 40° pose in landscape is neutral again.
    fake.screen.orientation.angle = 90;
    orient(0, -40);
    expect(take()).toEqual([tilt("up", "forward")]);
    orient(20, -40);
    expect(take()).toEqual([tilt("down", "right")]);
    orient(0, -20);
    expect(take()).toEqual([tilt("up", "right"), tilt("down", "forward")]);
  });

  test("near upright, gamma noise holds nothing sideways", () => {
    const { take, orient } = tiltSetup({
      tiltNeutral: { beta: 85, gamma: 0 }
    });
    for (const gamma of [80, -80, 45, -45]) orient(89, gamma);
    expect(take()).toEqual([]);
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
    expectAngles((await pending) ?? { beta: NaN, gamma: NaN }, {
      beta: 32.5,
      gamma: -4
    });
    expect(fake.window.listeners).toBe(0);
    expect(fake.pendingTimers()).toBe(0);
  });

  test("captures the pose of the screen, not of the rotated device", async () => {
    const fake = fakeEnvironment();
    fake.screen.orientation.angle = 90;
    const pending = captureNeutral(fake.environment);
    dispatch(fake.window, "deviceorientation", { beta: 0, gamma: -40 });
    expectAngles((await pending) ?? { beta: NaN, gamma: NaN }, {
      beta: 40,
      gamma: 0
    });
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
