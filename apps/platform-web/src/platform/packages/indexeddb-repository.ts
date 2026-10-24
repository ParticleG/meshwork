import {
  assertArchiveBytes,
  assertInstalledPackageIdentity,
  assertPackageDigest,
  cloneData,
  copyActivation,
  copyInstalledPackage,
  equalBytes,
  lockReferences,
  packageReference,
  pinKey,
  referenceKey,
  validateActivationRecord,
  type ActivationRecord,
  type AffectedPackageReference,
  type DeletePreflight,
  type DeleteResult,
  type InstalledNmeshPackage,
  type PackageDigest,
  type PackageActivationOptions,
  type PackagePin,
  type PackageReference,
  type PackageRepository,
  type PinOwnerKind
} from "./repository";
import { compareSemver } from "./resolver";

const DATABASE_NAME = "meshwork-packages";
const DATABASE_VERSION = 1;
const PACKAGE_STORE = "packages";
const PIN_STORE = "pins";
const STATE_STORE = "state";
const ACTIVE_KEY = "active";

interface StoredPackage {
  readonly key: string;
  readonly packageDigest: PackageDigest;
  readonly archiveDigest: PackageDigest;
  readonly value: InstalledNmeshPackage;
}

interface StoredPin extends PackagePin {
  readonly key: string;
}
function validateStoredPackage(
  value: unknown,
  expected: Partial<PackageReference> = {}
): StoredPackage {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new Error("Corrupt IndexedDB package wrapper");
  const stored = value as Partial<StoredPackage>;
  const keys = Object.keys(value);
  if (
    keys.length !== 4 ||
    !["key", "packageDigest", "archiveDigest", "value"].every(key =>
      Object.hasOwn(value, key)
    )
  ) {
    throw new Error("Corrupt IndexedDB package wrapper shape");
  }
  if (typeof stored.key !== "string")
    throw new Error("Corrupt IndexedDB package key");
  assertPackageDigest(
    stored.packageDigest,
    "IndexedDB package wrapper packageDigest"
  );
  assertPackageDigest(
    stored.archiveDigest,
    "IndexedDB package wrapper archiveDigest"
  );
  const reference = {
    packageDigest: stored.packageDigest,
    archiveDigest: stored.archiveDigest
  };
  if (stored.key !== referenceKey(reference))
    throw new Error("IndexedDB package wrapper key identity mismatch");
  if (
    (expected.packageDigest !== undefined &&
      stored.packageDigest !== expected.packageDigest) ||
    (expected.archiveDigest !== undefined &&
      stored.archiveDigest !== expected.archiveDigest)
  ) {
    throw new Error("IndexedDB package query identity mismatch");
  }
  assertInstalledPackageIdentity(stored.value, reference);
  return stored as StoredPackage;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  const { promise, resolve, reject } = Promise.withResolvers<T>();
  request.onsuccess = () => resolve(request.result);
  request.onerror = () =>
    reject(request.error ?? new Error("IndexedDB request failed"));
  return promise;
}

function transactionComplete(transaction: IDBTransaction): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  transaction.oncomplete = () => resolve();
  transaction.onabort = () =>
    reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
  transaction.onerror = () => undefined;
  return promise;
}

function abortTransaction(transaction: IDBTransaction): void {
  try {
    transaction.abort();
  } catch {
    // The transaction may already have been aborted by IndexedDB.
  }
}

export class IndexedDbPackageRepository implements PackageRepository {
  readonly #factory: IDBFactory | undefined;

  constructor(factory: IDBFactory | undefined = globalThis.indexedDB) {
    this.#factory = factory;
  }

  async #open(): Promise<IDBDatabase> {
    if (!this.#factory) throw new Error("IndexedDB is unavailable");
    const request = this.#factory.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      const packages = database.createObjectStore(PACKAGE_STORE, {
        keyPath: "key"
      });
      packages.createIndex("packageDigest", "packageDigest", { unique: false });
      packages.createIndex("archiveDigest", "archiveDigest", { unique: true });
      database.createObjectStore(PIN_STORE, { keyPath: "key" });
      database.createObjectStore(STATE_STORE);
    };
    return requestResult(request);
  }

  async #withRead<T>(
    work: (transaction: IDBTransaction) => Promise<T>
  ): Promise<T> {
    const database = await this.#open();
    const transaction = database.transaction(
      [PACKAGE_STORE, PIN_STORE, STATE_STORE],
      "readonly"
    );
    const completion = transactionComplete(transaction);
    try {
      const result = await work(transaction);
      await completion;
      return result;
    } catch (error) {
      await completion.catch(() => undefined);
      throw error;
    } finally {
      database.close();
    }
  }

  async #withWrite<T>(
    work: (transaction: IDBTransaction) => Promise<T>,
    options: PackageActivationOptions = {}
  ): Promise<T> {
    const { signal } = options;
    signal?.throwIfAborted();
    const database = await this.#open();
    const transaction = database.transaction(
      [PACKAGE_STORE, PIN_STORE, STATE_STORE],
      "readwrite"
    );
    const completion = transactionComplete(transaction);
    const abort = () => abortTransaction(transaction);
    signal?.addEventListener("abort", abort, { once: true });
    try {
      try {
        signal?.throwIfAborted();
        const result = await work(transaction);
        await completion;
        return result;
      } catch (error) {
        abortTransaction(transaction);
        await completion.catch(() => undefined);
        signal?.throwIfAborted();
        throw error;
      }
    } finally {
      signal?.removeEventListener("abort", abort);
      database.close();
    }
  }

  async #assertActivationAvailable(
    transaction: IDBTransaction,
    activation: ActivationRecord
  ): Promise<void> {
    validateActivationRecord(activation);
    const store = transaction.objectStore(PACKAGE_STORE);
    for (const reference of lockReferences(activation.lock)) {
      const stored = await requestResult(
        store.get(referenceKey(reference)) as IDBRequest<unknown>
      );
      if (stored === undefined) {
        throw new Error(
          `Activation requires missing package ${reference.packageDigest}/${reference.archiveDigest}`
        );
      }
      validateStoredPackage(stored, reference);
    }
  }

  async installBatch(
    packages: readonly InstalledNmeshPackage[],
    activation?: ActivationRecord
  ): Promise<void> {
    for (const candidate of packages) assertInstalledPackageIdentity(candidate);
    if (activation) validateActivationRecord(activation);
    const candidates = packages.map(copyInstalledPackage);
    for (const candidate of candidates) await assertArchiveBytes(candidate);
    await this.#withWrite(async transaction => {
      const store = transaction.objectStore(PACKAGE_STORE);
      for (const candidate of candidates) {
        const existingByArchiveValue = await requestResult(
          store
            .index("archiveDigest")
            .get(candidate.archiveDigest) as IDBRequest<unknown>
        );
        if (existingByArchiveValue !== undefined) {
          const existingByArchive = validateStoredPackage(
            existingByArchiveValue,
            { archiveDigest: candidate.archiveDigest }
          );
          if (
            !equalBytes(
              existingByArchive.value.archiveBytes,
              candidate.archiveBytes
            )
          ) {
            throw new Error(
              `Archive digest collision: ${candidate.archiveDigest}`
            );
          }
          if (existingByArchive.packageDigest !== candidate.packageDigest) {
            throw new Error(
              `Archive identity mismatch: ${candidate.archiveDigest}`
            );
          }
        }
        const reference = packageReference(candidate);
        const existingValue = await requestResult(
          store.get(referenceKey(reference)) as IDBRequest<unknown>
        );
        if (existingValue !== undefined) {
          const existing = validateStoredPackage(existingValue, reference);
          if (
            !equalBytes(existing.value.archiveBytes, candidate.archiveBytes)
          ) {
            throw new Error(
              `Package identity collision: ${candidate.packageDigest}`
            );
          }
        }
        const stored: StoredPackage = {
          key: referenceKey(reference),
          packageDigest: candidate.packageDigest,
          archiveDigest: candidate.archiveDigest,
          value: candidate
        };
        await requestResult(store.put(stored));
      }
      if (activation) {
        await this.#assertActivationAvailable(transaction, activation);
        await requestResult(
          transaction
            .objectStore(STATE_STORE)
            .put(copyActivation(activation), ACTIVE_KEY)
        );
      }
    });
  }

  async activate(
    activation: ActivationRecord,
    options: PackageActivationOptions = {}
  ): Promise<void> {
    validateActivationRecord(activation);
    await this.#withWrite(async transaction => {
      await this.#assertActivationAvailable(transaction, activation);
      options.signal?.throwIfAborted();
      await requestResult(
        transaction
          .objectStore(STATE_STORE)
          .put(copyActivation(activation), ACTIVE_KEY)
      );
    }, options);
  }

  async list(): Promise<readonly InstalledNmeshPackage[]> {
    return this.#withRead(async transaction => {
      const stored = await requestResult(
        transaction.objectStore(PACKAGE_STORE).getAll() as IDBRequest<unknown[]>
      );
      const records = stored.map(item => validateStoredPackage(item));
      for (const item of records) await assertArchiveBytes(item.value);
      return records
        .map(item => copyInstalledPackage(item.value))
        .sort(
          (left, right) =>
            left.manifest.package.id.localeCompare(right.manifest.package.id) ||
            compareSemver(
              left.manifest.package.version,
              right.manifest.package.version
            ) ||
            left.archiveDigest.localeCompare(right.archiveDigest)
        );
    });
  }

  async get(
    reference: PackageReference
  ): Promise<InstalledNmeshPackage | undefined> {
    return this.#withRead(async transaction => {
      const stored = await requestResult(
        transaction
          .objectStore(PACKAGE_STORE)
          .get(referenceKey(reference)) as IDBRequest<unknown>
      );
      if (stored === undefined) return undefined;
      const record = validateStoredPackage(stored, reference);
      await assertArchiveBytes(record.value);
      return copyInstalledPackage(record.value);
    });
  }

  async listByPackageDigest(
    packageDigest: PackageDigest
  ): Promise<readonly InstalledNmeshPackage[]> {
    return this.#withRead(async transaction => {
      const records = await requestResult(
        transaction
          .objectStore(PACKAGE_STORE)
          .index("packageDigest")
          .getAll(packageDigest) as IDBRequest<unknown[]>
      );
      const validated = records.map(record =>
        validateStoredPackage(record, { packageDigest })
      );
      validated.sort((left, right) =>
        left.archiveDigest.localeCompare(right.archiveDigest)
      );
      for (const stored of validated) await assertArchiveBytes(stored.value);
      return Object.freeze(
        validated.map(stored => copyInstalledPackage(stored.value))
      );
    });
  }

  async getByArchiveDigest(
    archiveDigest: PackageDigest
  ): Promise<InstalledNmeshPackage | undefined> {
    return this.#withRead(async transaction => {
      const stored = await requestResult(
        transaction
          .objectStore(PACKAGE_STORE)
          .index("archiveDigest")
          .get(archiveDigest) as IDBRequest<unknown>
      );
      if (stored === undefined) return undefined;
      const record = validateStoredPackage(stored, { archiveDigest });
      await assertArchiveBytes(record.value);
      return copyInstalledPackage(record.value);
    });
  }

  async getActive(): Promise<ActivationRecord | undefined> {
    return this.#withRead(async transaction => {
      const value = await requestResult(
        transaction
          .objectStore(STATE_STORE)
          .get(ACTIVE_KEY) as IDBRequest<unknown>
      );
      return value === undefined
        ? undefined
        : copyActivation(validateActivationRecord(value));
    });
  }

  async setPinnedReferences(
    ownerKind: PinOwnerKind,
    ownerId: string,
    references: readonly PackageReference[]
  ): Promise<void> {
    if (ownerId.length === 0) throw new Error("Pin owner ID must not be empty");
    await this.#withWrite(async transaction => {
      const packages = transaction.objectStore(PACKAGE_STORE);
      const pins = transaction.objectStore(PIN_STORE);
      const existingPins = await requestResult(
        pins.getAll() as IDBRequest<StoredPin[]>
      );
      for (const existing of existingPins) {
        if (existing.ownerKind === ownerKind && existing.ownerId === ownerId)
          await requestResult(pins.delete(existing.key));
      }
      for (const reference of references) {
        const installed = await requestResult(
          packages.get(referenceKey(reference)) as IDBRequest<unknown>
        );
        if (installed === undefined)
          throw new Error(
            `Cannot pin missing package ${reference.packageDigest}/${reference.archiveDigest}`
          );
        validateStoredPackage(installed, reference);
        const pin: StoredPin = {
          key: pinKey(ownerKind, ownerId, reference),
          ownerKind,
          ownerId,
          reference: cloneData(reference)
        };
        await requestResult(pins.put(pin));
      }
    });
  }

  async replacePinnedReferences(pins: readonly PackagePin[]): Promise<void> {
    const replacements = new Map<string, StoredPin>();
    for (const pin of pins) {
      if (pin.ownerId.length === 0)
        throw new Error("Pin owner ID must not be empty");
      replacements.set(pinKey(pin.ownerKind, pin.ownerId, pin.reference), {
        key: pinKey(pin.ownerKind, pin.ownerId, pin.reference),
        ownerKind: pin.ownerKind,
        ownerId: pin.ownerId,
        reference: cloneData(pin.reference)
      });
    }
    await this.#withWrite(async transaction => {
      const packages = transaction.objectStore(PACKAGE_STORE);
      const store = transaction.objectStore(PIN_STORE);
      for (const pin of replacements.values()) {
        const installed = await requestResult(
          packages.get(referenceKey(pin.reference)) as IDBRequest<unknown>
        );
        if (installed === undefined)
          throw new Error(
            `Cannot pin missing package ${pin.reference.packageDigest}/${pin.reference.archiveDigest}`
          );
        validateStoredPackage(installed, pin.reference);
      }
      await requestResult(store.clear());
      for (const pin of replacements.values())
        await requestResult(store.put(pin));
    });
  }

  async #preflightInTransaction(
    transaction: IDBTransaction,
    reference: PackageReference
  ): Promise<DeletePreflight> {
    const installed = await requestResult(
      transaction
        .objectStore(PACKAGE_STORE)
        .get(referenceKey(reference)) as IDBRequest<unknown>
    );
    if (installed === undefined) throw new Error("Package is not installed");
    validateStoredPackage(installed, reference);
    const affected: AffectedPackageReference[] = [];
    const activeValue = await requestResult(
      transaction
        .objectStore(STATE_STORE)
        .get(ACTIVE_KEY) as IDBRequest<unknown>
    );
    const active =
      activeValue === undefined
        ? undefined
        : validateActivationRecord(activeValue);
    if (
      active &&
      lockReferences(active.lock).some(
        item => referenceKey(item) === referenceKey(reference)
      )
    ) {
      affected.push({
        kind: "active",
        ownerId: active.lockDigest,
        reference: cloneData(reference)
      });
    }
    const pins = await requestResult(
      transaction.objectStore(PIN_STORE).getAll() as IDBRequest<StoredPin[]>
    );
    for (const pin of pins) {
      if (referenceKey(pin.reference) === referenceKey(reference)) {
        affected.push({
          kind: pin.ownerKind,
          ownerId: pin.ownerId,
          reference: cloneData(reference)
        });
      }
    }
    affected.sort(
      (left, right) =>
        left.kind.localeCompare(right.kind) ||
        left.ownerId.localeCompare(right.ownerId)
    );
    return Object.freeze({
      reference: Object.freeze(cloneData(reference)),
      affectedReferences: Object.freeze(
        affected.map(item => Object.freeze(item))
      ),
      canDelete: affected.length === 0
    });
  }

  async deletePreflight(reference: PackageReference): Promise<DeletePreflight> {
    return this.#withRead(transaction =>
      this.#preflightInTransaction(transaction, reference)
    );
  }

  async deletePackage(
    reference: PackageReference,
    force = false
  ): Promise<DeleteResult> {
    return this.#withWrite(async transaction => {
      const preflight = await this.#preflightInTransaction(
        transaction,
        reference
      );
      if (!preflight.canDelete && !force)
        return Object.freeze({ ...preflight, deleted: false });
      await requestResult(
        transaction.objectStore(PACKAGE_STORE).delete(referenceKey(reference))
      );
      const pinStore = transaction.objectStore(PIN_STORE);
      const pins = await requestResult(
        pinStore.getAll() as IDBRequest<StoredPin[]>
      );
      for (const pin of pins) {
        if (referenceKey(pin.reference) === referenceKey(reference))
          await requestResult(pinStore.delete(pin.key));
      }
      if (preflight.affectedReferences.some(item => item.kind === "active")) {
        await requestResult(
          transaction.objectStore(STATE_STORE).delete(ACTIVE_KEY)
        );
      }
      return Object.freeze({ ...preflight, deleted: true });
    });
  }
}

export {
  IndexedDbPackageRepository as IndexedDBPackageRepository,
  IndexedDbPackageRepository as IndexedDbNmeshRepository
};
