import {
  parseStrictJson,
  type NmeshSettingSpec,
  type ValidatedNmeshPackage
} from "@meshwork/package-format";
import { readProfile } from "../../input/profile";
import type { InputProfile } from "../../input/types";
import {
  checkStoredValue,
  createBlobValue,
  type PlatformSettingsLayer,
  type StoredSettingValue
} from "../../runtime/settings";
import type { AppSettings } from "../../runtime/storage";
import { isLocked, JSON_SETTING_MAX_DEPTH } from "./setting-values";

export const SETTINGS_FILE_FORMAT = "meshwork-app-settings";
export const SETTINGS_FILE_VERSION = 1;
/** Settings files are at most this many bytes. */
export const MAX_SETTINGS_FILE_BYTES = 16 * 1024 * 1024;
const DOCUMENT_FIELDS = ["format", "version", "application", "values", "input"];
/** Document, values, package and key wrap every setting value. */
const DOCUMENT_DEPTH = 4;
const MAX_DOCUMENT_ITEMS = 1_000_000;
const BASE64 =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** Why an imported value was left out. */
export type SkipReason =
  /** No package with this id is part of the application. */
  | "package"
  /** No such package declares this key. */
  | "setting"
  /** The value does not satisfy the setting. */
  | "value"
  /** The platform layer manages this key. */
  | "locked";
export type SkippedSetting = {
  readonly packageId: string;
  readonly key: string;
  readonly reason: SkipReason;
};
export type ImportedSettings = {
  /** Valid values of the application's packages, keyed by package id. */
  readonly values: AppSettings["values"];
  readonly input: InputProfile | undefined;
  readonly skipped: readonly SkippedSetting[];
};
type Fields = Record<string, unknown>;

function record(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  // Chunks keep the argument count of String.fromCharCode bounded.
  for (let offset = 0; offset < bytes.byteLength; offset += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array | undefined {
  if (!BASE64.test(text)) return undefined;
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1)
    bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/**
 * The settings document of one application: user values, with the bytes of
 * user-provided images and binaries as base64, and the input profile.
 */
export function exportSettings(settings: AppSettings): string {
  const values: Record<string, Fields> = {};
  for (const [packageId, entries] of Object.entries(settings.values)) {
    const encoded: Fields = {};
    for (const [key, value] of Object.entries(entries))
      encoded[key] =
        record(value) && value.data instanceof Uint8Array
          ? { ...value, data: toBase64(value.data) }
          : value;
    values[packageId] = encoded;
  }
  return JSON.stringify(
    {
      format: SETTINGS_FILE_FORMAT,
      version: SETTINGS_FILE_VERSION,
      application: settings.application,
      values,
      ...(settings.input ? { input: settings.input } : {})
    },
    null,
    2
  );
}

/**
 * Rebuilds a value of the document for one setting. Blob bytes are measured
 * and hashed again and must match what the document says about them.
 */
async function decodeValue(
  pkg: ValidatedNmeshPackage,
  spec: NmeshSettingSpec,
  raw: unknown
): Promise<StoredSettingValue | undefined> {
  if (
    (spec.type !== "image" && spec.type !== "binary") ||
    raw === null ||
    !record(raw) ||
    raw.data === undefined
  )
    return checkStoredValue(pkg, spec, raw) ? raw : undefined;
  const { data, ...described } = raw;
  const bytes = typeof data === "string" ? fromBase64(data) : undefined;
  if (bytes === undefined || typeof described.mediaType !== "string")
    return undefined;
  try {
    const value = await createBlobValue(spec, bytes, described.mediaType);
    // Exactly the described fields, each equal to what the bytes measure.
    const measured = Object.entries(value).filter(
      ([field]) => field !== "data"
    );
    return measured.length === Object.keys(described).length &&
      measured.every(([field, actual]) => described[field] === actual) &&
      checkStoredValue(pkg, spec, value)
      ? value
      : undefined;
  } catch {
    return undefined; // Too large, or not an image within the bounds.
  }
}

/**
 * Reads a settings document for `application` strictly: its shape, size and
 * input profile must be valid, while values are checked against the current
 * package graph one by one and reported when skipped.
 */
export async function readSettingsFile(
  bytes: Uint8Array,
  application: string,
  graph: readonly ValidatedNmeshPackage[],
  locked: PlatformSettingsLayer["locked"]
): Promise<ImportedSettings> {
  if (bytes.byteLength > MAX_SETTINGS_FILE_BYTES)
    throw new RangeError("The settings file exceeds 16 MiB");
  const document = parseStrictJson(bytes, {
    maxBytes: MAX_SETTINGS_FILE_BYTES,
    maxDepth: DOCUMENT_DEPTH + JSON_SETTING_MAX_DEPTH,
    maxItems: MAX_DOCUMENT_ITEMS
  });
  if (
    !record(document) ||
    Object.keys(document).some(key => !DOCUMENT_FIELDS.includes(key)) ||
    document.format !== SETTINGS_FILE_FORMAT
  )
    throw new TypeError("This is not a Meshwork settings file");
  if (document.version !== SETTINGS_FILE_VERSION)
    throw new TypeError("This settings file version is not supported");
  if (document.application !== application)
    throw new TypeError(
      typeof document.application === "string"
        ? `These settings belong to ${document.application}, not ${application}`
        : "The settings file names no application"
    );
  if (!record(document.values) || !Object.values(document.values).every(record))
    throw new TypeError("The settings file values must be objects");
  const input =
    document.input === undefined ? undefined : readProfile(document.input);
  if (input && input.application !== application)
    throw new TypeError("The input profile belongs to another application");

  const values: Record<string, Record<string, StoredSettingValue>> = {};
  const skipped: SkippedSetting[] = [];
  for (const [packageId, entries] of Object.entries(document.values)) {
    const packages = graph.filter(pkg => pkg.manifest.package.id === packageId);
    for (const [key, raw] of Object.entries(entries as Fields)) {
      const declaring = packages.flatMap(pkg => {
        const settings = pkg.manifest.settings ?? {};
        const spec = Object.hasOwn(settings, key) ? settings[key] : undefined;
        return spec ? [{ pkg, spec }] : [];
      });
      let reason: SkipReason | undefined =
        packages.length === 0
          ? "package"
          : declaring.length === 0
            ? "setting"
            : isLocked(locked, packageId, key)
              ? "locked"
              : undefined;
      if (reason === undefined) {
        reason = "value";
        // Versions of one package share values; one that accepts it is enough.
        for (const { pkg, spec } of declaring) {
          const value = await decodeValue(pkg, spec, raw);
          if (value === undefined) continue;
          values[packageId] = { ...values[packageId], [key]: value };
          reason = undefined;
          break;
        }
      }
      if (reason !== undefined) skipped.push({ packageId, key, reason });
    }
  }
  return { values, input, skipped };
}

/**
 * Replaces the settings of the application's packages and its input profile
 * with an imported document. Values of packages outside the graph (other
 * versions' dependencies) and of locked keys stay as they are.
 */
export function applyImport(
  current: AppSettings,
  imported: ImportedSettings,
  graph: readonly ValidatedNmeshPackage[],
  locked: PlatformSettingsLayer["locked"]
): AppSettings {
  const ids = new Set(graph.map(pkg => pkg.manifest.package.id));
  const values: AppSettings["values"] = {};
  for (const [packageId, entries] of Object.entries(current.values)) {
    const kept = ids.has(packageId)
      ? Object.fromEntries(
          Object.entries(entries).filter(([key]) =>
            isLocked(locked, packageId, key)
          )
        )
      : entries;
    if (Object.keys(kept).length > 0) values[packageId] = kept;
  }
  for (const [packageId, entries] of Object.entries(imported.values))
    values[packageId] = { ...values[packageId], ...entries };
  return imported.input
    ? { application: current.application, values, input: imported.input }
    : { application: current.application, values };
}
