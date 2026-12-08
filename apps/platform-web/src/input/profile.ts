import { canonicalSerialize } from "@meshwork/core";
import {
  NMESH_MAX_PACKAGE_ID_BYTES,
  parseStrictJson
} from "@meshwork/package-format";
import {
  isChord,
  isGuestControl,
  isImpulseControl,
  type Action
} from "../runtime/scene";
import {
  DEFAULT_INPUT_SETTINGS,
  MAX_CHORD,
  MAX_KNOWN_ACTIONS,
  MAX_LAYERS,
  MAX_PROFILE_BINDINGS,
  MAX_TOUCH_CONTROLS,
  type BindingTarget,
  type Chord,
  type Control,
  type InputProfile,
  type InputSettings,
  type KnownAction,
  type ProfileBinding,
  type TouchControl,
  type TouchOrientation,
  type TouchRect
} from "./types";

/** Serialized profiles (export and import) are at most this many UTF-8 bytes. */
export const MAX_PROFILE_BYTES = 256 * 1024;
/** Layer names and touch control labels. */
export const MAX_LABEL_LENGTH = 80;
/** The scene limits for action ids and labels. */
export const MAX_ACTION_ID_LENGTH = 256;
export const MAX_ACTION_LABEL_LENGTH = 512;
export const TOUCH_CONTROL_ID = /^[a-z0-9-]{1,32}$/;

type NumericSetting = {
  [K in keyof InputSettings]: InputSettings[K] extends number ? K : never;
}[keyof InputSettings];
type Range = { readonly minimum: number; readonly maximum: number };

/** Inclusive bounds of the device thresholds. */
export const INPUT_SETTING_LIMITS = {
  axisThreshold: { minimum: 0.1, maximum: 0.95 },
  tiltThreshold: { minimum: 5, maximum: 60 },
  tiltDeadZone: { minimum: 0, maximum: 30 },
  shakeThreshold: { minimum: 8, maximum: 40 },
  swipeDistance: { minimum: 16, maximum: 200 },
  longPressMs: { minimum: 200, maximum: 2000 },
  doubleTapMs: { minimum: 150, maximum: 600 }
} as const satisfies Record<NumericSetting, Range>;
/** Device orientation angles (degrees) of a calibrated neutral pose. */
export const TILT_NEUTRAL_LIMITS = {
  beta: { minimum: -180, maximum: 180 },
  gamma: { minimum: -90, maximum: 90 }
} as const satisfies Record<keyof InputSettings["tiltNeutral"], Range>;

type Fields = Record<string, unknown>;

const encoder = new TextEncoder();
// Two bottom rows of thumb-sized buttons for a 9:19 or 19:9 phone. Additional
// controls fill smaller slots along the sides without covering the center.
const LARGE_SLOTS = 8;
const PORTRAIT_SLOTS: readonly TouchRect[] = Array.from(
  { length: MAX_TOUCH_CONTROLS },
  (_, index) => {
    const column = index % 4;
    if (index < LARGE_SLOTS)
      return {
        x: 1.5 + column * 25,
        y: 89 - Math.floor(index / 4) * 11,
        width: 22,
        height: 10
      };
    const row = Math.floor((index - LARGE_SLOTS) / 4);
    return {
      x: column < 2 ? 0.5 + column * 11 : 78 + (column - 2) * 11,
      y: 72.5 - row * 5.5,
      width: 10.5,
      height: 5
    };
  }
);
// Outer left, outer right, inner left, inner right, then the same row above.
const LANDSCAPE_SLOTS: readonly TouchRect[] = Array.from(
  { length: MAX_TOUCH_CONTROLS },
  (_, index) => {
    const large = index < LARGE_SLOTS;
    const slot = large ? index : index - LARGE_SLOTS;
    const columns = large ? 4 : 8;
    const column = slot % columns;
    const row = Math.floor(slot / columns);
    const width = large ? 9.5 : 4.5;
    const inset = 0.25 + Math.floor(column / 2) * (large ? 10 : 5);
    return {
      x: column % 2 === 0 ? inset : 100 - inset - width,
      y: large ? 78 - row * 21.5 : 46 - row * 10,
      width,
      height: large ? 21 : 9.5
    };
  }
);

function fail(message: string): never {
  throw new TypeError(`Invalid input profile: ${message}`);
}
function record(value: unknown): value is Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return false;
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === Object.prototype || prototype === null;
}
function exact(value: unknown, names: readonly string[], path: string): Fields {
  if (!record(value)) fail(`${path} must be an object`);
  for (const key of Object.keys(value))
    if (!names.includes(key)) fail(`${path} has unknown field ${key}`);
  for (const name of names)
    if (!Object.hasOwn(value, name)) fail(`${path} is missing ${name}`);
  return value;
}
function text(value: unknown, path: string, min: number, max: number): string {
  if (typeof value !== "string" || value.length < min || value.length > max)
    fail(`${path} must be a string of ${min}..${max} characters`);
  return value;
}
function integer(
  value: unknown,
  path: string,
  min: number,
  max: number
): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  )
    fail(`${path} must be an integer in ${min}..${max}`);
  return value;
}
function number(value: unknown, path: string, range: Range): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < range.minimum ||
    value > range.maximum
  )
    fail(`${path} must be a number in ${range.minimum}..${range.maximum}`);
  return value;
}
function list(
  value: unknown,
  path: string,
  min: number,
  max: number
): readonly unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max)
    fail(`${path} must be a list of ${min}..${max} items`);
  return value;
}
function unique(ids: readonly string[], path: string): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) fail(`${path} repeats ${id}`);
    seen.add(id);
  }
}

/** Any control a profile may bind: guest-declarable controls and on-screen touch controls. */
export function isControl(value: unknown): value is Control {
  return (
    isGuestControl(value) ||
    (record(value) &&
      Object.keys(value).length === 2 &&
      value.device === "touch" &&
      typeof value.control === "string" &&
      TOUCH_CONTROL_ID.test(value.control))
  );
}

export function sameControl(a: Control, b: Control): boolean {
  return canonicalSerialize(a) === canonicalSerialize(b);
}

/** Canonical identity of a chord as a set: press order does not matter. */
export function chordKey(chord: Chord): string {
  return JSON.stringify(
    [...new Set(chord.map(control => canonicalSerialize(control)))].sort()
  );
}

function readBinding(value: unknown, path: string): ProfileBinding {
  const binding = exact(value, ["layer", "chord", "target"], path);
  const chord = list(binding.chord, `${path}.chord`, 1, MAX_CHORD).map(
    (control, index) => {
      if (!isControl(control)) fail(`${path}.chord[${index}] is not a control`);
      return { ...control };
    }
  );
  return {
    layer: integer(binding.layer, `${path}.layer`, 0, MAX_LAYERS - 1),
    chord,
    target: readTarget(binding.target, `${path}.target`)
  };
}
function readTarget(value: unknown, path: string): BindingTarget {
  if (!record(value)) fail(`${path} must be an object`);
  if (value.kind === "action") {
    const target = exact(value, ["kind", "action"], path);
    return {
      kind: "action",
      action: text(target.action, `${path}.action`, 1, MAX_ACTION_ID_LENGTH)
    };
  }
  if (value.kind !== "layer") fail(`${path}.kind must be action or layer`);
  const target = exact(value, ["kind", "layer", "mode"], path);
  if (
    target.mode !== "hold" &&
    target.mode !== "toggle" &&
    target.mode !== "oneshot"
  )
    fail(`${path}.mode must be hold, toggle or oneshot`);
  return {
    kind: "layer",
    layer: integer(target.layer, `${path}.layer`, 0, MAX_LAYERS - 1),
    mode: target.mode
  };
}
function readTouchRect(value: unknown, path: string): TouchRect {
  const rect = exact(value, ["x", "y", "width", "height"], path);
  const position = { minimum: 0, maximum: 100 };
  const size = { minimum: 4, maximum: 100 };
  return {
    x: number(rect.x, `${path}.x`, position),
    y: number(rect.y, `${path}.y`, position),
    width: number(rect.width, `${path}.width`, size),
    height: number(rect.height, `${path}.height`, size)
  };
}
function readTouch(value: unknown, path: string): TouchControl {
  const control = exact(value, ["id", "label", "portrait", "landscape"], path);
  if (typeof control.id !== "string" || !TOUCH_CONTROL_ID.test(control.id))
    fail(`${path}.id must match ${TOUCH_CONTROL_ID.source}`);
  return {
    id: control.id,
    label: text(control.label, `${path}.label`, 1, MAX_LABEL_LENGTH),
    portrait: readTouchRect(control.portrait, `${path}.portrait`),
    landscape: readTouchRect(control.landscape, `${path}.landscape`)
  };
}
function readAction(value: unknown, path: string): KnownAction {
  const action = exact(value, ["id", "label"], path);
  return {
    id: text(action.id, `${path}.id`, 1, MAX_ACTION_ID_LENGTH),
    label: text(action.label, `${path}.label`, 0, MAX_ACTION_LABEL_LENGTH)
  };
}
function readSettings(value: unknown): InputSettings {
  const settings = exact(
    value,
    Object.keys(DEFAULT_INPUT_SETTINGS),
    "settings"
  );
  const neutral = exact(
    settings.tiltNeutral,
    ["beta", "gamma"],
    "settings.tiltNeutral"
  );
  if (typeof settings.showTouchControls !== "boolean")
    fail("settings.showTouchControls must be a boolean");
  const limited = (key: NumericSetting) =>
    number(settings[key], `settings.${key}`, INPUT_SETTING_LIMITS[key]);
  return {
    axisThreshold: limited("axisThreshold"),
    tiltThreshold: limited("tiltThreshold"),
    tiltDeadZone: limited("tiltDeadZone"),
    tiltNeutral: {
      beta: number(
        neutral.beta,
        "settings.tiltNeutral.beta",
        TILT_NEUTRAL_LIMITS.beta
      ),
      gamma: number(
        neutral.gamma,
        "settings.tiltNeutral.gamma",
        TILT_NEUTRAL_LIMITS.gamma
      )
    },
    shakeThreshold: limited("shakeThreshold"),
    swipeDistance: limited("swipeDistance"),
    longPressMs: limited("longPressMs"),
    doubleTapMs: limited("doubleTapMs"),
    showTouchControls: settings.showTouchControls
  };
}

/**
 * Strictly validates a profile document (fields, limits, control grammar) and returns a fresh copy.
 * Binding semantics (chord rules, layer ranges, touch references) are reported by `findConflicts`.
 */
export function readProfile(value: unknown): InputProfile {
  const profile = exact(
    value,
    [
      "format",
      "version",
      "application",
      "layers",
      "bindings",
      "touch",
      "actions",
      "settings"
    ],
    "profile"
  );
  if (profile.format !== "meshwork-input-profile")
    fail("format must be meshwork-input-profile");
  if (profile.version !== 2) fail("version must be 2");
  const touch = list(profile.touch, "touch", 0, MAX_TOUCH_CONTROLS).map(
    (control, index) => readTouch(control, `touch[${index}]`)
  );
  unique(
    touch.map(({ id }) => id),
    "touch"
  );
  const actions = list(profile.actions, "actions", 0, MAX_KNOWN_ACTIONS).map(
    (action, index) => readAction(action, `actions[${index}]`)
  );
  unique(
    actions.map(({ id }) => id),
    "actions"
  );
  return {
    format: "meshwork-input-profile",
    version: 2,
    application: text(
      profile.application,
      "application",
      1,
      NMESH_MAX_PACKAGE_ID_BYTES
    ),
    layers: list(profile.layers, "layers", 1, MAX_LAYERS).map((name, index) =>
      text(name, `layers[${index}]`, 1, MAX_LABEL_LENGTH)
    ),
    bindings: list(profile.bindings, "bindings", 0, MAX_PROFILE_BINDINGS).map(
      (binding, index) => readBinding(binding, `bindings[${index}]`)
    ),
    touch,
    actions,
    settings: readSettings(profile.settings)
  };
}

export function parseProfile(text: string): InputProfile {
  if (text.length > MAX_PROFILE_BYTES)
    throw new RangeError("Input profile exceeds 256 KiB");
  return readProfile(
    parseStrictJson(encoder.encode(text), {
      maxBytes: MAX_PROFILE_BYTES,
      maxDepth: 8
    })
  );
}

export function serializeProfile(profile: InputProfile): string {
  const text = JSON.stringify(readProfile(profile), null, 2);
  if (encoder.encode(text).byteLength > MAX_PROFILE_BYTES)
    throw new RangeError("Input profile exceeds 256 KiB");
  return text;
}

export function defaultProfile(application: string): InputProfile {
  return {
    format: "meshwork-input-profile",
    version: 2,
    application,
    layers: ["Base"],
    bindings: [],
    touch: [],
    actions: [],
    settings: {
      ...DEFAULT_INPUT_SETTINGS,
      tiltNeutral: { ...DEFAULT_INPUT_SETTINGS.tiltNeutral }
    }
  };
}

/** Truncates without splitting a surrogate pair. */
function clip(value: string, max: number): string {
  if (value.length <= max) return value;
  const high = value.charCodeAt(max - 1);
  return value.slice(0, high >= 0xd800 && high <= 0xdbff ? max - 1 : max);
}
function touchId(action: string, touch: readonly TouchControl[]): string {
  const base =
    action
      .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+/, "")
      .slice(0, 32)
      .replace(/-+$/, "") || "action";
  const taken = new Set(touch.map(({ id }) => id));
  let id = base;
  for (let n = 2; taken.has(id); n++) {
    const suffix = `-${n}`;
    id = base.slice(0, 32 - suffix.length) + suffix;
  }
  return id;
}
function firstFreeSlot(
  controls: readonly TouchControl[],
  orientation: TouchOrientation,
  slots: readonly TouchRect[]
): TouchRect {
  const free = slots.find(slot =>
    controls.every(control => {
      const rect = control[orientation];
      return (
        rect.x >= slot.x + slot.width ||
        slot.x >= rect.x + rect.width ||
        rect.y >= slot.y + slot.height ||
        slot.y >= rect.y + rect.height
      );
    })
  );
  // Even when the user covers every edge slot, a new control is still editable.
  return free ?? slots[controls.length % slots.length]!;
}

/**
 * The first free placement for a new on-screen control in each orientation.
 * The orientations are searched independently, so a control only occupies the
 * slot its own rect covers. Two rows of large thumb buttons come first, then
 * compact slots along the same stage edges; from an empty profile, every
 * placement up to the control limit stays out of the center and never overlaps
 * another control.
 */
export function defaultTouchPlacement(
  controls: readonly TouchControl[]
): Pick<TouchControl, "portrait" | "landscape"> {
  return {
    portrait: { ...firstFreeSlot(controls, "portrait", PORTRAIT_SLOTS) },
    landscape: { ...firstFreeSlot(controls, "landscape", LANDSCAPE_SLOTS) }
  };
}

/**
 * Remembers scene actions the profile has never seen: their labels, their default bindings on the
 * base layer, and an on-screen touch control bound to each. Known ids are never re-added, so user
 * deletions stick. Returns `profile` itself when nothing is new.
 */
export function discoverActions(
  profile: InputProfile,
  actions: readonly Action[]
): InputProfile {
  const known = new Set(profile.actions.map(({ id }) => id));
  const fresh: Action[] = [];
  for (const action of actions) {
    if (profile.actions.length + fresh.length >= MAX_KNOWN_ACTIONS) break;
    if (
      known.has(action.id) ||
      action.id.length < 1 ||
      action.id.length > MAX_ACTION_ID_LENGTH
    )
      continue;
    known.add(action.id);
    fresh.push(action);
  }
  if (!fresh.length) return profile;
  const bindings = [...profile.bindings];
  const touch = [...profile.touch];
  for (const action of fresh) {
    for (const chord of action.bindings ?? [])
      if (
        bindings.length < MAX_PROFILE_BINDINGS &&
        isChord(chord, isGuestControl)
      )
        bindings.push({
          layer: 0,
          chord: chord.map(control => ({ ...control })),
          target: { kind: "action", action: action.id }
        });
    if (
      touch.length < MAX_TOUCH_CONTROLS &&
      bindings.length < MAX_PROFILE_BINDINGS
    ) {
      const id = touchId(action.id, touch);
      touch.push({
        id,
        label: clip(action.label.trim() || action.id, MAX_LABEL_LENGTH),
        ...defaultTouchPlacement(touch)
      });
      bindings.push({
        layer: 0,
        chord: [{ device: "touch", control: id }],
        target: { kind: "action", action: action.id }
      });
    }
  }
  return {
    ...profile,
    bindings,
    touch,
    actions: [
      ...profile.actions,
      ...fresh.map(({ id, label }) => ({
        id,
        label: clip(label, MAX_ACTION_LABEL_LENGTH)
      }))
    ]
  };
}

/** A binding problem that makes the resolver ignore the binding. */
export type BindingError =
  /** Not 1..4 distinct controls with at most one impulse, placed last. */
  | "invalid-chord"
  /** The binding's layer, or a layer target, is outside the profile's layers (targets exclude the base). */
  | "layer-range"
  /** A hold-layer target on a chord that contains an impulse and can never be held. */
  | "hold-impulse"
  /** A touch control the profile does not define. */
  | "unknown-touch"
  /**
   * Bound on the chord that toggles its own layer on from a lower layer, in a layer with no toggle
   * of its own: the higher layer would win and the layer could never be switched off again.
   */
  | "toggle-trap";

function togglesLayer(binding: ProfileBinding, layer: number): boolean {
  const { target } = binding;
  return (
    target.kind === "layer" &&
    target.mode === "toggle" &&
    target.layer === layer
  );
}

export function bindingErrors(
  profile: InputProfile,
  binding: ProfileBinding
): BindingError[] {
  const { chord, target } = binding;
  const layers = profile.layers.length;
  const errors: BindingError[] = [];
  if (!isChord(chord, isControl)) errors.push("invalid-chord");
  if (
    !Number.isInteger(binding.layer) ||
    binding.layer < 0 ||
    binding.layer >= layers ||
    (target.kind === "layer" &&
      (!Number.isInteger(target.layer) ||
        target.layer < 1 ||
        target.layer >= layers))
  )
    errors.push("layer-range");
  if (
    target.kind === "layer" &&
    target.mode === "hold" &&
    chord.some(control => isImpulseControl(control))
  )
    errors.push("hold-impulse");
  if (
    chord.some(
      control =>
        control.device === "touch" &&
        !profile.touch.some(({ id }) => id === control.control)
    )
  )
    errors.push("unknown-touch");
  const { layer } = binding;
  if (layer > 0 && !togglesLayer(binding, layer)) {
    const entries = profile.bindings.filter(
      other => other.layer < layer && togglesLayer(other, layer)
    );
    const key = entries.length ? chordKey(chord) : "";
    if (
      entries.some(entry => chordKey(entry.chord) === key) &&
      !profile.bindings.some(
        other => other.layer === layer && togglesLayer(other, layer)
      )
    )
      errors.push("toggle-trap");
  }
  return errors;
}

/** Binding indices refer to `profile.bindings`. */
export type ProfileConflict =
  | { severity: "error"; kind: BindingError; bindings: [number] }
  /** Usable bindings of one layer with the same chord; only the first one ever resolves. */
  | {
      severity: "error";
      kind: "duplicate-chord";
      bindings: [number, number, ...number[]];
    }
  /** `[shorter, longer]`: completing the longer chord also holds the shorter one. */
  | { severity: "warning"; kind: "subset-chord"; bindings: [number, number] }
  /** The target action is not among the profile's known actions. */
  | { severity: "warning"; kind: "unknown-action"; bindings: [number] };

/** Errors first, then warnings, each ordered by their first binding index. */
export function findConflicts(profile: InputProfile): ProfileConflict[] {
  const conflicts: ProfileConflict[] = [];
  const known = new Set(profile.actions.map(({ id }) => id));
  const layers = new Map<
    number,
    { index: number; key: string; members: Set<string> }[]
  >();
  for (const [index, binding] of profile.bindings.entries()) {
    const errors = bindingErrors(profile, binding);
    for (const kind of errors)
      conflicts.push({ severity: "error", kind, bindings: [index] });
    if (binding.target.kind === "action" && !known.has(binding.target.action))
      conflicts.push({
        severity: "warning",
        kind: "unknown-action",
        bindings: [index]
      });
    if (errors.length) continue;
    const usable = layers.get(binding.layer) ?? [];
    usable.push({
      index,
      key: chordKey(binding.chord),
      members: new Set(
        binding.chord.map(control => canonicalSerialize(control))
      )
    });
    layers.set(binding.layer, usable);
  }
  for (const usable of layers.values()) {
    const groups = new Map<string, number[]>();
    for (const { index, key } of usable)
      groups.set(key, [...(groups.get(key) ?? []), index]);
    for (const [first, second, ...rest] of groups.values())
      if (first !== undefined && second !== undefined)
        conflicts.push({
          severity: "error",
          kind: "duplicate-chord",
          bindings: [first, second, ...rest]
        });
    for (const shorter of usable)
      for (const longer of usable)
        if (
          shorter.members.size < longer.members.size &&
          [...shorter.members].every(member => longer.members.has(member))
        )
          conflicts.push({
            severity: "warning",
            kind: "subset-chord",
            bindings: [shorter.index, longer.index]
          });
  }
  return conflicts.sort(
    (a, b) =>
      Number(a.severity === "warning") - Number(b.severity === "warning") ||
      a.bindings[0] - b.bindings[0]
  );
}
