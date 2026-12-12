import type { Gesture } from "../../runtime/scene";
import type { ControlEvent, InputSettings } from "../types";
import {
  browserEnvironment,
  onPageLeave,
  type DeviceEnvironment,
  type DeviceOptions
} from "./common";

/** CSS pixels a contact may drift and still count as holding still. */
const GESTURE_SLOP = 10;

export type GestureOptions = DeviceOptions & {
  settings: Pick<
    InputSettings,
    "swipeDistance" | "longPressMs" | "doubleTapMs"
  >;
  /** Contacts whose `pointerdown` this returns true for take no part in gestures (on-screen controls, buttons). */
  ignore?: (event: PointerEvent) => boolean;
  environment?: DeviceEnvironment;
};

type Point = { readonly x: number; readonly y: number };

/** The dominant axis decides; screen y grows downwards. */
function swipe(dx: number, dy: number): Gesture {
  if (Math.abs(dx) >= Math.abs(dy))
    return dx > 0 ? "swipe-right" : "swipe-left";
  return dy > 0 ? "swipe-down" : "swipe-up";
}

/**
 * Recognizes touch and pen gestures on `target`. A gesture lasts from the first
 * contact until the last one lifts:
 * - `tap`: one contact lifted before `longPressMs` without leaving the slop. A
 *   tap is reported at once, so single taps never wait; when a tap starts
 *   within `doubleTapMs` of the previous tap's lift, `double-tap` follows it
 *   at the same time, and the next tap starts a new pair.
 * - `long-press`: one contact held still for `longPressMs` goes down and stays
 *   down until that contact lifts or is cancelled.
 * - `swipe-*`: one contact travelling `swipeDistance` fires once, as soon as
 *   the distance is reached, in the direction of its dominant axis.
 * - `two-finger-tap`: exactly two contacts, none leaving the slop, all lifted
 *   before `longPressMs`.
 * The target needs `touch-action: none`, or the browser takes the contacts for
 * scrolling and cancels them.
 */
export function attachGestures(
  target: EventTarget,
  options: GestureOptions
): () => void {
  const { emit, now, settings, ignore } = options;
  const environment = options.environment ?? browserEnvironment();
  const controller = new AbortController();
  const { signal } = controller;
  /** Where each contact of the current gesture started. */
  const contacts = new Map<number, Point>();
  /** The first contact; only it can long-press. */
  let primary = 0;
  let startAt = 0;
  /** Most contacts down at once during the gesture. */
  let fingers = 0;
  /** A contact left the slop: no tap and no long press. */
  let moved = false;
  /** A swipe or long press fired, or a contact was cancelled: nothing else fires. */
  let spent = false;
  let pressing = false;
  let timer: number | undefined;
  /** Lift time of the last tap while it can still begin a double tap. */
  let tapAt: number | undefined;

  function fire(
    gesture: Gesture,
    kind: ControlEvent["kind"],
    at: number
  ): void {
    emit({ kind, control: { device: "gesture", gesture }, at });
  }
  function stopTimer(): void {
    if (timer === undefined) return;
    environment.clearTimer(timer);
    timer = undefined;
  }
  function releaseLongPress(): void {
    if (!pressing) return;
    pressing = false;
    fire("long-press", "up", now());
  }
  function reset(): void {
    contacts.clear();
    stopTimer();
    tapAt = undefined;
    releaseLongPress();
  }

  target.addEventListener(
    "pointerdown",
    event => {
      const pointer = event as PointerEvent;
      if (
        (pointer.pointerType !== "touch" && pointer.pointerType !== "pen") ||
        pointer.button !== 0 ||
        ignore?.(pointer)
      )
        return;
      if (contacts.size === 0) {
        primary = pointer.pointerId;
        startAt = now();
        fingers = 0;
        moved = false;
        spent = false;
        timer = environment.setTimer(() => {
          timer = undefined;
          if (spent || moved || fingers !== 1) return;
          spent = true;
          pressing = true;
          fire("long-press", "down", now());
        }, settings.longPressMs);
      }
      contacts.set(pointer.pointerId, {
        x: pointer.clientX,
        y: pointer.clientY
      });
      fingers = Math.max(fingers, contacts.size);
      if (contacts.size > 1) stopTimer();
    },
    { signal }
  );
  target.addEventListener(
    "pointermove",
    event => {
      const pointer = event as PointerEvent;
      const start = contacts.get(pointer.pointerId);
      if (start === undefined) return;
      const dx = pointer.clientX - start.x;
      const dy = pointer.clientY - start.y;
      const distance = Math.hypot(dx, dy);
      if (distance > GESTURE_SLOP && !moved) {
        moved = true;
        stopTimer();
      }
      if (spent || fingers !== 1 || distance < settings.swipeDistance) return;
      spent = true;
      fire(swipe(dx, dy), "impulse", now());
    },
    { signal }
  );
  target.addEventListener(
    "pointerup",
    event => {
      const pointer = event as PointerEvent;
      if (!contacts.delete(pointer.pointerId)) return;
      if (pointer.pointerId === primary) releaseLongPress();
      if (contacts.size > 0 || signal.aborted) return;
      stopTimer();
      const at = now();
      const quick = at - startAt < settings.longPressMs;
      if (spent || moved || !quick || fingers > 2) {
        tapAt = undefined;
      } else if (fingers === 2) {
        tapAt = undefined;
        fire("two-finger-tap", "impulse", at);
      } else {
        const double =
          tapAt !== undefined && startAt - tapAt <= settings.doubleTapMs;
        tapAt = double ? undefined : at;
        fire("tap", "impulse", at);
        if (double && !signal.aborted) fire("double-tap", "impulse", at);
      }
    },
    { signal }
  );
  target.addEventListener(
    "pointercancel",
    event => {
      const pointer = event as PointerEvent;
      if (!contacts.delete(pointer.pointerId)) return;
      spent = true;
      stopTimer();
      if (contacts.size === 0) tapAt = undefined;
      if (pointer.pointerId === primary) releaseLongPress();
    },
    { signal }
  );

  onPageLeave(environment, signal, reset);
  return () => {
    controller.abort();
    reset();
  };
}
