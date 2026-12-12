import { startRepeat, stopRepeat, takeRepeat } from "@meshwork/autorepeat";
import { createRngState, shuffle } from "@meshwork/core/rng";
import { PIECES, type Piece } from "@meshwork/falling-rotation-centers";
import { takeNext } from "@meshwork/falling-preview";
import { canHold, exchangeHold } from "@meshwork/hold";
import { get } from "meshwork:settings";
import {
  HEIGHT,
  WIDTH,
  canPlaceActive,
  dropDistance,
  rotated,
  settle,
  translated
} from "./mechanics";
import type { Active, Cell, Input, Settings, State } from "./types";

const SPAWN_ORIGIN = { x: 3, y: 0 } as const;
const CLEAR_SCORES = [0, 100, 300, 500, 800];
/** Gravity moves the falling piece down one row per interval. */
const GRAVITY_MS = 500;
/** A grounded piece locks once it has rested this long without moving. */
const LOCK_DELAY_MS = 500;
/** Held actions that repeat, each with the opposite action it overrides. */
const REPEATING: Readonly<Record<string, string | null>> = {
  "move-left": "move-right",
  "move-right": "move-left",
  "soft-drop": null
};
const DEFAULT_SETTINGS: Settings = {
  repeatDelay: 170,
  repeatInterval: 50,
  softDropInterval: 50,
  ghost: true
};

function milliseconds(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : fallback;
}

/** The host validates values against nmesh.json; anything unusable keeps `fallback`. */
function readSettings(
  values: Readonly<Record<string, unknown>>,
  fallback: Settings
): Settings {
  return {
    repeatDelay: milliseconds(values.repeatDelay, fallback.repeatDelay),
    repeatInterval: milliseconds(
      values.repeatInterval,
      fallback.repeatInterval
    ),
    softDropInterval: milliseconds(
      values.softDropInterval,
      fallback.softDropInterval
    ),
    ghost: typeof values.ghost === "boolean" ? values.ghost : fallback.ghost
  };
}

export function initial(
  seed: number,
  settings: Readonly<Record<string, unknown>> = {}
): State {
  const empty: State = {
    schemaVersion: 3,
    board: Array.from({ length: HEIGHT }, () => Array<Cell>(WIDTH).fill(null)),
    active: null,
    bag: { remaining: [], generation: 0 },
    next: [],
    held: null,
    holdUsed: false,
    score: 0,
    lines: 0,
    status: "playing",
    rng: createRngState(seed),
    spawnCount: 0,
    lastLock: null,
    now: 0,
    gravityAt: GRAVITY_MS,
    lockAt: null,
    repeats: {},
    settings: readSettings(settings, DEFAULT_SETTINGS)
  };
  return spawnFromPreview(empty, 0) ?? empty;
}

/** Any successful move restarts the lock delay of a grounded piece. */
function place(state: State, active: Active, at: number): State {
  const grounded = !canPlaceActive(active, state.board, 0, 1);
  return { ...state, active, lockAt: grounded ? at + LOCK_DELAY_MS : null };
}

function spawnPiece(state: State, piece: Piece, at: number): State | null {
  const active: Active = { piece, rotation: 0, origin: SPAWN_ORIGIN };
  if (!canPlaceActive(active, state.board))
    return { ...state, active: null, lockAt: null, status: "game-over" };
  if (state.spawnCount === Number.MAX_SAFE_INTEGER) return null;
  return place(
    {
      ...state,
      spawnCount: state.spawnCount + 1,
      gravityAt: at + GRAVITY_MS
    },
    active,
    at
  );
}

function spawnFromPreview(state: State, at: number): State | null {
  let rng = state.rng;
  const drawn = takeNext(state.next, state.bag, () => {
    const bag = shuffle(rng, PIECES);
    rng = bag.state;
    return bag.value;
  });
  if (!drawn) return null;
  return spawnPiece(
    { ...state, bag: drawn.bag, next: drawn.next, rng },
    drawn.piece,
    at
  );
}

function lockAndSpawn(
  state: State,
  landed: Active,
  dropScore: number,
  at: number
): State | null {
  const { board, rows } = settle(state.board, landed);
  const score = state.score + dropScore + (CLEAR_SCORES[rows.length] ?? 0);
  const lines = state.lines + rows.length;
  if (!Number.isSafeInteger(score) || !Number.isSafeInteger(lines)) return null;
  return spawnFromPreview(
    {
      ...state,
      board,
      score,
      lines,
      holdUsed: false,
      lastLock: { landed, rows }
    },
    at
  );
}

function moveDown(
  state: State,
  active: Active,
  at: number,
  soft: boolean
): State {
  if (!canPlaceActive(active, state.board, 0, 1)) return state;
  const score = state.score + (soft ? 1 : 0);
  if (!Number.isSafeInteger(score)) return state;
  return place({ ...state, score }, translated(active, 0, 1), at);
}

/** Resolves gravity and lock deadlines due by `until`; a lock wins a tie with gravity. */
function resolveTimers(state: State, until: number): State {
  let current = state;
  while (current.status === "playing" && current.active !== null) {
    const { active, gravityAt, lockAt } = current;
    if (lockAt !== null && lockAt <= gravityAt) {
      if (lockAt > until) break;
      // A lock the state cannot represent (score, bag or spawn overflow) ends the game.
      current = lockAndSpawn(current, active, 0, lockAt) ?? {
        ...current,
        active: null,
        lockAt: null,
        status: "game-over"
      };
    } else {
      if (gravityAt > until) break;
      current = moveDown(
        { ...current, gravityAt: gravityAt + GRAVITY_MS },
        active,
        gravityAt,
        false
      );
    }
  }
  return current;
}

function act(state: State, id: string, at: number): State {
  const { active } = state;
  if (active === null) return state;
  switch (id) {
    case "move-left":
    case "move-right": {
      const dx = id === "move-left" ? -1 : 1;
      return canPlaceActive(active, state.board, dx)
        ? place(state, translated(active, dx, 0), at)
        : state;
    }
    case "rotate-clockwise":
    case "rotate-counterclockwise": {
      const turn = id === "rotate-clockwise" ? 1 : 3;
      const rotation = rotated(active, turn, state.board);
      // An O piece does not turn, so it does not restart the lock delay either.
      return rotation === null || rotation === active
        ? state
        : place(state, rotation, at);
    }
    case "soft-drop":
      return moveDown(state, active, at, true);
    case "hard-drop": {
      const distance = dropDistance(active, state.board);
      const landed = distance === 0 ? active : translated(active, 0, distance);
      return lockAndSpawn(state, landed, distance * 2, at) ?? state;
    }
    case "hold": {
      if (!canHold(state.holdUsed)) return state;
      const { held, incoming } = exchangeHold(active.piece, state.held);
      const holding = { ...state, held, holdUsed: true };
      const next =
        incoming === null
          ? spawnFromPreview(holding, at)
          : spawnPiece(holding, incoming, at);
      return next ?? state;
    }
    default:
      return state;
  }
}

/** Resolves everything due by `at` in time order; timers win ties with repeats. */
function advance(state: State, at: number): State {
  const { repeatInterval, softDropInterval } = state.settings;
  const interval = (id: string) =>
    id === "soft-drop" ? softDropInterval : repeatInterval;
  let current = state;
  for (;;) {
    const repeat = takeRepeat(current.repeats, at, interval);
    current = resolveTimers(current, repeat?.at ?? at);
    if (repeat === null || current.status !== "playing") break;
    current = act(
      { ...current, repeats: repeat.repeats },
      repeat.id,
      repeat.at
    );
  }
  return current.now === at ? current : { ...current, now: at };
}

function press(state: State, id: string, at: number): State {
  const acted = act(state, id, at);
  if (!Object.hasOwn(REPEATING, id)) return acted;
  const overridden = REPEATING[id];
  const repeats =
    overridden === null ? acted.repeats : stopRepeat(acted.repeats, overridden);
  // Soft drop repeats at its own interval from the press, without a delay.
  const delay =
    id === "soft-drop"
      ? state.settings.softDropInterval
      : state.settings.repeatDelay;
  return { ...acted, repeats: startRepeat(repeats, id, at, delay) };
}

export function update(state: State, input: Input): State {
  if (state.status === "game-over") return state;
  const current = advance(
    state.lastLock === null ? state : { ...state, lastLock: null },
    input.at
  );
  if (current.status !== "playing") return current;
  switch (input.type) {
    case "press":
      return press(current, input.id, input.at);
    case "release":
      return { ...current, repeats: stopRepeat(current.repeats, input.id) };
    case "settings":
      // `get()` already reflects this input's changes to this package.
      return { ...current, settings: readSettings(get(), current.settings) };
    default:
      return current;
  }
}
