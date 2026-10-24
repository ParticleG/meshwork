import { canonicalHash, deepFreeze } from "./canonical.js";
import { isSafeJsonObjectKey } from "./strict-json.js";
import {
  CORE_SEMANTICS_VERSION,
  NMESH_FORMAT_VERSION,
  PACKAGE_DIGEST_DOMAIN,
  PLATFORM_API_VERSION,
  type NmeshDependency,
  type NmeshFile,
  type NmeshManifest,
  type NmeshMediaType,
  type NmeshPackageKind,
  type NmeshTopology,
  type Sha256Digest
} from "./types.js";

export const NMESH_MANIFEST_MAX_BYTES = 256 * 1024;
export const NMESH_JSON_MAX_BYTES = 1024 * 1024;
export const NMESH_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
export const NMESH_MAX_PAYLOAD_BYTES = 128 * 1024 * 1024;
export const NMESH_MAX_FILES = 255;
export const NMESH_MAX_PATH_BYTES = 240;
export const NMESH_MAX_PACKAGE_ID_BYTES = 128;
export const NMESH_MAX_TITLE_BYTES = 128;
export const NMESH_MAX_DESCRIPTION_BYTES = 1024;
const PACKAGE_ID = /^@[a-z0-9][a-z0-9_-]*\/[a-z0-9][a-z0-9_-]*$/;
const VERSION = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
const RANGE = /^\^?(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
const CONTRACT = /^@[a-z0-9][a-z0-9_-]*\/[a-z0-9][a-z0-9_-]*\/v[1-9][0-9]*$/;
const GAME_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const TOPOLOGIES = ["square", "hex", "graph"] as const;

function fail(message: string): never {
  throw new TypeError(`Invalid .nmesh manifest: ${message}`);
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function keys(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = []
): void {
  const allowed = new Set([...required, ...optional]);
  for (const key of Object.keys(value))
    if (!allowed.has(key)) fail(`unknown field ${key}`);
  for (const key of required)
    if (!Object.hasOwn(value, key)) fail(`missing field ${key}`);
}
function isWellFormedText(value: string): boolean {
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

function text(value: unknown, field: string, maximum: number): string {
  if (typeof value !== "string")
    fail(`${field} must be a string of at most ${maximum} UTF-8 bytes`);
  if (!isWellFormedText(value))
    fail(`${field} contains an unpaired UTF-16 surrogate`);
  if (new TextEncoder().encode(value).byteLength > maximum)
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
    new TextEncoder().encode(value).byteLength > NMESH_MAX_PATH_BYTES ||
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
function mediaFor(path: string): NmeshMediaType | null {
  if (path.endsWith(".json")) return "application/json";
  if (path.endsWith(".png")) return "image/png";
  if (path.endsWith(".webp")) return "image/webp";
  return null;
}

function packageIdentity(value: unknown) {
  if (!record(value)) fail("package must be an object");
  keys(value, ["id", "version", "kind"], ["title", "description"]);
  if (
    value.kind !== "game" &&
    value.kind !== "rules" &&
    value.kind !== "resource"
  )
    fail("package.kind is unsupported");
  const result: {
    id: string;
    version: string;
    kind: NmeshPackageKind;
    title?: string;
    description?: string;
  } = {
    id: id(value.id, "package.id"),
    version: version(value.version, "package.version"),
    kind: value.kind
  };
  if (Object.hasOwn(value, "title"))
    result.title = text(value.title, "package.title", NMESH_MAX_TITLE_BYTES);
  if (Object.hasOwn(value, "description"))
    result.description = text(
      value.description,
      "package.description",
      NMESH_MAX_DESCRIPTION_BYTES
    );
  return Object.freeze(result);
}
function compatibility(value: unknown) {
  if (!record(value)) fail("compatibility must be an object");
  keys(value, ["platformApi", "coreSemantics"]);
  if (
    value.platformApi !== ">=1 <2" ||
    !Array.isArray(value.coreSemantics) ||
    value.coreSemantics.length !== 1 ||
    value.coreSemantics[0] !== CORE_SEMANTICS_VERSION
  )
    fail("unsupported compatibility");
  return Object.freeze({
    platformApi: ">=1 <2" as const,
    coreSemantics: Object.freeze([2] as const)
  });
}
function dependencies(value: unknown): readonly NmeshDependency[] {
  if (!Array.isArray(value)) fail("dependencies must be an array");
  const seen = new Set<string>();
  return Object.freeze(
    value.map((item, index) => {
      if (!record(item)) fail(`dependencies[${index}] must be an object`);
      keys(item, ["id", "range", "role"]);
      const packageId = id(item.id, `dependencies[${index}].id`);
      if (seen.has(packageId)) fail(`duplicate dependency ${packageId}`);
      seen.add(packageId);
      if (
        typeof item.range !== "string" ||
        !RANGE.test(item.range) ||
        !item.range
          .replace(/^\^/, "")
          .split(".")
          .map(Number)
          .every(Number.isSafeInteger)
      )
        fail("dependency range must be exact or caret safe major.minor.patch");
      const rangeParts = item.range.replace(/^\^/, "").split(".").map(Number);
      if (
        item.range.startsWith("^") &&
        rangeParts.find(component => component > 0) === Number.MAX_SAFE_INTEGER
      )
        fail("dependency caret range exceeds the safe integer range");
      if (item.role !== "rules" && item.role !== "resource")
        fail(`dependencies[${index}].role is unsupported`);
      return Object.freeze({
        id: packageId,
        range: item.range,
        role: item.role
      });
    })
  );
}
function files(value: unknown): Readonly<Record<string, NmeshFile>> {
  if (!record(value)) fail("files must be an object");
  const entries = Object.entries(value);
  if (entries.length < 1 || entries.length > NMESH_MAX_FILES)
    fail(`files must contain between 1 and ${NMESH_MAX_FILES} entries`);
  let total = 0;
  const result: Record<string, NmeshFile> = {};
  for (const [rawPath, raw] of entries) {
    const path = normalizedPath(rawPath, `files.${rawPath}`);
    if (!record(raw)) fail(`files.${path} must be an object`);
    keys(raw, ["sha256", "bytes", "mediaType"]);
    if (
      typeof raw.sha256 !== "string" ||
      !/^sha256:[0-9a-f]{64}$/.test(raw.sha256)
    )
      fail(`files.${path}.sha256 is invalid`);
    const mediaType = mediaFor(path);
    if (mediaType === null || raw.mediaType !== mediaType)
      fail(`files.${path}.mediaType does not match its path`);
    const maximum =
      mediaType === "application/json"
        ? NMESH_JSON_MAX_BYTES
        : NMESH_IMAGE_MAX_BYTES;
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
function listed(
  value: unknown,
  field: string,
  fs: Readonly<Record<string, NmeshFile>>,
  allowed: readonly NmeshMediaType[]
): string {
  const path = normalizedPath(value, field);
  if (!fs[path] || !allowed.includes(fs[path].mediaType))
    fail(`${field} does not reference a listed compatible file`);
  return path;
}
function exhaustive(
  fs: Readonly<Record<string, NmeshFile>>,
  paths: readonly string[],
  message: string
): void {
  const set = new Set(paths);
  if (
    set.size !== paths.length ||
    set.size !== Object.keys(fs).length ||
    Object.keys(fs).some(path => !set.has(path))
  )
    fail(message);
}
function stringSet(
  value: unknown,
  field: string,
  validate: (item: unknown, field: string) => string
): readonly string[] {
  if (!Array.isArray(value)) fail(`${field} must be an array`);
  const seen = new Set<string>();
  return Object.freeze(
    value.map((item, index) => {
      const parsed = validate(item, `${field}[${index}]`);
      if (seen.has(parsed)) fail(`${field} contains duplicate ${parsed}`);
      seen.add(parsed);
      return parsed;
    })
  );
}

export function validateNmeshManifest(value: unknown): NmeshManifest {
  if (!record(value)) fail("root must be an object");
  keys(
    value,
    [
      "formatVersion",
      "apiVersion",
      "coreSemanticsVersion",
      "package",
      "compatibility",
      "dependencies",
      "files"
    ],
    ["game", "rules", "resource"]
  );
  if (
    value.formatVersion !== 1 ||
    value.apiVersion !== 1 ||
    value.coreSemanticsVersion !== 2
  )
    fail("unsupported format/API/core-semantics version");
  const pkg = packageIdentity(value.package);
  const compat = compatibility(value.compatibility);
  const deps = dependencies(value.dependencies);
  if (deps.some(item => item.id === pkg.id))
    fail("packages cannot depend on themselves");
  const fs = files(value.files);
  const roots = ["game", "rules", "resource"].filter(key =>
    Object.hasOwn(value, key)
  );
  if (roots.length !== 1 || roots[0] !== pkg.kind)
    fail("exactly one kind object matching package.kind is required");
  for (const path of Object.keys(fs)) {
    const root = pkg.kind === "resource" ? "resources" : pkg.kind;
    if (!path.startsWith(`${root}/`))
      fail(`file ${path} is outside the ${root} root`);
  }
  const common = {
    formatVersion: NMESH_FORMAT_VERSION,
    apiVersion: PLATFORM_API_VERSION,
    coreSemanticsVersion: CORE_SEMANTICS_VERSION,
    package: pkg,
    compatibility: compat,
    dependencies: deps,
    files: fs
  };
  if (pkg.kind === "game") {
    if (!record(value.game)) fail("game must be an object");
    keys(value.game, [
      "gameId",
      "rules",
      "config",
      "topology",
      "defaultResources"
    ]);
    if (typeof value.game.gameId !== "string")
      fail("game.gameId must be a string");
    if (value.game.gameId.length > 64)
      fail("game.gameId must contain at most 64 characters");
    if (!GAME_ID.test(value.game.gameId))
      fail("game.gameId must use lowercase kebab-case");
    if (!TOPOLOGIES.includes(value.game.topology as NmeshTopology))
      fail("game.topology is unsupported");
    const rules = id(value.game.rules, "game.rules");
    const defaults = stringSet(
      value.game.defaultResources,
      "game.defaultResources",
      id
    );
    const rulesDeps = deps.filter(item => item.role === "rules");
    const resourceDeps = deps.filter(item => item.role === "resource");
    if (rulesDeps.length !== 1 || rulesDeps[0]?.id !== rules)
      fail("game must reference exactly one matching rules dependency");
    if (
      defaults.length !== resourceDeps.length ||
      !defaults.every(resourceId =>
        resourceDeps.some(item => item.id === resourceId)
      )
    )
      fail("game.defaultResources must match its resource dependencies");
    const config = listed(value.game.config, "game.config", fs, [
      "application/json"
    ]);
    exhaustive(
      fs,
      [config],
      "game.config must exhaustively reference every file"
    );
    return deepFreeze({
      ...common,
      package: { ...pkg, kind: "game" as const },
      game: {
        gameId: value.game.gameId,
        rules,
        config,
        topology: value.game.topology as NmeshTopology,
        defaultResources: defaults
      }
    });
  }
  if (pkg.kind === "rules") {
    if (!record(value.rules)) fail("rules must be an object");
    keys(value.rules, ["contract", "topologies", "defaults"]);
    if (deps.length !== 0) fail("rules packages cannot have dependencies");
    const contract = text(value.rules.contract, "rules.contract", 128);
    if (!CONTRACT.test(contract)) fail("rules.contract is invalid");
    const tops = stringSet(
      value.rules.topologies,
      "rules.topologies",
      (item, field) => {
        if (!TOPOLOGIES.includes(item as NmeshTopology))
          fail(`${field} is unsupported`);
        return item as string;
      }
    ) as readonly NmeshTopology[];
    if (
      tops.length === 0 ||
      !tops.every(
        (item, index) =>
          item === TOPOLOGIES.filter(t => tops.includes(t))[index]
      )
    )
      fail("rules.topologies must be a nonempty canonical subset");
    const defaults = listed(value.rules.defaults, "rules.defaults", fs, [
      "application/json"
    ]);
    exhaustive(
      fs,
      [defaults],
      "rules.defaults must exhaustively reference every file"
    );
    return deepFreeze({
      ...common,
      package: { ...pkg, kind: "rules" as const },
      rules: { contract, topologies: tops, defaults }
    });
  }
  if (!record(value.resource)) fail("resource must be an object");
  keys(value.resource, ["contracts", "assets", "locales"]);
  if (deps.length !== 0) fail("resource packages cannot have dependencies");
  const contracts = stringSet(
    value.resource.contracts,
    "resource.contracts",
    (item, field) => {
      const result = text(item, field, 128);
      if (!CONTRACT.test(result)) fail(`${field} is invalid`);
      return result;
    }
  );
  if (contracts.length === 0) fail("resource.contracts cannot be empty");
  const map = (
    raw: unknown,
    field: string,
    allowed: readonly NmeshMediaType[],
    pattern: RegExp
  ) => {
    if (!record(raw)) fail(`${field} must be an object`);
    const result: Record<string, string> = {};
    for (const [key, path] of Object.entries(raw)) {
      if (
        !pattern.test(key) ||
        !isSafeJsonObjectKey(key) ||
        new TextEncoder().encode(key).byteLength > 128
      )
        fail(`${field} has invalid key ${key}`);
      result[key] = listed(path, `${field}.${key}`, fs, allowed);
    }
    return Object.freeze(result);
  };
  const assets = map(
    value.resource.assets,
    "resource.assets",
    ["image/png", "image/webp"],
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/
  );
  const locales = map(
    value.resource.locales,
    "resource.locales",
    ["application/json"],
    /^[A-Za-z0-9][A-Za-z0-9_-]*$/
  );
  exhaustive(
    fs,
    [...Object.values(assets), ...Object.values(locales)],
    "resource maps must exhaustively reference every file"
  );
  return deepFreeze({
    ...common,
    package: { ...pkg, kind: "resource" as const },
    resource: { contracts, assets, locales }
  });
}

function hashValidatedManifest(manifest: NmeshManifest): Sha256Digest {
  const payloads = Object.entries(manifest.files)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([path, file]) => ({ path, bytes: file.bytes, sha256: file.sha256 }));
  return canonicalHash({ domain: PACKAGE_DIGEST_DOMAIN, manifest, payloads });
}

export function computePackageDigest(manifest: NmeshManifest): Sha256Digest {
  return hashValidatedManifest(validateNmeshManifest(manifest));
}

export function computeValidatedPackageDigest(
  manifest: NmeshManifest
): Sha256Digest {
  return hashValidatedManifest(manifest);
}

export function expectedMediaType(path: string): NmeshMediaType | null {
  return mediaFor(path);
}
