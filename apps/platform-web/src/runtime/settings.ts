import type { JsonValue } from "@meshwork/core";
import {
  checkSettingValue,
  type NmeshBinarySetting,
  type NmeshImageSetting,
  type NmeshSettingSpec,
  type Sha256Digest,
  type ValidatedNmeshPackage
} from "@meshwork/package-format";
import { coordinate, type GuestSettingsSnapshot } from "./engine/protocol";
import type { GuestSettingValue } from "./scene";

/** Image or binary bytes: a file of the declaring pinned package (`path`) or user-provided `data`. */
export type BlobSettingValue = {
  sha256: Sha256Digest;
  mediaType: string;
  bytes: number;
  /** Images only, measured from the image header. */
  width?: number;
  height?: number;
  path?: string;
  data?: Uint8Array;
};
/** Host-side value: JSON for most types; a blob or `null` (none) for image and binary settings. */
export type StoredSettingValue = JsonValue | BlobSettingValue;
/** Keyed by package coordinate `${id}@${version}`, then by setting key. */
export type SettingsSnapshot = {
  [coordinate: string]: { [key: string]: StoredSettingValue };
};
/** The values one `settings` input changes, in stored form (user blobs keep their `data`). */
export type HostSettingsChanges = SettingsSnapshot;
/** Keyed by package id, so every version of a package shares them, then by setting key. */
export type PackageSettingValues = {
  readonly [packageId: string]: { readonly [key: string]: unknown };
};
/**
 * Reserved for a remote source: values above package defaults, and keys whose
 * user values are ignored. No such source exists yet; the host passes `{}`.
 */
export type PlatformSettingsLayer = {
  readonly values?: PackageSettingValues;
  readonly locked?: { readonly [packageId: string]: readonly string[] };
};
type BlobSettingSpec = NmeshImageSetting | NmeshBinarySetting;
type ImageSize = { width: number; height: number };

const SHA256 = /^sha256:[0-9a-f]{64}$/;
// RFC 6838 type and subtype names, without parameters.
const MEDIA_TYPE = /^[A-Za-z0-9][\w!#$&^.+-]*\/[A-Za-z0-9][\w!#$&^.+-]*$/;
const BLOB_FIELDS = {
  sha256: true,
  mediaType: true,
  bytes: true,
  width: true,
  height: true,
  path: true,
  data: true
} satisfies Record<keyof BlobSettingValue, true>;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function ascii(bytes: Uint8Array, offset: number, tag: string): boolean {
  for (let index = 0; index < tag.length; index++)
    if (bytes[offset + index] !== tag.charCodeAt(index)) return false;
  return true;
}

/** Own properties only: layers hold untrusted data, and stored clones of null-prototype records inherit from Object. */
function own(record: unknown, key: string): unknown {
  return typeof record === "object" &&
    record !== null &&
    Object.hasOwn(record, key)
    ? (record as Record<string, unknown>)[key]
    : undefined;
}

/**
 * Reads PNG (IHDR) or WebP (VP8X, VP8, VP8L) dimensions from the header without
 * decoding pixels. Animated WebP is rejected, as it is in packages.
 */
export function readImageSize(
  bytes: Uint8Array,
  mediaType: string
): ImageSize | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0;
  let height = 0;
  if (mediaType === "image/png") {
    if (
      bytes.byteLength < 33 ||
      !PNG_SIGNATURE.every((byte, index) => bytes[index] === byte) ||
      view.getUint32(8) !== 13 ||
      !ascii(bytes, 12, "IHDR")
    )
      return;
    width = view.getUint32(16);
    height = view.getUint32(20);
  } else if (mediaType === "image/webp") {
    if (
      bytes.byteLength < 20 ||
      !ascii(bytes, 0, "RIFF") ||
      !ascii(bytes, 8, "WEBP") ||
      view.getUint32(4, true) + 8 !== bytes.byteLength
    )
      return;
    // The first chunk holds the canvas (VP8X) or the only frame (VP8, VP8L).
    const size = view.getUint32(16, true);
    if (20 + size > bytes.byteLength) return;
    if (ascii(bytes, 12, "VP8X")) {
      if (size < 10 || ((bytes[20] ?? 0) & 0x02) !== 0) return;
      width = 1 + (view.getUint32(24, true) & 0xffffff);
      height = 1 + (view.getUint32(26, true) >>> 8);
    } else if (ascii(bytes, 12, "VP8 ")) {
      if (size < 10 || !ascii(bytes, 23, "\x9d\x01\x2a")) return;
      width = view.getUint16(26, true) & 0x3fff;
      height = view.getUint16(28, true) & 0x3fff;
    } else if (ascii(bytes, 12, "VP8L")) {
      if (size < 5 || bytes[20] !== 0x2f) return;
      const packed = view.getUint32(21, true);
      width = 1 + (packed & 0x3fff);
      height = 1 + ((packed >>> 14) & 0x3fff);
    }
  }
  return width > 0 && height > 0 ? { width, height } : undefined;
}

/** The bytes behind a blob value: its user data, or the pinned file of the package declaring the setting. */
export function blobContent(
  pkg: ValidatedNmeshPackage,
  value: BlobSettingValue
): Uint8Array | undefined {
  if (value.data !== undefined) return value.data;
  return value.path !== undefined && Object.hasOwn(pkg.entries, value.path)
    ? pkg.entries[value.path]
    : undefined;
}

function checkBlobValue(
  pkg: ValidatedNmeshPackage,
  spec: BlobSettingSpec,
  value: unknown
): boolean {
  if (value === null) return true;
  if (
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some(key => !Object.hasOwn(BLOB_FIELDS, key))
  )
    return false;
  const { sha256, mediaType, bytes, width, height, path, data } =
    value as Partial<Record<keyof BlobSettingValue, unknown>>;
  if (
    typeof sha256 !== "string" ||
    !SHA256.test(sha256) ||
    typeof mediaType !== "string" ||
    mediaType.length > 128 ||
    !MEDIA_TYPE.test(mediaType) ||
    typeof bytes !== "number" ||
    !Number.isSafeInteger(bytes) ||
    bytes < 0 ||
    bytes > spec.maxBytes
  )
    return false;
  let content: Uint8Array | undefined;
  if (data !== undefined) {
    if (path !== undefined || !(data instanceof Uint8Array)) return false;
    content = data;
  } else {
    if (typeof path !== "string" || !Object.hasOwn(pkg.entries, path))
      return false;
    const file = Object.hasOwn(pkg.manifest.files, path)
      ? pkg.manifest.files[path]
      : undefined;
    if (file?.sha256 !== sha256 || file.mediaType !== mediaType) return false;
    content = pkg.entries[path];
  }
  if (content?.byteLength !== bytes) return false;
  if (spec.type === "binary")
    return width === undefined && height === undefined;
  const size = readImageSize(content, mediaType);
  return (
    size !== undefined &&
    size.width === width &&
    size.height === height &&
    size.width <= spec.maxWidth &&
    size.height <= spec.maxHeight
  );
}

/**
 * Whether `value` is valid for `spec` as declared by `pkg`. Non-blob values are
 * checked exactly like package defaults; blobs by size, media type, image header
 * dimensions and bounds, and their source (`data`, or a file of `pkg`).
 */
export function checkStoredValue(
  pkg: ValidatedNmeshPackage,
  spec: NmeshSettingSpec,
  value: unknown
): value is StoredSettingValue {
  return spec.type === "image" || spec.type === "binary"
    ? checkBlobValue(pkg, spec, value)
    : checkSettingValue(spec, value);
}

/** An image default whose header is unreadable or exceeds the bounds means no image. */
function packageDefault(
  pkg: ValidatedNmeshPackage,
  spec: NmeshSettingSpec
): StoredSettingValue {
  if (spec.type !== "image" && spec.type !== "binary") return spec.default;
  const path = spec.default;
  const file =
    path !== undefined && Object.hasOwn(pkg.manifest.files, path)
      ? pkg.manifest.files[path]
      : undefined;
  const content =
    path !== undefined && Object.hasOwn(pkg.entries, path)
      ? pkg.entries[path]
      : undefined;
  if (path === undefined || !file || !content) return null;
  const size =
    spec.type === "image" ? readImageSize(content, file.mediaType) : undefined;
  const value: BlobSettingValue = {
    sha256: file.sha256,
    mediaType: file.mediaType,
    bytes: file.bytes,
    ...size,
    path
  };
  return checkBlobValue(pkg, spec, value) ? value : null;
}

/**
 * Resolves the settings of every graph package that declares any. Per key the
 * package default is overridden by a platform value, then by a user value; a
 * key locked by the platform layer ignores user values. An invalid value at any
 * layer falls back to the next lower layer.
 */
export function resolveSettings(
  graph: readonly ValidatedNmeshPackage[],
  platformLayer: PlatformSettingsLayer,
  userValues: PackageSettingValues
): SettingsSnapshot {
  const snapshot: SettingsSnapshot = {};
  for (const pkg of graph) {
    const { id, version } = pkg.manifest.package;
    const specs = Object.entries(pkg.manifest.settings ?? {});
    if (!specs.length) continue;
    const platform = own(platformLayer.values, id);
    const user = own(userValues, id);
    const locked = own(platformLayer.locked, id);
    const values: SettingsSnapshot[string] = {};
    for (const [key, spec] of specs) {
      let value = packageDefault(pkg, spec);
      const platformValue = own(platform, key);
      if (checkStoredValue(pkg, spec, platformValue)) value = platformValue;
      const userValue = own(user, key);
      if (
        !(Array.isArray(locked) && locked.includes(key)) &&
        checkStoredValue(pkg, spec, userValue)
      )
        value = userValue;
      values[key] = value;
    }
    snapshot[coordinate(id, version)] = values;
  }
  return snapshot;
}

/** Whether `value` holds exactly the declared settings of every graph package, each valid. */
export function checkSnapshot(
  graph: readonly ValidatedNmeshPackage[],
  value: unknown
): value is SettingsSnapshot {
  if (typeof value !== "object" || value === null) return false;
  let packages = 0;
  for (const pkg of graph) {
    const { id, version } = pkg.manifest.package;
    const specs = Object.entries(pkg.manifest.settings ?? {});
    if (!specs.length) continue;
    packages++;
    const values = own(value, coordinate(id, version));
    if (
      typeof values !== "object" ||
      values === null ||
      Object.keys(values).length !== specs.length ||
      !specs.every(
        ([key, spec]) =>
          Object.hasOwn(values, key) &&
          checkStoredValue(pkg, spec, own(values, key))
      )
    )
      return false;
  }
  return Object.keys(value).length === packages;
}

/**
 * Applies one session `settings` input: every package must be in the graph and
 * every key declared with `live: true` and given a valid value. Returns the next
 * snapshot; `snapshot` itself never changes.
 */
export function applySettingsChanges(
  graph: readonly ValidatedNmeshPackage[],
  snapshot: SettingsSnapshot,
  changes: HostSettingsChanges
): SettingsSnapshot {
  const entries = Object.entries(changes);
  if (
    !entries.length ||
    entries.some(
      ([, values]) =>
        typeof values !== "object" ||
        values === null ||
        !Object.keys(values).length
    )
  )
    throw new Error("A settings input must change at least one setting");
  const next = { ...snapshot };
  for (const [key, values] of entries) {
    const pkg = graph.find(
      ({ manifest: { package: p } }) => coordinate(p.id, p.version) === key
    );
    const specs = pkg?.manifest.settings;
    if (!pkg || !specs || !Object.hasOwn(next, key))
      throw new Error(`Package ${key} has no settings in this session`);
    const updated = { ...next[key] };
    for (const [name, value] of Object.entries(values)) {
      const spec = Object.hasOwn(specs, name) ? specs[name] : undefined;
      if (!spec) throw new Error(`Package ${key} declares no setting ${name}`);
      if (spec.live !== true)
        throw new Error(
          `Setting ${name} of ${key} cannot change during a session`
        );
      if (!checkStoredValue(pkg, spec, value))
        throw new Error(`Invalid value for setting ${name} of ${key}`);
      updated[name] = value;
    }
    next[key] = updated;
  }
  return next;
}

function base64(bytes: Uint8Array): string {
  let binary = "";
  // Chunks keep the argument count of String.fromCharCode bounded.
  for (let offset = 0; offset < bytes.byteLength; offset += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}

function guestValue(
  pkg: ValidatedNmeshPackage,
  spec: NmeshSettingSpec,
  value: StoredSettingValue
): GuestSettingValue {
  // Values are validated against their spec, so the spec type tells their shape.
  if (spec.type !== "image" && spec.type !== "binary")
    return value as JsonValue;
  if (value === null) return null;
  const blob = value as BlobSettingValue;
  const { sha256, mediaType, bytes, width, height } = blob;
  if (spec.type === "image") {
    if (width === undefined || height === undefined)
      throw new Error("An image setting value lacks its dimensions");
    return { sha256, mediaType, width, height };
  }
  const content = blobContent(pkg, blob);
  if (!content) throw new Error("A binary setting value lacks its bytes");
  return { sha256, mediaType, bytes, base64: base64(content) };
}

/**
 * The guest-visible form of a snapshot or of `settings` changes: images become
 * references without bytes; binaries carry their bytes as base64.
 */
export function toGuestSettings(
  snapshot: SettingsSnapshot,
  graph: readonly ValidatedNmeshPackage[]
): GuestSettingsSnapshot {
  const guest: { [coordinate: string]: { [key: string]: GuestSettingValue } } =
    {};
  for (const [key, values] of Object.entries(snapshot)) {
    const pkg = graph.find(
      ({ manifest: { package: p } }) => coordinate(p.id, p.version) === key
    );
    const specs = pkg?.manifest.settings;
    if (!pkg || !specs) throw new Error(`Package ${key} has no settings`);
    const converted: { [key: string]: GuestSettingValue } = {};
    for (const [name, value] of Object.entries(values)) {
      const spec = Object.hasOwn(specs, name) ? specs[name] : undefined;
      if (!spec) throw new Error(`Package ${key} declares no setting ${name}`);
      converted[name] = guestValue(pkg, spec, value);
    }
    guest[key] = converted;
  }
  return guest;
}

/**
 * Builds the value of a user-provided file for an image or binary setting.
 * Images must be PNG or WebP within the setting's dimensions; a binary file
 * without a media type is `application/octet-stream`.
 */
export async function createBlobValue(
  spec: BlobSettingSpec,
  data: Uint8Array,
  mediaType: string
): Promise<BlobSettingValue> {
  if (data.byteLength > spec.maxBytes)
    throw new RangeError(`The file exceeds ${spec.maxBytes} bytes`);
  const type = mediaType || "application/octet-stream";
  let size: ImageSize | undefined;
  if (spec.type === "image") {
    size = readImageSize(data, type);
    if (!size) throw new TypeError("The image must be a PNG or WebP file");
    if (size.width > spec.maxWidth || size.height > spec.maxHeight)
      throw new RangeError(
        `The image exceeds ${spec.maxWidth}×${spec.maxHeight} pixels`
      );
  } else if (type.length > 128 || !MEDIA_TYPE.test(type))
    throw new TypeError("The file has an invalid media type");
  // The value owns a copy, so later changes to the caller's buffer cannot alter it.
  const bytes = new Uint8Array(data);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const sha256: Sha256Digest = `sha256:${Array.from(digest, byte =>
    byte.toString(16).padStart(2, "0")
  ).join("")}`;
  return {
    sha256,
    mediaType: type,
    bytes: bytes.byteLength,
    ...size,
    data: bytes
  };
}
