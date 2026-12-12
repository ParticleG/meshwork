import {
  defaultTouchPlacement,
  INPUT_SETTING_LIMITS,
  MAX_LABEL_LENGTH,
  TILT_NEUTRAL_LIMITS
} from "../../input/profile";
import {
  MAX_LAYERS,
  MAX_PROFILE_BINDINGS,
  MAX_TOUCH_CONTROLS,
  type Chord,
  type InputProfile,
  type InputSettings,
  type ProfileBinding,
  type TouchControl,
  type TouchOrientation,
  type TouchRect
} from "../../input/types";
import { isImpulseControl } from "../../runtime/scene";

export type ThresholdSetting = keyof typeof INPUT_SETTING_LIMITS;

/** Smallest on-screen control size the profile format allows, in percent. */
export const MIN_TOUCH_SIZE = 4;

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

/** Percentages are kept to one decimal place. */
function tenths(value: number): number {
  return Math.round(value * 10) / 10;
}

/** A layer or control label: trimmed, 1..80 characters, or `undefined` when empty. */
export function readLabel(text: string): string | undefined {
  const label = text.trim();
  return label.length > 0 && label.length <= MAX_LABEL_LENGTH
    ? label
    : undefined;
}

export function addLayer(profile: InputProfile, name: string): InputProfile {
  return profile.layers.length >= MAX_LAYERS
    ? profile
    : { ...profile, layers: [...profile.layers, name] };
}

export function renameLayer(
  profile: InputProfile,
  layer: number,
  name: string
): InputProfile {
  return {
    ...profile,
    layers: profile.layers.map((current, index) =>
      index === layer ? name : current
    )
  };
}

/**
 * Removes a layer above the base together with its bindings and every switch
 * to it; the layers above move down one index, and so do references to them.
 */
export function removeLayer(
  profile: InputProfile,
  layer: number
): InputProfile {
  if (layer < 1 || layer >= profile.layers.length) return profile;
  const shift = (index: number) => (index > layer ? index - 1 : index);
  return {
    ...profile,
    layers: profile.layers.filter((_, index) => index !== layer),
    bindings: profile.bindings
      .filter(
        binding =>
          binding.layer !== layer &&
          !(binding.target.kind === "layer" && binding.target.layer === layer)
      )
      .map(binding => ({
        ...binding,
        layer: shift(binding.layer),
        target:
          binding.target.kind === "layer"
            ? { ...binding.target, layer: shift(binding.target.layer) }
            : binding.target
      }))
  };
}

export function addBinding(
  profile: InputProfile,
  binding: ProfileBinding
): InputProfile {
  return profile.bindings.length >= MAX_PROFILE_BINDINGS
    ? profile
    : { ...profile, bindings: [...profile.bindings, binding] };
}

export function replaceBinding(
  profile: InputProfile,
  index: number,
  binding: ProfileBinding
): InputProfile {
  return {
    ...profile,
    bindings: profile.bindings.map((current, at) =>
      at === index ? binding : current
    )
  };
}

export function removeBinding(
  profile: InputProfile,
  index: number
): InputProfile {
  return {
    ...profile,
    bindings: profile.bindings.filter((_, at) => at !== index)
  };
}

/** What a captured chord is for. */
export type CaptureRequest =
  /** A new binding to an action on a layer. */
  | { kind: "action"; layer: number; action: string }
  /** A new layer switch on a layer. */
  | { kind: "switch"; layer: number }
  /** A new chord for an existing binding. */
  | { kind: "replace"; index: number };

/**
 * Stores a captured chord. A new layer switch points to the lowest layer
 * above the base other than its own, held while its chord is held, or
 * toggled when the chord ends in an impulse, which cannot be held.
 */
export function applyCapture(
  profile: InputProfile,
  request: CaptureRequest,
  chord: Chord
): InputProfile {
  switch (request.kind) {
    case "action":
      return addBinding(profile, {
        layer: request.layer,
        chord,
        target: { kind: "action", action: request.action }
      });
    case "switch": {
      const target = profile.layers.findIndex(
        (_, index) => index >= 1 && index !== request.layer
      );
      return addBinding(profile, {
        layer: request.layer,
        chord,
        target: {
          kind: "layer",
          layer: target === -1 ? 1 : target,
          mode: chord.some(control => isImpulseControl(control))
            ? "toggle"
            : "hold"
        }
      });
    }
    case "replace": {
      const binding = profile.bindings[request.index];
      return binding === undefined
        ? profile
        : replaceBinding(profile, request.index, { ...binding, chord });
    }
  }
}

/** The element id of a binding in the editor, so other panels can point at it. */
export function bindingElementId(index: number): string {
  return `input-binding-${index}`;
}

/** Binding indices of one layer, in profile order. */
export type LayerBindings = {
  /** Bindings to each known action, keyed by action id. */
  actions: ReadonlyMap<string, readonly number[]>;
  /** Bindings that switch layers. */
  switches: readonly number[];
  /** Bindings to actions the profile does not know. */
  unknown: readonly number[];
};

export function layerBindings(
  profile: InputProfile,
  layer: number
): LayerBindings {
  const known = new Set(profile.actions.map(({ id }) => id));
  const actions = new Map<string, number[]>();
  const switches: number[] = [];
  const unknown: number[] = [];
  for (const [index, binding] of profile.bindings.entries()) {
    if (binding.layer !== layer) continue;
    const { target } = binding;
    if (target.kind === "layer") switches.push(index);
    else if (!known.has(target.action)) unknown.push(index);
    else
      actions.set(target.action, [
        ...(actions.get(target.action) ?? []),
        index
      ]);
  }
  return { actions, switches, unknown };
}

/**
 * Keeps a control inside the overlay at its requested size: sizes are
 * clamped to 4..100 percent, then the position so the control fits.
 */
export function fitTouchRect(rect: TouchRect): TouchRect {
  const width = clamp(tenths(rect.width), MIN_TOUCH_SIZE, 100);
  const height = clamp(tenths(rect.height), MIN_TOUCH_SIZE, 100);
  return {
    x: clamp(tenths(rect.x), 0, 100 - width),
    y: clamp(tenths(rect.y), 0, 100 - height),
    width,
    height
  };
}

/** Drags the bottom-right corner: the position stays and the size stops at the overlay edge. */
export function resizeTouchRect(
  rect: TouchRect,
  width: number,
  height: number
): TouchRect {
  return fitTouchRect({
    ...rect,
    width: clamp(width, MIN_TOUCH_SIZE, 100 - rect.x),
    height: clamp(height, MIN_TOUCH_SIZE, 100 - rect.y)
  });
}

/** Adds an unbound control with a fresh id at the next free default placement. */
export function addTouchControl(
  profile: InputProfile,
  label: string
): InputProfile {
  if (profile.touch.length >= MAX_TOUCH_CONTROLS) return profile;
  const taken = new Set(profile.touch.map(({ id }) => id));
  let number = 1;
  while (taken.has(`button-${number}`)) number += 1;
  return {
    ...profile,
    touch: [
      ...profile.touch,
      {
        id: `button-${number}`,
        label,
        ...defaultTouchPlacement(profile.touch)
      }
    ]
  };
}

/**
 * Changes a control's shared label and/or its placement in one orientation;
 * the other orientation keeps its placement.
 */
export function updateTouchControl(
  profile: InputProfile,
  id: string,
  orientation: TouchOrientation,
  change: Partial<TouchRect> & { label?: string }
): InputProfile {
  return {
    ...profile,
    touch: profile.touch.map(control => {
      if (control.id !== id) return control;
      const { label = control.label, ...rect } = change;
      const next: TouchControl = { ...control, label };
      if (Object.keys(rect).length > 0)
        next[orientation] = fitTouchRect({ ...control[orientation], ...rect });
      return next;
    })
  };
}

/** Removes an on-screen control and every binding whose chord uses it. */
export function removeTouchControl(
  profile: InputProfile,
  id: string
): InputProfile {
  return {
    ...profile,
    touch: profile.touch.filter(control => control.id !== id),
    bindings: profile.bindings.filter(
      ({ chord }) =>
        !chord.some(
          control => control.device === "touch" && control.control === id
        )
    )
  };
}

/** Changes device settings, clamping thresholds and calibration to their bounds. */
export function updateInputSettings(
  profile: InputProfile,
  change: Partial<InputSettings>
): InputProfile {
  const settings = { ...profile.settings, ...change };
  for (const [key, { minimum, maximum }] of Object.entries(
    INPUT_SETTING_LIMITS
  ) as [ThresholdSetting, { minimum: number; maximum: number }][])
    settings[key] = clamp(settings[key], minimum, maximum);
  const { beta, gamma } = settings.tiltNeutral;
  settings.tiltNeutral = {
    beta: clamp(
      beta,
      TILT_NEUTRAL_LIMITS.beta.minimum,
      TILT_NEUTRAL_LIMITS.beta.maximum
    ),
    gamma: clamp(
      gamma,
      TILT_NEUTRAL_LIMITS.gamma.minimum,
      TILT_NEUTRAL_LIMITS.gamma.maximum
    )
  };
  return { ...profile, settings };
}
