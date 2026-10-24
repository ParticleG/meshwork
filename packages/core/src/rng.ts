import { assertJsonValue, freezeJson, type JsonObject } from "./json";

export interface RngState extends JsonObject {
  readonly algorithm: "xorshift32";
  readonly value: number;
  readonly draws: number;
}

function validateUint32(value: number, name: string): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff_ffff) {
    throw new RangeError(`${name} must be an unsigned 32-bit integer`);
  }
}

/**
 * Creates a xorshift32 state from a seed.
 *
 * Seed zero selects the documented deterministic fallback state. This input
 * normalization applies only at creation; restored all-zero states are invalid.
 */
export function createRngState(seed: number): RngState {
  validateUint32(seed, "seed");
  return freezeJson({
    algorithm: "xorshift32",
    value: seed === 0 ? 0x6d2b_79f5 : seed,
    draws: 0
  });
}

/**
 * Validates a restored RNG state without applying seed normalization.
 *
 * Only canonical JSON data objects are accepted, and a restored zero value is
 * rejected because it is an absorbing, unreachable xorshift32 state.
 */
export function validateRngState(value: unknown): asserts value is RngState {
  assertJsonValue(value);
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("RNG state must be an object");
  }
  const state = value as Partial<Record<keyof RngState, unknown>>;
  if (state.algorithm !== "xorshift32")
    throw new TypeError("Unsupported RNG algorithm");
  validateUint32(state.value as number, "RNG value");
  if (state.value === 0) {
    throw new RangeError("RNG value must not be zero");
  }
  if (
    !Number.isSafeInteger(state.draws) ||
    (state.draws as number) < 0 ||
    Object.is(state.draws, -0)
  ) {
    throw new RangeError("RNG draws must be a non-negative safe integer");
  }
  const keys = Object.keys(value);
  if (
    keys.length !== 3 ||
    !keys.includes("algorithm") ||
    !keys.includes("value") ||
    !keys.includes("draws")
  ) {
    throw new TypeError("RNG state contains unknown or missing fields");
  }
}

export interface RngDraw {
  readonly value: number;
  readonly state: RngState;
}

export interface RngShuffle<T> {
  readonly value: readonly T[];
  readonly state: RngState;
}

export function drawUint32(state: RngState): RngDraw {
  validateRngState(state);
  if (state.draws === Number.MAX_SAFE_INTEGER) {
    throw new RangeError("RNG draw count exceeds the safe integer range");
  }
  let next = state.value;
  next ^= next << 13;
  next ^= next >>> 17;
  next ^= next << 5;
  const value = next >>> 0;
  return {
    value,
    state: freezeJson({
      algorithm: "xorshift32",
      value,
      draws: state.draws + 1
    })
  };
}

export function drawUnit(state: RngState): RngDraw {
  const draw = drawUint32(state);
  return { value: draw.value / 0x1_0000_0000, state: draw.state };
}

export function drawInt(state: RngState, exclusiveMaximum: number): RngDraw {
  const domain = 0xffff_ffff;
  if (
    !Number.isSafeInteger(exclusiveMaximum) ||
    exclusiveMaximum <= 0 ||
    exclusiveMaximum > domain
  ) {
    throw new RangeError(
      "exclusiveMaximum must be an integer from 1 through 2^32 - 1"
    );
  }
  const limit = domain - (domain % exclusiveMaximum);
  let cursor = state;
  for (;;) {
    const draw = drawUint32(cursor);
    cursor = draw.state;
    const candidate = draw.value - 1;
    if (candidate < limit)
      return { value: candidate % exclusiveMaximum, state: cursor };
  }
}

/**
 * Returns a deterministically shuffled, frozen copy of the supplied values.
 *
 * Descending Fisher-Yates consumes exactly one bounded draw per swap position,
 * including any rejection draws required by {@link drawInt}.
 */
export function shuffle<T>(
  state: RngState,
  values: readonly T[]
): RngShuffle<T> {
  validateRngState(state);
  if (!Array.isArray(values)) {
    throw new TypeError("RNG shuffle values must be an array");
  }
  const shuffled = [...values];
  let nextState = state;
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const draw = drawInt(nextState, index + 1);
    nextState = draw.state;
    const selected = draw.value;
    const held = shuffled[index] as T;
    shuffled[index] = shuffled[selected] as T;
    shuffled[selected] = held;
  }
  return { value: Object.freeze(shuffled), state: nextState };
}

export interface RngCursor {
  readonly state: RngState;
  drawUint32(): number;
  drawUnit(): number;
  drawInt(exclusiveMaximum: number): number;
  shuffle<T>(values: readonly T[]): readonly T[];
}

export function createRngCursor(initial: RngState): RngCursor {
  validateRngState(initial);
  let state = freezeJson({ ...initial });
  const cursor: RngCursor = {
    get state() {
      return state;
    },
    drawUint32() {
      const draw = drawUint32(state);
      state = draw.state;
      return draw.value;
    },
    drawUnit() {
      const draw = drawUnit(state);
      state = draw.state;
      return draw.value;
    },
    drawInt(exclusiveMaximum) {
      const draw = drawInt(state, exclusiveMaximum);
      state = draw.state;
      return draw.value;
    },
    shuffle(values) {
      const result = shuffle(state, values);
      state = result.state;
      return result.value;
    }
  };
  return Object.freeze(cursor);
}
