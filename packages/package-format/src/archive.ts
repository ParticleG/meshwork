import { deepFreeze } from "./canonical.js";
import { sniffImage } from "./images.js";
import {
  computeValidatedPackageDigest,
  validateNmeshManifest
} from "./manifest.js";
import { parseStrictJson } from "./strict-json.js";
import { sha256Async } from "./sha256.js";
import type {
  JsonValue,
  NmeshImageMetadata,
  NmeshManifest,
  NmeshMediaType,
  ValidateNmeshArchiveOptions,
  ValidatedNmeshPackage
} from "./types.js";
import { readStrictZip } from "./zip.js";

export const NMESH_ARCHIVE_MAX_BYTES = 32 * 1024 * 1024;

const FORBIDDEN: Readonly<Record<string, true>> = Object.freeze({
  ".zip": true,
  ".nmesh": true,
  ".tar": true,
  ".gz": true,
  ".tgz": true,
  ".bz2": true,
  ".xz": true,
  ".7z": true,
  ".rar": true,
  ".jar": true,
  ".war": true,
  ".apk": true,
  ".js": true,
  ".mjs": true,
  ".cjs": true,
  ".ts": true,
  ".tsx": true,
  ".jsx": true,
  ".wasm": true,
  ".html": true,
  ".htm": true
});
function fail(message: string): never {
  throw new Error(`Invalid nmesh archive: ${message}`);
}
function extension(path: string): string {
  const slash = path.lastIndexOf("/");
  const dot = path.lastIndexOf(".");
  return dot > slash ? path.slice(dot).toLowerCase() : "";
}
function expected(media: NmeshMediaType): string {
  return media === "application/json"
    ? ".json"
    : media === "image/png"
      ? ".png"
      : ".webp";
}
function root(manifest: NmeshManifest): string {
  return manifest.package.kind === "resource"
    ? "resources"
    : manifest.package.kind;
}

export async function validateNmeshArchive(
  bytes: Uint8Array,
  options: ValidateNmeshArchiveOptions = {}
): Promise<ValidatedNmeshPackage> {
  options.signal?.throwIfAborted();
  if (!(bytes instanceof Uint8Array))
    throw new TypeError("archive bytes must be a Uint8Array");
  if (bytes.byteLength > NMESH_ARCHIVE_MAX_BYTES)
    fail("raw archive byte quota exceeded");
  const archive = Uint8Array.from(bytes);
  const archiveDigest = await sha256Async(archive);
  const zip = readStrictZip(archive, options.signal);
  const manifestEntry = zip.find(entry => entry.path === "manifest.json");
  if (!manifestEntry) fail("manifest.json is missing");
  if (manifestEntry.bytes.byteLength > 256 * 1024)
    fail("manifest.json byte quota exceeded");
  const manifest = validateNmeshManifest(
    parseStrictJson(manifestEntry.bytes, {
      maxBytes: 256 * 1024,
      maxDepth: 32,
      maxItems: 10_000
    })
  );
  const paths = Object.keys(manifest.files).sort();
  if (zip.length !== paths.length + 1)
    fail("archive contains an unlisted entry");
  const byPath = new Map(zip.map(entry => [entry.path, entry]));
  const entries: Record<string, Uint8Array> = Object.create(null) as Record<
    string,
    Uint8Array
  >;
  const payloads: Record<string, JsonValue> = Object.create(null) as Record<
    string,
    JsonValue
  >;
  const images: Record<string, NmeshImageMetadata> = Object.create(
    null
  ) as Record<string, NmeshImageMetadata>;
  for (const path of paths) {
    options.signal?.throwIfAborted();
    const declared = manifest.files[path];
    const entry = byPath.get(path);
    if (!declared || !entry) fail(`listed entry is missing: ${path}`);
    if (!path.startsWith(`${root(manifest)}/`))
      fail(`entry has an unknown top-level directory: ${path}`);
    const suffix = extension(path);
    if (FORBIDDEN[suffix]) fail(`forbidden content path: ${path}`);
    if (suffix !== expected(declared.mediaType))
      fail(`file extension and media type disagree: ${path}`);
    if (entry.bytes.byteLength !== declared.bytes)
      fail(`file byte length mismatch: ${path}`);
    if ((await sha256Async(entry.bytes)) !== declared.sha256)
      fail(`file SHA-256 mismatch: ${path}`);
    const stable = Uint8Array.from(entry.bytes);
    entries[path] = stable;
    if (declared.mediaType === "application/json")
      payloads[path] = parseStrictJson(stable, {
        maxBytes: 1024 * 1024,
        maxDepth: 32,
        maxItems: 50_000
      });
    else images[path] = sniffImage(stable, declared.mediaType);
  }
  for (const entry of zip)
    if (
      entry.path !== "manifest.json" &&
      !Object.hasOwn(manifest.files, entry.path)
    )
      fail(`unlisted entry: ${entry.path}`);
  return deepFreeze({
    manifest,
    archiveDigest,
    packageDigest: computeValidatedPackageDigest(manifest),
    entries: Object.freeze(entries),
    payloads: Object.freeze(payloads),
    images: Object.freeze(images)
  });
}
