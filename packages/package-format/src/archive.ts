import { sniffImage } from "./images.js";
import {
  ARCHIVE_MANIFEST_FILE,
  computeValidatedPackageDigest,
  NMESH_JSON_MAX_BYTES,
  NMESH_MANIFEST_MAX_BYTES,
  validateNmeshManifest
} from "./manifest.js";
import { parseStrictJson } from "./strict-json.js";
import { sha256Async } from "./sha256.js";
import type {
  JsonValue,
  NmeshImageMetadata,
  ValidateNmeshArchiveOptions,
  ValidatedNmeshPackage
} from "./types.js";
import { readStrictZip, ZIP_LIMITS } from "./zip.js";

export const NMESH_ARCHIVE_MAX_BYTES = ZIP_LIMITS.compressedBytes;

const jsDecoder = new TextDecoder("utf-8", { fatal: true });
const wasmHeader = [0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0];

function fail(message: string): never {
  throw new Error(`Invalid nmesh archive: ${message}`);
}

function assertJavaScript(bytes: Uint8Array, path: string): void {
  try {
    jsDecoder.decode(bytes);
  } catch {
    fail(`JavaScript is not valid UTF-8: ${path}`);
  }
}

function assertWasm(bytes: Uint8Array, path: string): void {
  if (wasmHeader.some((byte, index) => bytes[index] !== byte))
    fail(`WebAssembly magic or version is invalid: ${path}`);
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
  const manifestEntry = zip.find(entry => entry.path === ARCHIVE_MANIFEST_FILE);
  if (!manifestEntry) fail(`${ARCHIVE_MANIFEST_FILE} is missing`);
  if (manifestEntry.bytes.byteLength > NMESH_MANIFEST_MAX_BYTES)
    fail(`${ARCHIVE_MANIFEST_FILE} byte quota exceeded`);
  const manifest = validateNmeshManifest(
    parseStrictJson(manifestEntry.bytes, {
      maxBytes: NMESH_MANIFEST_MAX_BYTES,
      maxDepth: 32,
      maxItems: 10_000
    })
  );
  const byPath = new Map(zip.map(entry => [entry.path, entry.bytes]));
  byPath.delete(ARCHIVE_MANIFEST_FILE);
  if (byPath.size !== Object.keys(manifest.files).length)
    fail("archive file count does not match its manifest");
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
  for (const [path, declared] of Object.entries(manifest.files)) {
    options.signal?.throwIfAborted();
    const content = byPath.get(path);
    if (!content) fail(`listed entry is missing: ${path}`);
    if (content.byteLength !== declared.bytes)
      fail(`file byte length mismatch: ${path}`);
    if ((await sha256Async(content)) !== declared.sha256)
      fail(`file SHA-256 mismatch: ${path}`);

    switch (declared.mediaType) {
      case "application/json":
        payloads[path] = parseStrictJson(content, {
          maxBytes: NMESH_JSON_MAX_BYTES
        });
        break;
      case "text/javascript":
        assertJavaScript(content, path);
        break;
      case "application/wasm":
        assertWasm(content, path);
        break;
      default:
        images[path] = sniffImage(content, declared.mediaType);
    }
    // Typed arrays themselves are mutable. Preserve the validated bytes behind
    // the readonly entry map and give every caller an independent snapshot.
    Object.defineProperty(entries, path, {
      enumerable: true,
      get: () => Uint8Array.from(content)
    });
  }
  for (const [name, spec] of Object.entries(manifest.settings ?? {})) {
    if (spec.type !== "image" || spec.default === undefined) continue;
    const image = images[spec.default];
    if (!image || image.width > spec.maxWidth || image.height > spec.maxHeight)
      fail(`setting ${name} default image exceeds its maximum dimensions`);
  }
  options.signal?.throwIfAborted();
  return Object.freeze({
    manifest,
    archiveDigest,
    packageDigest: computeValidatedPackageDigest(manifest),
    entries: Object.freeze(entries),
    payloads: Object.freeze(payloads),
    images: Object.freeze(images)
  });
}
