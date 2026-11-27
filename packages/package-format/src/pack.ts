import { validateNmeshArchive } from "./archive.js";
import {
  ARCHIVE_MANIFEST_FILE,
  completeNmeshManifest,
  mediaByteLimit,
  NMESH_MANIFEST_MAX_BYTES,
  NMESH_MAX_FILES,
  NMESH_MAX_PAYLOAD_BYTES,
  payloadMediaType,
  validateNmeshAuthorManifest
} from "./manifest.js";
import { sha256Async } from "./sha256.js";
import type {
  NmeshFile,
  NmeshMediaType,
  PackNmeshInput,
  PackedNmesh
} from "./types.js";
import { writeStrictZip } from "./zip.js";

function fail(message: string): never {
  throw new TypeError(`Invalid .nmesh author input: ${message}`);
}

interface Payload {
  readonly path: string;
  readonly mediaType: NmeshMediaType;
  bytes: Uint8Array;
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
  const author = validateNmeshAuthorManifest(input.manifest);
  if (
    typeof input.files !== "object" ||
    input.files === null ||
    Array.isArray(input.files)
  )
    fail("files must be a record");
  const paths = Object.keys(input.files).sort();
  if (paths.length < 1 || paths.length > NMESH_MAX_FILES)
    fail(`files must contain between 1 and ${NMESH_MAX_FILES} entries`);
  if (!paths.includes(author.entry))
    fail(`entry ${author.entry} does not reference a listed file`);

  let total = 0;
  const payloads: Payload[] = paths.map(path => {
    const bytes = input.files[path];
    if (!(bytes instanceof Uint8Array))
      fail(`file ${path} must be a Uint8Array`);
    const mediaType = payloadMediaType(path, author.package.kind);
    if (bytes.byteLength === 0 || bytes.byteLength > mediaByteLimit(mediaType))
      fail(`file ${path} exceeds its media size quota or is empty`);
    total += bytes.byteLength;
    if (total > NMESH_MAX_PAYLOAD_BYTES)
      fail("files exceed the package size quota");
    return { path, mediaType, bytes };
  });
  for (const payload of payloads)
    payload.bytes = Uint8Array.from(payload.bytes);

  const metadata = Object.create(null) as Record<string, NmeshFile>;
  for (const { path, mediaType, bytes } of payloads)
    metadata[path] = {
      sha256: await sha256Async(bytes),
      bytes: bytes.byteLength,
      mediaType
    };
  const manifest = completeNmeshManifest(author, metadata);
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
  if (manifestBytes.byteLength > NMESH_MANIFEST_MAX_BYTES)
    fail(`${ARCHIVE_MANIFEST_FILE} byte quota exceeded`);
  const archive = writeStrictZip([
    { path: ARCHIVE_MANIFEST_FILE, bytes: manifestBytes },
    ...payloads
  ]);
  const validated = await validateNmeshArchive(archive);
  return Object.freeze({
    bytes: archive,
    manifest: validated.manifest,
    packageDigest: validated.packageDigest,
    archiveDigest: validated.archiveDigest
  });
}
