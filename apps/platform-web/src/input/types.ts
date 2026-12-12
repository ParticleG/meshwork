import type { GuestControl } from "../runtime/scene";

/** A host-only on-screen control, laid out by the user's profile. */
export type TouchControlRef = { device: "touch"; control: string };
export type Control = GuestControl | TouchControlRef;
/** 1..4 controls held together; at most one impulse control, always last. */
export type Chord = readonly Control[];

export const MAX_LAYERS = 4;
export const MAX_CHORD = 4;
export const MAX_PROFILE_BINDINGS = 512;
export const MAX_TOUCH_CONTROLS = 32;
export const MAX_KNOWN_ACTIONS = 256;

export type LayerMode = "hold" | "toggle" | "oneshot";
export type BindingTarget =
  | { kind: "action"; action: string }
  | { kind: "layer"; layer: number; mode: LayerMode };

export type ProfileBinding = {
  /** Index into `InputProfile.layers`; 0 is the base layer. */
  layer: number;
  chord: Chord;
  target: BindingTarget;
};

/**
 * A control's placement in percent of the stage: its top-left corner and size.
 * `x` and `y` are 0..100; `width` and `height` are at least 4.
 */
export type TouchRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};
/** The stage orientation: landscape when the stage box is wider than it is tall. */
export type TouchOrientation = "portrait" | "landscape";

/** A host-only on-screen control, placed separately in each orientation. */
export type TouchControl = {
  id: string;
  label: string;
  portrait: TouchRect;
  landscape: TouchRect;
};

export type InputSettings = {
  /** Gamepad axis magnitude that counts as held, 0.1..0.95. */
  axisThreshold: number;
  /** Degrees from neutral that count as tilted, 5..60. */
  tiltThreshold: number;
  /** Degrees of hysteresis below the threshold before release, 0..30. */
  tiltDeadZone: number;
  /** Calibrated neutral orientation in degrees. */
  tiltNeutral: { beta: number; gamma: number };
  /** Acceleration magnitude in m/s² that counts as a shake, 8..40. */
  shakeThreshold: number;
  /** Pointer travel in CSS pixels that counts as a swipe, 16..200. */
  swipeDistance: number;
  /** Hold duration that counts as a long press, 200..2000 ms. */
  longPressMs: number;
  /** Maximum gap between two taps of a double tap, 150..600 ms. */
  doubleTapMs: number;
  /** Whether the touch overlay is shown regardless of pointer type. */
  showTouchControls: boolean;
};

export const DEFAULT_INPUT_SETTINGS: Readonly<InputSettings> = Object.freeze({
  axisThreshold: 0.5,
  tiltThreshold: 15,
  tiltDeadZone: 5,
  tiltNeutral: Object.freeze({ beta: 0, gamma: 0 }),
  shakeThreshold: 18,
  swipeDistance: 40,
  longPressMs: 450,
  doubleTapMs: 300,
  showTouchControls: false
});

export type KnownAction = { id: string; label: string };

export type InputProfile = {
  format: "meshwork-input-profile";
  version: 2;
  /** Root application package id. */
  application: string;
  layers: string[];
  bindings: ProfileBinding[];
  touch: TouchControl[];
  actions: KnownAction[];
  settings: InputSettings;
};

/** Raw device transitions produced by adapters, stamped with active session time. */
export type ControlEvent =
  | { kind: "down"; control: Control; at: number }
  | { kind: "up"; control: Control; at: number }
  | { kind: "impulse"; control: Control; at: number };

/** Resolver output for the guest; layer changes are host-only UI state. */
export type ResolvedEvent =
  | { kind: "press"; action: string; at: number }
  | { kind: "release"; action: string; at: number };

export type LayerState = {
  held: readonly number[];
  toggled: readonly number[];
  oneshot: number | null;
};
