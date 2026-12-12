import { sameControl } from "../../input/profile";
import { MAX_CHORD, type Control, type ControlEvent } from "../../input/types";
import { isImpulseControl } from "../../runtime/scene";

/**
 * A chord being captured for a binding. Controls join in press order; the
 * chord is final once one of its controls is released or an impulse fires.
 */
export type ChordCapture = {
  /** Controls in press order; an impulse control, when present, is last. */
  readonly chord: readonly Control[];
  /** A member was released or an impulse fired: nothing joins any more. */
  readonly done: boolean;
  /** Controls were left out because the chord already held `MAX_CHORD`. */
  readonly overflow: boolean;
};

export const EMPTY_CAPTURE: ChordCapture = Object.freeze({
  chord: Object.freeze([]),
  done: false,
  overflow: false
});

function holds(chord: readonly Control[], control: Control): boolean {
  return chord.some(member => sameControl(member, control));
}

/** Adds a control to an open chord; an impulse completes it. */
function join(state: ChordCapture, control: Control): ChordCapture {
  const done = isImpulseControl(control);
  return state.chord.length >= MAX_CHORD
    ? { ...state, overflow: true, done }
    : { ...state, chord: [...state.chord, control], done };
}

/**
 * Whether a completed chord ends in a single tap. Gestures report the second
 * tap of a double tap as `tap` and then `double-tap`, so a capture keeps
 * listening for a moment after a tap to let `double-tap` replace it.
 */
export function awaitsDoubleTap(state: ChordCapture): boolean {
  const last = state.chord.at(-1);
  return state.done && last?.device === "gesture" && last.gesture === "tap";
}

/**
 * Feeds one device event. Presses join the chord; the first release of a
 * member or any impulse completes it. Releases of controls that were held
 * before the capture began are ignored.
 */
export function captureEvent(
  state: ChordCapture,
  event: ControlEvent
): ChordCapture {
  const { control } = event;
  if (state.done)
    return awaitsDoubleTap(state) &&
      event.kind === "impulse" &&
      control.device === "gesture" &&
      control.gesture === "double-tap"
      ? { ...state, chord: [...state.chord.slice(0, -1), control] }
      : state;
  switch (event.kind) {
    case "down":
      return holds(state.chord, control) ? state : join(state, control);
    case "up":
      return holds(state.chord, control) ? { ...state, done: true } : state;
    case "impulse":
      return join(state, control);
  }
}

/**
 * Toggles a control chosen from a list instead of a device (on-screen
 * controls, gestures and sensors the browser cannot produce here). A chosen
 * control counts as held until the capture completes; a chosen impulse
 * completes it.
 */
export function capturePick(
  state: ChordCapture,
  control: Control
): ChordCapture {
  if (state.done) return state;
  return holds(state.chord, control)
    ? {
        ...state,
        chord: state.chord.filter(member => !sameControl(member, control))
      }
    : join(state, control);
}
