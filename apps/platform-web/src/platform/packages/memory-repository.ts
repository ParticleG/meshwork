import {
  assertArchiveBytes,
  assertInstalledPackageIdentity,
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

interface MemoryState {
  readonly packages: Map<string, InstalledNmeshPackage>;
  readonly pins: Map<string, PackagePin>;
  activation: ActivationRecord | undefined;
}

function cloneState(state: MemoryState): MemoryState {
  return {
    packages: new Map(
      Array.from(state.packages, ([key, value]) => [
        key,
        copyInstalledPackage(value)
      ])
    ),
    pins: new Map(
      Array.from(state.pins, ([key, value]) => [key, cloneData(value)])
    ),
    activation: state.activation ? copyActivation(state.activation) : undefined
  };
}

function findExact(
  packages: ReadonlyMap<string, InstalledNmeshPackage>,
  reference: PackageReference
): InstalledNmeshPackage | undefined {
  const record = packages.get(referenceKey(reference));
  if (record) assertInstalledPackageIdentity(record, reference);
  return record;
}

function affectedReferences(
  state: MemoryState,
  reference: PackageReference
): AffectedPackageReference[] {
  const affected: AffectedPackageReference[] = [];
  if (
    state.activation &&
    lockReferences(state.activation.lock).some(
      item => referenceKey(item) === referenceKey(reference)
    )
  ) {
    affected.push({
      kind: "active",
      ownerId: state.activation.lockDigest,
      reference: cloneData(reference)
    });
  }
  for (const pin of state.pins.values()) {
    if (referenceKey(pin.reference) === referenceKey(reference)) {
      affected.push({
        kind: pin.ownerKind,
        ownerId: pin.ownerId,
        reference: cloneData(reference)
      });
    }
  }
  return affected.sort(
    (left, right) =>
      left.kind.localeCompare(right.kind) ||
      left.ownerId.localeCompare(right.ownerId)
  );
}

function createDeletePreflight(
  state: MemoryState,
  reference: PackageReference
): DeletePreflight {
  if (!findExact(state.packages, reference))
    throw new Error("Package is not installed");
  const affected = affectedReferences(state, reference).map(item =>
    Object.freeze(item)
  );
  return Object.freeze({
    reference: Object.freeze(cloneData(reference)),
    affectedReferences: Object.freeze(affected),
    canDelete: affected.length === 0
  });
}

function assertActivationAvailable(
  state: MemoryState,
  activation: ActivationRecord
): void {
  validateActivationRecord(activation);
  for (const reference of lockReferences(activation.lock)) {
    if (!findExact(state.packages, reference)) {
      throw new Error(
        `Activation requires missing package ${reference.packageDigest}/${reference.archiveDigest}`
      );
    }
  }
  if (
    activation.selectedResourcePackageDigest !== null &&
    !activation.lock.nodes.some(
      node =>
        node.kind === "resource" &&
        node.packageDigest === activation.selectedResourcePackageDigest
    )
  ) {
    throw new Error(
      `Selected resource package is not part of the activation lock: ${activation.selectedResourcePackageDigest}`
    );
  }
}

export class MemoryPackageRepository implements PackageRepository {
  #state: MemoryState = {
    packages: new Map(),
    pins: new Map(),
    activation: undefined
  };

  async installBatch(
    packages: readonly InstalledNmeshPackage[],
    activation?: ActivationRecord
  ): Promise<void> {
    for (const candidate of packages) assertInstalledPackageIdentity(candidate);
    if (activation) validateActivationRecord(activation);
    const candidates = packages.map(copyInstalledPackage);
    await Promise.all(
      candidates.map(candidate => assertArchiveBytes(candidate))
    );
    const staged = cloneState(this.#state);
    for (const candidate of candidates) {
      const reference = packageReference(candidate);
      const existingByArchive = Array.from(staged.packages.values()).find(
        item => item.archiveDigest === candidate.archiveDigest
      );
      if (
        existingByArchive &&
        !equalBytes(existingByArchive.archiveBytes, candidate.archiveBytes)
      ) {
        throw new Error(`Archive digest collision: ${candidate.archiveDigest}`);
      }
      const key = referenceKey(reference);
      const existing = staged.packages.get(key);
      if (
        existing &&
        !equalBytes(existing.archiveBytes, candidate.archiveBytes)
      ) {
        throw new Error(
          `Package identity collision: ${candidate.packageDigest}`
        );
      }
      staged.packages.set(key, candidate);
    }
    if (activation) {
      assertActivationAvailable(staged, activation);
      staged.activation = copyActivation(activation);
    }
    this.#state = staged;
  }

  async activate(
    activation: ActivationRecord,
    options: PackageActivationOptions = {}
  ): Promise<void> {
    validateActivationRecord(activation);
    const staged = cloneState(this.#state);
    assertActivationAvailable(staged, activation);
    staged.activation = copyActivation(activation);
    options.signal?.throwIfAborted();
    this.#state = staged;
  }

  async list(): Promise<readonly InstalledNmeshPackage[]> {
    const records = Array.from(this.#state.packages, ([key, record]) => {
      assertInstalledPackageIdentity(record);
      if (key !== referenceKey(packageReference(record)))
        throw new Error("Stored package key identity mismatch");
      return record;
    });
    for (const record of records) await assertArchiveBytes(record);
    return records
      .sort(
        (left, right) =>
          left.manifest.package.id.localeCompare(right.manifest.package.id) ||
          compareSemver(
            left.manifest.package.version,
            right.manifest.package.version
          ) ||
          left.archiveDigest.localeCompare(right.archiveDigest)
      )
      .map(copyInstalledPackage);
  }

  async get(
    reference: PackageReference
  ): Promise<InstalledNmeshPackage | undefined> {
    const record = this.#state.packages.get(referenceKey(reference));
    if (!record) return undefined;
    assertInstalledPackageIdentity(record, reference);
    await assertArchiveBytes(record);
    return copyInstalledPackage(record);
  }

  async listByPackageDigest(
    packageDigest: PackageDigest
  ): Promise<readonly InstalledNmeshPackage[]> {
    const records = Array.from(this.#state.packages.values()).filter(
      item => item.packageDigest === packageDigest
    );
    for (const record of records)
      assertInstalledPackageIdentity(record, {
        packageDigest,
        archiveDigest: record.archiveDigest
      });
    records.sort((left, right) =>
      left.archiveDigest.localeCompare(right.archiveDigest)
    );
    for (const record of records) await assertArchiveBytes(record);
    return Object.freeze(records.map(copyInstalledPackage));
  }

  async getByArchiveDigest(
    archiveDigest: PackageDigest
  ): Promise<InstalledNmeshPackage | undefined> {
    const record = Array.from(this.#state.packages.values()).find(
      item => item.archiveDigest === archiveDigest
    );
    if (!record) return undefined;
    assertInstalledPackageIdentity(record);
    if (record.archiveDigest !== archiveDigest)
      throw new Error("Stored package archive identity mismatch");
    await assertArchiveBytes(record);
    return copyInstalledPackage(record);
  }

  async getActive(): Promise<ActivationRecord | undefined> {
    if (!this.#state.activation) return undefined;
    return copyActivation(validateActivationRecord(this.#state.activation));
  }

  async setPinnedReferences(
    ownerKind: PinOwnerKind,
    ownerId: string,
    references: readonly PackageReference[]
  ): Promise<void> {
    if (ownerId.length === 0) throw new Error("Pin owner ID must not be empty");
    const staged = cloneState(this.#state);
    for (const [key, pin] of staged.pins) {
      if (pin.ownerKind === ownerKind && pin.ownerId === ownerId)
        staged.pins.delete(key);
    }
    for (const reference of references) {
      if (!findExact(staged.packages, reference)) {
        throw new Error(
          `Cannot pin missing package ${reference.packageDigest}/${reference.archiveDigest}`
        );
      }
      const pin: PackagePin = Object.freeze({
        ownerKind,
        ownerId,
        reference: cloneData(reference)
      });
      staged.pins.set(pinKey(ownerKind, ownerId, reference), pin);
    }
    this.#state = staged;
  }

  async replacePinnedReferences(pins: readonly PackagePin[]): Promise<void> {
    const staged = cloneState(this.#state);
    const replacements = new Map<string, PackagePin>();
    for (const pin of pins) {
      if (pin.ownerId.length === 0)
        throw new Error("Pin owner ID must not be empty");
      if (!findExact(staged.packages, pin.reference))
        throw new Error(
          `Cannot pin missing package ${pin.reference.packageDigest}/${pin.reference.archiveDigest}`
        );
      replacements.set(
        pinKey(pin.ownerKind, pin.ownerId, pin.reference),
        Object.freeze(cloneData(pin))
      );
    }
    staged.pins.clear();
    for (const [key, pin] of replacements) staged.pins.set(key, pin);
    this.#state = staged;
  }

  async deletePreflight(reference: PackageReference): Promise<DeletePreflight> {
    return createDeletePreflight(this.#state, reference);
  }

  async deletePackage(
    reference: PackageReference,
    force = false
  ): Promise<DeleteResult> {
    const preflight = createDeletePreflight(this.#state, reference);
    if (!preflight.canDelete && !force)
      return Object.freeze({ ...preflight, deleted: false });
    const staged = cloneState(this.#state);
    staged.packages.delete(referenceKey(reference));
    for (const [key, pin] of staged.pins) {
      if (referenceKey(pin.reference) === referenceKey(reference))
        staged.pins.delete(key);
    }
    if (
      staged.activation &&
      lockReferences(staged.activation.lock).some(
        item => referenceKey(item) === referenceKey(reference)
      )
    )
      staged.activation = undefined;
    this.#state = staged;
    return Object.freeze({ ...preflight, deleted: true });
  }
}

export { MemoryPackageRepository as MemoryNmeshRepository };
