import { assertJsonValue, type JsonValue } from "@meshwork/core";
import {
  parseStrictJson,
  type ValidatedNmeshPackage
} from "@meshwork/package-format";
import type { GuestSettingValue, Input } from "../scene";

export const GUEST_OPERATIONS = ["initial", "update", "view"] as const;
export type GuestOperation = (typeof GUEST_OPERATIONS)[number];

export const GUEST_JSON_MAX_BYTES = 1024 * 1024;
export const GUEST_JSON_MAX_DEPTH = 64;
export const GUEST_JSON_MAX_ITEMS = 100_000;
export const GUEST_BOOT_TIMEOUT_MS = 6_000;
export const GUEST_CALL_TIMEOUT_MS = 1_000;

/**
 * Guest-visible settings keyed by package coordinate, then by setting key. It
 * holds every declared key; settings inputs can change only those keys.
 */
export type GuestSettingsSnapshot = {
  readonly [coordinate: string]: {
    readonly [key: string]: GuestSettingValue;
  };
};

export interface Guest {
  /** The guest receives `initial(seed, rootSettings)`. */
  initial(seed: number): Promise<JsonValue>;
  /** A settings input's changes apply before the guest's `update` runs. */
  update(state: JsonValue, input: Input): Promise<JsonValue>;
  view(state: JsonValue): Promise<unknown>;
  close(): void;
}

export interface EnginePackage {
  readonly manifest: Pick<
    ValidatedNmeshPackage["manifest"],
    "package" | "entry" | "dependencies"
  >;
  readonly entries: readonly (readonly [string, Uint8Array<ArrayBuffer>])[];
}

export type GuestRequest =
  | {
      readonly id: number;
      readonly kind: "start";
      readonly packages: readonly EnginePackage[];
      readonly root: string;
      /** The encoded GuestSettingsSnapshot. */
      readonly settings: Uint8Array<ArrayBuffer>;
    }
  | {
      readonly id: number;
      readonly kind: "call";
      readonly operation: GuestOperation;
      readonly args: Uint8Array<ArrayBuffer>;
      /** The encoded changes of an update's settings input, applied before the call. */
      readonly changes?: Uint8Array<ArrayBuffer>;
    };

export type GuestResponse =
  | { readonly id: number; readonly ok: true; readonly value: JsonValue }
  | { readonly id: number; readonly ok: false; readonly message: string };

export interface GuestProgram {
  call(operation: GuestOperation, args: Uint8Array<ArrayBuffer>): JsonValue;
}

export function coordinate(id: string, version: string): string {
  return `${id}@${version}`;
}

const encoder = new TextEncoder();
export const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export function encodeGuestJson(text: string): Uint8Array<ArrayBuffer> {
  if (text.length > GUEST_JSON_MAX_BYTES) {
    throw new RangeError("Guest JSON exceeds the byte limit");
  }
  const bytes = encoder.encode(text);
  if (bytes.length > GUEST_JSON_MAX_BYTES) {
    throw new RangeError("Guest JSON exceeds the byte limit");
  }
  return bytes;
}

export function decodeGuestJson(bytes: Uint8Array): JsonValue {
  return parseStrictJson(bytes, {
    maxBytes: GUEST_JSON_MAX_BYTES,
    maxDepth: GUEST_JSON_MAX_DEPTH,
    maxItems: GUEST_JSON_MAX_ITEMS
  });
}

// `start` is the nesting level of `json` itself.
function encodeBounded(
  json: JsonValue,
  start: number
): Uint8Array<ArrayBuffer> {
  let items = 0;
  let characters = 0;
  function include(count: number): void {
    characters += count;
    if (characters > GUEST_JSON_MAX_BYTES)
      throw new RangeError("Guest JSON exceeds the byte limit");
  }
  function bound(value: unknown, depth: number): void {
    if (typeof value === "string") {
      include(value.length);
      return;
    }
    if (value === null || typeof value !== "object") return;
    if (depth === GUEST_JSON_MAX_DEPTH)
      throw new RangeError("Guest JSON exceeds the depth limit");
    const keys = Object.keys(value);
    items += keys.length;
    if (items > GUEST_JSON_MAX_ITEMS)
      throw new RangeError("Guest JSON exceeds the item limit");
    const array = Array.isArray(value);
    for (const key of keys) {
      if (!array) include(key.length);
      const property = Object.getOwnPropertyDescriptor(value, key);
      if (property && "value" in property) bound(property.value, depth + 1);
    }
  }
  bound(json, start);
  assertJsonValue(json);
  return encodeGuestJson(JSON.stringify(json));
}

/** Encodes one JSON value within the guest JSON limits. */
export function encodeGuestValue(value: JsonValue): Uint8Array<ArrayBuffer> {
  return encodeBounded(value, 0);
}

export function encodeGuestArguments(
  args: readonly JsonValue[]
): Uint8Array<ArrayBuffer> {
  // The operation's argument tuple does not consume a value's nesting level.
  return encodeBounded(args, -1);
}
