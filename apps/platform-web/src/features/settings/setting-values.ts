import { canonicalSerialize, type JsonValue } from "@meshwork/core";
import {
  checkSettingValue,
  parseStrictJson,
  type NmeshChoiceSetting,
  type NmeshIntegerSetting,
  type NmeshJsonSetting,
  type NmeshNumberSetting,
  type NmeshSettingSpec,
  type NmeshStringSetting,
  type ValidatedNmeshPackage
} from "@meshwork/package-format";
import { coordinate } from "../../runtime/engine/protocol";
import {
  checkStoredValue,
  type BlobSettingValue,
  type HostSettingsChanges,
  type PlatformSettingsLayer,
  type SettingsSnapshot,
  type StoredSettingValue
} from "../../runtime/settings";

export type NumericSetting = NmeshIntegerSetting | NmeshNumberSetting;
/**
 * The nesting a package default can have: manifests allow 32 levels and the
 * settings table takes three of them. Deeper user values could not reach the
 * guest either.
 */
export const JSON_SETTING_MAX_DEPTH = 29;
/** Text typed into a JSON editor; its canonical form is what `maxBytes` limits. */
const JSON_INPUT_MAX_BYTES = 1024 * 1024;

const encoder = new TextEncoder();

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

/** Digits after the decimal point of a number's shortest representation. */
function decimals(value: number): number {
  const [mantissa = "", exponent = "0"] = String(value).split("e");
  const fraction = mantissa.split(".")[1]?.length ?? 0;
  return Math.max(0, fraction - Number(exponent));
}

/** The slider step: the declared one, 1 for integers, else a power of ten near a thousandth of the range. */
export function numberStep(spec: NumericSetting): number {
  if (spec.step !== undefined) return spec.step;
  if (spec.type === "integer") return 1;
  // Dividing first keeps the range finite for extreme bounds.
  const scale = spec.maximum / 1000 - spec.minimum / 1000;
  return scale > 0 ? 10 ** Math.floor(Math.log10(scale)) : 1;
}

/** The nearest grid value from `minimum` within the bounds, without floating-point noise. */
export function snapNumber(spec: NumericSetting, value: number): number {
  const step = numberStep(spec);
  const last = Math.floor((spec.maximum - spec.minimum) / step + 1e-9);
  const steps = clamp(Math.round((value - spec.minimum) / step), 0, last);
  const digits = Math.min(20, Math.max(decimals(step), decimals(spec.minimum)));
  return clamp(
    Number((spec.minimum + steps * step).toFixed(digits)),
    spec.minimum,
    spec.maximum
  );
}

export type NumberProblem = "number" | "integer" | "range" | "step";
export type NumberInput =
  | { readonly value: number }
  | { readonly problem: NumberProblem };

/** Parses a typed number; it must satisfy the setting exactly. */
export function readNumberInput(
  spec: NumericSetting,
  text: string
): NumberInput {
  const trimmed = text.trim();
  const value = Number(trimmed);
  if (
    !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(trimmed) ||
    !Number.isFinite(value)
  )
    return { problem: "number" };
  if (spec.type === "integer" && !Number.isSafeInteger(value))
    return { problem: "integer" };
  if (value < spec.minimum || value > spec.maximum) return { problem: "range" };
  return checkSettingValue(spec, value) ? { value } : { problem: "step" };
}

export type StringProblem = "length" | "lines" | "text" | "pattern";

/** Why a string does not satisfy its setting, or `undefined` when it does. */
export function stringProblem(
  spec: NmeshStringSetting,
  value: string
): StringProblem | undefined {
  if (value.length > spec.maxLength) return "length";
  if (spec.multiline !== true && /[\r\n]/.test(value)) return "lines";
  if (!value.isWellFormed()) return "text";
  if (
    spec.pattern !== undefined &&
    !new RegExp(`^(?:${spec.pattern})$`, "u").test(value)
  )
    return "pattern";
  return undefined;
}

/** Exactly one option is always selected: radio buttons or a select. */
export function isSingleChoice(spec: NmeshChoiceSetting): boolean {
  return spec.minItems === 1 && spec.maxItems === 1;
}

/**
 * The selection after checking or unchecking `value`, in declaration order, or
 * `undefined` when it would leave the allowed number of items.
 */
export function toggleChoice(
  spec: NmeshChoiceSetting,
  selected: readonly string[],
  value: string,
  checked: boolean
): string[] | undefined {
  const chosen = new Set(selected);
  if (checked) chosen.add(value);
  else chosen.delete(value);
  const next = spec.options
    .map(option => option.value)
    .filter(option => chosen.has(option));
  return next.length >= spec.minItems && next.length <= spec.maxItems
    ? next
    : undefined;
}

export type JsonInput =
  | { readonly value: JsonValue }
  | { readonly problem: "syntax"; readonly message: string }
  | { readonly problem: "size"; readonly bytes: number };

/** Parses typed JSON strictly; its canonical UTF-8 size must fit `maxBytes`. */
export function readJsonInput(spec: NmeshJsonSetting, text: string): JsonInput {
  let value: JsonValue;
  try {
    value = parseStrictJson(encoder.encode(text), {
      maxBytes: JSON_INPUT_MAX_BYTES,
      maxDepth: JSON_SETTING_MAX_DEPTH
    });
  } catch (error) {
    return {
      problem: "syntax",
      message: error instanceof Error ? error.message : "Invalid JSON"
    };
  }
  return checkSettingValue(spec, value)
    ? { value }
    : {
        problem: "size",
        bytes: encoder.encode(canonicalSerialize(value)).byteLength
      };
}

/** Whether two values of one setting are the same; blobs compare by content and source. */
export function sameSettingValue(
  spec: NmeshSettingSpec,
  a: StoredSettingValue,
  b: StoredSettingValue
): boolean {
  if (spec.type !== "image" && spec.type !== "binary")
    return canonicalSerialize(a) === canonicalSerialize(b);
  if (a === null || b === null) return a === b;
  const left = a as BlobSettingValue;
  const right = b as BlobSettingValue;
  return (
    left.sha256 === right.sha256 &&
    left.mediaType === right.mediaType &&
    left.path === right.path
  );
}

/** Whether the platform layer locks `key` of package `packageId`. */
export function isLocked(
  locked: PlatformSettingsLayer["locked"],
  packageId: string,
  key: string
): boolean {
  const keys =
    locked !== undefined && Object.hasOwn(locked, packageId)
      ? locked[packageId]
      : undefined;
  return Array.isArray(keys) && keys.includes(key);
}

/**
 * The settings input for a running session: every live, unlocked key whose
 * draft value is valid and differs from the session's current value.
 */
export function sessionChanges(
  graph: readonly ValidatedNmeshPackage[],
  snapshot: SettingsSnapshot,
  draft: SettingsSnapshot,
  locked: PlatformSettingsLayer["locked"]
): HostSettingsChanges {
  const changes: HostSettingsChanges = {};
  for (const pkg of graph) {
    const { id, version } = pkg.manifest.package;
    const key = coordinate(id, version);
    const current = Object.hasOwn(snapshot, key) ? snapshot[key] : undefined;
    const next = Object.hasOwn(draft, key) ? draft[key] : undefined;
    if (!current || !next) continue;
    const changed: HostSettingsChanges[string] = {};
    for (const [name, spec] of Object.entries(pkg.manifest.settings ?? {})) {
      if (
        spec.live !== true ||
        isLocked(locked, id, name) ||
        !Object.hasOwn(current, name) ||
        !Object.hasOwn(next, name)
      )
        continue;
      const value = next[name];
      if (
        checkStoredValue(pkg, spec, value) &&
        !sameSettingValue(spec, current[name] ?? null, value)
      )
        changed[name] = value;
    }
    if (Object.keys(changed).length > 0) changes[key] = changed;
  }
  return changes;
}

/** A byte count for people: bytes, KiB or MiB. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}
