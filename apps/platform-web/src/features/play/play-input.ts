import { canonicalSerialize } from "@meshwork/core";
import type { ActiveClock } from "../../input/clock";
import type { Dispatcher } from "../../input/dispatcher";
import {
  bindingErrors,
  defaultProfile,
  readProfile
} from "../../input/profile";
import type { Chord, Control, InputProfile } from "../../input/types";
import type {
  AppSettings,
  GameSession,
  HostInput,
  HostSettingsChanges,
  PlatformSettingsLayer
} from "../../runtime/platform";

/** Every input a live session takes from the host; effect results stay internal to the session. */
export type LiveInput = Exclude<HostInput, { type: "effect" }>;

/** A live session with the active clock that stamps its inputs and the dispatcher in front of it. */
export type LiveSession = {
  session: GameSession;
  clock: ActiveClock;
  dispatcher: Dispatcher<LiveInput>;
};

/** Playback speeds a replay offers, as multiples of the recorded pace. */
export const REPLAY_SPEEDS = [0.5, 1, 2, 4] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];
/** Recorded pauses longer than this are shortened to it during playback. */
export const REPLAY_MAX_GAP_MS = 3000;

/**
 * Wall milliseconds between applying one recorded input and the next: the
 * recorded gap between their `at` times, shortened to `REPLAY_MAX_GAP_MS`,
 * divided by the playback speed.
 */
export function replayDelay(
  lastAt: number,
  nextAt: number,
  speed: ReplaySpeed
): number {
  return Math.min(Math.max(0, nextAt - lastAt), REPLAY_MAX_GAP_MS) / speed;
}

/**
 * Active milliseconds until a scene's wake is due, 0 once it is, or
 * `undefined` when the scene requests none. `lastAt` is the time of the input
 * that produced the scene.
 */
export function wakeDelay(
  wakeMs: number | undefined,
  lastAt: number,
  now: number
): number | undefined {
  return wakeMs === undefined ? undefined : Math.max(0, lastAt + wakeMs - now);
}

/**
 * Whether a waiting input still applies to the session it is about to reach:
 * the scene may have changed while it waited. Releases are never re-checked.
 */
export function acceptsInput(
  session: Pick<GameSession, "scene" | "lastAt" | "pressed">,
  input: LiveInput
): boolean {
  const { scene, lastAt } = session;
  if (input.at < lastAt) return false;
  switch (input.type) {
    case "press":
      return (
        !session.pressed.has(input.id) &&
        scene.actions.some(action => action.id === input.id)
      );
    case "cell":
      return (
        input.x >= 0 &&
        input.y >= 0 &&
        input.x < scene.width &&
        input.y < scene.height
      );
    case "tick":
      return wakeDelay(scene.wakeMs, lastAt, input.at) === 0;
    default:
      return true;
  }
}

/** Who holds actions: the resolver, a pointer on an on-screen button, or a one-off activation. */
export type HoldMerge = {
  /** Adds `holder` to `action`; true when nobody held the action before. */
  press(action: string, holder: string): boolean;
  /** Removes `holder` from `action`; true when it was the last holder. */
  release(action: string, holder: string): boolean;
  /** Forgets every holder and returns the actions that were held, in press order. */
  releaseAll(): string[];
};

/**
 * Merges every source of action presses into one press and one release per
 * action: an action is pressed when its first holder arrives and released
 * when its last holder lets go.
 */
export function createHoldMerge(): HoldMerge {
  const holders = new Map<string, Set<string>>();
  return {
    press(action, holder) {
      const current = holders.get(action);
      if (current) {
        current.add(holder);
        return false;
      }
      holders.set(action, new Set([holder]));
      return true;
    },
    release(action, holder) {
      const current = holders.get(action);
      if (!current?.delete(holder) || current.size > 0) return false;
      holders.delete(action);
      return true;
    },
    releaseAll() {
      const actions = [...holders.keys()];
      holders.clear();
      return actions;
    }
  };
}

/**
 * Whether a click came without a pointer press: from the keyboard or assistive
 * technology, which report `detail` 0. On-screen buttons follow pointers
 * through their pointer events, so only these clicks activate them.
 */
export function pointerlessClick(event: Event): boolean {
  return !("detail" in event) || event.detail === 0;
}

/** The stored profile when it is valid and belongs to `application`; the defaults otherwise. */
export function storedProfile(
  stored: unknown,
  application: string
): InputProfile {
  if (stored !== undefined) {
    try {
      const profile = readProfile(stored);
      if (profile.application === application) return profile;
    } catch {
      // An unreadable profile gives way to the defaults, which replace it once saved.
    }
  }
  return defaultProfile(application);
}

/**
 * Whether a control is part of any binding of the profile. Bound controls have
 * their browser defaults suppressed and keep the arrow keys from moving
 * between cells.
 */
export function boundControls(
  profile: InputProfile
): (control: Control) => boolean {
  const bound = new Set(
    profile.bindings.flatMap(({ chord }) =>
      chord.map(control => canonicalSerialize(control))
    )
  );
  return control => bound.has(canonicalSerialize(control));
}

/** The optional devices a profile binds; the play screen attaches only those. */
export type BoundDevices = {
  gamepad: boolean;
  mouse: boolean;
  gestures: boolean;
  tilt: boolean;
  shake: boolean;
};

export function boundDevices(profile: InputProfile): BoundDevices {
  const devices: BoundDevices = {
    gamepad: false,
    mouse: false,
    gestures: false,
    tilt: false,
    shake: false
  };
  for (const { chord } of profile.bindings)
    for (const { device } of chord) {
      if (device === "pad" || device === "axis") devices.gamepad = true;
      else if (device === "mouse" || device === "wheel") devices.mouse = true;
      else if (device === "gesture") devices.gestures = true;
      else if (device === "tilt" || device === "shake") devices[device] = true;
    }
  return devices;
}

/** On-screen controls show on touch-first devices, or anywhere the user asked for them. */
export function touchOverlayVisible(
  profile: InputProfile,
  coarsePointer: boolean
): boolean {
  return (
    profile.touch.length > 0 &&
    (coarsePointer || profile.settings.showTouchControls)
  );
}

/**
 * The chord shown next to each action's on-screen button: its first usable
 * base-layer binding of physical controls. On-screen touch controls are left
 * out, since they would only point at another button.
 */
export function bindingHints(profile: InputProfile): Map<string, Chord> {
  const hints = new Map<string, Chord>();
  for (const binding of profile.bindings) {
    const { layer, chord, target } = binding;
    if (
      layer === 0 &&
      target.kind === "action" &&
      !hints.has(target.action) &&
      chord.every(control => control.device !== "touch") &&
      bindingErrors(profile, binding).length === 0
    )
      hints.set(target.action, chord);
  }
  return hints;
}

/**
 * The package entries of a `settings` input that change anything, or
 * `undefined` when none does: a session rejects empty changes.
 */
export function settingChanges(
  changes: HostSettingsChanges
): HostSettingsChanges | undefined {
  const entries = Object.entries(changes).filter(
    ([, values]) => Object.keys(values).length > 0
  );
  return entries.length ? Object.fromEntries(entries) : undefined;
}

/**
 * Keeps settings applied during a game as the user's values for later games:
 * stored by package id, so every version shares them, except for keys the
 * platform layer locks. `values` itself never changes.
 */
export function mergeSettingValues(
  values: AppSettings["values"],
  changes: HostSettingsChanges,
  packages: readonly { readonly id: string; readonly version: string }[],
  locked: PlatformSettingsLayer["locked"] = {}
): AppSettings["values"] {
  const merged = { ...values };
  for (const { id, version } of packages) {
    // Changes are keyed by package coordinate.
    const coordinate = `${id}@${version}`;
    if (!Object.hasOwn(changes, coordinate)) continue;
    const fixed = Object.hasOwn(locked, id) ? locked[id] : undefined;
    const entries = Object.entries(changes[coordinate] ?? {}).filter(
      ([key]) => !fixed?.includes(key)
    );
    if (!entries.length) continue;
    merged[id] = {
      ...(Object.hasOwn(merged, id) ? merged[id] : {}),
      ...Object.fromEntries(entries)
    };
  }
  return merged;
}
