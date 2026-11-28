import type { Control } from "../types";
import {
  browserEnvironment,
  holdWithHysteresis,
  type DeviceEnvironment,
  type DeviceOptions,
  type PadSnapshot
} from "./common";

/** Buttons 0..63 are reported (standard mapping indices). */
const PAD_BUTTONS = 64;
/** Axes 0..15 are reported, each as two directional controls. */
const PAD_AXES = 16;
/** Axis travel below `axisThreshold` that still counts as held. */
const AXIS_HYSTERESIS = 0.1;

export type GamepadOptions = DeviceOptions & {
  /** Axis magnitude that counts as held (`InputSettings.axisThreshold`). */
  axisThreshold: number;
  environment?: DeviceEnvironment;
};

/** Control slots: the buttons, then the negative and positive side of each axis. */
const SLOTS = PAD_BUTTONS + PAD_AXES * 2;
const IDLE = 0;
const HELD = 1;
/** Active when polling started; counts only after it has been released. */
const STALE = 2;

function slotControl(slot: number): Control {
  if (slot < PAD_BUTTONS) return { device: "pad", button: slot };
  const offset = slot - PAD_BUTTONS;
  return {
    device: "axis",
    axis: offset >> 1,
    direction: offset & 1 ? 1 : -1
  };
}

/** The strongest deflection of `axis` towards `direction` on any pad. */
function deflection(
  pads: readonly (PadSnapshot | null)[],
  axis: number,
  direction: -1 | 1
): number {
  let value = 0;
  for (const pad of pads) {
    const raw = pad?.axes[axis];
    if (raw !== undefined && Number.isFinite(raw))
      value = Math.max(value, raw * direction);
  }
  return value;
}

/**
 * Polls every connected pad once per animation frame and merges them: a
 * control is held while any pad holds it. Controls already active on the first
 * frame are ignored until released, so a button still held from an earlier
 * screen is not a press. Within a frame releases come before presses and share
 * one time. Stopping releases every held control.
 */
export function attachGamepad(options: GamepadOptions): () => void {
  const { emit, now, axisThreshold } = options;
  const environment = options.environment ?? browserEnvironment();
  const read = environment.getGamepads;
  if (read === undefined) return () => {};
  const state = new Uint8Array(SLOTS);
  const active = new Uint8Array(SLOTS);
  let baseline = true;
  let stopped = false;

  const poll = (): void => {
    if (stopped) return;
    let pads: readonly (PadSnapshot | null)[];
    try {
      pads = read();
    } catch {
      pads = []; // A permissions policy may block gamepad access.
    }
    active.fill(0);
    for (const pad of pads) {
      if (!pad) continue;
      const count = Math.min(pad.buttons.length, PAD_BUTTONS);
      for (let button = 0; button < count; button += 1)
        if (pad.buttons[button]?.pressed) active[button] = 1;
    }
    for (let axis = 0; axis < PAD_AXES; axis += 1) {
      for (let side = 0; side < 2; side += 1) {
        const slot = PAD_BUTTONS + axis * 2 + side;
        const value = deflection(pads, axis, side === 1 ? 1 : -1);
        if (
          holdWithHysteresis(
            state[slot] !== IDLE,
            value,
            axisThreshold,
            AXIS_HYSTERESIS
          )
        )
          active[slot] = 1;
      }
    }
    let at: number | undefined;
    for (let slot = 0; slot < SLOTS; slot += 1) {
      if (state[slot] !== HELD || active[slot]) continue;
      state[slot] = IDLE;
      at ??= now();
      emit({ kind: "up", control: slotControl(slot), at });
      if (stopped) return;
    }
    for (let slot = 0; slot < SLOTS; slot += 1) {
      if (!active[slot]) {
        if (state[slot] === STALE) state[slot] = IDLE;
        continue;
      }
      if (state[slot] !== IDLE) continue;
      if (baseline) {
        state[slot] = STALE;
        continue;
      }
      state[slot] = HELD;
      at ??= now();
      emit({ kind: "down", control: slotControl(slot), at });
      if (stopped) return;
    }
    baseline = false;
    handle = environment.requestFrame(poll);
  };
  let handle = environment.requestFrame(poll);

  return () => {
    if (stopped) return;
    stopped = true;
    environment.cancelFrame(handle);
    let at: number | undefined;
    for (let slot = 0; slot < SLOTS; slot += 1) {
      if (state[slot] !== HELD) continue;
      state[slot] = IDLE;
      at ??= now();
      emit({ kind: "up", control: slotControl(slot), at });
    }
  };
}
