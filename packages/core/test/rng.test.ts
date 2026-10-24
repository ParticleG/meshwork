import { describe, expect, test } from "bun:test";
import {
  createRngCursor,
  createRngState,
  drawInt,
  drawUint32,
  shuffle,
  validateRngState
} from "../src/index";

describe("explicit deterministic RNG", () => {
  test("matches the xorshift32 golden vector", () => {
    let state = createRngState(1);
    const values: number[] = [];
    for (let index = 0; index < 5; index += 1) {
      const draw = drawUint32(state);
      values.push(draw.value);
      state = draw.state;
    }
    expect(values).toEqual([
      270369, 67634689, 2647435461, 307599695, 2398689233
    ]);
    expect(state.draws).toBe(5);
  });

  test("restoring a state restores the exact next draw", () => {
    const first = drawUint32(createRngState(0x12345678));
    const restored = { ...first.state } as const;
    expect(drawUint32(restored)).toEqual(drawUint32(first.state));
  });

  test("maps seed zero to the documented deterministic fallback state", () => {
    expect(createRngState(0)).toEqual({
      algorithm: "xorshift32",
      value: 0x6d2b_79f5,
      draws: 0
    });
  });

  test("rejects a restored all-zero state without seed normalization", () => {
    const restored = {
      algorithm: "xorshift32",
      value: 0,
      draws: 0
    } as const;
    expect(() => validateRngState(restored)).toThrow(RangeError);
    expect(() => drawUint32(restored)).toThrow(RangeError);
  });

  test("rejects signed-zero draw counts in restored states", () => {
    const restored = {
      algorithm: "xorshift32",
      value: 1,
      draws: -0
    } as const;

    expect(() => validateRngState(restored)).toThrow(RangeError);
    expect(() => drawUint32(restored)).toThrow(RangeError);
  });

  test("accepts only canonical JSON data objects as restored states", () => {
    let accessorReads = 0;
    const accessorState = Object.defineProperties(
      {},
      {
        algorithm: {
          enumerable: true,
          get() {
            accessorReads += 1;
            return "xorshift32";
          }
        },
        value: { enumerable: true, value: 1 },
        draws: { enumerable: true, value: 0 }
      }
    );

    const inheritedPrototype = Object.defineProperty({}, "algorithm", {
      get() {
        accessorReads += 1;
        return "xorshift32";
      }
    });
    const customPrototypeState = Object.assign(
      Object.create(inheritedPrototype) as Record<string, unknown>,
      { value: 1, draws: 0 }
    );

    const hiddenState = {
      algorithm: "xorshift32",
      value: 1,
      draws: 0
    };
    Object.defineProperty(hiddenState, "hidden", {
      enumerable: false,
      get() {
        accessorReads += 1;
        return true;
      }
    });

    const symbolState = {
      algorithm: "xorshift32",
      value: 1,
      draws: 0
    };
    Object.defineProperty(symbolState, Symbol("hidden"), {
      enumerable: true,
      get() {
        accessorReads += 1;
        return true;
      }
    });
    const extraState = {
      algorithm: "xorshift32",
      value: 1,
      draws: 0
    };
    Object.defineProperty(extraState, "extra", {
      enumerable: true,
      get() {
        accessorReads += 1;
        return true;
      }
    });
    const canonicalExtraState = {
      algorithm: "xorshift32",
      value: 1,
      draws: 0,
      extra: true
    };
    const classState = new (class {
      readonly algorithm = "xorshift32";
      readonly value = 1;
      readonly draws = 0;
    })();

    for (const candidate of [
      accessorState,
      customPrototypeState,
      classState,
      hiddenState,
      symbolState,
      extraState,
      canonicalExtraState
    ]) {
      expect(() => validateRngState(candidate)).toThrow(TypeError);
    }
    expect(accessorReads).toBe(0);
  });

  test("draw-count overflow leaves explicit and cursor state unchanged", () => {
    const exhausted = {
      algorithm: "xorshift32",
      value: 0x12345678,
      draws: Number.MAX_SAFE_INTEGER
    } as const;
    const snapshot = { ...exhausted };

    expect(() => drawUint32(exhausted)).toThrow(RangeError);
    expect(exhausted).toEqual(snapshot);

    const cursor = createRngCursor(exhausted);
    const cursorState = cursor.state;
    const draws = [
      () => cursor.drawUint32(),
      () => cursor.drawUnit(),
      () => cursor.drawInt(7)
    ];
    for (const draw of draws) {
      expect(draw).toThrow(RangeError);
      expect(cursor.state).toBe(cursorState);
      expect(cursor.state).toEqual(snapshot);
    }

    const nearlyExhausted = createRngCursor({
      algorithm: "xorshift32",
      value: 67634689,
      draws: Number.MAX_SAFE_INTEGER - 1
    });
    const beforeRejectedDraw = nearlyExhausted.state;
    expect(() => nearlyExhausted.drawInt(0x8000_0000)).toThrow(RangeError);
    expect(nearlyExhausted.state).toBe(beforeRejectedDraw);
  });

  test("bounded draws use the non-zero xorshift domain without bias", () => {
    let state = createRngState(1);
    state = drawUint32(state).state;
    state = drawUint32(state).state;

    const draw = drawInt(state, 0x8000_0000);
    expect(draw.value).toBe(307599694);
    expect(draw.state.draws).toBe(4);

    const fullDomain = drawInt(createRngState(1), 0xffff_ffff);
    expect(fullDomain.value).toBe(270368);
    expect(fullDomain.state.draws).toBe(1);
  });

  test("an out-of-domain bound does not advance a cursor", () => {
    const cursor = createRngCursor(createRngState(9));
    const before = cursor.state;
    expect(() => cursor.drawInt(0x1_0000_0000)).toThrow(RangeError);
    expect(cursor.state).toBe(before);
  });

  test("freezes cursor authority against rule-side replacement", () => {
    const cursor = createRngCursor(createRngState(9));
    const initial = cursor.state;

    expect(Object.isFrozen(cursor)).toBe(true);
    expect(() =>
      Object.defineProperty(cursor, "state", {
        value: createRngState(123)
      })
    ).toThrow(TypeError);
    expect(cursor.state).toBe(initial);
  });

  test("bounded draws return a new explicit state", () => {
    const initial = createRngState(99);
    const draw = drawInt(initial, 7);
    expect(draw.value).toBeGreaterThanOrEqual(0);
    expect(draw.value).toBeLessThan(7);
    expect(initial.draws).toBe(0);
    expect(draw.state.draws).toBeGreaterThan(0);
  });

  test("matches the shuffle golden vector and explicit state", () => {
    const values = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;
    const initial = createRngState(0x12345678);

    const first = shuffle(initial, values);
    const repeated = shuffle(initial, values);

    expect(first.value).toEqual(["c", "a", "h", "g", "b", "d", "f", "e"]);
    expect(first.state).toEqual({
      algorithm: "xorshift32",
      value: 2311737117,
      draws: 7
    });
    expect(Object.isFrozen(first.state)).toBe(true);
    expect(JSON.stringify(repeated)).toBe(JSON.stringify(first));
    expect(initial.draws).toBe(0);
    expect(values).toEqual(["a", "b", "c", "d", "e", "f", "g", "h"]);
  });

  test("restores cursor shuffles from the exact staged state", () => {
    const cursor = createRngCursor(createRngState(0xcafe1234));
    cursor.drawUint32();
    const restoredState = cursor.state;

    const order = cursor.shuffle([0, 1, 2, 3, 4, 5]);
    const restored = createRngCursor(restoredState);

    expect(restored.shuffle([0, 1, 2, 3, 4, 5])).toEqual(order);
    expect(restored.state).toEqual(cursor.state);
  });

  test("copies and freezes shuffle results without mutating the input", () => {
    const values = Object.freeze([{ id: 1 }, { id: 2 }, { id: 3 }]);
    const snapshot = [...values];
    const result = shuffle(createRngState(7), values);

    expect(values).toEqual(snapshot);
    expect(result.value).not.toBe(values);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(result.value).toEqual([values[1]!, values[0]!, values[2]!]);
  });

  test("accepts sparse arrays and generic object elements", () => {
    const first = { id: 1 };
    const third = { id: 3 };
    const values: ({ readonly id: number } | undefined)[] = [first];
    values.length = 3;
    values[2] = third;
    const result = shuffle(createRngState(7), values);

    expect(1 in values).toBe(false);
    expect(result.value).toHaveLength(3);
    expect(result.value.filter(value => value === first)).toHaveLength(1);
    expect(result.value.filter(value => value === undefined)).toHaveLength(1);
    expect(result.value.filter(value => value === third)).toHaveLength(1);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  test("empty and singleton shuffles consume no draws", () => {
    const initial = createRngState(17);
    const empty = shuffle(initial, []);
    const singleton = shuffle(initial, ["only"]);

    expect(empty.value).toEqual([]);
    expect(singleton.value).toEqual(["only"]);
    expect(Object.isFrozen(empty.value)).toBe(true);
    expect(Object.isFrozen(singleton.value)).toBe(true);
    expect(empty.state).toBe(initial);
    expect(singleton.state).toBe(initial);
  });

  test("cursor shuffle rolls back every staged draw on failure", () => {
    const exhaustedAfterOneDraw = {
      algorithm: "xorshift32",
      value: 67634689,
      draws: Number.MAX_SAFE_INTEGER - 1
    } as const;
    const cursor = createRngCursor(exhaustedAfterOneDraw);
    const before = cursor.state;

    expect(() => cursor.shuffle(["a", "b", "c"])).toThrow(RangeError);
    expect(cursor.state).toBe(before);
    expect(cursor.state).toEqual(exhaustedAfterOneDraw);

    expect(() => cursor.shuffle(null as never)).toThrow(TypeError);
    expect(cursor.state).toBe(before);
  });

  test("rejects non-array shuffle inputs without consuming cursor state", () => {
    let proxyReads = 0;
    const proxy = new Proxy(
      { length: 2, 0: "a", 1: "b" },
      {
        get(target, property, receiver) {
          proxyReads += 1;
          return Reflect.get(target, property, receiver);
        }
      }
    );
    const malformed = [
      "ab",
      new Set(["a", "b"]),
      { length: 2, 0: "a", 1: "b" },
      proxy
    ];
    const initial = createRngState(19);
    const cursor = createRngCursor(initial);
    const before = cursor.state;

    for (const values of malformed) {
      expect(() => shuffle(initial, values as never)).toThrow(TypeError);
      expect(() => cursor.shuffle(values as never)).toThrow(TypeError);
      expect(cursor.state).toBe(before);
    }
    expect(proxyReads).toBe(0);
  });
});
