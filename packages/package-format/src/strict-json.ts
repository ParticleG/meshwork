import type { JsonValue } from "./types.js";

export function isSafeJsonObjectKey(value: string): boolean {
  return (
    value !== "__proto__" && value !== "constructor" && value !== "prototype"
  );
}

export function isWellFormedText(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index);
    if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      index += 1;
    } else if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) {
      return false;
    }
  }
  return true;
}

export interface StrictJsonOptions {
  readonly maxBytes?: number;
  readonly maxDepth?: number;
  readonly maxItems?: number;
}

class Parser {
  private offset = 0;
  private items = 0;
  constructor(
    private readonly source: string,
    private readonly maxDepth: number,
    private readonly maxItems: number
  ) {}
  parse(): JsonValue {
    this.space();
    const result = this.value(0);
    this.space();
    if (this.offset !== this.source.length) this.fail("JSON has trailing data");
    return result;
  }
  private fail(message: string): never {
    throw new SyntaxError(`${message} at character ${this.offset}`);
  }
  private peek(): string | undefined {
    return this.source[this.offset];
  }
  private space(): void {
    while ([" ", "\t", "\n", "\r"].includes(this.peek() ?? "x"))
      this.offset += 1;
  }
  private count(): void {
    this.items += 1;
    if (this.items > this.maxItems)
      this.fail("JSON item count exceeds the limit");
  }
  private value(depth: number): JsonValue {
    const c = this.peek();
    if (c === '"') return this.string();
    if (c === "{") return this.object(depth);
    if (c === "[") return this.array(depth);
    for (const [token, value] of [
      ["true", true],
      ["false", false],
      ["null", null]
    ] as const) {
      if (this.source.startsWith(token, this.offset)) {
        this.offset += token.length;
        return value;
      }
    }
    if (c === "-" || (c !== undefined && c >= "0" && c <= "9"))
      return this.number();
    return this.fail("Invalid JSON syntax");
  }
  private enter(depth: number): number {
    if (depth + 1 > this.maxDepth)
      this.fail("JSON nesting depth exceeds the limit");
    return depth + 1;
  }
  private array(depth: number): readonly JsonValue[] {
    const child = this.enter(depth);
    this.offset += 1;
    this.space();
    const result: JsonValue[] = [];
    if (this.peek() === "]") {
      this.offset += 1;
      return Object.freeze(result);
    }
    for (;;) {
      this.count();
      result.push(this.value(child));
      this.space();
      if (this.peek() === "]") {
        this.offset += 1;
        return Object.freeze(result);
      }
      if (this.peek() !== ",") this.fail("Invalid JSON syntax");
      this.offset += 1;
      this.space();
    }
  }
  private object(depth: number): { readonly [key: string]: JsonValue } {
    const child = this.enter(depth);
    this.offset += 1;
    this.space();
    const result: Record<string, JsonValue> = {};
    const keys = new Set<string>();
    if (this.peek() === "}") {
      this.offset += 1;
      return Object.freeze(result);
    }
    for (;;) {
      if (this.peek() !== '"') this.fail("Invalid JSON syntax");
      const key = this.string();
      if (!isSafeJsonObjectKey(key))
        this.fail("JSON contains a forbidden object key");
      if (keys.has(key)) this.fail("JSON contains a duplicate object key");
      keys.add(key);
      this.space();
      if (this.peek() !== ":") this.fail("Invalid JSON syntax");
      this.offset += 1;
      this.space();
      this.count();
      result[key] = this.value(child);
      this.space();
      if (this.peek() === "}") {
        this.offset += 1;
        return Object.freeze(result);
      }
      if (this.peek() !== ",") this.fail("Invalid JSON syntax");
      this.offset += 1;
      this.space();
    }
  }
  private string(): string {
    this.offset += 1;
    let result = "";
    while (this.offset < this.source.length) {
      const c = this.source[this.offset++]!;
      if (c === '"') return result;
      if (c.charCodeAt(0) < 0x20) this.fail("Invalid JSON string");
      if (c !== "\\") {
        result += c;
        continue;
      }
      const escape = this.source[this.offset++];
      const simple: Record<string, string> = {
        '"': '"',
        "\\": "\\",
        "/": "/",
        b: "\b",
        f: "\f",
        n: "\n",
        r: "\r",
        t: "\t"
      };
      if (escape !== undefined && Object.hasOwn(simple, escape)) {
        result += simple[escape];
        continue;
      }
      if (escape !== "u") this.fail("Invalid JSON escape");
      const first = this.hex();
      if (first >= 0xdc00 && first <= 0xdfff)
        this.fail("Invalid JSON surrogate pair");
      if (first < 0xd800 || first > 0xdbff) {
        result += String.fromCharCode(first);
        continue;
      }
      if (this.source.slice(this.offset, this.offset + 2) !== "\\u")
        this.fail("Invalid JSON surrogate pair");
      this.offset += 2;
      const second = this.hex();
      if (second < 0xdc00 || second > 0xdfff)
        this.fail("Invalid JSON surrogate pair");
      result += String.fromCodePoint(
        0x10000 + ((first - 0xd800) << 10) + second - 0xdc00
      );
    }
    return this.fail("Unterminated JSON string");
  }
  private hex(): number {
    const text = this.source.slice(this.offset, this.offset + 4);
    if (!/^[0-9a-fA-F]{4}$/.test(text))
      this.fail("Invalid JSON Unicode escape");
    this.offset += 4;
    return Number.parseInt(text, 16);
  }
  private number(): number {
    const start = this.offset;
    if (this.peek() === "-") this.offset += 1;
    if (this.peek() === "0") {
      this.offset += 1;
      if (/\d/.test(this.peek() ?? "")) this.fail("Invalid JSON number");
    } else if (/[1-9]/.test(this.peek() ?? ""))
      while (/\d/.test(this.peek() ?? "")) this.offset += 1;
    else this.fail("Invalid JSON number");
    let integer = true;
    if (this.peek() === ".") {
      integer = false;
      this.offset += 1;
      if (!this.digits()) this.fail("Invalid JSON number");
    }
    if (/[eE]/.test(this.peek() ?? "")) {
      integer = false;
      this.offset += 1;
      if (/[+-]/.test(this.peek() ?? "")) this.offset += 1;
      if (!this.digits()) this.fail("Invalid JSON number");
    }
    const value = Number(this.source.slice(start, this.offset));
    if (!Number.isFinite(value)) this.fail("JSON number is not finite");
    if (integer && !Number.isSafeInteger(value))
      this.fail("JSON integer is outside the safe range");
    return Object.is(value, -0) ? 0 : value;
  }
  private digits(): boolean {
    const start = this.offset;
    while (/\d/.test(this.peek() ?? "")) this.offset += 1;
    return this.offset > start;
  }
}

export function parseStrictJson(
  bytes: Uint8Array,
  options: StrictJsonOptions = {}
): JsonValue {
  const maxBytes = options.maxBytes ?? 1024 * 1024;
  const maxDepth = options.maxDepth ?? 32;
  const maxItems = options.maxItems ?? 50_000;
  for (const [name, value] of [
    ["maxBytes", maxBytes],
    ["maxDepth", maxDepth],
    ["maxItems", maxItems]
  ] as const)
    if (!Number.isSafeInteger(value) || value < 0)
      throw new RangeError(`${name} must be a non-negative safe integer`);
  if (bytes.byteLength > maxBytes)
    throw new RangeError("JSON byte length exceeds the limit");
  let source: string;
  try {
    source = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes
    );
  } catch {
    throw new SyntaxError("JSON is not valid UTF-8");
  }
  return new Parser(source, maxDepth, maxItems).parse();
}
