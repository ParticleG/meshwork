import type { ControlEvent } from "../types";

/** Options shared by every device adapter. */
export type DeviceOptions = {
  /** Receives control transitions in the order they happen. */
  emit: (event: ControlEvent) => void;
  /** Active session time in integer milliseconds; stamps every event. */
  now: () => number;
};

/** An event target that may support pointer capture (elements do, `window` does not). */
export type PointerTarget = EventTarget & {
  setPointerCapture?(pointerId: number): void;
};

/** The part of a `Gamepad` the poller reads. */
export type PadSnapshot = {
  readonly buttons: readonly { readonly pressed: boolean }[];
  readonly axes: readonly number[];
};

/** Browser services the adapters use; tests substitute fakes. */
export type DeviceEnvironment = {
  /** Receives `blur`, page-wide `keyup`, `deviceorientation` and `devicemotion`. */
  window: EventTarget;
  /** Receives `visibilitychange`. */
  document: EventTarget & {
    readonly visibilityState: DocumentVisibilityState;
  };
  /** Reports how far the screen is rotated from its natural orientation. */
  screen: { readonly orientation?: { readonly angle: number } };
  /** `undefined` when the Gamepad API is unavailable. */
  getGamepads: (() => readonly (PadSnapshot | null)[]) | undefined;
  requestFrame: (callback: () => void) => number;
  cancelFrame: (handle: number) => void;
  setTimer: (callback: () => void, ms: number) => number;
  clearTimer: (handle: number) => void;
};

export function browserEnvironment(): DeviceEnvironment {
  return {
    window,
    document,
    screen: window.screen,
    getGamepads:
      typeof navigator.getGamepads === "function"
        ? () => navigator.getGamepads()
        : undefined,
    requestFrame: callback => window.requestAnimationFrame(callback),
    cancelFrame: handle => window.cancelAnimationFrame(handle),
    setTimer: (callback, ms) => window.setTimeout(callback, ms),
    clearTimer: handle => window.clearTimeout(handle)
  };
}

/**
 * Calls `leave` when the window loses focus or the page is hidden. Releases
 * that happen meanwhile are never delivered, so held controls must be dropped.
 */
export function onPageLeave(
  environment: DeviceEnvironment,
  signal: AbortSignal,
  leave: () => void
): void {
  environment.window.addEventListener("blur", leave, { signal });
  environment.document.addEventListener(
    "visibilitychange",
    () => {
      if (environment.document.visibilityState !== "visible") leave();
    },
    { signal }
  );
}

/**
 * Threshold with hysteresis: a control is held once `value` reaches
 * `threshold` and released when it falls below `threshold - band`, or back to
 * the neutral point when the band reaches past it.
 */
export function holdWithHysteresis(
  held: boolean,
  value: number,
  threshold: number,
  band: number
): boolean {
  return held ? value > 0 && value >= threshold - band : value >= threshold;
}
