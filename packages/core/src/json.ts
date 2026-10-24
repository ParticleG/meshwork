export type JsonPrimitive = null | boolean | number | string;
export type JsonArray = readonly JsonValue[];
export type JsonObject = { readonly [key: string]: JsonValue };
export type JsonValue = JsonPrimitive | JsonArray | JsonObject;

export class JsonValidationError extends TypeError {
  readonly path: string;

  constructor(path: string, message: string) {
    super(`${path}: ${message}`);
    this.name = "JsonValidationError";
    this.path = path;
  }
}

interface DataProperty {
  readonly key: string;
  readonly value: unknown;
}

function isPlainObject(value: object): value is Record<string, unknown> {
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === Object.prototype || prototype === null;
}

function dataProperties(
  value: object,
  path: string,
  arrayLength: number | undefined
): readonly DataProperty[] {
  const keys = Reflect.ownKeys(value);
  if (keys.some(key => typeof key === "symbol"))
    throw new JsonValidationError(path, "symbol keys are not JSON-safe");

  const properties: DataProperty[] = [];
  for (const key of keys as string[]) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor === undefined)
      throw new JsonValidationError(
        path,
        "unstable properties are not JSON-safe"
      );

    if (arrayLength !== undefined && key === "length") {
      if (
        !("value" in descriptor) ||
        descriptor.enumerable ||
        descriptor.value !== arrayLength
      )
        throw new JsonValidationError(path, "invalid array length property");
      continue;
    }

    if (!descriptor.enumerable)
      throw new JsonValidationError(
        `${path}.${key}`,
        "non-enumerable properties are not JSON-safe"
      );
    if (!("value" in descriptor))
      throw new JsonValidationError(
        `${path}.${key}`,
        "accessor properties are not JSON-safe"
      );

    if (arrayLength !== undefined) {
      const index = Number(key);
      if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= arrayLength ||
        String(index) !== key
      )
        throw new JsonValidationError(
          `${path}.${key}`,
          "extra array properties are not JSON-safe"
        );
    }
    properties.push({ key, value: descriptor.value });
  }

  if (arrayLength !== undefined && properties.length !== arrayLength)
    throw new JsonValidationError(path, "sparse arrays are not JSON-safe");
  return properties;
}

function visitJson(
  value: unknown,
  path: string,
  ancestors: Set<object>,
  clone: boolean
): JsonValue {
  if (value === null || typeof value === "boolean" || typeof value === "string")
    return value;

  if (typeof value === "number") {
    if (!Number.isFinite(value))
      throw new JsonValidationError(path, "numbers must be finite");
    return Object.is(value, -0) ? 0 : value;
  }

  if (typeof value !== "object") {
    throw new JsonValidationError(path, `unsupported ${typeof value} value`);
  }
  if (ancestors.has(value))
    throw new JsonValidationError(path, "cyclic values are not JSON-safe");

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      const lengthDescriptor = Object.getOwnPropertyDescriptor(value, "length");
      const length =
        lengthDescriptor !== undefined && "value" in lengthDescriptor
          ? (lengthDescriptor.value as unknown)
          : undefined;
      if (!Number.isSafeInteger(length) || (length as number) < 0)
        throw new JsonValidationError(path, "invalid array length property");

      const properties = dataProperties(value, path, length as number);
      if (!clone) {
        for (const property of properties) {
          const index = Number(property.key);
          visitJson(property.value, `${path}[${index}]`, ancestors, false);
        }
        return value as JsonArray;
      }

      const result: JsonValue[] = [];
      result.length = length as number;
      for (const property of properties) {
        const index = Number(property.key);
        Object.defineProperty(result, property.key, {
          value: visitJson(
            property.value,
            `${path}[${index}]`,
            ancestors,
            true
          ),
          enumerable: true,
          writable: true,
          configurable: true
        });
      }
      return result;
    }

    if (!isPlainObject(value))
      throw new JsonValidationError(
        path,
        "objects must use a plain or null prototype"
      );

    const properties = dataProperties(value, path, undefined);
    if (!clone) {
      for (const property of properties)
        visitJson(property.value, `${path}.${property.key}`, ancestors, false);
      return value as JsonObject;
    }

    const result = Object.create(Object.getPrototypeOf(value)) as Record<
      string,
      JsonValue
    >;
    for (const property of properties) {
      Object.defineProperty(result, property.key, {
        value: visitJson(
          property.value,
          `${path}.${property.key}`,
          ancestors,
          true
        ),
        enumerable: true,
        writable: true,
        configurable: true
      });
    }
    return result;
  } finally {
    ancestors.delete(value);
  }
}

export function assertJsonValue(
  value: unknown,
  path = "$"
): asserts value is JsonValue {
  visitJson(value, path, new Set<object>(), false);
}

export function isJsonValue(value: unknown): value is JsonValue {
  try {
    assertJsonValue(value);
    return true;
  } catch {
    return false;
  }
}

function isJsonArray(value: JsonValue): value is JsonArray {
  return Array.isArray(value);
}

export function cloneJson<T extends JsonValue>(value: T): T;
export function cloneJson(value: JsonValue): JsonValue {
  return visitJson(value, "$", new Set<object>(), true);
}

function freezeJsonValue(value: JsonValue): void {
  if (value === null || typeof value !== "object") return;
  for (const key of Reflect.ownKeys(value)) {
    if (key === "length") continue;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor !== undefined && "value" in descriptor)
      freezeJsonValue(descriptor.value as JsonValue);
  }
  Object.freeze(value);
}

export function freezeJson<T extends JsonValue>(value: T): T {
  assertJsonValue(value);
  freezeJsonValue(value);
  return value;
}

function compareUtf16(left: string, right: string): number {
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const difference = left.charCodeAt(index) - right.charCodeAt(index);
    if (difference !== 0) return difference;
  }
  return left.length - right.length;
}

function serialize(value: JsonValue): string {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number")
    return Object.is(value, -0) ? "0" : JSON.stringify(value);
  if (typeof value === "string") return JSON.stringify(value);
  if (isJsonArray(value)) return `[${value.map(serialize).join(",")}]`;

  return `{${Object.entries(value)
    .sort(([left], [right]) => compareUtf16(left, right))
    .map(([key, entry]) => `${JSON.stringify(key)}:${serialize(entry)}`)
    .join(",")}}`;
}

/**
 * Serializes JSON-safe data with no whitespace. Object keys are ordered by raw
 * UTF-16 code units. Finite numbers use ECMAScript's shortest JSON spelling;
 * negative zero is canonicalized to zero. NaN and infinities are rejected.
 */
export function canonicalSerialize(value: unknown): string {
  return serialize(visitJson(value, "$", new Set<object>(), true));
}
