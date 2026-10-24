import {
  CORE_SEMANTICS_VERSION,
  PLATFORM_API_VERSION,
  validateNmeshArchive,
  validateNmeshManifest,
  type Sha256Digest,
  type ValidatedNmeshPackage
} from "@meshwork/package-format";
import {
  LOCK_VERSION,
  type ActivationRecord,
  type ExactLock,
  type InstalledNmeshPackage,
  type PackageReference
} from "./types";
import { computeLockDigest, createExactLock } from "./lock";
import { parseExactSemver } from "./resolver";

export type {
  ActivationRecord,
  InstalledNmeshPackage,
  PackageReference
} from "./types";
export type PackageDigest = Sha256Digest;

export type PinOwnerKind = "save" | "replay";

export interface PackagePin {
  readonly ownerKind: PinOwnerKind;
  readonly ownerId: string;
  readonly reference: PackageReference;
}

export interface AffectedPackageReference {
  readonly kind: "active" | PinOwnerKind;
  readonly ownerId: string;
  readonly reference: PackageReference;
}

export interface DeletePreflight {
  readonly reference: PackageReference;
  readonly affectedReferences: readonly AffectedPackageReference[];
  readonly canDelete: boolean;
}

export interface DeleteResult extends DeletePreflight {
  readonly deleted: boolean;
}

export interface PackageActivationOptions {
  readonly signal?: AbortSignal;
}

export interface PackageRepository {
  installBatch(
    packages: readonly InstalledNmeshPackage[],
    activation?: ActivationRecord
  ): Promise<void>;
  activate(
    activation: ActivationRecord,
    options?: PackageActivationOptions
  ): Promise<void>;
  list(): Promise<readonly InstalledNmeshPackage[]>;
  get(reference: PackageReference): Promise<InstalledNmeshPackage | undefined>;
  listByPackageDigest(
    packageDigest: PackageDigest
  ): Promise<readonly InstalledNmeshPackage[]>;
  getByArchiveDigest(
    archiveDigest: PackageDigest
  ): Promise<InstalledNmeshPackage | undefined>;
  getActive(): Promise<ActivationRecord | undefined>;
  setPinnedReferences(
    ownerKind: PinOwnerKind,
    ownerId: string,
    references: readonly PackageReference[]
  ): Promise<void>;
  replacePinnedReferences(pins: readonly PackagePin[]): Promise<void>;
  deletePreflight(reference: PackageReference): Promise<DeletePreflight>;
  deletePackage(
    reference: PackageReference,
    force?: boolean
  ): Promise<DeleteResult>;
}
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function assertExactKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = []
): void {
  const allowed = new Set([...required, ...optional]);
  if (
    required.some(key => !Object.hasOwn(value, key)) ||
    Object.keys(value).some(key => !allowed.has(key))
  ) {
    throw new Error("Corrupt persisted activation has an invalid shape");
  }
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0)
    throw new Error(`Corrupt persisted activation ${field} must be a string`);
  return value;
}

export function assertPackageDigest(
  value: unknown,
  field: string
): asserts value is PackageDigest {
  if (typeof value !== "string" || !DIGEST_PATTERN.test(value))
    throw new Error(`${field} is not an exact SHA-256 digest`);
}

export function assertInstalledPackageIdentity(
  value: unknown,
  expected?: PackageReference
): asserts value is InstalledNmeshPackage {
  if (!isRecord(value)) throw new Error("Corrupt stored package value");
  assertPackageDigest(value.packageDigest, "Stored package packageDigest");
  assertPackageDigest(value.archiveDigest, "Stored package archiveDigest");
  if (
    expected &&
    (value.packageDigest !== expected.packageDigest ||
      value.archiveDigest !== expected.archiveDigest)
  ) {
    throw new Error("Stored package identity mismatch");
  }
  if (!(value.archiveBytes instanceof Uint8Array))
    throw new Error("Corrupt stored package archive bytes");
  const manifest = validateNmeshManifest(value.manifest);
  parseExactSemver(manifest.package.version);
}

export function validateActivationRecord(value: unknown): ActivationRecord {
  if (!isRecord(value))
    throw new Error("Corrupt persisted activation must be an object");
  assertExactKeys(value, [
    "lock",
    "lockDigest",
    "selectedResourcePackageDigest"
  ]);
  assertPackageDigest(value.lockDigest, "Activation lockDigest");
  if (
    value.selectedResourcePackageDigest !== null &&
    typeof value.selectedResourcePackageDigest !== "string"
  ) {
    throw new Error(
      "Corrupt persisted activation selected resource must be a digest or null"
    );
  }
  if (value.selectedResourcePackageDigest !== null)
    assertPackageDigest(
      value.selectedResourcePackageDigest,
      "Activation selectedResourcePackageDigest"
    );
  if (!isRecord(value.lock))
    throw new Error("Corrupt persisted activation lock must be an object");
  const lock = value.lock;
  assertExactKeys(lock, [
    "lockVersion",
    "rootPackageDigest",
    "platformApiVersion",
    "coreSemanticsVersion",
    "nodes",
    "rulesApproval"
  ]);
  if (
    lock.lockVersion !== LOCK_VERSION ||
    lock.platformApiVersion !== PLATFORM_API_VERSION ||
    lock.coreSemanticsVersion !== CORE_SEMANTICS_VERSION
  ) {
    throw new Error("Corrupt persisted activation lock version mismatch");
  }
  assertPackageDigest(lock.rootPackageDigest, "Activation rootPackageDigest");
  if (!Array.isArray(lock.nodes) || lock.nodes.length === 0)
    throw new Error("Corrupt persisted activation lock nodes");
  const packageDigests = new Set<string>();
  const archiveDigests = new Set<string>();
  for (const [index, rawNode] of lock.nodes.entries()) {
    if (!isRecord(rawNode))
      throw new Error(`Corrupt persisted activation lock node ${index}`);
    assertExactKeys(rawNode, [
      "id",
      "version",
      "kind",
      "packageDigest",
      "archiveDigest",
      "dependencies"
    ]);
    requireString(rawNode.id, `lock node ${index} id`);
    parseExactSemver(
      requireString(rawNode.version, `lock node ${index} version`)
    );
    if (
      rawNode.kind !== "game" &&
      rawNode.kind !== "rules" &&
      rawNode.kind !== "resource"
    ) {
      throw new Error(`Corrupt persisted activation lock node ${index} kind`);
    }
    assertPackageDigest(
      rawNode.packageDigest,
      `Activation lock node ${index} packageDigest`
    );
    assertPackageDigest(
      rawNode.archiveDigest,
      `Activation lock node ${index} archiveDigest`
    );
    if (
      packageDigests.has(rawNode.packageDigest) ||
      archiveDigests.has(rawNode.archiveDigest)
    ) {
      throw new Error("Corrupt persisted activation has duplicate lock nodes");
    }
    packageDigests.add(rawNode.packageDigest);
    archiveDigests.add(rawNode.archiveDigest);
    if (!Array.isArray(rawNode.dependencies))
      throw new Error(
        `Corrupt persisted activation lock node ${index} dependencies`
      );
    const dependencyKeys = new Set<string>();
    for (const [
      dependencyIndex,
      rawDependency
    ] of rawNode.dependencies.entries()) {
      if (!isRecord(rawDependency))
        throw new Error(
          `Corrupt persisted activation dependency ${index}/${dependencyIndex}`
        );
      assertExactKeys(rawDependency, ["role", "id", "packageDigest"]);
      if (rawDependency.role !== "rules" && rawDependency.role !== "resource")
        throw new Error(
          `Corrupt persisted activation dependency ${index}/${dependencyIndex} role`
        );
      const id = requireString(
        rawDependency.id,
        `dependency ${index}/${dependencyIndex} id`
      );
      assertPackageDigest(
        rawDependency.packageDigest,
        `Activation dependency ${index}/${dependencyIndex} packageDigest`
      );
      const dependencyKey = `${rawDependency.role}\u0000${id}`;
      if (dependencyKeys.has(dependencyKey))
        throw new Error(
          `Corrupt persisted activation duplicate dependency ${index}/${dependencyIndex}`
        );
      dependencyKeys.add(dependencyKey);
    }
  }
  for (const node of lock.nodes as unknown as ExactLock["nodes"]) {
    for (const dependency of node.dependencies) {
      const target = (lock.nodes as unknown as ExactLock["nodes"]).find(
        candidate => candidate.packageDigest === dependency.packageDigest
      );
      if (
        target === undefined ||
        target.id !== dependency.id ||
        target.kind !== dependency.role
      ) {
        throw new Error(
          "Corrupt persisted activation dependency does not identify an exact lock node"
        );
      }
    }
  }
  if (!packageDigests.has(lock.rootPackageDigest))
    throw new Error("Corrupt persisted activation root is not a lock node");

  if (!isRecord(lock.rulesApproval))
    throw new Error("Corrupt persisted activation rules approval");
  const approval = lock.rulesApproval;
  assertExactKeys(approval, [
    "rulesPackageDigest",
    "rulesContract",
    "apiVersion",
    "coreSemanticsVersion",
    "implementationId",
    "implementationDigest",
    "schemas"
  ]);
  assertPackageDigest(
    approval.rulesPackageDigest,
    "Activation rules approval packageDigest"
  );
  if (!packageDigests.has(approval.rulesPackageDigest))
    throw new Error(
      "Corrupt persisted activation approval package is not locked"
    );
  requireString(approval.rulesContract, "rules approval contract");
  requireString(approval.implementationId, "rules approval implementationId");
  assertPackageDigest(
    approval.implementationDigest,
    "Activation rules approval implementationDigest"
  );
  if (
    approval.apiVersion !== PLATFORM_API_VERSION ||
    approval.coreSemanticsVersion !== CORE_SEMANTICS_VERSION
  ) {
    throw new Error("Corrupt persisted activation approval version mismatch");
  }
  if (!isRecord(approval.schemas))
    throw new Error("Corrupt persisted activation approval schemas");
  assertExactKeys(
    approval.schemas,
    ["command", "config", "state", "event"],
    ["schedulerPayload"]
  );
  for (const key of ["command", "config", "state", "event"] as const)
    requireString(approval.schemas[key], `rules approval schema ${key}`);
  if (Object.hasOwn(approval.schemas, "schedulerPayload"))
    requireString(
      approval.schemas.schedulerPayload,
      "rules approval schema schedulerPayload"
    );

  const activation = value as unknown as ActivationRecord;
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
  if (computeLockDigest(activation.lock) !== activation.lockDigest)
    throw new Error("Corrupt persisted activation lock digest mismatch");
  const canonical = createExactLock({
    rootPackageDigest: activation.lock.rootPackageDigest,
    platformApiVersion: activation.lock.platformApiVersion,
    coreSemanticsVersion: activation.lock.coreSemanticsVersion,
    nodes: activation.lock.nodes,
    rulesApproval: activation.lock.rulesApproval
  });
  if (canonical.lockDigest !== activation.lockDigest)
    throw new Error("Corrupt persisted activation lock is not canonical");
  return activation;
}

export function cloneBytes(bytes: Uint8Array): Uint8Array {
  return new Uint8Array(bytes);
}

export function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

export function cloneData<T>(value: T): T {
  if (value instanceof Uint8Array) return cloneBytes(value) as T;
  if (Array.isArray(value)) return value.map(item => cloneData(item)) as T;
  if (value !== null && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value))
      output[key] = cloneData(item);
    return output as T;
  }
  return value;
}

export function freezeData<T>(value: T): T {
  if (value instanceof Uint8Array) return value;
  if (value !== null && typeof value === "object") {
    for (const item of Object.values(value)) freezeData(item);
    Object.freeze(value);
  }
  return value;
}

export function copyInstalledPackage(
  value: InstalledNmeshPackage
): InstalledNmeshPackage {
  const entries: Record<string, Uint8Array> = {};
  for (const [path, bytes] of Object.entries(value.entries))
    entries[path] = cloneBytes(bytes);
  const copy = cloneData({
    ...value,
    entries,
    archiveBytes: cloneBytes(value.archiveBytes)
  });
  return freezeData(copy);
}

export function copyActivation(value: ActivationRecord): ActivationRecord {
  return freezeData(cloneData(value));
}

export function packageReference(
  value: ValidatedNmeshPackage
): PackageReference {
  return Object.freeze({
    packageDigest: value.packageDigest,
    archiveDigest: value.archiveDigest
  });
}

export function lockReferences(lock: ExactLock): readonly PackageReference[] {
  const record = lock as unknown as Record<string, unknown>;
  const nodes = record.nodes;
  if (!Array.isArray(nodes))
    throw new Error("Activation lock has no node array");
  return Object.freeze(
    nodes.map((node, index) => {
      if (node === null || typeof node !== "object")
        throw new Error(`Invalid lock node ${index}`);
      const candidate = node as Record<string, unknown>;
      if (
        typeof candidate.packageDigest !== "string" ||
        typeof candidate.archiveDigest !== "string"
      ) {
        throw new Error(`Invalid lock node ${index} identity`);
      }
      return Object.freeze({
        packageDigest: candidate.packageDigest as PackageDigest,
        archiveDigest: candidate.archiveDigest as PackageDigest
      });
    })
  );
}

export async function assertArchiveBytes(
  record: InstalledNmeshPackage
): Promise<void> {
  let validated: ValidatedNmeshPackage;
  try {
    validated = await validateNmeshArchive(record.archiveBytes);
  } catch {
    throw new Error(`Corrupt archive bytes for ${record.archiveDigest}`);
  }
  if (
    validated.archiveDigest !== record.archiveDigest ||
    validated.packageDigest !== record.packageDigest
  ) {
    throw new Error(`Corrupt archive bytes for ${record.archiveDigest}`);
  }
}

export function pinKey(
  ownerKind: PinOwnerKind,
  ownerId: string,
  reference: PackageReference
): string {
  return `${ownerKind}\u0000${ownerId}\u0000${reference.packageDigest}\u0000${reference.archiveDigest}`;
}

export function referenceKey(reference: PackageReference): string {
  return `${reference.packageDigest}\u0000${reference.archiveDigest}`;
}
