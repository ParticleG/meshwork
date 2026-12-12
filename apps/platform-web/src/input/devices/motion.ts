import type { Control, InputSettings } from "../types";
import {
  browserEnvironment,
  holdWithHysteresis,
  type DeviceEnvironment,
  type DeviceOptions
} from "./common";

/** Shakes closer together than this count once. */
export const SHAKE_COOLDOWN_MS = 600;
/** Standard gravity in m/s², removed when a device only reports `accelerationIncludingGravity`. */
const GRAVITY = 9.81;

type TiltDirection = Extract<Control, { device: "tilt" }>["direction"];
const TILT_DIRECTIONS: readonly TiltDirection[] = [
  "left",
  "right",
  "forward",
  "back"
];

/** `DeviceOrientationEvent` angles in degrees. */
export type Orientation = { beta: number; gamma: number };

export type TiltOptions = DeviceOptions & {
  settings: Pick<
    InputSettings,
    "tiltThreshold" | "tiltDeadZone" | "tiltNeutral"
  >;
  environment?: DeviceEnvironment;
};

export type ShakeOptions = DeviceOptions & {
  settings: Pick<InputSettings, "shakeThreshold">;
  environment?: DeviceEnvironment;
};

export type MotionPermission = "granted" | "denied" | "unsupported";

/** Folds degrees into [-180, 180). */
function wrap(degrees: number): number {
  return (((degrees % 360) + 540) % 360) - 180;
}

/** The orientation of an event, when the device reports one. */
function orientationOf(event: Event): Orientation | undefined {
  const { beta, gamma } = event as DeviceOrientationEvent;
  if (beta === null || gamma === null) return undefined;
  return Number.isFinite(beta) && Number.isFinite(gamma)
    ? { beta, gamma }
    : undefined;
}

/** Gravity as a unit vector: `x` to the right edge, `y` to the top edge, `z` out of the screen. */
type Gravity = { x: number; y: number; z: number };

const RADIANS = Math.PI / 180;
/** Below this share of gravity in the screen's vertical plane, pitch is noise. */
const MIN_PITCH_PLANE = 0.2;

/** Where gravity points in the device's own axes (`beta` > 0 raises its top edge, `gamma` > 0 lowers its right edge). */
function gravityOf({ beta, gamma }: Orientation): Gravity {
  const b = beta * RADIANS;
  const g = gamma * RADIANS;
  return {
    x: Math.sin(g) * Math.cos(b),
    y: -Math.sin(b),
    z: -Math.cos(g) * Math.cos(b)
  };
}

/** Device axes to screen axes; `angle` is rounded to a quarter turn. */
function toScreen({ x, y, z }: Gravity, angle: number): Gravity {
  switch (((Math.round(angle / 90) % 4) + 4) % 4) {
    case 1:
      return { x: -y, y: x, z };
    case 2:
      return { x: -x, y: -y, z };
    case 3:
      return { x: y, y: -x, z };
    default:
      return { x, y, z };
  }
}

/**
 * How far the device is turned counter-clockwise from its natural
 * orientation: `screen.orientation.angle`, or `window.orientation` where the
 * former is missing (older iOS).
 */
function screenAngle(environment: DeviceEnvironment): number {
  const angle = environment.screen.orientation?.angle;
  if (angle !== undefined) return angle;
  const { window } = environment;
  return "orientation" in window && typeof window.orientation === "number"
    ? window.orientation
    : 0;
}

/**
 * The pose of the screen as the angles an unrotated device would report in
 * it, so a neutral pose calibrated in one screen orientation holds in every
 * other.
 */
export function screenPose(
  orientation: Orientation,
  angle: number
): Orientation {
  const { x, y, z } = toScreen(gravityOf(orientation), angle);
  const facing = z > 0 ? -1 : 1;
  return {
    beta: Math.atan2(-y, facing * Math.hypot(x, z)) / RADIANS,
    gamma: Math.atan2(facing * x, Math.abs(z)) / RADIANS
  };
}

/**
 * Tilt from `neutral` in screen terms, in degrees: `right` > 0 tips the
 * screen's right edge down and `forward` > 0 tips its top edge away from the
 * user. Both are read from the direction of gravity rather than from the
 * device angles themselves, which are unstable near upright: `right` is how
 * far gravity leans to the screen's right edge, `forward` how far it has
 * turned about the screen's horizontal axis. `neutral` is a `screenPose`;
 * `angle` is the screen rotation.
 */
export function screenTilt(
  orientation: Orientation,
  neutral: Orientation,
  angle: number
): { right: number; forward: number } {
  const now = toScreen(gravityOf(orientation), angle);
  const rest = gravityOf(neutral);
  const lean = (gravity: Gravity) =>
    Math.asin(Math.max(-1, Math.min(1, gravity.x))) / RADIANS;
  const pitch = (gravity: Gravity) =>
    Math.atan2(-gravity.y, -gravity.z) / RADIANS;
  // On its side, the screen has no meaningful pitch.
  const pitched =
    Math.hypot(now.y, now.z) >= MIN_PITCH_PLANE &&
    Math.hypot(rest.y, rest.z) >= MIN_PITCH_PLANE;
  // Trigonometry leaves 40° a hair under 40; thresholds are inclusive.
  const degrees = (value: number) => Math.round(value * 1e6) / 1e6 + 0;
  return {
    right: degrees(lean(now) - lean(rest)),
    forward: pitched ? degrees(-wrap(pitch(now) - pitch(rest))) : 0
  };
}

/**
 * Reports `tilt` controls from `deviceorientation`. A direction is held once
 * the screen-relative tilt towards it reaches `tiltThreshold` and released
 * when it falls below `tiltThreshold - tiltDeadZone` (or back to neutral).
 * Releases come before presses, so tipping from one side to the other never
 * holds both. Disposing releases held directions.
 */
export function attachTilt(options: TiltOptions): () => void {
  const { emit, now, settings } = options;
  const environment = options.environment ?? browserEnvironment();
  const controller = new AbortController();
  const { signal } = controller;
  const held = new Set<TiltDirection>();

  environment.window.addEventListener(
    "deviceorientation",
    event => {
      const orientation = orientationOf(event);
      if (orientation === undefined) return;
      const { right, forward } = screenTilt(
        orientation,
        settings.tiltNeutral,
        screenAngle(environment)
      );
      const extent: Record<TiltDirection, number> = {
        left: -right,
        right,
        forward,
        back: -forward
      };
      let at: number | undefined;
      for (const direction of TILT_DIRECTIONS) {
        if (
          !held.has(direction) ||
          holdWithHysteresis(
            true,
            extent[direction],
            settings.tiltThreshold,
            settings.tiltDeadZone
          )
        )
          continue;
        held.delete(direction);
        at ??= now();
        emit({ kind: "up", control: { device: "tilt", direction }, at });
        if (signal.aborted) return;
      }
      for (const direction of TILT_DIRECTIONS) {
        if (
          held.has(direction) ||
          !holdWithHysteresis(
            false,
            extent[direction],
            settings.tiltThreshold,
            settings.tiltDeadZone
          )
        )
          continue;
        held.add(direction);
        at ??= now();
        emit({ kind: "down", control: { device: "tilt", direction }, at });
        if (signal.aborted) return;
      }
    },
    { signal }
  );

  return () => {
    controller.abort();
    let at: number | undefined;
    for (const direction of held) {
      held.delete(direction);
      at ??= now();
      emit({ kind: "up", control: { device: "tilt", direction }, at });
    }
  };
}

/** Euclidean length of a reported acceleration, when every component is known. */
function magnitude(
  vector: DeviceMotionEventAcceleration | null
): number | undefined {
  if (vector === null) return undefined;
  const { x, y, z } = vector;
  if (x === null || y === null || z === null) return undefined;
  const length = Math.hypot(x, y, z);
  return Number.isFinite(length) ? length : undefined;
}

/**
 * Reports a `shake` impulse from `devicemotion` when the acceleration
 * magnitude reaches `shakeThreshold`. Gravity is excluded by using
 * `acceleration`; devices that only report `accelerationIncludingGravity` are
 * measured by how far its magnitude departs from standard gravity. After a
 * shake, further shakes are ignored for `SHAKE_COOLDOWN_MS`.
 */
export function attachShake(options: ShakeOptions): () => void {
  const { emit, now, settings } = options;
  const environment = options.environment ?? browserEnvironment();
  const controller = new AbortController();
  let last: number | undefined;

  environment.window.addEventListener(
    "devicemotion",
    event => {
      const motion = event as DeviceMotionEvent;
      const withGravity = magnitude(motion.accelerationIncludingGravity);
      const strength =
        magnitude(motion.acceleration) ??
        (withGravity === undefined
          ? undefined
          : Math.abs(withGravity - GRAVITY));
      if (strength === undefined || strength < settings.shakeThreshold) return;
      const at = now();
      if (last !== undefined && at - last < SHAKE_COOLDOWN_MS) return;
      last = at;
      emit({ kind: "impulse", control: { device: "shake" }, at });
    },
    { signal: controller.signal }
  );
  return () => controller.abort();
}

type PermissionRequester = { requestPermission(): Promise<unknown> };

function requester(value: unknown): value is PermissionRequester {
  return (
    (typeof value === "function" ||
      (typeof value === "object" && value !== null)) &&
    "requestPermission" in value &&
    typeof value.requestPermission === "function"
  );
}

/**
 * Asks for motion and orientation access where the browser requires it (iOS
 * Safari exposes `requestPermission()` on both event constructors). Call it
 * from a user gesture: both requests are made before the first `await`.
 * Resolves `unsupported` without the sensor APIs, `granted` when every request
 * is granted or none is needed, and `denied` otherwise.
 */
export async function requestMotionPermission(
  scope: object = globalThis
): Promise<MotionPermission> {
  const orientation =
    "DeviceOrientationEvent" in scope
      ? scope.DeviceOrientationEvent
      : undefined;
  const motion =
    "DeviceMotionEvent" in scope ? scope.DeviceMotionEvent : undefined;
  if (orientation === undefined && motion === undefined) return "unsupported";
  try {
    // Both requests start synchronously, inside the caller's user gesture.
    const results = await Promise.all(
      [orientation, motion]
        .filter(requester)
        .map(api => api.requestPermission())
    );
    return results.every(result => result === "granted") ? "granted" : "denied";
  } catch {
    return "denied"; // Rejected, typically because no user gesture was active.
  }
}

/**
 * Resolves the screen pose of the device orientation reported next, for
 * calibrating `InputSettings.tiltNeutral`, or `undefined` when none arrives
 * within `timeoutMs` (no sensor, or access not granted).
 */
export function captureNeutral(
  environment: DeviceEnvironment = browserEnvironment(),
  timeoutMs = 1000
): Promise<Orientation | undefined> {
  const { promise, resolve } = Promise.withResolvers<Orientation | undefined>();
  const controller = new AbortController();
  const timer = environment.setTimer(() => {
    controller.abort();
    resolve(undefined);
  }, timeoutMs);
  environment.window.addEventListener(
    "deviceorientation",
    event => {
      const orientation = orientationOf(event);
      if (orientation === undefined) return;
      environment.clearTimer(timer);
      controller.abort();
      resolve(screenPose(orientation, screenAngle(environment)));
    },
    { signal: controller.signal }
  );
  return promise;
}
