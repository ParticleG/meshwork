import {
  startRepeat,
  stopRepeat,
  takeRepeat,
  wakeDelay,
  type Repeats
} from "@meshwork/autorepeat";
import {
  CAPSULE_VIRUS_HEIGHT,
  CAPSULE_VIRUS_WIDTH,
  createCapsuleVirusGame,
  createHardDropCommand,
  createMoveCommand,
  createRotateCommand,
  createSoftDropCommand,
  stepCapsuleVirusGame,
  type CapsuleVirusCommand,
  type CapsuleVirusEvent,
  type CapsuleVirusGame
} from "@meshwork/capsule-virus-rules";
import { get } from "meshwork:settings";
import {
  buildCapsuleVirusFrames,
  describeCapsuleVirusBoard,
  type CapsuleVirusFrame
} from "./presentation";

type CapsuleVirusInput =
  | { readonly type: "press"; readonly id: string; readonly at: number }
  | { readonly type: "release"; readonly id: string; readonly at: number }
  | { readonly type: "tick"; readonly at: number }
  | {
      readonly type: "cell";
      readonly x: number;
      readonly y: number;
      readonly at: number;
    }
  | {
      readonly type: "effect";
      readonly id: string;
      readonly value: unknown;
      readonly at: number;
    }
  | {
      readonly type: "settings";
      readonly at: number;
      readonly changes: Readonly<
        Record<string, Readonly<Record<string, unknown>>>
      >;
    };

type Control =
  | { readonly device: "key"; readonly code: string }
  | { readonly device: "pad"; readonly button: number }
  | {
      readonly device: "axis";
      readonly axis: number;
      readonly direction: -1 | 1;
    }
  | { readonly device: "gesture"; readonly gesture: string };

/** Auto-repeat timing from this application's settings (see nmesh.json). */
export interface CapsuleVirusTiming {
  readonly repeatDelay: number;
  readonly repeatInterval: number;
  readonly softDropInterval: number;
}

export interface CapsuleVirusAppState {
  readonly game: CapsuleVirusGame;
  readonly frames: readonly CapsuleVirusFrame[];
  /** Session time (`at`) of the latest input. */
  readonly now: number;
  /** Next repeat of each held movement action. */
  readonly repeats: Repeats;
  readonly timing: CapsuleVirusTiming;
}

/** The rules advance one tick per interval of active session time. */
const TICK_MS = 500;
const DEFAULT_TIMING: CapsuleVirusTiming = {
  repeatDelay: 170,
  repeatInterval: 50,
  softDropInterval: 50
};
/** Held actions that repeat, each with the opposite action it overrides. */
const REPEATING: Readonly<Record<string, string | null>> = {
  "move-left": "move-right",
  "move-right": "move-left",
  "soft-drop": null
};

const key = (code: string): readonly Control[] => [{ device: "key", code }];
const pad = (button: number): readonly Control[] => [{ device: "pad", button }];
const stick = (axis: number, direction: -1 | 1): readonly Control[] => [
  { device: "axis", axis, direction }
];
const gesture = (name: string): readonly Control[] => [
  { device: "gesture", gesture: name }
];

// Default bindings; players remap them per application.
const CONTROLS = [
  {
    action: {
      id: "move-left",
      label: "Move left",
      bindings: [key("ArrowLeft"), pad(14), stick(0, -1), gesture("swipe-left")]
    },
    command: createMoveCommand(-1)
  },
  {
    action: {
      id: "move-right",
      label: "Move right",
      bindings: [
        key("ArrowRight"),
        pad(15),
        stick(0, 1),
        gesture("swipe-right")
      ]
    },
    command: createMoveCommand(1)
  },
  {
    action: {
      id: "soft-drop",
      label: "Soft drop",
      bindings: [key("ArrowDown"), pad(13), stick(1, 1), gesture("long-press")]
    },
    command: createSoftDropCommand()
  },
  {
    action: {
      id: "rotate-clockwise",
      label: "Rotate clockwise",
      bindings: [
        key("ArrowUp"),
        key("KeyX"),
        pad(12),
        pad(0),
        gesture("tap"),
        gesture("swipe-up")
      ]
    },
    command: createRotateCommand("clockwise")
  },
  {
    action: {
      id: "rotate-counterclockwise",
      label: "Rotate counterclockwise",
      bindings: [key("KeyZ"), pad(2), gesture("two-finger-tap")]
    },
    command: createRotateCommand("counterclockwise")
  },
  {
    action: {
      id: "hard-drop",
      label: "Hard drop",
      bindings: [key("Space"), pad(1), gesture("swipe-down")]
    },
    command: createHardDropCommand()
  }
] as const;
const ACTIONS = CONTROLS.map(({ action }) => action);
const COMMANDS: ReadonlyMap<string, CapsuleVirusCommand> = new Map(
  CONTROLS.map(({ action, command }) => [action.id, command])
);

function milliseconds(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : fallback;
}

/** The host validates values against nmesh.json; anything unusable keeps `fallback`. */
function readTiming(
  values: Readonly<Record<string, unknown>>,
  fallback: CapsuleVirusTiming
): CapsuleVirusTiming {
  return {
    repeatDelay: milliseconds(values.repeatDelay, fallback.repeatDelay),
    repeatInterval: milliseconds(
      values.repeatInterval,
      fallback.repeatInterval
    ),
    softDropInterval: milliseconds(
      values.softDropInterval,
      fallback.softDropInterval
    )
  };
}

export function initial(
  seed: number,
  settings: Readonly<Record<string, unknown>> = {}
): CapsuleVirusAppState {
  return {
    game: createCapsuleVirusGame(seed),
    frames: [],
    now: 0,
    repeats: {},
    timing: readTiming(settings, DEFAULT_TIMING)
  };
}

/** Applies one rules step, collecting its events; null when the rules reject it. */
function step(
  game: CapsuleVirusGame,
  input: CapsuleVirusCommand | "tick",
  events: CapsuleVirusEvent[]
): CapsuleVirusGame | null {
  const result = stepCapsuleVirusGame(game, input);
  if (!result.accepted) return null;
  events.push(...result.events);
  return result.game;
}

/** Runs the rules ticks and held-action repeats due by `at` in time order; ticks win ties. */
function advance(
  state: CapsuleVirusAppState,
  at: number,
  events: CapsuleVirusEvent[]
): CapsuleVirusAppState {
  const { repeatInterval, softDropInterval } = state.timing;
  const interval = (id: string) =>
    id === "soft-drop" ? softDropInterval : repeatInterval;
  let { game, repeats } = state;
  while (game.state.status === "playing") {
    const tickAt = (game.tick + 1) * TICK_MS;
    const repeat = takeRepeat(repeats, at, interval);
    if (repeat !== null && repeat.at < tickAt) {
      repeats = repeat.repeats;
      // A blocked repeat keeps its schedule; the move may open up later.
      game = step(game, COMMANDS.get(repeat.id)!, events) ?? game;
    } else if (tickAt <= at) {
      const ticked = step(game, "tick", events);
      if (ticked === null) break;
      game = ticked;
    } else break;
  }
  return { ...state, game, repeats, now: at };
}

function press(
  state: CapsuleVirusAppState,
  id: string,
  at: number,
  events: CapsuleVirusEvent[]
): CapsuleVirusAppState {
  const command = COMMANDS.get(id);
  if (command === undefined) return state;
  const game = step(state.game, command, events) ?? state.game;
  if (!Object.hasOwn(REPEATING, id)) return { ...state, game };
  const overridden = REPEATING[id];
  const repeats =
    overridden === null ? state.repeats : stopRepeat(state.repeats, overridden);
  // Soft drop repeats at its own interval from the press, without a delay.
  const delay =
    id === "soft-drop"
      ? state.timing.softDropInterval
      : state.timing.repeatDelay;
  return { ...state, game, repeats: startRepeat(repeats, id, at, delay) };
}

export function update(
  state: CapsuleVirusAppState,
  input: CapsuleVirusInput
): CapsuleVirusAppState {
  if (state.game.state.status !== "playing")
    return state.frames.length ? { ...state, frames: [] } : state;
  const events: CapsuleVirusEvent[] = [];
  let next = advance(state, input.at, events);
  if (next.game.state.status === "playing") {
    if (input.type === "press") next = press(next, input.id, input.at, events);
    else if (input.type === "release")
      next = { ...next, repeats: stopRepeat(next.repeats, input.id) };
    // `get()` already reflects this input's changes to this package.
    else if (input.type === "settings")
      next = { ...next, timing: readTiming(get(), next.timing) };
  }
  return { ...next, frames: buildCapsuleVirusFrames(state.game.state, events) };
}

export function view(state: CapsuleVirusAppState) {
  const { game } = state;
  const { status, virusCount, active, groundedSinceTick } = game.state;
  const cells = describeCapsuleVirusBoard(game.state);
  const playing = status === "playing";
  const settledHalves = cells.length - virusCount - (active ? 2 : 0);
  const message =
    status === "won"
      ? "All viruses cleared!"
      : status === "lost"
        ? "Spawn blocked. Game over."
        : !active
          ? "Waiting for the first capsule."
          : groundedSinceTick !== null
            ? "Capsule grounded."
            : "Match four colors in a line.";
  // Wake for the next rules tick or held-action repeat.
  const wakeMs = playing
    ? wakeDelay(state.now, [
        (game.tick + 1) * TICK_MS,
        ...Object.values(state.repeats)
      ])
    : undefined;
  return {
    width: CAPSULE_VIRUS_WIDTH,
    height: CAPSULE_VIRUS_HEIGHT,
    cells,
    actions: playing && active ? ACTIONS : [],
    status: `Viruses ${virusCount} · Settled halves ${settledHalves} · Tick ${game.tick} · ${message}`,
    ...(wakeMs === undefined ? {} : { wakeMs }),
    ...(state.frames.length ? { frames: state.frames } : {})
  };
}
