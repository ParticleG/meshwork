import { describe, expect, test } from "bun:test";
import { parseStrictJson } from "../src/index.js";

const encoder = new TextEncoder();

function bytes(source: string): Uint8Array {
  return encoder.encode(source);
}

function errorCode(source: Uint8Array, options = {}): string | undefined {
  try {
    parseStrictJson(source, options);
    return undefined;
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    if (message.includes("byte length")) return "JSON_BYTES_LIMIT";
    if (message.includes("not valid UTF-8")) return "JSON_UTF8";
    if (message.includes("nesting depth")) return "JSON_DEPTH_LIMIT";
    if (message.includes("item count")) return "JSON_ITEM_LIMIT";
    if (message.includes("forbidden object key")) return "JSON_FORBIDDEN_KEY";
    if (message.includes("duplicate object key")) return "JSON_DUPLICATE_KEY";
    if (message.includes("outside the safe range"))
      return "JSON_UNSAFE_INTEGER";
    if (message.includes("trailing data")) return "JSON_TRAILING_DATA";
    return "JSON_SYNTAX";
  }
}

describe("strict JSON strings and numbers", () => {
  test("decodes JSON escapes and valid surrogate pairs", () => {
    expect(
      parseStrictJson(
        bytes(
          String.raw`"quote: \" slash: \/ controls: \b\f\n\r\t A: \u0041 face: \uD83D\uDE00"`
        )
      )
    ).toBe('quote: " slash: / controls: \b\f\n\r\t A: A face: 😀');
  });

  test("rejects malformed escapes and unpaired escaped surrogates", () => {
    expect(errorCode(bytes('"\\uD83Dx"'))).toBe("JSON_SYNTAX");
    expect(errorCode(bytes('"\\uDE00"'))).toBe("JSON_SYNTAX");
    expect(errorCode(bytes('"\\x"'))).toBe("JSON_SYNTAX");
  });

  test("accepts JSON number grammar and rejects unsafe integer syntax", () => {
    expect(parseStrictJson(bytes("[-12,0,1.25,4e2,-3E-2]"))).toEqual([
      -12, 0, 1.25, 400, -0.03
    ]);
    expect(errorCode(bytes("9007199254740992"))).toBe("JSON_UNSAFE_INTEGER");
    expect(errorCode(bytes("01"))).toBe("JSON_SYNTAX");
    expect(errorCode(bytes("1e400"))).toBe("JSON_SYNTAX");
  });

  test("never produces sparse, undefined, or non-finite values", () => {
    for (const source of ["[1,,2]", "[undefined]", "NaN", "Infinity"]) {
      expect(errorCode(bytes(source))).toBe("JSON_SYNTAX");
    }
  });

  test("normalizes signed zero like core canonical JSON", () => {
    const integerZero = parseStrictJson(bytes("-0"));
    const decimalZero = parseStrictJson(bytes("-0.0"));
    expect(Object.is(integerZero, -0)).toBe(false);
    expect(Object.is(decimalZero, -0)).toBe(false);
    expect(integerZero).toBe(0);
    expect(decimalZero).toBe(0);
  });
});

describe("strict JSON object safety", () => {
  test("rejects duplicate keys at any nesting level after escape decoding", () => {
    expect(errorCode(bytes('{"outer":{"name":1,"na\\u006de":2}}'))).toBe(
      "JSON_DUPLICATE_KEY"
    );
  });

  test("rejects prototype-affecting keys at any nesting level", () => {
    for (const key of ["__proto__", "constructor", "prototype"]) {
      expect(errorCode(bytes(`{"safe":{"${key}":true}}`))).toBe(
        "JSON_FORBIDDEN_KEY"
      );
    }
    expect(errorCode(bytes('{"\\u005f_proto__":true}'))).toBe(
      "JSON_FORBIDDEN_KEY"
    );
  });

  test("returns an independent deeply frozen JSON value", () => {
    const input = bytes('{"object":{"value":1},"array":[{"ok":true}]}');
    const value = parseStrictJson(input) as {
      readonly object: { readonly value: number };
      readonly array: readonly [{ readonly ok: boolean }];
    };
    input.fill(0);

    expect(value.object.value).toBe(1);
    expect(value.array[0].ok).toBe(true);
    expect(Object.isFrozen(value)).toBe(true);
    expect(Object.isFrozen(value.object)).toBe(true);
    expect(Object.isFrozen(value.array)).toBe(true);
    expect(Object.isFrozen(value.array[0])).toBe(true);
  });
});

describe("strict JSON resource limits and failure order", () => {
  test("rejects malformed UTF-8", () => {
    expect(errorCode(new Uint8Array([0x22, 0xc3, 0x28, 0x22]))).toBe(
      "JSON_UTF8"
    );
  });

  test("enforces byte, depth, and aggregate item limits", () => {
    expect(errorCode(bytes("null"), { maxBytes: 3 })).toBe("JSON_BYTES_LIMIT");
    expect(errorCode(bytes('{"nested":{}}'), { maxDepth: 1 })).toBe(
      "JSON_DEPTH_LIMIT"
    );
    expect(errorCode(bytes('{"a":1,"b":[2]}'), { maxItems: 2 })).toBe(
      "JSON_ITEM_LIMIT"
    );
    expect(parseStrictJson(bytes("[]"), { maxDepth: 1, maxItems: 0 })).toEqual(
      []
    );
  });

  test("accepts trailing JSON whitespace but rejects other trailing bytes", () => {
    expect(parseStrictJson(bytes("true \r\n\t"))).toBe(true);
    expect(errorCode(bytes("true false"))).toBe("JSON_TRAILING_DATA");
    expect(errorCode(bytes("true\0"))).toBe("JSON_TRAILING_DATA");
  });

  test("reports the deterministic earliest validation phase without payloads", () => {
    const malformedOversize = new Uint8Array([0xff, 0xff]);
    expect(errorCode(malformedOversize, { maxBytes: 1 })).toBe(
      "JSON_BYTES_LIMIT"
    );
    expect(errorCode(bytes('{"__proto__":1,"__proto__":2}'))).toBe(
      "JSON_FORBIDDEN_KEY"
    );

    try {
      parseStrictJson(bytes('{"secret-payload":}'));
      throw new Error("expected parser failure");
    } catch (error) {
      expect(error).toBeInstanceOf(SyntaxError);
      expect((error as Error).message).not.toContain("secret-payload");
    }
  });
});
