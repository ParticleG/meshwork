import type { Control } from "../types";
import {
  browserEnvironment,
  onPageLeave,
  type DeviceEnvironment,
  type DeviceOptions,
  type PointerTarget
} from "./common";

type WheelDirection = Extract<Control, { device: "wheel" }>["direction"];

/** The `PointerEvent.buttons` bit of each reported `PointerEvent.button` (0..4). */
const BUTTON_BITS = [1, 4, 2, 8, 16] as const;

export type MouseOptions = DeviceOptions & {
  /** True for bound controls; only those have their browser default suppressed. */
  consume?: (control: Control) => boolean;
  /** Presses whose `pointerdown` this returns true for are left to other handlers (on-screen controls). */
  ignore?: (event: PointerEvent) => boolean;
  environment?: DeviceEnvironment;
};

/**
 * Reports mouse buttons 0..4 pressed within `target` and wheel turns over it.
 * The pointer is captured on press so a release outside `target` is still
 * seen; further buttons pressed during a press arrive as `pointermove`
 * (chorded buttons) and are tracked too. Bound buttons other than the primary
 * have their default suppressed (middle-click scrolling, back/forward
 * navigation); the primary keeps its defaults so focus and clicks inside
 * `target` keep working, and the context menu is suppressed only while the
 * right button is bound. Each wheel event is one impulse per moved axis.
 * Held buttons are released when the window loses focus, the page is hidden,
 * capture is lost, or the adapter is disposed.
 */
export function attachMouse(
  target: PointerTarget,
  options: MouseOptions
): () => void {
  const { emit, now, consume, ignore } = options;
  const environment = options.environment ?? browserEnvironment();
  const controller = new AbortController();
  const { signal } = controller;
  const held = new Set<number>();
  /** The current press started on something `ignore` claimed. */
  let ignoring = false;

  function press(pointer: PointerEvent): void {
    try {
      target.setPointerCapture?.(pointer.pointerId);
    } catch {
      // The pointer is no longer active; its release arrives uncaptured.
    }
    if (held.has(pointer.button)) return;
    held.add(pointer.button);
    emit({
      kind: "down",
      control: { device: "mouse", button: pointer.button },
      at: now()
    });
  }
  function release(button: number): void {
    if (!held.delete(button)) return;
    emit({ kind: "up", control: { device: "mouse", button }, at: now() });
  }
  function reset(): void {
    ignoring = false;
    for (const button of held) release(button);
  }
  function suppress(pointer: PointerEvent): void {
    if (
      pointer.button !== 0 &&
      consume?.({ device: "mouse", button: pointer.button })
    )
      pointer.preventDefault();
  }

  target.addEventListener(
    "pointerdown",
    event => {
      const pointer = event as PointerEvent;
      if (
        pointer.pointerType !== "mouse" ||
        BUTTON_BITS[pointer.button] === undefined
      )
        return;
      ignoring = ignore?.(pointer) ?? false;
      if (ignoring) return;
      suppress(pointer);
      press(pointer);
    },
    { signal }
  );
  target.addEventListener(
    "pointermove",
    event => {
      const pointer = event as PointerEvent;
      // `button` is -1 unless this move reports a chorded button change.
      const bit = BUTTON_BITS[pointer.button];
      if (pointer.pointerType !== "mouse" || bit === undefined || ignoring)
        return;
      suppress(pointer);
      if ((pointer.buttons & bit) === 0) release(pointer.button);
      else press(pointer);
    },
    { signal }
  );
  target.addEventListener(
    "pointerup",
    event => {
      const pointer = event as PointerEvent;
      if (pointer.pointerType !== "mouse") return;
      if (ignoring) {
        ignoring = false;
        return;
      }
      if (BUTTON_BITS[pointer.button] !== undefined) {
        suppress(pointer);
        release(pointer.button);
      }
      // Buttons let go while their changes went elsewhere.
      for (const button of held)
        if ((pointer.buttons & (BUTTON_BITS[button] ?? 0)) === 0)
          release(button);
    },
    { signal }
  );
  target.addEventListener(
    "pointercancel",
    event => {
      if ((event as PointerEvent).pointerType === "mouse") reset();
    },
    { signal }
  );
  target.addEventListener(
    "lostpointercapture",
    event => {
      // Only the capture taken here; descendants report their own.
      if (
        event.target === target &&
        (event as PointerEvent).pointerType === "mouse"
      )
        reset();
    },
    { signal }
  );
  target.addEventListener(
    "contextmenu",
    event => {
      if (consume?.({ device: "mouse", button: 2 })) event.preventDefault();
    },
    { signal }
  );

  function turn(event: Event, direction: WheelDirection, at: number): void {
    const control: Control = { device: "wheel", direction };
    if (consume?.(control)) event.preventDefault();
    emit({ kind: "impulse", control, at });
  }
  target.addEventListener(
    "wheel",
    event => {
      const wheel = event as WheelEvent;
      const vertical =
        wheel.deltaY < 0 ? "up" : wheel.deltaY > 0 ? "down" : undefined;
      const horizontal =
        wheel.deltaX < 0 ? "left" : wheel.deltaX > 0 ? "right" : undefined;
      if (vertical === undefined && horizontal === undefined) return;
      const at = now();
      if (vertical !== undefined) turn(wheel, vertical, at);
      if (horizontal !== undefined && !signal.aborted)
        turn(wheel, horizontal, at);
    },
    // Passive listeners cannot cancel scrolling for a bound wheel.
    { passive: false, signal }
  );

  onPageLeave(environment, signal, reset);
  return () => {
    controller.abort();
    reset();
  };
}
