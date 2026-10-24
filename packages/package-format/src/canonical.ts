import { sha256 } from "./sha256.js";
import type { JsonValue, Sha256Digest } from "./types.js";

function compareUtf16(left: string, right: string): number {
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const difference = left.charCodeAt(index) - right.charCodeAt(index);
    if (difference !== 0) return difference;
  }
  return left.length - right.length;
}

function normalize(
  value: unknown,
  path: string,
  ancestors: Set<object>
): JsonValue {
  if (value === null || typeof value === "boolean" || typeof value === "string")
    return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value))
      throw new TypeError(`${path}: numbers must be finite`);
    return Object.is(value, -0) ? 0 : value;
  }
  if (typeof value !== "object")
    throw new TypeError(`${path}: unsupported ${typeof value} value`);
  if (ancestors.has(value))
    throw new TypeError(`${path}: cyclic values are not JSON-safe`);
  const prototype = Object.getPrototypeOf(value) as object | null;
  if (
    !Array.isArray(value) &&
    prototype !== Object.prototype &&
    prototype !== null
  )
    throw new TypeError(`${path}: objects must use a plain or null prototype`);
  if (Reflect.ownKeys(value).some(key => typeof key === "symbol"))
    throw new TypeError(`${path}: symbol keys are not JSON-safe`);
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      const result: JsonValue[] = [];
      for (let index = 0; index < value.length; index += 1) {
        if (!Object.hasOwn(value, index))
          throw new TypeError(`${path}: sparse arrays are not JSON-safe`);
        result.push(normalize(value[index], `${path}[${index}]`, ancestors));
      }
      if (Object.keys(value).length !== value.length)
        throw new TypeError(
          `${path}: extra array properties are not JSON-safe`
        );
      return result;
    }
    const result: Record<string, JsonValue> = Object.create(null) as Record<
      string,
      JsonValue
    >;
    for (const key of Object.keys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor?.enumerable || !("value" in descriptor))
        throw new TypeError(
          `${path}.${key}: accessors and non-enumerable properties are not JSON-safe`
        );
      result[key] = normalize(descriptor.value, `${path}.${key}`, ancestors);
    }
    if (Reflect.ownKeys(value).length !== Object.keys(value).length)
      throw new TypeError(
        `${path}: non-enumerable properties are not JSON-safe`
      );
    return result;
  } finally {
    ancestors.delete(value);
  }
}

function serialize(value: JsonValue): string {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number")
    return Object.is(value, -0) ? "0" : JSON.stringify(value);
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(serialize).join(",")}]`;
  return `{${Object.entries(value)
    .sort(([a], [b]) => compareUtf16(a, b))
    .map(([key, item]) => `${JSON.stringify(key)}:${serialize(item)}`)
    .join(",")}}`;
}

export function canonicalSerialize(value: unknown): string {
  return serialize(normalize(value, "$", new Set<object>()));
}

export function canonicalHash(value: unknown): Sha256Digest {
  return sha256(new TextEncoder().encode(canonicalSerialize(value)));
}

export function deepFreeze<T>(value: T): T {
  if (
    value !== null &&
    typeof value === "object" &&
    !(value instanceof Uint8Array)
  ) {
    for (const key of Reflect.ownKeys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor && "value" in descriptor) deepFreeze(descriptor.value);
    }
    Object.freeze(value);
  }
  return value;
}
