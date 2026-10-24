import { deflateSync, zipSync, type Zippable } from "fflate";
import { validateNmeshArchive } from "./archive.js";
import { sha256Async } from "./sha256.js";
import { expectedMediaType, validateNmeshManifest } from "./manifest.js";
import { parseStrictJson } from "./strict-json.js";
import { ZIP_LIMITS } from "./zip.js";
import type {
  NmeshAuthorManifest,
  NmeshFile,
  PackNmeshInput,
  PackedNmesh
} from "./types.js";

function fail(message: string): never {
  throw new TypeError(`Invalid .nmesh author input: ${message}`);
}
function zipEntry(
  bytes: Uint8Array
): Uint8Array | [Uint8Array, { readonly level: 0 }] {
  const compressedBytes = deflateSync(bytes, { level: 9 }).byteLength;
  return bytes.byteLength > compressedBytes * ZIP_LIMITS.expansionRatio
    ? [bytes, { level: 0 }]
    : bytes;
}
function authorKeys(manifest: NmeshAuthorManifest): void {
  if (
    typeof manifest !== "object" ||
    manifest === null ||
    Array.isArray(manifest)
  )
    fail("manifest must be an object");
  const common = [
    "formatVersion",
    "apiVersion",
    "coreSemanticsVersion",
    "package",
    "compatibility",
    "dependencies"
  ];
  const kind = manifest.package?.kind;
  const allowed = new Set([
    ...common,
    kind === "game"
      ? "game"
      : kind === "rules"
        ? "rules"
        : kind === "resource"
          ? "resource"
          : ""
  ]);
  for (const key of Object.keys(manifest))
    if (!allowed.has(key)) fail(`unknown author manifest field ${key}`);
  for (const key of common)
    if (!Object.hasOwn(manifest, key))
      fail(`missing author manifest field ${key}`);
  if (kind !== "game" && kind !== "rules" && kind !== "resource")
    fail("package.kind is unsupported");
  if (!Object.hasOwn(manifest, kind))
    fail(`missing author manifest field ${kind}`);
}

export async function packNmesh(input: PackNmeshInput): Promise<PackedNmesh> {
  if (typeof input !== "object" || input === null || Array.isArray(input))
    fail("input must be an object");
  if (
    !Object.hasOwn(input, "manifest") ||
    !Object.hasOwn(input, "files") ||
    Object.keys(input).some(key => key !== "manifest" && key !== "files")
  )
    fail("input must contain exactly manifest and files");
  authorKeys(input.manifest);
  let manifestSnapshot: NmeshAuthorManifest;
  try {
    manifestSnapshot = structuredClone(input.manifest);
  } catch {
    fail("manifest must contain cloneable data");
  }
  if (
    typeof input.files !== "object" ||
    input.files === null ||
    Array.isArray(input.files)
  )
    fail("files must be a record");
  const snapshots: Record<string, Uint8Array> = Object.create(null) as Record<
    string,
    Uint8Array
  >;
  for (const [path, value] of Object.entries(input.files)) {
    if (!(value instanceof Uint8Array))
      fail(`file ${path} must be a Uint8Array`);
    snapshots[path] = Uint8Array.from(value);
  }
  const metadata: Record<string, NmeshFile> = Object.create(null) as Record<
    string,
    NmeshFile
  >;
  for (const path of Object.keys(snapshots).sort()) {
    const mediaType = expectedMediaType(path);
    if (mediaType === null)
      fail(`file ${path} has forbidden or unsupported content type`);
    const bytes = snapshots[path]!;
    if (bytes.byteLength === 0) fail(`file ${path} is empty`);
    if (mediaType === "application/json")
      parseStrictJson(bytes, {
        maxBytes: 1024 * 1024,
        maxDepth: 32,
        maxItems: 50_000
      });
    metadata[path] = Object.freeze({
      sha256: await sha256Async(bytes),
      bytes: bytes.byteLength,
      mediaType
    });
  }
  const completed = { ...manifestSnapshot, files: metadata };
  const manifest = validateNmeshManifest(completed);
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
  const entries: Zippable = Object.create(null) as Zippable;
  entries["manifest.json"] = zipEntry(manifestBytes);
  for (const path of Object.keys(snapshots).sort())
    entries[path] = zipEntry(snapshots[path]!);
  const archive = zipSync(entries, {
    level: 9,
    mtime: new Date(2000, 0, 1, 0, 0, 0)
  });
  const validated = await validateNmeshArchive(archive);
  return Object.freeze({
    bytes: Uint8Array.from(archive),
    manifest: validated.manifest,
    packageDigest: validated.packageDigest,
    archiveDigest: validated.archiveDigest
  });
}
