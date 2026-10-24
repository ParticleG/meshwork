import { describe, expect, test } from "bun:test";
import {
  canonicalHash,
  canonicalSerialize,
  cloneJson,
  freezeJson,
  JsonValidationError,
  sha256
} from "../src/index";

describe("canonical JSON", () => {
  test("orders object keys by UTF-16 code units and normalizes negative zero", () => {
    expect(canonicalSerialize({ z: 1, a: -0, nested: { b: 2, a: 1 } })).toBe(
      '{"a":0,"nested":{"a":1,"b":2},"z":1}'
    );
    expect(canonicalSerialize({ "\ufffd": 1, "😀": 2 })).toBe('{"😀":2,"�":1}');
  });

  test("rejects values JSON cannot represent without loss", () => {
    expect(() => canonicalSerialize({ missing: undefined } as never)).toThrow(
      JsonValidationError
    );
    expect(() => canonicalSerialize({ value: Number.NaN })).toThrow(
      "numbers must be finite"
    );
    const sparse: number[] = [];
    sparse.length = 2;
    sparse[1] = 1;
    expect(() => canonicalSerialize(sparse)).toThrow("sparse arrays");
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => canonicalSerialize(cyclic as never)).toThrow("cyclic values");
  });

  test("rejects accessors without invoking them", () => {
    let accesses = 0;
    const hostile = Object.defineProperty({}, "payload", {
      enumerable: true,
      get() {
        accesses += 1;
        return "observed";
      }
    });

    expect(() => canonicalSerialize(hostile as never)).toThrow(
      "accessor properties"
    );
    expect(() => cloneJson(hostile as never)).toThrow("accessor properties");
    expect(() => freezeJson(hostile as never)).toThrow("accessor properties");
    expect(accesses).toBe(0);
  });

  test("rejects hidden object properties", () => {
    const value = Object.defineProperty({ visible: true }, "hidden", {
      value: true,
      enumerable: false
    });
    expect(() => canonicalSerialize(value)).toThrow(
      "non-enumerable properties"
    );
  });

  test("rejects sparse arrays and non-canonical or extra array properties", () => {
    const sparse = Array.from({ length: 2 }) as Array<number | undefined>;
    Reflect.deleteProperty(sparse, "0");
    expect(() => canonicalSerialize(sparse as never)).toThrow("sparse arrays");

    const extra = [1] as number[] & { label?: string };
    extra.label = "extra";
    expect(() => canonicalSerialize(extra as never)).toThrow(
      "extra array properties"
    );

    const hidden = Object.defineProperty([1], "hidden", {
      value: true,
      enumerable: false
    });
    expect(() => canonicalSerialize(hidden as never)).toThrow(
      "non-enumerable properties"
    );

    const nonCanonical = [1];
    Object.defineProperty(nonCanonical, "01", {
      value: 1,
      enumerable: true
    });
    expect(() => canonicalSerialize(nonCanonical as never)).toThrow(
      "extra array properties"
    );
  });

  test("preserves __proto__ as data without changing object prototypes", () => {
    const value = Object.create(null) as Record<string, unknown>;
    Object.defineProperty(value, "__proto__", {
      value: { safe: true },
      enumerable: true,
      writable: true,
      configurable: true
    });
    Object.defineProperty(value, "constructor", {
      value: "data",
      enumerable: true,
      writable: true,
      configurable: true
    });

    const clone = cloneJson(value as never) as unknown as Record<
      string,
      unknown
    >;
    expect(Object.getPrototypeOf(clone)).toBeNull();
    expect(Object.hasOwn(clone, "__proto__")).toBe(true);
    expect(clone.__proto__).toEqual({ safe: true });
    expect(canonicalSerialize(value as never)).toBe(
      '{"__proto__":{"safe":true},"constructor":"data"}'
    );

    freezeJson(value as never);
    expect(Object.getPrototypeOf(value)).toBeNull();
    expect(Object.hasOwn(value, "__proto__")).toBe(true);
    expect(Object.isFrozen(value)).toBe(true);
  });

  test("uses deterministic SHA-256 over canonical UTF-8 bytes", () => {
    expect(sha256("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
    expect(canonicalHash({})).toBe(
      "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a"
    );
    expect(canonicalHash({ b: 2, a: 1 })).toBe(canonicalHash({ a: 1, b: 2 }));
  });
});
