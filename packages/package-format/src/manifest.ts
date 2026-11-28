import { canonicalHash } from "./canonical.js";
import { checkSettingDefaultFiles, validateNmeshSettings } from "./settings.js";
import { isSafeJsonObjectKey, isWellFormedText } from "./strict-json.js";
import {
  NMESH_FORMAT_VERSION,
  PACKAGE_DIGEST_DOMAIN,
  type NmeshAuthorManifest,
  type NmeshDependency,
  type NmeshEntry,
  type NmeshFile,
  type NmeshManifest,
  type NmeshMediaType,
  type NmeshPackageIdentity,
  type NmeshPackageKind,
  type NmeshPermissions,
  type Sha256Digest
} from "./types.js";

export const NMESH_MANIFEST_MAX_BYTES = 256 * 1024;
export const NMESH_JSON_MAX_BYTES = 1024 * 1024;
export const NMESH_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
export const NMESH_CODE_MAX_BYTES = 8 * 1024 * 1024;
export const NMESH_MAX_PAYLOAD_BYTES = 128 * 1024 * 1024;
export const NMESH_MAX_FILES = 255;
export const NMESH_MAX_PATH_BYTES = 240;
export const NMESH_MAX_PACKAGE_ID_BYTES = 128;
export const NMESH_MAX_TITLE_BYTES = 128;
export const NMESH_MAX_DEPENDENCIES = 128;
export const NMESH_MAX_SPECIFIER_BYTES = 128;
export const NMESH_MAX_NETWORK_ORIGINS = 32;
export const NMESH_MAX_ORIGIN_BYTES = 512;
export const AUTHOR_MANIFEST_FILE = "nmesh.json";
export const ARCHIVE_MANIFEST_FILE = "manifest.json";

const AUTHOR_FIELDS = ["formatVersion", "package", "entry", "dependencies"];
const OPTIONAL_FIELDS = ["abi", "permissions", "settings"];
export const NMESH_MAX_ABI = 65_535;
const PACKAGE_ID = /^@[a-z0-9][a-z0-9_-]*\/[a-z0-9][a-z0-9_-]*$/;
const VERSION =
  /^(0|[1-9][0-9]{0,15})\.(0|[1-9][0-9]{0,15})\.(0|[1-9][0-9]{0,15})$/;
const SPECIFIER =
  /^(?:@[A-Za-z0-9][A-Za-z0-9._-]*\/)?[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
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
function keys(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = []
): void {
  for (const key of Object.keys(value))
    if (!required.includes(key) && !optional.includes(key))
      fail(`unknown field ${key}`);
  for (const key of required)
    if (!Object.hasOwn(value, key)) fail(`missing field ${key}`);
}

function text(value: unknown, field: string, maximum: number): string {
  if (typeof value !== "string" || value.length > maximum)
    fail(`${field} must be a string of at most ${maximum} UTF-8 bytes`);
  if (!isWellFormedText(value))
    fail(`${field} contains an unpaired UTF-16 surrogate`);
  if (encoder.encode(value).byteLength > maximum)
    fail(`${field} must be a string of at most ${maximum} UTF-8 bytes`);
  return value;
}
function id(value: unknown, field: string): string {
  const result = text(value, field, NMESH_MAX_PACKAGE_ID_BYTES);
  if (!PACKAGE_ID.test(result)) fail(`${field} is not a package ID`);
  return result;
}
function version(value: unknown, field: string): string {
  if (
    typeof value !== "string" ||
    !VERSION.test(value) ||
    !value.split(".").map(Number).every(Number.isSafeInteger)
  )
    fail(`${field} must be an exact safe major.minor.patch version`);
  return value;
}
function normalizedPath(value: unknown, field: string): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > NMESH_MAX_PATH_BYTES ||
    !/^[\x20-\x7e]+$/.test(value) ||
    value.startsWith("/") ||
    value.endsWith("/") ||
    value.includes("\\") ||
    value.includes(":")
  )
    fail(`${field} is not a normalized ASCII path`);
  if (
    value.split("/").some(part => part === "" || part === "." || part === "..")
  )
    fail(`${field} is not a normalized ASCII path`);
  return value;
}
export function payloadMediaType(
  rawPath: string,
  kind: NmeshPackageKind
): NmeshMediaType {
  const path = normalizedPath(rawPath, "file path");
  const folded = path.toLowerCase();
  if (folded === AUTHOR_MANIFEST_FILE || folded === ARCHIVE_MANIFEST_FILE)
    fail(`file ${path} is a reserved manifest path`);
  if (path.endsWith(".json")) return "application/json";
  if (path.endsWith(".png")) return "image/png";
  if (path.endsWith(".webp")) return "image/webp";
  if (kind !== "assets") {
    if (path.endsWith(".js")) return "text/javascript";
    if (path.endsWith(".wasm")) return "application/wasm";
  }
  return fail(`file ${path} has forbidden or unsupported media for ${kind}`);
}

export function mediaByteLimit(mediaType: NmeshMediaType): number {
  if (mediaType === "application/json") return NMESH_JSON_MAX_BYTES;
  if (mediaType === "text/javascript" || mediaType === "application/wasm")
    return NMESH_CODE_MAX_BYTES;
  return NMESH_IMAGE_MAX_BYTES;
}

function packageIdentity(value: unknown): NmeshPackageIdentity {
  if (!record(value)) fail("package must be an object");
  keys(value, ["id", "version", "kind"], ["title"]);
  if (
    value.kind !== "application" &&
    value.kind !== "lib" &&
    value.kind !== "assets" &&
    value.kind !== "template"
  )
    fail("package.kind is unsupported");
  const result: NmeshPackageIdentity = {
    id: id(value.id, "package.id"),
    version: version(value.version, "package.version"),
    kind: value.kind
  };
  return Object.freeze(
    Object.hasOwn(value, "title")
      ? {
          ...result,
          title: text(value.title, "package.title", NMESH_MAX_TITLE_BYTES)
        }
      : result
  );
}

function dependencies(
  value: unknown,
  pkg: NmeshPackageIdentity
): NmeshAuthorManifest["dependencies"] {
  if (!record(value)) fail("dependencies must be an object");
  const specifiers = Object.keys(value).sort();
  if (specifiers.length > NMESH_MAX_DEPENDENCIES)
    fail(`dependencies cannot exceed ${NMESH_MAX_DEPENDENCIES} entries`);
  const result = Object.create(null) as Record<string, NmeshDependency>;
  for (const specifier of specifiers) {
    if (
      specifier.length > NMESH_MAX_SPECIFIER_BYTES ||
      !SPECIFIER.test(specifier) ||
      !isSafeJsonObjectKey(specifier)
    )
      fail(`invalid dependency import specifier ${specifier}`);
    const raw = value[specifier];
    const field = `dependencies.${specifier}`;
    if (!record(raw)) fail(`${field} must be an object`);
    keys(raw, ["id", "version"]);
    const dependency = {
      id: id(raw.id, `${field}.id`),
      version: version(raw.version, `${field}.version`)
    };
    if (dependency.id === pkg.id && dependency.version === pkg.version)
      fail(`${field} cannot target its own package coordinate`);
    result[specifier] = Object.freeze(dependency);
  }
  return Object.freeze(result);
}

function networkOrigin(value: unknown, field: string): string {
  const raw = text(value, field, NMESH_MAX_ORIGIN_BYTES);
  const error = `${field} must be a canonical HTTPS or local HTTP origin`;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    fail(error);
  }
  if (
    url.origin !== raw ||
    raw.includes("*") ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        (url.hostname === "localhost" || url.hostname === "127.0.0.1")
      ))
  )
    fail(error);
  return raw;
}

function permissions(value: unknown): NmeshPermissions {
  if (!record(value)) fail("permissions must be an object");
  keys(value, [], ["network", "userData"]);
  const result: { network?: readonly string[]; userData?: boolean } = {};
  if (Object.hasOwn(value, "network")) {
    if (
      !Array.isArray(value.network) ||
      value.network.length > NMESH_MAX_NETWORK_ORIGINS
    )
      fail(
        `permissions.network must have at most ${NMESH_MAX_NETWORK_ORIGINS} origins`
      );
    const origins = new Set<string>();
    for (const [index, item] of value.network.entries()) {
      const origin = networkOrigin(item, `permissions.network[${index}]`);
      if (origins.has(origin)) fail(`duplicate network origin ${origin}`);
      origins.add(origin);
    }
    result.network = Object.freeze([...origins].sort());
  }
  if (Object.hasOwn(value, "userData")) {
    if (typeof value.userData !== "boolean")
      fail("permissions.userData must be a boolean");
    result.userData = value.userData;
  }
  return Object.freeze(result);
}

function files(
  value: unknown,
  kind: NmeshPackageKind
): Readonly<Record<string, NmeshFile>> {
  if (!record(value)) fail("files must be an object");
  const paths = Object.keys(value).sort();
  if (paths.length < 1 || paths.length > NMESH_MAX_FILES)
    fail(`files must contain between 1 and ${NMESH_MAX_FILES} entries`);
  let total = 0;
  const folded = new Set<string>();
  const result = Object.create(null) as Record<string, NmeshFile>;
  for (const path of paths) {
    const mediaType = payloadMediaType(path, kind);
    const caseKey = path.toLowerCase();
    if (folded.has(caseKey)) fail(`case-colliding file path ${path}`);
    folded.add(caseKey);
    const raw = value[path];
    if (!record(raw)) fail(`files.${path} must be an object`);
    keys(raw, ["sha256", "bytes", "mediaType"]);
    if (
      typeof raw.sha256 !== "string" ||
      !/^sha256:[0-9a-f]{64}$/.test(raw.sha256)
    )
      fail(`files.${path}.sha256 is invalid`);
    if (raw.mediaType !== mediaType)
      fail(`files.${path}.mediaType does not match its path`);
    const maximum = mediaByteLimit(mediaType);
    if (
      !Number.isSafeInteger(raw.bytes) ||
      (raw.bytes as number) < 1 ||
      (raw.bytes as number) > maximum
    )
      fail(`files.${path}.bytes exceeds its media size quota`);
    total += raw.bytes as number;
    if (total > NMESH_MAX_PAYLOAD_BYTES)
      fail("files exceed the package size quota");
    result[path] = Object.freeze({
      sha256: raw.sha256 as Sha256Digest,
      bytes: raw.bytes as number,
      mediaType
    });
  }
  return Object.freeze(result);
}

function manifestObject(value: unknown): Record<string, unknown> {
  if (!record(value)) fail("root must be an object");
  if (value.formatVersion !== NMESH_FORMAT_VERSION)
    fail("unsupported format version; expected 2");
  return value;
}

function authorManifest(value: Record<string, unknown>): NmeshAuthorManifest {
  const pkg = packageIdentity(value.package);
  const entry = value.entry;
  if (
    pkg.kind === "assets"
      ? entry !== "data.json"
      : entry !== "main.js" && entry !== "main.wasm"
  )
    fail(`invalid entry for ${pkg.kind} package`);
  const manifest: {
    -readonly [K in keyof NmeshAuthorManifest]: NmeshAuthorManifest[K];
  } = {
    formatVersion: NMESH_FORMAT_VERSION,
    package: pkg,
    entry: entry as NmeshEntry,
    dependencies: dependencies(value.dependencies, pkg)
  };
  if (pkg.kind === "application") {
    if (
      !Number.isSafeInteger(value.abi) ||
      (value.abi as number) < 1 ||
      (value.abi as number) > NMESH_MAX_ABI
    )
      fail(`abi must be an integer between 1 and ${NMESH_MAX_ABI}`);
    manifest.abi = value.abi as number;
  } else if (Object.hasOwn(value, "abi")) {
    fail(`abi is only allowed for application packages`);
  }
  if (Object.hasOwn(value, "permissions"))
    manifest.permissions = permissions(value.permissions);
  if (Object.hasOwn(value, "settings")) {
    if (
      pkg.kind === "assets" ||
      (pkg.kind !== "application" && entry === "main.wasm")
    )
      fail(`settings are not allowed for this ${pkg.kind} package`);
    manifest.settings = validateNmeshSettings(value.settings);
  }
  return manifest;
}

export function validateNmeshAuthorManifest(
  value: unknown
): NmeshAuthorManifest {
  const root = manifestObject(value);
  keys(root, AUTHOR_FIELDS, OPTIONAL_FIELDS);
  return Object.freeze(authorManifest(root));
}

export function completeNmeshManifest(
  author: NmeshAuthorManifest,
  value: unknown
): NmeshManifest {
  const fs = files(value, author.package.kind);
  if (!Object.hasOwn(fs, author.entry))
    fail(`entry ${author.entry} does not reference a listed file`);
  if (author.settings) checkSettingDefaultFiles(author.settings, fs);
  return Object.freeze({ ...author, files: fs });
}

export function validateNmeshManifest(value: unknown): NmeshManifest {
  const root = manifestObject(value);
  keys(root, [...AUTHOR_FIELDS, "files"], OPTIONAL_FIELDS);
  return completeNmeshManifest(authorManifest(root), root.files);
}

export function computeValidatedPackageDigest(
  manifest: NmeshManifest
): Sha256Digest {
  const payloads = Object.entries(manifest.files)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([path, file]) => ({ path, bytes: file.bytes, sha256: file.sha256 }));
  return canonicalHash({ domain: PACKAGE_DIGEST_DOMAIN, manifest, payloads });
}

export function computePackageDigest(manifest: NmeshManifest): Sha256Digest {
  return computeValidatedPackageDigest(validateNmeshManifest(manifest));
}
