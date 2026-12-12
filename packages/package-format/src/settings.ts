import { canonicalSerialize } from "./canonical.js";
import { isSafeJsonObjectKey, isWellFormedText } from "./strict-json.js";
import {
  NMESH_SETTING_CATEGORIES,
  type JsonValue,
  type NmeshChoiceOption,
  type NmeshFile,
  type NmeshSettingCategory,
  type NmeshSettingSpec,
  type NmeshSettings,
  type NmeshSettingType
} from "./types.js";

export const NMESH_SETTINGS_MAX_KEYS = 64;

const KEY = /^[a-z][A-Za-z0-9]{0,31}$/;
const OPTION_VALUE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const COMMON_FIELDS = ["type", "label", "category"];
const COMMON_OPTIONAL = ["description", "live"];
const encoder = new TextEncoder();

function fail(message: string): never {
  throw new TypeError(`Invalid .nmesh manifest: ${message}`);
}

function record(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return false;
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === Object.prototype || prototype === null;
}

function fields(
  value: Record<string, unknown>,
  field: string,
  required: readonly string[],
  optional: readonly string[]
): void {
  for (const key of Object.keys(value))
    if (
      !COMMON_FIELDS.includes(key) &&
      !COMMON_OPTIONAL.includes(key) &&
      !required.includes(key) &&
      !optional.includes(key)
    )
      fail(`unknown field ${field}.${key}`);
  for (const key of [...COMMON_FIELDS, ...required])
    if (!Object.hasOwn(value, key)) fail(`missing field ${field}.${key}`);
}

function text(
  value: unknown,
  field: string,
  maximum: number,
  minimum = 0
): string {
  if (
    typeof value !== "string" ||
    value.length < minimum ||
    value.length > maximum ||
    !isWellFormedText(value)
  )
    fail(
      `${field} must be a well-formed string of ${minimum} to ${maximum} UTF-16 code units`
    );
  return value;
}

function integer(
  value: unknown,
  field: string,
  minimum: number,
  maximum: number
): number {
  if (!Number.isSafeInteger(value)) fail(`${field} must be a safe integer`);
  const result = value as number;
  if (result < minimum || result > maximum)
    fail(`${field} must be between ${minimum} and ${maximum}`);
  return result;
}

function finite(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    fail(`${field} must be a finite number`);
  return value;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const item of Object.values(value)) deepFreeze(item);
    Object.freeze(value);
  }
  return value;
}

function canonicalJsonBytes(value: unknown): number | undefined {
  try {
    return encoder.encode(canonicalSerialize(value)).byteLength;
  } catch {
    return undefined;
  }
}

/**
 * Validates a value for a declared setting exactly as its `default` is
 * validated. Image and binary values are validated by the host.
 */
export function checkSettingValue(
  spec: NmeshSettingSpec,
  value: unknown
): boolean {
  switch (spec.type) {
    case "boolean":
      return typeof value === "boolean";
    case "integer":
      return (
        Number.isSafeInteger(value) &&
        (value as number) >= spec.minimum &&
        (value as number) <= spec.maximum &&
        (BigInt(value as number) - BigInt(spec.minimum)) %
          BigInt(spec.step ?? 1) ===
          0n
      );
    case "number": {
      if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        value < spec.minimum ||
        value > spec.maximum
      )
        return false;
      if (spec.step === undefined) return true;
      const steps = (value - spec.minimum) / spec.step;
      return Math.abs(steps - Math.round(steps)) <= 1e-9;
    }
    case "string":
      return (
        typeof value === "string" &&
        value.length <= spec.maxLength &&
        isWellFormedText(value) &&
        (spec.multiline === true || !/[\r\n]/.test(value)) &&
        (spec.pattern === undefined ||
          new RegExp(`^(?:${spec.pattern})$`, "u").test(value))
      );
    case "choice": {
      if (
        !Array.isArray(value) ||
        value.length < spec.minItems ||
        value.length > spec.maxItems
      )
        return false;
      let next = 0;
      for (const item of value as unknown[]) {
        if (typeof item !== "string") return false;
        const index = spec.options.findIndex(option => option.value === item);
        if (index < next) return false;
        next = index + 1;
      }
      return true;
    }
    case "json": {
      const bytes = canonicalJsonBytes(value);
      return bytes !== undefined && bytes <= spec.maxBytes;
    }
    default:
      return false;
  }
}

function choiceOptions(value: unknown, field: string): NmeshChoiceOption[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 64)
    fail(`${field} must contain between 1 and 64 options`);
  const seen = new Set<string>();
  return value.map((raw: unknown, index) => {
    const item = `${field}[${index}]`;
    if (!record(raw)) fail(`${item} must be an object`);
    for (const key of Object.keys(raw))
      if (key !== "value" && key !== "label")
        fail(`unknown field ${item}.${key}`);
    if (typeof raw.value !== "string" || !OPTION_VALUE.test(raw.value))
      fail(`${item}.value is not a valid option value`);
    if (seen.has(raw.value)) fail(`duplicate option value ${raw.value}`);
    seen.add(raw.value);
    return Object.freeze({
      value: raw.value,
      label: text(raw.label, `${item}.label`, 80, 1)
    });
  });
}

function settingSpec(raw: unknown, field: string): NmeshSettingSpec {
  if (!record(raw)) fail(`${field} must be an object`);
  // Narrowed for the compiler; the switch below rejects unsupported values.
  const type = raw.type as NmeshSettingType;
  switch (type) {
    case "boolean":
      fields(raw, field, ["default"], []);
      break;
    case "integer":
    case "number":
      fields(raw, field, ["minimum", "maximum", "default"], ["step", "unit"]);
      break;
    case "string":
      fields(raw, field, ["maxLength", "default"], ["pattern", "multiline"]);
      break;
    case "choice":
      fields(raw, field, ["options", "minItems", "maxItems", "default"], []);
      break;
    case "json":
      fields(raw, field, ["maxBytes", "default"], []);
      break;
    case "image":
      fields(raw, field, ["maxBytes", "maxWidth", "maxHeight"], ["default"]);
      break;
    case "binary":
      fields(raw, field, ["maxBytes"], ["mediaType", "default"]);
      break;
    default:
      fail(`${field}.type is unsupported`);
  }
  if (!(NMESH_SETTING_CATEGORIES as readonly unknown[]).includes(raw.category))
    fail(`${field}.category is unsupported`);
  const common: {
    label: string;
    category: NmeshSettingCategory;
    description?: string;
    live?: boolean;
  } = {
    label: text(raw.label, `${field}.label`, 80, 1),
    category: raw.category as NmeshSettingCategory
  };
  if (Object.hasOwn(raw, "description"))
    common.description = text(raw.description, `${field}.description`, 512);
  if (Object.hasOwn(raw, "live")) {
    if (typeof raw.live !== "boolean") fail(`${field}.live must be a boolean`);
    common.live = raw.live;
  }
  const unit = Object.hasOwn(raw, "unit")
    ? { unit: text(raw.unit, `${field}.unit`, 16) }
    : {};
  let spec: NmeshSettingSpec;
  switch (type) {
    case "boolean":
      spec = { ...common, type, default: raw.default as boolean };
      break;
    case "integer": {
      const minimum = integer(
        raw.minimum,
        `${field}.minimum`,
        Number.MIN_SAFE_INTEGER,
        Number.MAX_SAFE_INTEGER
      );
      const maximum = integer(
        raw.maximum,
        `${field}.maximum`,
        minimum,
        Number.MAX_SAFE_INTEGER
      );
      const step = Object.hasOwn(raw, "step")
        ? {
            step: integer(raw.step, `${field}.step`, 1, Number.MAX_SAFE_INTEGER)
          }
        : {};
      spec = {
        ...common,
        type,
        minimum,
        maximum,
        ...step,
        ...unit,
        default: raw.default as number
      };
      break;
    }
    case "number": {
      const minimum = finite(raw.minimum, `${field}.minimum`);
      const maximum = finite(raw.maximum, `${field}.maximum`);
      if (minimum > maximum)
        fail(`${field}.maximum must not be less than minimum`);
      const step: { step?: number } = {};
      if (Object.hasOwn(raw, "step")) {
        step.step = finite(raw.step, `${field}.step`);
        if (step.step <= 0) fail(`${field}.step must be positive`);
      }
      spec = {
        ...common,
        type,
        minimum,
        maximum,
        ...step,
        ...unit,
        default: raw.default as number
      };
      break;
    }
    case "string": {
      const maxLength = integer(raw.maxLength, `${field}.maxLength`, 1, 1024);
      const extra: { pattern?: string; multiline?: boolean } = {};
      if (Object.hasOwn(raw, "pattern")) {
        const pattern = text(raw.pattern, `${field}.pattern`, 256);
        try {
          new RegExp(pattern, "u");
        } catch {
          fail(`${field}.pattern is not a valid Unicode regular expression`);
        }
        extra.pattern = pattern;
      }
      if (Object.hasOwn(raw, "multiline")) {
        if (typeof raw.multiline !== "boolean")
          fail(`${field}.multiline must be a boolean`);
        extra.multiline = raw.multiline;
      }
      spec = {
        ...common,
        type,
        maxLength,
        ...extra,
        default: raw.default as string
      };
      break;
    }
    case "choice": {
      const options = choiceOptions(raw.options, `${field}.options`);
      const minItems = integer(
        raw.minItems,
        `${field}.minItems`,
        0,
        options.length
      );
      const maxItems = integer(
        raw.maxItems,
        `${field}.maxItems`,
        Math.max(1, minItems),
        options.length
      );
      spec = {
        ...common,
        type,
        options: Object.freeze(options),
        minItems,
        maxItems,
        default: raw.default as string[]
      };
      break;
    }
    case "json":
      spec = {
        ...common,
        type,
        maxBytes: integer(raw.maxBytes, `${field}.maxBytes`, 1, 65_536),
        default: raw.default as JsonValue
      };
      break;
    case "image":
      spec = {
        ...common,
        type,
        maxBytes: integer(raw.maxBytes, `${field}.maxBytes`, 1, 1_048_576),
        maxWidth: integer(raw.maxWidth, `${field}.maxWidth`, 1, 4096),
        maxHeight: integer(raw.maxHeight, `${field}.maxHeight`, 1, 4096),
        ...blobDefault(raw, field)
      };
      break;
    default: {
      const mediaType = Object.hasOwn(raw, "mediaType")
        ? { mediaType: text(raw.mediaType, `${field}.mediaType`, 128, 1) }
        : {};
      spec = {
        ...common,
        type,
        maxBytes: integer(raw.maxBytes, `${field}.maxBytes`, 1, 262_144),
        ...mediaType,
        ...blobDefault(raw, field)
      };
    }
  }
  if (spec.type !== "image" && spec.type !== "binary") {
    if (!checkSettingValue(spec, spec.default))
      fail(`${field}.default is not a valid value for its setting`);
    if (spec.type === "json")
      spec = {
        ...spec,
        default: JSON.parse(canonicalSerialize(spec.default)) as JsonValue
      };
    else if (spec.type === "choice")
      spec = { ...spec, default: [...spec.default] };
  }
  return deepFreeze(spec);
}

function blobDefault(
  raw: Record<string, unknown>,
  field: string
): { default?: string } {
  if (!Object.hasOwn(raw, "default")) return {};
  if (typeof raw.default !== "string")
    fail(`${field}.default must be a package file path`);
  return { default: raw.default };
}

export function validateNmeshSettings(value: unknown): NmeshSettings {
  if (!record(value)) fail("settings must be an object");
  const names = Object.keys(value).sort();
  if (names.length > NMESH_SETTINGS_MAX_KEYS)
    fail(`settings cannot exceed ${NMESH_SETTINGS_MAX_KEYS} keys`);
  const result = Object.create(null) as Record<string, NmeshSettingSpec>;
  for (const name of names) {
    if (!KEY.test(name) || !isSafeJsonObjectKey(name))
      fail(`invalid setting key ${name}`);
    result[name] = settingSpec(value[name], `settings.${name}`);
  }
  return Object.freeze(result);
}

/** Checks image and binary `default` paths against the complete files table. */
export function checkSettingDefaultFiles(
  settings: NmeshSettings,
  files: Readonly<Record<string, NmeshFile>>
): void {
  for (const [name, spec] of Object.entries(settings)) {
    if (
      (spec.type !== "image" && spec.type !== "binary") ||
      spec.default === undefined
    )
      continue;
    const field = `settings.${name}.default`;
    const file = Object.hasOwn(files, spec.default)
      ? files[spec.default]
      : undefined;
    if (!file) fail(`${field} does not reference a listed file`);
    if (
      spec.type === "image" &&
      file.mediaType !== "image/png" &&
      file.mediaType !== "image/webp"
    )
      fail(`${field} must reference a PNG or WebP image`);
    if (file.bytes > spec.maxBytes)
      fail(`${field} exceeds the setting's maxBytes`);
  }
}
