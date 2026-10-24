import { realpathSync } from "node:fs";
import { lstat, mkdir, open, readdir, writeFile } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { NMESH_ARCHIVE_MAX_BYTES, validateNmeshArchive } from "./archive.js";
import {
  expectedMediaType,
  NMESH_IMAGE_MAX_BYTES,
  NMESH_JSON_MAX_BYTES,
  NMESH_MANIFEST_MAX_BYTES,
  NMESH_MAX_FILES,
  NMESH_MAX_PAYLOAD_BYTES
} from "./manifest.js";
import { packNmesh } from "./pack.js";
import { parseStrictJson } from "./strict-json.js";
import type { NmeshAuthorManifest, ValidatedNmeshPackage } from "./types.js";

function usage(): never {
  throw new Error(
    "Usage: meshwork-nmesh pack SOURCE_DIR --output FILE.nmesh --json\n       meshwork-nmesh validate FILE.nmesh --json"
  );
}
function summary(
  result: ValidatedNmeshPackage,
  byteCount: number,
  outputPath: string
) {
  return {
    coordinate: `${result.manifest.package.id}@${result.manifest.package.version}`,
    kind: result.manifest.package.kind,
    byteCount,
    packageDigest: result.packageDigest,
    archiveDigest: result.archiveDigest,
    outputPath
  };
}
interface AuthoredFile {
  readonly absolute: string;
  readonly logical: string;
  readonly size: number;
}

async function assertSourceDirectory(path: string): Promise<void> {
  const status = await lstat(path);
  if (status.isSymbolicLink())
    throw new Error(`Symbolic links are forbidden: ${path}`);
  if (!status.isDirectory())
    throw new Error(`Package source is not a directory: ${path}`);
}

async function readBoundedRegularFile(
  path: string,
  maxBytes: number,
  logical: string
): Promise<Uint8Array> {
  const pathStatus = await lstat(path);
  if (pathStatus.isSymbolicLink())
    throw new Error(`Symbolic links are forbidden: ${logical}`);
  if (!pathStatus.isFile())
    throw new Error(`Unsupported filesystem entry: ${logical}`);
  const handle = await open(path, "r");
  try {
    const status = await handle.stat();
    if (
      !status.isFile() ||
      status.dev !== pathStatus.dev ||
      status.ino !== pathStatus.ino
    )
      throw new Error(`Filesystem entry changed while opening: ${logical}`);
    if (
      !Number.isSafeInteger(status.size) ||
      status.size < 0 ||
      status.size > maxBytes
    )
      throw new Error(`File byte quota exceeded: ${logical}`);
    const bytes = new Uint8Array(status.size);
    let offset = 0;
    while (offset < bytes.byteLength) {
      const { bytesRead } = await handle.read(
        bytes,
        offset,
        bytes.byteLength - offset,
        offset
      );
      if (bytesRead === 0)
        throw new Error(`Filesystem entry changed while reading: ${logical}`);
      offset += bytesRead;
    }
    const probe = new Uint8Array(1);
    if ((await handle.read(probe, 0, 1, offset)).bytesRead !== 0)
      throw new Error(`Filesystem entry changed while reading: ${logical}`);
    return bytes;
  } finally {
    await handle.close();
  }
}

async function discoverAuthoredFiles(
  directory: string,
  current = directory,
  result: AuthoredFile[] = []
): Promise<AuthoredFile[]> {
  const names = await readdir(current, { withFileTypes: true });
  names.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of names) {
    const absolute = resolve(current, entry.name);
    const logical = relative(directory, absolute).split(sep).join("/");
    const status = await lstat(absolute);
    if (status.isSymbolicLink())
      throw new Error(`Symbolic links are forbidden: ${logical}`);
    if (status.isDirectory())
      await discoverAuthoredFiles(directory, absolute, result);
    else if (status.isFile() && logical !== "nmesh.json")
      result.push({ absolute, logical, size: status.size });
    else if (!status.isFile())
      throw new Error(`Unsupported filesystem entry: ${logical}`);
  }
  return result;
}

async function collect(directory: string): Promise<Record<string, Uint8Array>> {
  const discovered = await discoverAuthoredFiles(directory);
  discovered.sort((a, b) =>
    a.logical < b.logical ? -1 : a.logical > b.logical ? 1 : 0
  );
  if (discovered.length > NMESH_MAX_FILES)
    throw new Error(`Authored file count exceeds ${NMESH_MAX_FILES}`);
  let discoveredTotal = 0;
  for (const file of discovered) {
    if (!Number.isSafeInteger(file.size) || file.size < 0)
      throw new Error(`Invalid file size: ${file.logical}`);
    discoveredTotal += file.size;
    if (discoveredTotal > NMESH_MAX_PAYLOAD_BYTES)
      throw new Error("Authored payload byte quota exceeded");
    const mediaType = expectedMediaType(file.logical);
    const maxBytes =
      mediaType === "application/json"
        ? NMESH_JSON_MAX_BYTES
        : mediaType === "image/png" || mediaType === "image/webp"
          ? NMESH_IMAGE_MAX_BYTES
          : NMESH_MAX_PAYLOAD_BYTES;
    if (file.size > maxBytes)
      throw new Error(`File byte quota exceeded: ${file.logical}`);
  }
  const result = Object.create(null) as Record<string, Uint8Array>;
  let materializedTotal = 0;
  for (const file of discovered) {
    const mediaType = expectedMediaType(file.logical);
    const mediaMaxBytes =
      mediaType === "application/json"
        ? NMESH_JSON_MAX_BYTES
        : mediaType === "image/png" || mediaType === "image/webp"
          ? NMESH_IMAGE_MAX_BYTES
          : NMESH_MAX_PAYLOAD_BYTES;
    const bytes = await readBoundedRegularFile(
      file.absolute,
      Math.min(mediaMaxBytes, NMESH_MAX_PAYLOAD_BYTES - materializedTotal),
      file.logical
    );
    materializedTotal += bytes.byteLength;
    result[file.logical] = bytes;
  }
  return result;
}

export async function main(argv = process.argv.slice(2)): Promise<void> {
  const [command, target, ...rest] = argv;
  if (!command || !target) usage();
  if (command === "pack") {
    if (
      rest.length !== 3 ||
      rest[0] !== "--output" ||
      !rest[1] ||
      rest[2] !== "--json"
    )
      usage();
    const source = resolve(target);
    await assertSourceDirectory(source);
    const outputPath = resolve(rest[1]);
    const descriptor = await readBoundedRegularFile(
      resolve(source, "nmesh.json"),
      NMESH_MANIFEST_MAX_BYTES,
      "nmesh.json"
    );
    const manifest = parseStrictJson(descriptor, {
      maxBytes: NMESH_MANIFEST_MAX_BYTES,
      maxDepth: 32,
      maxItems: 10_000
    }) as unknown as NmeshAuthorManifest;
    const packed = await packNmesh({ manifest, files: await collect(source) });
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, packed.bytes);
    const validated = await validateNmeshArchive(packed.bytes);
    process.stdout.write(
      `${JSON.stringify(summary(validated, packed.bytes.byteLength, outputPath))}\n`
    );
    return;
  }
  if (command === "validate") {
    if (rest.length !== 1 || rest[0] !== "--json") usage();
    const outputPath = resolve(target);
    const bytes = await readBoundedRegularFile(
      outputPath,
      NMESH_ARCHIVE_MAX_BYTES,
      outputPath
    );
    const validated = await validateNmeshArchive(bytes);
    process.stdout.write(
      `${JSON.stringify(summary(validated, bytes.byteLength, outputPath))}\n`
    );
    return;
  }
  usage();
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(entry);
  } catch {
    return false;
  }
}

if (isMainModule())
  main().catch((error: unknown) => {
    process.stderr.write(
      `meshwork-nmesh: ${error instanceof Error ? error.message : String(error)}\n`
    );
    process.exitCode = 1;
  });
