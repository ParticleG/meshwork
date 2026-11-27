import { canonicalHash } from "@meshwork/core";
import {
  NMESH_ARCHIVE_MAX_BYTES,
  resolvePackages,
  validateNmeshArchive,
  type ValidatedNmeshPackage
} from "@meshwork/package-format";
import { createBroker, type Grants } from "./capabilities";
import { createGuest } from "./engine/client";
import {
  createGameSession,
  type GameSession,
  type SessionRecord,
  type StoredRecord
} from "./session";
import * as storage from "./storage";
export type { Grants } from "./capabilities";
export type { ValidatedNmeshPackage } from "@meshwork/package-format";
export type { Action, Cell, Frame, ImageRef, Input, Scene } from "./scene";
export type { GameSession, StoredRecord } from "./session";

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
export async function installFiles(files: File[]): Promise<void> {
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
async function launch(
  id: string,
  version: string,
  seed: number,
  grants: Grants,
  record?: SessionRecord
): Promise<GameSession> {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new Error("Seed must be an unsigned 32-bit integer");
  const installed = await listPackages();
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
  const namespace = canonicalHash({ root: root.packageDigest, pins });
  if (record && canonicalHash(record.pins) !== canonicalHash(pins))
    throw new Error("Record requires a different package graph");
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
  return launch(record.packageId, record.version, record.seed, grants, record);
}
