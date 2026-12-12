import type { TouchControl } from "../types";
import {
  browserEnvironment,
  onPageLeave,
  type DeviceEnvironment,
  type DeviceOptions,
  type PointerTarget
} from "./common";

/** A viewport-relative border box, as returned by `getBoundingClientRect()`. */
export type Box = {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
};

/** The overlay element the controls are laid out in. */
export type TouchContainer = PointerTarget & {
  getBoundingClientRect(): Box;
};

export type TouchControlsOptions = DeviceOptions & {
  /** Placements per orientation, in percent of the container; later controls are on top. */
  controls: readonly TouchControl[];
  environment?: DeviceEnvironment;
};

/**
 * The topmost control under the viewport point (`x`, `y`) in a container
 * occupying `box`. A container wider than it is tall uses the controls'
 * landscape rects; otherwise their portrait rects.
 */
export function hitTouchControl(
  controls: readonly TouchControl[],
  box: Box,
  x: number,
  y: number
): TouchControl | undefined {
  if (!(box.width > 0 && box.height > 0)) return undefined;
  // A stage wider than it is tall is landscape; square stages stay portrait.
  const landscape = box.width > box.height;
  const px = ((x - box.left) / box.width) * 100;
  const py = ((y - box.top) / box.height) * 100;
  for (let index = controls.length - 1; index >= 0; index -= 1) {
    const control = controls[index];
    if (control === undefined) continue;
    const rect = landscape ? control.landscape : control.portrait;
    if (
      px >= rect.x &&
      px < rect.x + rect.width &&
      py >= rect.y &&
      py < rect.y + rect.height
    )
      return control;
  }
  return undefined;
}

/**
 * Turns pointers on the on-screen controls laid out in `container` into
 * `touch` controls. A pointer that starts on a control is captured and
 * tracked: sliding onto another control releases the first and presses the
 * second, sliding off every control releases, and sliding back presses again.
 * Several pointers hold several controls at once; a control held by more than
 * one pointer stays down until the last of them leaves. Pointers that start
 * between controls are left alone (they belong to gestures), and a mouse only
 * presses with its primary button. Lifting, cancelling or losing capture
 * releases; so do window blur, page hide and disposal.
 */
export function attachTouchControls(
  container: TouchContainer,
  options: TouchControlsOptions
): () => void {
  const { emit, now, controls } = options;
  const environment = options.environment ?? browserEnvironment();
  const controller = new AbortController();
  const { signal } = controller;
  /** The control under each tracked pointer; `undefined` while between controls. */
  const pointers = new Map<number, string | undefined>();
  /** How many pointers hold each pressed control. */
  const holders = new Map<string, number>();

  function press(control: string, at: number): void {
    const count = holders.get(control) ?? 0;
    holders.set(control, count + 1);
    if (count === 0)
      emit({ kind: "down", control: { device: "touch", control }, at });
  }
  function release(control: string, at: number): void {
    const count = holders.get(control);
    if (count === undefined) return;
    if (count > 1) {
      holders.set(control, count - 1);
      return;
    }
    holders.delete(control);
    emit({ kind: "up", control: { device: "touch", control }, at });
  }
  function drop(pointerId: number): void {
    const control = pointers.get(pointerId);
    pointers.delete(pointerId);
    if (control !== undefined) release(control, now());
  }
  function dropAll(): void {
    for (const pointerId of pointers.keys()) drop(pointerId);
  }

  container.addEventListener(
    "pointerdown",
    event => {
      const pointer = event as PointerEvent;
      if (pointer.pointerType === "mouse" && pointer.button !== 0) return;
      // A pointer id that never lifted starts over.
      drop(pointer.pointerId);
      const control = hitTouchControl(
        controls,
        container.getBoundingClientRect(),
        pointer.clientX,
        pointer.clientY
      );
      if (control === undefined || signal.aborted) return;
      try {
        container.setPointerCapture?.(pointer.pointerId);
      } catch {
        // The pointer is no longer active; its release arrives uncaptured.
      }
      pointers.set(pointer.pointerId, control.id);
      press(control.id, now());
    },
    { signal }
  );
  container.addEventListener(
    "pointermove",
    event => {
      const pointer = event as PointerEvent;
      if (!pointers.has(pointer.pointerId)) return;
      // A chorded mouse reports the primary's release as a move.
      if (pointer.pointerType === "mouse" && (pointer.buttons & 1) === 0) {
        drop(pointer.pointerId);
        return;
      }
      const current = pointers.get(pointer.pointerId);
      const next = hitTouchControl(
        controls,
        container.getBoundingClientRect(),
        pointer.clientX,
        pointer.clientY
      )?.id;
      if (next === current) return;
      const at = now();
      pointers.set(pointer.pointerId, next);
      if (current !== undefined) release(current, at);
      if (next !== undefined && !signal.aborted) press(next, at);
    },
    { signal }
  );
  const lift = (event: Event): void => drop((event as PointerEvent).pointerId);
  container.addEventListener("pointerup", lift, { signal });
  container.addEventListener("pointercancel", lift, { signal });
  container.addEventListener(
    "lostpointercapture",
    event => {
      // Capture moving from a descendant to the container is not a release.
      if (event.target === container) lift(event);
    },
    { signal }
  );

  onPageLeave(environment, signal, dropAll);
  return () => {
    controller.abort();
    dropAll();
  };
}
