import { canonicalSerialize, type JsonValue } from "@meshwork/core";

/** Guest-visible setting values; image and binary settings arrive as references. */
export type GuestImageValue = {
  sha256: string;
  mediaType: string;
  width: number;
  height: number;
};
export type GuestBinaryValue = {
  sha256: string;
  mediaType: string;
  bytes: number;
  base64: string;
};
export type GuestSettingValue =
  | JsonValue
  | GuestImageValue
  | GuestBinaryValue
  | null;
/** Keyed by package coordinate `${id}@${version}`, then by setting key. */
export type SettingsChanges = {
  [coordinate: string]: { [key: string]: GuestSettingValue };
};

/** Every input carries `at`: non-decreasing integer milliseconds of active session time. */
export type Input =
  | { type: "press"; id: string; at: number }
  | { type: "release"; id: string; at: number }
  | { type: "cell"; x: number; y: number; at: number }
  | { type: "tick"; at: number }
  | { type: "effect"; id: string; value: JsonValue; at: number }
  | { type: "settings"; at: number; changes: SettingsChanges };

export const IMPULSE_GESTURES = [
  "tap",
  "double-tap",
  "two-finger-tap",
  "swipe-up",
  "swipe-down",
  "swipe-left",
  "swipe-right"
] as const;
export const GESTURES = [...IMPULSE_GESTURES, "long-press"] as const;
export type Gesture = (typeof GESTURES)[number];

/** A physical control an application may name in its default bindings. */
export type GuestControl =
  | { device: "key"; code: string }
  | { device: "pad"; button: number }
  | { device: "axis"; axis: number; direction: -1 | 1 }
  | { device: "mouse"; button: number }
  | { device: "wheel"; direction: "up" | "down" | "left" | "right" }
  | { device: "gesture"; gesture: Gesture }
  | { device: "tilt"; direction: "left" | "right" | "forward" | "back" }
  | { device: "shake" };
/** A chord of 1..4 controls; at most one impulse control, always last. */
export type Binding = GuestControl[];

export type ImageRef =
  | { package: string; path: string }
  | { package: string; setting: string };
export type Cell = {
  x: number;
  y: number;
  text?: string;
  color?: string;
  label?: string;
  key?: string;
  fromX?: number;
  fromY?: number;
  image?: ImageRef;
};
export type Action = {
  id: string;
  label: string;
  /** Default bindings; users override them per application. */
  bindings?: Binding[];
};
export type Frame = { duration: number; cells: Cell[] };
export type Effect =
  | {
      kind: "network";
      id: string;
      url: string;
      method?: "GET" | "POST";
      value?: JsonValue;
    }
  | {
      kind: "userData.get" | "userData.set";
      id: string;
      key: string;
      value?: JsonValue;
    };
export type Scene = {
  width: number;
  height: number;
  status: string;
  cells: Cell[];
  actions: Action[];
  /** One-shot wake: a tick arrives once active time reaches the producing input's `at` plus this delay. */
  wakeMs?: number;
  frames?: Frame[];
  effects?: Effect[];
};

export const WHEEL_DIRECTIONS = ["up", "down", "left", "right"] as const;
export const TILT_DIRECTIONS = ["left", "right", "forward", "back"] as const;
const KEY_CODE = /^[A-Za-z0-9]{1,32}$/;

function object(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
function integer(v: unknown, min: number, max: number): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
}
function text(v: unknown, max: number): v is string {
  return typeof v === "string" && v.length <= max;
}
function list(
  v: unknown,
  max: number,
  predicate: (item: unknown) => boolean
): boolean {
  return Array.isArray(v) && v.length <= max && v.every(predicate);
}

/** Exactly the declarable shapes: extra fields are rejected so stored chords compare by value. */
export function isGuestControl(v: unknown): v is GuestControl {
  if (!object(v)) return false;
  const fields = Object.keys(v).length;
  switch (v.device) {
    case "key":
      return (
        fields === 2 && typeof v.code === "string" && KEY_CODE.test(v.code)
      );
    case "pad":
      return fields === 2 && integer(v.button, 0, 63);
    case "axis":
      return (
        fields === 3 &&
        integer(v.axis, 0, 15) &&
        (v.direction === -1 || v.direction === 1)
      );
    case "mouse":
      return fields === 2 && integer(v.button, 0, 4);
    case "wheel":
      return (
        fields === 2 &&
        (WHEEL_DIRECTIONS as readonly unknown[]).includes(v.direction)
      );
    case "gesture":
      return (
        fields === 2 && (GESTURES as readonly unknown[]).includes(v.gesture)
      );
    case "tilt":
      return (
        fields === 2 &&
        (TILT_DIRECTIONS as readonly unknown[]).includes(v.direction)
      );
    case "shake":
      return fields === 1;
    default:
      return false;
  }
}

/** Wheel steps, shakes and every gesture except a long press fire once; other controls are held. */
export function isImpulseControl(
  control: GuestControl | { readonly device: "touch" }
): boolean {
  return (
    control.device === "wheel" ||
    control.device === "shake" ||
    (control.device === "gesture" &&
      (IMPULSE_GESTURES as readonly string[]).includes(control.gesture))
  );
}

/**
 * A chord holds 1..4 distinct controls; at most one is an impulse, and it comes last.
 * Input profiles pass a predicate that also admits host-only controls.
 */
export function isChord<T extends GuestControl | { readonly device: "touch" }>(
  v: unknown,
  isControl: (item: unknown) => item is T
): v is T[] {
  if (!Array.isArray(v) || v.length < 1 || v.length > 4 || !v.every(isControl))
    return false;
  const chord: readonly T[] = v;
  return (
    new Set(chord.map(control => canonicalSerialize(control))).size ===
      chord.length &&
    chord.every(
      (control, index) =>
        index === chord.length - 1 || !isImpulseControl(control)
    )
  );
}

function cell(v: unknown): boolean {
  return (
    object(v) &&
    integer(v.x, -128, 255) &&
    integer(v.y, -128, 255) &&
    (v.fromX === undefined || integer(v.fromX, -128, 255)) &&
    (v.fromY === undefined || integer(v.fromY, -128, 255)) &&
    (v.label === undefined || text(v.label, 512)) &&
    (v.text === undefined || text(v.text, 256)) &&
    (v.key === undefined || text(v.key, 256)) &&
    (v.color === undefined ||
      (text(v.color, 32) &&
        /^(?:#[a-f\d]{3,4}|#[a-f\d]{6}(?:[a-f\d]{2})?|[a-z]+)$/i.test(
          v.color
        ))) &&
    (v.image === undefined ||
      (object(v.image) &&
        text(v.image.package, 256) &&
        // Exactly one source: a package file or one of the package's image settings.
        (v.image.setting === undefined
          ? text(v.image.path, 512)
          : v.image.path === undefined && text(v.image.setting, 32))))
  );
}
function action(v: unknown): boolean {
  return (
    object(v) &&
    text(v.id, 256) &&
    text(v.label, 512) &&
    (v.bindings === undefined ||
      list(v.bindings, 16, binding => isChord(binding, isGuestControl)))
  );
}
function effect(v: unknown): boolean {
  if (!object(v) || !text(v.id, 256) || !v.id) return false;
  if (v.kind === "network")
    return (
      text(v.url, 2048) &&
      (v.method === undefined || v.method === "GET" || v.method === "POST")
    );
  return (
    (v.kind === "userData.get" || v.kind === "userData.set") &&
    text(v.key, 256) &&
    !!v.key &&
    (v.kind !== "userData.set" || v.value !== undefined)
  );
}

/** The guest has already crossed a bounded JSON bridge. Only validated fields drive host APIs. */
export function readScene(v: unknown): Scene {
  if (
    !object(v) ||
    !integer(v.width, 1, 128) ||
    !integer(v.height, 1, 128) ||
    v.width * v.height > 4096 ||
    !text(v.status, 8192) ||
    !list(v.cells, 8192, cell) ||
    !list(v.actions, 256, action) ||
    (v.wakeMs !== undefined && !integer(v.wakeMs, 16, 60000)) ||
    (v.frames !== undefined &&
      !list(
        v.frames,
        128,
        f =>
          object(f) && integer(f.duration, 1, 5000) && list(f.cells, 8192, cell)
      )) ||
    (v.effects !== undefined && !list(v.effects, 16, effect))
  ) {
    throw new Error("Application returned an invalid scene");
  }
  return v as Scene;
}
