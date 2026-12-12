import { assertJsonValue, type JsonValue } from "@meshwork/core";
import type { ValidatedNmeshPackage } from "@meshwork/package-format";
import type { InputProfile } from "../input/types";
import type { SessionRecord } from "./session";
import type { StoredSettingValue } from "./settings";

const DATABASE_NAME = "meshwork-runtime-v2";
const PACKAGES = "packages";
const RECORDS = "records";
const CATALOG_MARKERS = "catalog-markers";
const USER_DATA = "user-data";
const APP_SETTINGS = "app-settings";
const IDENTITY = "identity";
const REFERENCES = "references";
const IDENTITY_PATH = [
  "archive.manifest.package.id",
  "archive.manifest.package.version"
];
const MAX_USER_KEYS = 128;
const MAX_USER_KEY_BYTES = 128;
const MAX_USER_NAMESPACE_BYTES = 256 * 1024;
const USER_QUOTA_ERROR = `User data namespace limit exceeded (${MAX_USER_KEYS} keys or ${MAX_USER_NAMESPACE_BYTES} bytes)`;
const encoder = new TextEncoder();

type PackageIdentity = [id: string, version: string];
type PackageKey = [...PackageIdentity, digest: string];

interface PackageRow {
  archive: ValidatedNmeshPackage;
  references: PackageIdentity[];
}

interface RecordRow {
  record: SessionRecord;
  references: PackageIdentity[];
}

interface UserUsage {
  keySizes: Map<string, number>;
  bytes: number;
}

/** One application's user settings, shared by all of its versions. */
export type AppSettings = {
  /** Root application package id. */
  application: string;
  /** Values by package id, then setting key; they cover the application's dependencies too. */
  values: { [packageId: string]: { [key: string]: StoredSettingValue } };
  /** Absent until stored; defaults derive from the application's declared bindings. */
  input?: InputProfile;
};

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  const { promise, resolve, reject } = Promise.withResolvers<T>();
  request.onsuccess = () => resolve(request.result);
  request.onerror = () =>
    reject(request.error ?? new Error("IndexedDB request failed"));
  return promise;
}

function openDatabase(): Promise<IDBDatabase> {
  const opening = indexedDB.open(DATABASE_NAME, 2);
  opening.onupgradeneeded = ({ oldVersion }) => {
    const db = opening.result;
    if (oldVersion < 1) {
      // Including the digest in the key lets identity lookups avoid cloning the archive.
      const packages = db.createObjectStore(PACKAGES, {
        keyPath: [...IDENTITY_PATH, "archive.packageDigest"]
      });
      packages.createIndex(IDENTITY, IDENTITY_PATH, { unique: true });
      packages.createIndex(REFERENCES, "references", { multiEntry: true });
      const records = db.createObjectStore(RECORDS, { keyPath: "record.id" });
      records.createIndex(REFERENCES, "references", { multiEntry: true });
      db.createObjectStore(CATALOG_MARKERS);
      db.createObjectStore(USER_DATA);
    }
    if (oldVersion < 2)
      db.createObjectStore(APP_SETTINGS, { keyPath: "application" });
  };
  return requestResult(opening);
}

async function withTransaction<T>(
  stores: string | string[],
  mode: IDBTransactionMode,
  operation: (transaction: IDBTransaction) => Promise<T>
): Promise<T> {
  const db = await openDatabase();
  try {
    const transaction = db.transaction(stores, mode);
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
    try {
      // Operations must only await IndexedDB requests while the transaction is active.
      const [result] = await Promise.all([operation(transaction), promise]);
      return result;
    } catch (error) {
      try {
        transaction.abort();
      } catch {
        // IndexedDB may already have settled the transaction.
      }
      await promise.catch(() => undefined);
      throw error;
    }
  } finally {
    db.close();
  }
}

function findPackageKey(
  store: IDBObjectStore,
  identity: PackageIdentity
): Promise<PackageKey | undefined> {
  return requestResult(
    store.index(IDENTITY).getKey(identity) as IDBRequest<PackageKey | undefined>
  );
}

export function listInstalled(): Promise<ValidatedNmeshPackage[]> {
  return withTransaction(PACKAGES, "readonly", async transaction => {
    const rows = await requestResult(
      transaction.objectStore(PACKAGES).getAll() as IDBRequest<PackageRow[]>
    );
    return rows.map(row => row.archive);
  });
}

async function addArchives(
  packages: IDBObjectStore,
  pkgs: readonly ValidatedNmeshPackage[]
): Promise<void> {
  for (const archive of pkgs) {
    const { id, version } = archive.manifest.package;
    const existing = await findPackageKey(packages, [id, version]);
    if (existing !== undefined) {
      if (existing[2] !== archive.packageDigest)
        throw new Error(
          `Package ${id}@${version} is already installed with a different digest`
        );
      continue;
    }
    const row: PackageRow = {
      archive,
      references: Object.values(archive.manifest.dependencies).map(
        dependency => [dependency.id, dependency.version]
      )
    };
    await requestResult(packages.add(row));
  }
}

export function installArchives(
  pkgs: readonly ValidatedNmeshPackage[],
  catalogMarker?: string
): Promise<void> {
  return withTransaction(
    catalogMarker === undefined ? PACKAGES : [PACKAGES, CATALOG_MARKERS],
    "readwrite",
    async transaction => {
      await addArchives(transaction.objectStore(PACKAGES), pkgs);
      if (catalogMarker !== undefined)
        await requestResult(
          transaction.objectStore(CATALOG_MARKERS).put(true, catalogMarker)
        );
    }
  );
}

export function hasCatalogMarker(marker: string): Promise<boolean> {
  return withTransaction(CATALOG_MARKERS, "readonly", async transaction => {
    const key = await requestResult(
      transaction.objectStore(CATALOG_MARKERS).getKey(marker)
    );
    return key !== undefined;
  });
}

export function deleteInstalled(id: string, version: string): Promise<void> {
  return withTransaction(
    [PACKAGES, RECORDS],
    "readwrite",
    async transaction => {
      const identity: PackageIdentity = [id, version];
      const packages = transaction.objectStore(PACKAGES);
      const key = await findPackageKey(packages, identity);
      if (key === undefined) return;

      const [dependent, pin] = await Promise.all([
        requestResult(packages.index(REFERENCES).getKey(identity)),
        requestResult(
          transaction.objectStore(RECORDS).index(REFERENCES).getKey(identity)
        )
      ]);
      if (dependent !== undefined)
        throw new Error(
          `Package ${id}@${version} is required by an installed package`
        );
      if (pin !== undefined)
        throw new Error(
          `Package ${id}@${version} is pinned by record ${JSON.stringify(pin)}`
        );
      await requestResult(packages.delete(key));
    }
  );
}

export function getEntries(): Promise<SessionRecord[]> {
  return withTransaction(RECORDS, "readonly", async transaction => {
    const rows = await requestResult(
      transaction.objectStore(RECORDS).getAll() as IDBRequest<RecordRow[]>
    );
    return rows.map(row => row.record);
  });
}

export function readEntry(id: string): Promise<SessionRecord> {
  return withTransaction(RECORDS, "readonly", async transaction => {
    const row = await requestResult(
      transaction.objectStore(RECORDS).get(id) as IDBRequest<
        RecordRow | undefined
      >
    );
    if (row === undefined) throw new Error(`Record ${id} was not found`);
    return row.record;
  });
}

export function putEntry(
  record: SessionRecord,
  pkgs?: readonly ValidatedNmeshPackage[]
): Promise<void> {
  return withTransaction(
    [PACKAGES, RECORDS],
    "readwrite",
    async transaction => {
      const packages = transaction.objectStore(PACKAGES);
      if (pkgs) await addArchives(packages, pkgs);
      const pins = record.pins.map(({ id, version, digest }): PackageKey => [
        id,
        version,
        digest
      ]);
      const row: RecordRow = {
        record,
        references: pins.map(([id, version]) => [id, version])
      };
      // Snapshot a new record; a failed pin check aborts both writes.
      await requestResult(transaction.objectStore(RECORDS).add(row));
      for (const [id, version, digest] of pins) {
        const installed = await findPackageKey(packages, [id, version]);
        if (installed === undefined || installed[2] !== digest)
          throw new Error(
            `Record ${record.id} requires package ${id}@${version} with digest ${digest}`
          );
      }
    }
  );
}

export function deleteEntry(id: string): Promise<void> {
  return withTransaction(RECORDS, "readwrite", async transaction => {
    await requestResult(transaction.objectStore(RECORDS).delete(id));
  });
}

export function readAppSettings(id: string): Promise<AppSettings | undefined> {
  return withTransaction(APP_SETTINGS, "readonly", transaction =>
    requestResult(
      transaction.objectStore(APP_SETTINGS).get(id) as IDBRequest<
        AppSettings | undefined
      >
    )
  );
}

export function writeAppSettings(value: AppSettings): Promise<void> {
  return withTransaction(APP_SETTINGS, "readwrite", async transaction => {
    await requestResult(transaction.objectStore(APP_SETTINGS).put(value));
  });
}

export function deleteAppSettings(id: string): Promise<void> {
  return withTransaction(APP_SETTINGS, "readwrite", async transaction => {
    await requestResult(transaction.objectStore(APP_SETTINGS).delete(id));
  });
}

function userKeyBytes(key: string): number {
  if (key.length > MAX_USER_KEY_BYTES)
    throw new Error(`User data key exceeds ${MAX_USER_KEY_BYTES} bytes`);
  const bytes = encoder.encode(key).byteLength;
  if (bytes > MAX_USER_KEY_BYTES)
    throw new Error(`User data key exceeds ${MAX_USER_KEY_BYTES} bytes`);
  return bytes;
}

export async function readUser(
  namespace: string,
  key: string
): Promise<JsonValue> {
  userKeyBytes(key);
  return withTransaction(USER_DATA, "readonly", async transaction => {
    const json = await requestResult(
      transaction.objectStore(USER_DATA).get([namespace, key]) as IDBRequest<
        string | undefined
      >
    );
    return json === undefined ? null : (JSON.parse(json) as JsonValue);
  });
}

export async function writeUser(
  namespace: string,
  key: string,
  value: JsonValue
): Promise<void> {
  const keyBytes = userKeyBytes(key);
  assertJsonValue(value);
  const json = JSON.stringify(value);
  if (keyBytes + json.length > MAX_USER_NAMESPACE_BYTES)
    throw new Error(USER_QUOTA_ERROR);
  const bytes = keyBytes + encoder.encode(json).byteLength;
  if (bytes > MAX_USER_NAMESPACE_BYTES) throw new Error(USER_QUOTA_ERROR);

  await withTransaction(USER_DATA, "readwrite", async transaction => {
    const store = transaction.objectStore(USER_DATA);
    const entryKey = [namespace, key];
    // The single-part key holds usage; two-part keys are individual values.
    const usageKey = [namespace];
    const usage = (await requestResult(
      store.get(usageKey) as IDBRequest<UserUsage | undefined>
    )) ?? { keySizes: new Map<string, number>(), bytes: 0 };
    const previousBytes = usage.keySizes.get(key);
    const nextBytes = usage.bytes - (previousBytes ?? 0) + bytes;
    if (
      (previousBytes === undefined && usage.keySizes.size >= MAX_USER_KEYS) ||
      nextBytes > MAX_USER_NAMESPACE_BYTES
    )
      throw new Error(USER_QUOTA_ERROR);
    usage.keySizes.set(key, bytes);
    usage.bytes = nextBytes;
    await Promise.all([
      requestResult(store.put(json, entryKey)),
      requestResult(store.put(usage, usageKey))
    ]);
  });
}
