import { canonicalHash } from "@meshwork/core";
import {
  NMESH_ARCHIVE_MAX_BYTES,
  packNmesh,
  resolvePackages,
  validateNmeshArchive,
  type ValidatedNmeshPackage
} from "@meshwork/package-format";
import { createBroker, type Grants } from "./capabilities";
import { createGuest } from "./engine/client";
import { assertRecordRuntime, RECORD_RUNTIME } from "./engine/identity";
import {
  encodeRecord,
  MAX_RECORD_FILE_BYTES,
  readRecordFile,
  recordFile,
  RECORD_FILE_EXTENSION,
  type PortableRecord
} from "./record-file";
import {
  createGameSession,
  type GameSession,
  type Pin,
  type SessionRecord,
  type StoredRecord
} from "./session";
import * as storage from "./storage";
export type { Grants } from "./capabilities";
export type { ValidatedNmeshPackage } from "@meshwork/package-format";
export type { Action, Cell, Frame, ImageRef, Input, Scene } from "./scene";
export type { GameSession, StoredRecord } from "./session";
export { RECORD_FILE_EXTENSION } from "./record-file";

const catalogPath = "/assets/catalog/";
async function seedCatalog() {
  const response = await fetch(`${catalogPath}index.json`);
  if (response.status === 404) return; // A shell-only distribution has no bundled demos.
  if (!response.ok)
    throw new Error("The offline application catalog is unavailable");
  const names: unknown = await response.json();
  if (
    !Array.isArray(names) ||
    names.length > 256 ||
    !names.every(
      name => typeof name === "string" && /^[\w.+-]+\.nmesh$/.test(name)
    )
  )
    throw new Error("Invalid application catalog");
  const marker = canonicalHash(names);
  if (await storage.hasCatalogMarker(marker)) return;
  const packages = await Promise.all(
    names.map(async (name: string) => {
      const file = await fetch(catalogPath + name);
      if (!file.ok) throw new Error(`Missing catalog archive: ${name}`);
      return validateNmeshArchive(new Uint8Array(await file.arrayBuffer()));
    })
  );
  await storage.installArchives(packages, marker);
}
let seeded: Promise<void> | undefined;
// Reserve the catalog's coordinates before any user-supplied archive is committed.
async function ready() {
  seeded ??= seedCatalog().catch((error: unknown) => {
    seeded = undefined;
    throw error;
  });
  await seeded;
}
export async function listPackages(): Promise<ValidatedNmeshPackage[]> {
  await ready();
  return storage.listInstalled();
}
const MAX_INSTALL_BYTES = 128 * 1024 * 1024;
async function readArchives(
  files: readonly Blob[]
): Promise<ValidatedNmeshPackage[]> {
  if (
    !files.length ||
    files.length > 256 ||
    files.some(f => f.size > NMESH_ARCHIVE_MAX_BYTES) ||
    files.reduce((n, f) => n + f.size, 0) > MAX_INSTALL_BYTES
  )
    throw new Error("Archive selection exceeds the installation limits");
  const packages: ValidatedNmeshPackage[] = [];
  let expandedBytes = 0;
  for (const f of files) {
    const pkg = await validateNmeshArchive(
      new Uint8Array(await f.arrayBuffer())
    );
    for (const file of Object.values(pkg.manifest.files))
      expandedBytes += file.bytes;
    if (expandedBytes > MAX_INSTALL_BYTES)
      throw new Error("Expanded installation exceeds 128 MiB");
    packages.push(pkg);
  }
  return packages;
}
export async function installFiles(files: File[]): Promise<void> {
  const packages = await readArchives(files);
  await ready();
  await storage.installArchives(packages);
}
export async function removePackage(
  id: string,
  version: string
): Promise<void> {
  await storage.deleteInstalled(id, version);
}
export async function listRecords(): Promise<StoredRecord[]> {
  return (await storage.getEntries()).map(
    ({ id, title, kind, createdAt, packageId, version }) => ({
      id,
      title,
      kind,
      createdAt,
      packageId,
      version
    })
  );
}
export const removeRecord = storage.deleteEntry;

function resolveApplication(
  id: string,
  version: string,
  installed: readonly ValidatedNmeshPackage[],
  expected?: readonly Pin[]
) {
  if (expected) {
    const available = new Map(
      installed.map(p => [
        `${p.manifest.package.id}@${p.manifest.package.version}`,
        p.packageDigest
      ])
    );
    const missing = expected.filter(
      pin => available.get(`${pin.id}@${pin.version}`) !== pin.digest
    );
    if (missing.length)
      throw new Error(
        `Missing or mismatched record packages: ${missing
          .map(pin => `${pin.id}@${pin.version} (${pin.digest})`)
          .join(", ")}`
      );
  }
  const root = installed.find(
    p => p.manifest.package.id === id && p.manifest.package.version === version
  );
  if (!root || root.manifest.package.kind !== "application")
    throw new Error("Application is not installed");
  const graph = resolvePackages(root, installed);
  const pins = graph.map(p => ({
    id: p.manifest.package.id,
    version: p.manifest.package.version,
    digest: p.packageDigest
  }));
  if (
    expected &&
    (expected.length !== pins.length ||
      pins.some((pin, i) => {
        const item = expected[i];
        return (
          pin.id !== item?.id ||
          pin.version !== item.version ||
          pin.digest !== item.digest
        );
      }))
  )
    throw new Error("Record requires a different package graph");
  return { root, graph, pins };
}

async function verifyTranscript(
  record: SessionRecord,
  application: ReturnType<typeof resolveApplication>
): Promise<void> {
  const { root, graph } = application;
  const deadline = AbortSignal.timeout(60_000);
  const session = await createGameSession({
    ...application,
    guest: await createGuest(graph, root),
    seed: record.seed,
    controller: new AbortController(),
    record: { ...record, kind: "replay" },
    execute() {
      throw new Error("Record verification cannot run host effects");
    },
    persist() {
      throw new Error("Record verification cannot write records");
    }
  });
  try {
    while (session.position < session.length) {
      if (deadline.aborted) throw new Error("Record verification timed out");
      await session.next();
    }
    if (deadline.aborted) throw new Error("Record verification timed out");
  } finally {
    session.close();
  }
}

export async function exportRecord(
  id: string,
  includePackages: boolean
): Promise<File> {
  const stored = await storage.readEntry(id);
  const {
    guestAbiVersion,
    engineIdentity,
    id: recordId,
    title: _title,
    ...transcript
  } = stored;
  const legacy = guestAbiVersion === undefined && engineIdentity === undefined;
  if (!legacy) assertRecordRuntime(stored);
  const portable: PortableRecord = { ...RECORD_RUNTIME, ...transcript };
  const bytes = encodeRecord(portable);
  const archives: Uint8Array<ArrayBuffer>[] = [];
  if (legacy || includePackages) {
    const application = resolveApplication(
      stored.packageId,
      stored.version,
      await storage.listInstalled(),
      stored.pins
    );
    // Older local records did not identify their runtime. Stamp only a verified transcript.
    if (legacy) await verifyTranscript(stored, application);
    if (includePackages) {
      let packedBytes = 8 + bytes.byteLength;
      let expandedBytes = 0;
      for (const pkg of application.graph) {
        const { files, ...manifest } = pkg.manifest;
        for (const file of Object.values(files)) expandedBytes += file.bytes;
        if (expandedBytes > MAX_INSTALL_BYTES)
          throw new Error("Expanded bundle exceeds 128 MiB");
        const packed = await packNmesh({ manifest, files: pkg.entries });
        if (packed.packageDigest !== pkg.packageDigest)
          throw new Error("Repacked bundle does not match its record pin");
        packedBytes += 4 + packed.bytes.byteLength;
        if (packedBytes > MAX_RECORD_FILE_BYTES)
          throw new Error("Record bundle exceeds 128 MiB");
        // packNmesh's ZIP writer allocates an ArrayBuffer-backed Uint8Array.
        archives.push(packed.bytes as Uint8Array<ArrayBuffer>);
      }
    }
  }
  const app = stored.packageId.split("/")[1] ?? "meshwork";
  return recordFile(
    `${app}-${stored.kind}-${recordId}${RECORD_FILE_EXTENSION}`,
    bytes,
    archives
  );
}

export async function importRecord(file: File): Promise<void> {
  const { record, archives } = await readRecordFile(file);
  const bundled = archives.length ? await readArchives(archives) : undefined;
  await ready();
  const application = resolveApplication(
    record.packageId,
    record.version,
    bundled ?? (await storage.listInstalled()),
    record.pins
  );
  // No bundled archive is installed or visible until the complete transcript verifies.
  const local: SessionRecord = {
    ...record,
    id: crypto.randomUUID(),
    title: application.root.manifest.package.title ?? record.packageId
  };
  await verifyTranscript(local, application);
  await storage.putEntry(local, bundled);
}

async function launch(
  id: string,
  version: string,
  seed: number,
  grants: Grants,
  record?: SessionRecord
): Promise<GameSession> {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new Error("Seed must be an unsigned 32-bit integer");
  const { root, graph, pins } = resolveApplication(
    id,
    version,
    await listPackages(),
    record?.pins
  );
  const namespace = canonicalHash({ root: root.packageDigest, pins });
  const controller = new AbortController();
  const guest = await createGuest(graph, root);
  return createGameSession({
    guest,
    root,
    graph,
    pins,
    seed,
    controller,
    ...(record ? { record } : {}),
    execute: createBroker(
      root.manifest,
      grants,
      namespace,
      storage,
      controller.signal
    ),
    persist: storage.putEntry
  });
}
export function startGame(
  id: string,
  version: string,
  seed: number,
  grants: Grants
): Promise<GameSession> {
  return launch(id, version, seed, grants);
}
export async function openRecord(
  id: string,
  grants: Grants
): Promise<GameSession> {
  const record = await storage.readEntry(id);
  if (
    record.guestAbiVersion !== undefined ||
    record.engineIdentity !== undefined
  )
    assertRecordRuntime(record);
  return launch(record.packageId, record.version, record.seed, grants, record);
}
