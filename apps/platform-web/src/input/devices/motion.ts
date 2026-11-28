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

/**
 * Tilt from `neutral` in screen terms, in degrees: `right` > 0 tips the
 * screen's right edge down and `forward` > 0 tips its top edge away from the
 * user. Device angles follow the DeviceOrientation axes (`beta` > 0 raises the
 * device's top edge, `gamma` > 0 lowers its right edge); `angle` is
 * `screen.orientation.angle`, how far the device is turned counter-clockwise
 * from its natural orientation, rounded to a quarter turn.
 */
export function screenTilt(
  orientation: Orientation,
  neutral: Orientation,
  angle: number
): { right: number; forward: number } {
  const beta = wrap(orientation.beta - neutral.beta);
  const gamma = wrap(orientation.gamma - neutral.gamma);
  switch (((Math.round(angle / 90) % 4) + 4) % 4) {
    case 1:
      return { right: beta, forward: gamma };
    case 2:
      return { right: -gamma, forward: beta };
    case 3:
      return { right: -beta, forward: -gamma };
    default:
      return { right: gamma, forward: -beta };
  }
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
        environment.screen.orientation?.angle ?? 0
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
 * Resolves the device orientation reported next, for calibrating
 * `InputSettings.tiltNeutral`, or `undefined` when none arrives within
 * `timeoutMs` (no sensor, or access not granted).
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
      resolve(orientation);
    },
    { signal: controller.signal }
  );
  return promise;
}
