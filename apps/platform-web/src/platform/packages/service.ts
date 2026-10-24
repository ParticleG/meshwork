import {
  findFirstPartyGame,
  findFirstPartyGameImplementation
} from "../first-party-games";
import type { JsonValue } from "@meshwork/core";
import {
  validateNmeshArchive,
  type NmeshGameManifest,
  type NmeshManifest,
  type NmeshResourceManifest,
  type NmeshRulesManifest,
  type Sha256Digest,
  type ValidatedNmeshPackage
} from "@meshwork/package-format";
import {
  createBundledPackageCatalog,
  type BundledPackageCatalog
} from "./bundled";
import { PackageError } from "./errors";
import { PackageInstaller, type PackageInstallCommit } from "./installer";
import {
  computeTrustedInitialDefinitionDigest,
  type PackageGameId,
  type PackageLaunchDescriptor
} from "./launch-descriptor";
import { computeLockDigest } from "./lock";
import {
  copyActivation,
  cloneData,
  copyInstalledPackage,
  freezeData,
  packageReference,
  referenceKey,
  validateActivationRecord,
  type DeletePreflight,
  type PackageActivationOptions,
  type DeleteResult,
  type PackageReference,
  type PackageRepository
} from "./repository";
import { compareSemver, resolveExactLock } from "./resolver";
import type {
  ActivationRecord,
  ExactLockNode,
  InstalledNmeshPackage,
  RulesApprovalEntry
} from "./types";
export type {
  DeletePreflight,
  DeleteResult,
  PackageActivationOptions,
  PackageReference,
  PackageGameId,
  PackageLaunchDescriptor
};

export interface PackageGameActivationOptions extends PackageActivationOptions {
  readonly gamePackage?: PackageReference;
}

type InstalledGamePackage = InstalledNmeshPackage & {
  readonly manifest: NmeshGameManifest;
};
type InstalledRulesPackage = InstalledNmeshPackage & {
  readonly manifest: NmeshRulesManifest;
};
type InstalledResourcePackage = InstalledNmeshPackage & {
  readonly manifest: NmeshResourceManifest;
};

type ValidatedActivation = Readonly<{
  activation: ActivationRecord;
  packages: readonly InstalledNmeshPackage[];
  game: InstalledGamePackage;
  rules: InstalledRulesPackage;
  resource: InstalledResourcePackage | null;
}>;

function activationRecordsEqual(
  left: ActivationRecord | undefined,
  right: ActivationRecord | undefined
): boolean {
  if (!left || !right) return left === right;
  return (
    left.lockDigest === right.lockDigest &&
    left.selectedResourcePackageDigest === right.selectedResourcePackageDigest
  );
}

function isGamePackage(
  value: InstalledNmeshPackage
): value is InstalledGamePackage {
  return value.manifest.package.kind === "game";
}

function isRulesPackage(
  value: InstalledNmeshPackage
): value is InstalledRulesPackage {
  return value.manifest.package.kind === "rules";
}

function isResourcePackage(
  value: InstalledNmeshPackage
): value is InstalledResourcePackage {
  return value.manifest.package.kind === "resource";
}

export type PackageTrust = "bundled-reviewed" | "local-untrusted-declarative";
export type PackageSource = "bundled" | "local";

export interface InstalledPackageSummary {
  readonly id: string;
  readonly version: string;
  readonly kind: "game" | "rules" | "resource";
  readonly title: string | null;
  readonly packageDigest: Sha256Digest;
  readonly archiveDigest: Sha256Digest;
  readonly active: boolean;
  readonly source: PackageSource;
  readonly trust: PackageTrust;
  readonly compatibility: Readonly<{
    platformApi: ">=1 <2";
    coreSemantics: readonly [2];
  }>;
}

export interface InstalledPackageDetails extends InstalledPackageSummary {
  readonly manifest: NmeshManifest;
  readonly payloadPaths: readonly string[];
  readonly imagePaths: readonly string[];
}

export interface PackageServiceSummary {
  readonly initialized: boolean;
  readonly activeGameId: PackageGameId | null;
  readonly activeLockDigest: Sha256Digest | null;
  readonly installedCount: number;
}

function packageFailure(
  code:
    | "ARCHIVE_DIGEST_MISMATCH"
    | "PACKAGE_DIGEST_MISMATCH"
    | "DEPENDENCY_UNRESOLVED"
    | "APPROVAL_REJECTED"
    | "LOCK_INVALID"
    | "REPOSITORY_NOT_FOUND"
    | "REPOSITORY_CORRUPT"
    | "REPOSITORY_CONFLICT"
    | "ACTIVATION_INVALID",
  phase: "archive" | "resolver" | "repository" | "activation",
  message: string,
  context: Readonly<Record<string, string | number | boolean>> = {}
): PackageError {
  return new PackageError(code, phase, message, context);
}

function failureContext(
  error: unknown,
  prefix: "original" | "recovery"
): Record<string, string> {
  if (error instanceof PackageError)
    return {
      [`${prefix}CauseName`]: error.name,
      [`${prefix}CauseMessage`]: error.message,
      [`${prefix}CauseCode`]: error.code,
      [`${prefix}CausePhase`]: error.phase,
      [`${prefix}CauseContext`]: JSON.stringify(error.context)
    };
  if (error instanceof Error)
    return {
      [`${prefix}CauseName`]: error.name,
      [`${prefix}CauseMessage`]: error.message
    };
  return { [`${prefix}CauseMessage`]: String(error) };
}

function repositoryRecoveryFailure(
  original: unknown,
  recovery: unknown,
  recoveryStage: "install" | "summary"
): PackageError {
  return packageFailure(
    "REPOSITORY_CORRUPT",
    "repository",
    "Package repository recovery failed",
    {
      recovery: true,
      recoveryStage,
      ...failureContext(original, "original"),
      ...failureContext(recovery, "recovery")
    }
  );
}

function exactNode(
  nodes: readonly ExactLockNode[],
  packageDigest: Sha256Digest,
  kind?: ExactLockNode["kind"]
): ExactLockNode {
  const matches = nodes.filter(
    node =>
      node.packageDigest === packageDigest && (!kind || node.kind === kind)
  );
  if (matches.length !== 1)
    throw packageFailure(
      "LOCK_INVALID",
      "activation",
      `Lock does not contain one exact ${kind ?? "package"} node`,
      { packageDigest }
    );
  return matches[0]!;
}

function nodeReference(
  nodes: readonly ExactLockNode[],
  packageDigest: Sha256Digest,
  kind: ExactLockNode["kind"]
): PackageReference {
  const node = exactNode(nodes, packageDigest, kind);
  return Object.freeze({
    packageDigest: node.packageDigest,
    archiveDigest: node.archiveDigest
  });
}

function validatedTrustedDefinitions(
  gameId: PackageGameId,
  rawGameConfig: JsonValue,
  rawRulesDefaults: JsonValue,
  approval: RulesApprovalEntry
): Readonly<{ gameConfig: JsonValue; rulesDefaults: JsonValue }> {
  const game = findFirstPartyGameImplementation(
    gameId,
    approval.rulesContract,
    approval.implementationId
  );
  if (!game)
    throw packageFailure(
      "APPROVAL_REJECTED",
      "activation",
      "Game has no reviewed first-party implementation",
      { gameId }
    );
  const gameConfig = cloneData(rawGameConfig);
  const rulesDefaults = cloneData(rawRulesDefaults);
  try {
    game.validateDefinitions({ gameConfig, rulesDefaults });
  } catch {
    throw packageFailure(
      "ACTIVATION_INVALID",
      "activation",
      "Trusted game configuration or rules defaults failed schema validation",
      { gameId }
    );
  }
  return freezeData({ gameConfig, rulesDefaults });
}

export class PackagePlatformService {
  readonly repository: PackageRepository;
  readonly installer: PackageInstaller;
  readonly #listeners = new Set<(summary: PackageServiceSummary) => void>();
  readonly #catalogFactory: () => Promise<BundledPackageCatalog>;
  #catalogPromise: Promise<BundledPackageCatalog> | null = null;
  #initializePromise: Promise<void> | null = null;
  #activationMutationTail: Promise<void> = Promise.resolve();
  #initialized = false;
  #lastSummary: PackageServiceSummary = freezeData({
    initialized: false,
    activeGameId: null,
    activeLockDigest: null,
    installedCount: 0
  });

  constructor(
    repository: PackageRepository,
    catalogFactory: () => Promise<BundledPackageCatalog> = createBundledPackageCatalog
  ) {
    this.repository = repository;
    this.#catalogFactory = catalogFactory;
    const commit: PackageInstallCommit = async (staged, ownsGeneration) => {
      await this.#commitStaged(staged, ownsGeneration);
    };
    this.installer = new PackageInstaller(commit);
  }

  #catalog(): Promise<BundledPackageCatalog> {
    this.#catalogPromise ??= this.#catalogFactory();
    return this.#catalogPromise;
  }

  async #withActivationMutation<T>(
    options: PackageActivationOptions,
    work: () => Promise<T>
  ): Promise<T> {
    options.signal?.throwIfAborted();
    const release = Promise.withResolvers<void>();
    const previous = this.#activationMutationTail;
    this.#activationMutationTail = previous.then(
      () => release.promise,
      () => release.promise
    );
    await previous.catch(() => undefined);
    try {
      options.signal?.throwIfAborted();
      return await work();
    } finally {
      release.resolve();
    }
  }

  async initialize(): Promise<void> {
    if (this.#initialized) return;
    if (!this.#initializePromise) {
      this.#initializePromise = this.#initialize().catch(error => {
        this.#initializePromise = null;
        throw error;
      });
    }
    return this.#initializePromise;
  }

  async #initialize(): Promise<void> {
    const catalog = await this.#catalog();
    const validatedBundled = await Promise.all(
      catalog.packages.map(record => this.#revalidate(record))
    );
    const missing: InstalledNmeshPackage[] = [];
    for (const record of validatedBundled) {
      const installed = await this.repository.getByArchiveDigest(
        record.archiveDigest
      );
      if (!installed) missing.push(record);
      else if (installed.packageDigest !== record.packageDigest)
        throw packageFailure(
          "REPOSITORY_CORRUPT",
          "repository",
          "Bundled archive digest resolved to a different package",
          { archiveDigest: record.archiveDigest }
        );
    }
    let active: ActivationRecord | undefined;
    let activeReadFailure: unknown;
    let activeReadFailed = false;
    try {
      active = await this.repository.getActive();
    } catch (error) {
      activeReadFailure = error;
      activeReadFailed = true;
    }
    if (activeReadFailed) {
      const repairActivation = this.#bundledDefaultActivation(
        catalog,
        validatedBundled
      );
      this.#buildLaunchDescriptor(
        catalog.defaultGameId,
        this.#materializeActivation(
          repairActivation,
          validatedBundled,
          catalog.defaultGameId
        )
      );
      try {
        await this.repository.installBatch(missing, repairActivation);
      } catch (error) {
        throw repositoryRecoveryFailure(activeReadFailure, error, "install");
      }
      let summary: PackageServiceSummary;
      try {
        summary = await this.#summary(true);
      } catch (error) {
        throw repositoryRecoveryFailure(activeReadFailure, error, "summary");
      }
      this.#initialized = true;
      this.#publishSummary(summary);
      return;
    }
    const defaultActivation = !active
      ? this.#bundledDefaultActivation(catalog, validatedBundled)
      : undefined;
    if (defaultActivation)
      this.#buildLaunchDescriptor(
        catalog.defaultGameId,
        this.#materializeActivation(
          defaultActivation,
          validatedBundled,
          catalog.defaultGameId
        )
      );
    if (missing.length > 0 || defaultActivation)
      await this.repository.installBatch(missing, defaultActivation);
    const summary = await this.#summary(true);
    this.#initialized = true;
    this.#publishSummary(summary);
  }

  #bundledDefaultActivation(
    catalog: BundledPackageCatalog,
    validatedBundled: readonly InstalledNmeshPackage[]
  ): ActivationRecord {
    const game = validatedBundled
      .filter(isGamePackage)
      .find(item => item.manifest.game.gameId === catalog.defaultGameId);
    if (!game)
      throw packageFailure(
        "REPOSITORY_CORRUPT",
        "repository",
        "Bundled default game is missing",
        { gameId: catalog.defaultGameId }
      );
    const resolved = resolveExactLock(
      game.packageDigest,
      validatedBundled,
      catalog.approvals
    );
    return this.#activationFor(
      game,
      resolved.lock,
      resolved.lockDigest,
      undefined
    );
  }

  getSummary(): PackageServiceSummary {
    return this.#lastSummary;
  }

  subscribe(listener: (summary: PackageServiceSummary) => void): () => void {
    this.#listeners.add(listener);
    listener(this.#lastSummary);
    return () => this.#listeners.delete(listener);
  }

  async #readValidatedInstalled(): Promise<readonly InstalledNmeshPackage[]> {
    const records = await this.repository.list();
    const validated = await Promise.all(
      records.map(record => this.#revalidate(record))
    );
    const coordinates = new Map<string, InstalledNmeshPackage>();
    for (const record of validated) {
      const key = `${record.manifest.package.id}\u0000${record.manifest.package.version}`;
      const prior = coordinates.get(key);
      if (prior && prior.packageDigest !== record.packageDigest)
        throw packageFailure(
          "REPOSITORY_CORRUPT",
          "repository",
          "Multiple exact identities occupy one package coordinate",
          {
            id: record.manifest.package.id,
            version: record.manifest.package.version
          }
        );
      coordinates.set(key, record);
    }
    return Object.freeze(validated);
  }

  async #summary(
    initialized = this.#initialized
  ): Promise<PackageServiceSummary> {
    const packages = initialized ? await this.#readValidatedInstalled() : [];
    const active = initialized ? await this.repository.getActive() : undefined;
    let activeGameId: PackageGameId | null = null;
    if (active) {
      const root = active.lock.nodes.find(
        node => node.packageDigest === active.lock.rootPackageDigest
      );
      const game = root
        ? packages.find(
            item =>
              item.packageDigest === root.packageDigest &&
              item.archiveDigest === root.archiveDigest
          )
        : undefined;
      if (game && isGamePackage(game)) activeGameId = game.manifest.game.gameId;
    }
    return freezeData({
      initialized,
      activeGameId,
      activeLockDigest: active?.lockDigest ?? null,
      installedCount: packages.length
    });
  }

  #publishSummary(summary: PackageServiceSummary): void {
    this.#lastSummary = summary;
    for (const listener of this.#listeners) listener(this.#lastSummary);
  }

  async #publish(): Promise<void> {
    this.#publishSummary(await this.#summary());
  }

  async #revalidate(
    record: InstalledNmeshPackage
  ): Promise<InstalledNmeshPackage> {
    let validated: ValidatedNmeshPackage;
    try {
      validated = await validateNmeshArchive(record.archiveBytes);
    } catch (error) {
      throw packageFailure(
        "REPOSITORY_CORRUPT",
        "repository",
        error instanceof Error ? error.message : "Retained archive is invalid",
        { archiveDigest: record.archiveDigest }
      );
    }
    if (validated.archiveDigest !== record.archiveDigest)
      throw packageFailure(
        "ARCHIVE_DIGEST_MISMATCH",
        "archive",
        "Retained archive digest changed during validation",
        { expected: record.archiveDigest, actual: validated.archiveDigest }
      );
    if (validated.packageDigest !== record.packageDigest)
      throw packageFailure(
        "PACKAGE_DIGEST_MISMATCH",
        "archive",
        "Retained package digest changed during validation",
        { expected: record.packageDigest, actual: validated.packageDigest }
      );
    return copyInstalledPackage({
      ...validated,
      archiveBytes: record.archiveBytes
    });
  }

  async #validatedInstalled(): Promise<readonly InstalledNmeshPackage[]> {
    await this.initialize();
    return this.#readValidatedInstalled();
  }

  #canonicalVariants(
    installed: readonly InstalledNmeshPackage[],
    catalog: BundledPackageCatalog,
    preferred?: InstalledNmeshPackage
  ): readonly InstalledNmeshPackage[] {
    const variants = new Map<Sha256Digest, InstalledNmeshPackage[]>();
    for (const record of installed) {
      const group = variants.get(record.packageDigest);
      if (group) group.push(record);
      else variants.set(record.packageDigest, [record]);
    }
    const selected: InstalledNmeshPackage[] = [];
    for (const [packageDigest, group] of variants) {
      if (group.length === 1) {
        selected.push(group[0]!);
        continue;
      }
      const exactPreferred =
        preferred?.packageDigest === packageDigest
          ? group.find(item => item.archiveDigest === preferred.archiveDigest)
          : undefined;
      const exactBundled = catalog.packages
        .filter(item => item.packageDigest === packageDigest)
        .map(item =>
          group.find(
            candidate => candidate.archiveDigest === item.archiveDigest
          )
        )
        .find((item): item is InstalledNmeshPackage => item !== undefined);
      const exact = exactPreferred ?? exactBundled;
      if (!exact)
        throw packageFailure(
          "ACTIVATION_INVALID",
          "activation",
          "Logical package has multiple untrusted archive variants",
          { packageDigest }
        );
      selected.push(exact);
    }
    return Object.freeze(selected);
  }
  #lockedPackages(
    activation: ActivationRecord,
    available: readonly InstalledNmeshPackage[]
  ): readonly InstalledNmeshPackage[] {
    return activation.lock.nodes.map(node => {
      const matches = available.filter(
        item =>
          item.packageDigest === node.packageDigest &&
          item.archiveDigest === node.archiveDigest &&
          item.manifest.package.id === node.id &&
          item.manifest.package.version === node.version &&
          item.manifest.package.kind === node.kind
      );
      if (matches.length !== 1)
        throw packageFailure(
          "LOCK_INVALID",
          "activation",
          "An activation lock node has no exact installed archive",
          { id: node.id, packageDigest: node.packageDigest }
        );
      return matches[0]!;
    });
  }

  #materializeActivation(
    activation: ActivationRecord,
    available: readonly InstalledNmeshPackage[],
    expectedGameId: PackageGameId
  ): ValidatedActivation {
    return this.#materializeExactActivation(
      activation,
      this.#lockedPackages(activation, available),
      expectedGameId
    );
  }

  #materializeExactActivation(
    activation: ActivationRecord,
    locked: readonly InstalledNmeshPackage[],
    expectedGameId: PackageGameId
  ): ValidatedActivation {
    const game = locked.find(
      item => item.packageDigest === activation.lock.rootPackageDigest
    );
    if (!game || !isGamePackage(game))
      throw packageFailure(
        "ACTIVATION_INVALID",
        "activation",
        "Activation root is not an installed game"
      );
    if (game.manifest.game.gameId !== expectedGameId)
      throw packageFailure(
        "ACTIVATION_INVALID",
        "activation",
        "Activation belongs to a different game",
        { expectedGameId, activationGameId: game.manifest.game.gameId }
      );
    const rootNode = exactNode(
      activation.lock.nodes,
      game.packageDigest,
      "game"
    );
    const rulesEdge = rootNode.dependencies.find(edge => edge.role === "rules");
    if (!rulesEdge)
      throw packageFailure(
        "LOCK_INVALID",
        "activation",
        "Game lock has no rules edge"
      );
    const rules = locked.find(
      item => item.packageDigest === rulesEdge.packageDigest
    );
    if (!rules || !isRulesPackage(rules))
      throw packageFailure(
        "LOCK_INVALID",
        "activation",
        "Game rules edge is not exact"
      );
    const resource = activation.selectedResourcePackageDigest
      ? this.#selectLockedResource(
          game,
          activation.lock.nodes,
          locked,
          nodeReference(
            activation.lock.nodes,
            activation.selectedResourcePackageDigest,
            "resource"
          ),
          activation.lock.rulesApproval
        )
      : null;
    return freezeData({
      activation: copyActivation(activation),
      packages: locked.map(copyInstalledPackage),
      game: copyInstalledPackage(game) as InstalledGamePackage,
      rules: copyInstalledPackage(rules) as InstalledRulesPackage,
      resource: resource
        ? (copyInstalledPackage(resource) as InstalledResourcePackage)
        : null
    });
  }

  async #validatedActivation(
    suppliedActivation: ActivationRecord,
    expectedGameId: PackageGameId
  ): Promise<ValidatedActivation> {
    let activation: ActivationRecord;
    try {
      activation = validateActivationRecord(copyActivation(suppliedActivation));
    } catch (error) {
      throw packageFailure(
        "LOCK_INVALID",
        "activation",
        error instanceof Error
          ? error.message
          : "Activation record schema validation failed"
      );
    }
    const installed = await this.#validatedInstalled();
    if (computeLockDigest(activation.lock) !== activation.lockDigest)
      throw packageFailure(
        "LOCK_INVALID",
        "activation",
        "Activation lock digest is invalid"
      );
    const locked = this.#lockedPackages(activation, installed);
    const catalog = await this.#catalog();
    let resolved;
    try {
      resolved = resolveExactLock(
        activation.lock.rootPackageDigest,
        locked,
        catalog.approvals
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Activation validation failed";
      throw packageFailure(
        message.toLowerCase().includes("approval")
          ? "APPROVAL_REJECTED"
          : "LOCK_INVALID",
        "activation",
        message
      );
    }
    const approved = resolved.lock.rulesApproval;
    const supplied = activation.lock.rulesApproval;
    if (
      approved.rulesPackageDigest !== supplied.rulesPackageDigest ||
      approved.rulesContract !== supplied.rulesContract ||
      approved.apiVersion !== supplied.apiVersion ||
      approved.coreSemanticsVersion !== supplied.coreSemanticsVersion ||
      approved.implementationId !== supplied.implementationId ||
      approved.implementationDigest !== supplied.implementationDigest ||
      approved.schemas.command !== supplied.schemas.command ||
      approved.schemas.config !== supplied.schemas.config ||
      approved.schemas.state !== supplied.schemas.state ||
      approved.schemas.event !== supplied.schemas.event ||
      approved.schemas.schedulerPayload !== supplied.schemas.schedulerPayload
    )
      throw packageFailure(
        "APPROVAL_REJECTED",
        "activation",
        "Activation rules approval is not reviewed"
      );
    if (resolved.lockDigest !== activation.lockDigest)
      throw packageFailure(
        "LOCK_INVALID",
        "activation",
        "Activation no longer resolves to its exact lock"
      );
    return this.#materializeExactActivation(activation, locked, expectedGameId);
  }

  #selectLockedResource(
    game: InstalledGamePackage,
    nodes: readonly ExactLockNode[],
    locked: readonly InstalledNmeshPackage[],
    reference: PackageReference,
    approval: RulesApprovalEntry
  ): InstalledResourcePackage {
    const root = exactNode(nodes, game.packageDigest, "game");
    const edge = root.dependencies.find(
      dependency =>
        dependency.role === "resource" &&
        dependency.packageDigest === reference.packageDigest
    );
    const node = nodes.find(
      item =>
        item.kind === "resource" &&
        item.packageDigest === reference.packageDigest &&
        item.archiveDigest === reference.archiveDigest
    );
    const resource = locked.find(
      (item): item is InstalledResourcePackage =>
        item.packageDigest === reference.packageDigest &&
        item.archiveDigest === reference.archiveDigest &&
        isResourcePackage(item)
    );
    if (
      !edge ||
      !node ||
      edge.id !== node.id ||
      !resource ||
      edge.id !== resource.manifest.package.id ||
      !game.manifest.game.defaultResources.includes(edge.id) ||
      !resource.manifest.resource.contracts.includes(approval.rulesContract)
    )
      throw packageFailure(
        "ACTIVATION_INVALID",
        "activation",
        "Selected resource is not an exact compatible node in the game lock",
        {
          packageDigest: reference.packageDigest,
          archiveDigest: reference.archiveDigest
        }
      );
    return resource;
  }

  #activationFor(
    game: InstalledGamePackage,
    lock: ActivationRecord["lock"],
    lockDigest: Sha256Digest,
    selected?: PackageReference
  ): ActivationRecord {
    const root = exactNode(lock.nodes, game.packageDigest, "game");
    const resourceEdges = root.dependencies.filter(
      edge => edge.role === "resource"
    );
    const selectedDigest =
      selected?.packageDigest ??
      game.manifest.game.defaultResources
        .map(id => resourceEdges.find(edge => edge.id === id)?.packageDigest)
        .find((digest): digest is Sha256Digest => digest !== undefined) ??
      null;
    return freezeData({
      lock,
      lockDigest,
      selectedResourcePackageDigest: selectedDigest
    });
  }

  async #commitStaged(
    staged: Readonly<{
      bytes: Uint8Array;
      sourceLabel: string;
      validated: ValidatedNmeshPackage;
    }>,
    ownsGeneration: () => boolean
  ): Promise<void> {
    return this.#withActivationMutation({}, async () => {
      if (!ownsGeneration())
        throw packageFailure(
          "REPOSITORY_NOT_FOUND",
          "repository",
          "Staged package is no longer current"
        );
      await this.#commitStagedMutation(staged, ownsGeneration);
    });
  }

  async #commitStagedMutation(
    staged: Readonly<{
      bytes: Uint8Array;
      sourceLabel: string;
      validated: ValidatedNmeshPackage;
    }>,
    ownsGeneration: () => boolean
  ): Promise<void> {
    await this.initialize();
    const exact = await validateNmeshArchive(staged.bytes);
    if (
      exact.packageDigest !== staged.validated.packageDigest ||
      exact.archiveDigest !== staged.validated.archiveDigest
    )
      throw packageFailure(
        "PACKAGE_DIGEST_MISMATCH",
        "archive",
        "Staged archive identity changed before confirmation"
      );
    const candidate: InstalledNmeshPackage = copyInstalledPackage({
      ...exact,
      archiveBytes: staged.bytes
    });
    const installed = await this.#validatedInstalled();
    if (
      installed.some(
        item =>
          item.packageDigest === candidate.packageDigest &&
          item.archiveDigest === candidate.archiveDigest
      )
    )
      throw packageFailure(
        "REPOSITORY_CONFLICT",
        "repository",
        "The exact staged archive is already installed",
        {
          packageDigest: candidate.packageDigest,
          archiveDigest: candidate.archiveDigest
        }
      );
    const previousActivation = await this.repository.getActive();
    let activation: ActivationRecord | undefined;
    if (isGamePackage(candidate)) {
      const catalog = await this.#catalog();
      const resolvable = this.#canonicalVariants(
        [...installed, candidate],
        catalog,
        candidate
      );
      let resolved;
      try {
        resolved = resolveExactLock(
          candidate.packageDigest,
          resolvable,
          catalog.approvals
        );
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Game dependencies failed";
        throw packageFailure(
          message.toLowerCase().includes("approval")
            ? "APPROVAL_REJECTED"
            : "DEPENDENCY_UNRESOLVED",
          "resolver",
          message
        );
      }
      activation = this.#activationFor(
        candidate,
        resolved.lock,
        resolved.lockDigest
      );
      this.#buildLaunchDescriptor(
        candidate.manifest.game.gameId,
        this.#materializeActivation(
          activation,
          resolvable,
          candidate.manifest.game.gameId
        )
      );
    }
    if (!ownsGeneration())
      throw packageFailure(
        "REPOSITORY_NOT_FOUND",
        "repository",
        "Staged package is no longer current"
      );
    await this.repository.installBatch([candidate], activation);
    if (!ownsGeneration()) {
      const currentActivation = await this.repository.getActive();
      const expectedActivation = activation ?? previousActivation;
      const expectedActivationStillCurrent = activationRecordsEqual(
        currentActivation,
        expectedActivation
      );
      if (!expectedActivationStillCurrent)
        throw packageFailure(
          "REPOSITORY_CONFLICT",
          "repository",
          "Stale install completed after another activation took ownership"
        );
      await this.repository.deletePackage(packageReference(candidate), true);
      if (previousActivation)
        await this.repository.activate(previousActivation);
      throw packageFailure(
        "REPOSITORY_CONFLICT",
        "repository",
        "Staged confirmation was cancelled during repository commit",
        {
          packageDigest: candidate.packageDigest,
          archiveDigest: candidate.archiveDigest
        }
      );
    }
    await this.#publish();
  }

  async listInstalledPackages(): Promise<readonly InstalledPackageSummary[]> {
    const [installed, active, catalog] = await Promise.all([
      this.#validatedInstalled(),
      this.repository.getActive(),
      this.#catalog()
    ]);
    const bundled = new Set(
      catalog.packages.map(
        item => `${item.packageDigest}\u0000${item.archiveDigest}`
      )
    );
    const activeReferences = new Set(
      active?.lock.nodes.map(node =>
        referenceKey({
          packageDigest: node.packageDigest,
          archiveDigest: node.archiveDigest
        })
      ) ?? []
    );
    return freezeData(
      installed.map(record => {
        const isBundled = bundled.has(
          `${record.packageDigest}\u0000${record.archiveDigest}`
        );
        return {
          id: record.manifest.package.id,
          version: record.manifest.package.version,
          kind: record.manifest.package.kind,
          title: record.manifest.package.title ?? null,
          packageDigest: record.packageDigest,
          archiveDigest: record.archiveDigest,
          active: activeReferences.has(referenceKey(packageReference(record))),
          source: isBundled ? "bundled" : "local",
          trust: isBundled ? "bundled-reviewed" : "local-untrusted-declarative",
          compatibility: {
            platformApi: record.manifest.compatibility.platformApi,
            coreSemantics: [...record.manifest.compatibility.coreSemantics] as [
              2
            ]
          }
        } satisfies InstalledPackageSummary;
      })
    );
  }

  async getPackageDetails(
    reference: PackageReference
  ): Promise<InstalledPackageDetails> {
    const summaries = await this.listInstalledPackages();
    const summary = summaries.find(
      item =>
        item.packageDigest === reference.packageDigest &&
        item.archiveDigest === reference.archiveDigest
    );
    const record = (await this.#validatedInstalled()).find(
      item =>
        item.packageDigest === reference.packageDigest &&
        item.archiveDigest === reference.archiveDigest
    );
    if (!summary || !record)
      throw packageFailure(
        "REPOSITORY_NOT_FOUND",
        "repository",
        "Package is not installed",
        {
          packageDigest: reference.packageDigest,
          archiveDigest: reference.archiveDigest
        }
      );
    return freezeData({
      ...summary,
      manifest: record.manifest,
      payloadPaths: Object.keys(record.payloads).sort(),
      imagePaths: Object.keys(record.images).sort()
    });
  }

  async activateGame(
    gameId: PackageGameId,
    selectedResource?: PackageReference,
    options: PackageGameActivationOptions = {}
  ): Promise<ActivationRecord> {
    return this.#withActivationMutation(options, () =>
      this.#activateGameMutation(gameId, selectedResource, options)
    );
  }

  async #activateGameMutation(
    gameId: PackageGameId,
    selectedResource: PackageReference | undefined,
    options: PackageGameActivationOptions
  ): Promise<ActivationRecord> {
    const firstPartyGame = findFirstPartyGame(gameId);
    if (!firstPartyGame)
      throw packageFailure(
        "APPROVAL_REJECTED",
        "activation",
        "Game has no reviewed first-party implementation",
        { gameId }
      );
    const installed = await this.#validatedInstalled();
    const catalog = await this.#catalog();
    const requested = options.gamePackage;
    const preferred = requested
      ? installed.find(
          item =>
            item.packageDigest === requested.packageDigest &&
            item.archiveDigest === requested.archiveDigest
        )
      : undefined;
    if (
      requested &&
      (!preferred ||
        !isGamePackage(preferred) ||
        preferred.manifest.game.gameId !== gameId)
    )
      throw packageFailure(
        "REPOSITORY_NOT_FOUND",
        "repository",
        "Requested exact game package is not installed for this game",
        { gameId, ...requested }
      );
    const resolvable = this.#canonicalVariants(installed, catalog, preferred);
    const game =
      preferred && isGamePackage(preferred)
        ? preferred
        : resolvable
            .filter(isGamePackage)
            .filter(item => item.manifest.game.gameId === firstPartyGame.gameId)
            .sort((left, right) =>
              compareSemver(
                right.manifest.package.version,
                left.manifest.package.version
              )
            )[0];
    if (!game)
      throw packageFailure(
        "REPOSITORY_NOT_FOUND",
        "repository",
        "Requested game is not installed",
        { gameId }
      );
    let resolved;
    try {
      resolved = resolveExactLock(
        game.packageDigest,
        resolvable,
        catalog.approvals
      );
    } catch (error) {
      throw packageFailure(
        "APPROVAL_REJECTED",
        "resolver",
        error instanceof Error ? error.message : "Game activation was rejected",
        { gameId }
      );
    }
    const activation = this.#activationFor(
      game,
      resolved.lock,
      resolved.lockDigest,
      selectedResource
    );
    if (activation.selectedResourcePackageDigest)
      this.#selectLockedResource(
        game,
        resolved.lock.nodes,
        resolvable,
        selectedResource ??
          nodeReference(
            resolved.lock.nodes,
            activation.selectedResourcePackageDigest,
            "resource"
          ),
        resolved.lock.rulesApproval
      );
    this.#buildLaunchDescriptor(
      gameId,
      this.#materializeActivation(activation, resolvable, gameId)
    );
    await this.repository.activate(activation, options);
    await this.#publish();
    return copyActivation(activation);
  }

  async selectResource(
    gameId: PackageGameId,
    selectedResource: PackageReference,
    options: PackageActivationOptions = {}
  ): Promise<ActivationRecord> {
    return this.#withActivationMutation(options, () =>
      this.#selectResourceMutation(gameId, selectedResource, options)
    );
  }

  async #selectResourceMutation(
    gameId: PackageGameId,
    selectedResource: PackageReference,
    options: PackageActivationOptions
  ): Promise<ActivationRecord> {
    const active = await this.repository.getActive();
    if (!active)
      throw packageFailure(
        "ACTIVATION_INVALID",
        "activation",
        "No package activation exists"
      );
    const current = await this.#validatedActivation(active, gameId);
    this.#selectLockedResource(
      current.game,
      current.activation.lock.nodes,
      current.packages,
      selectedResource,
      current.activation.lock.rulesApproval
    );
    const activation = freezeData({
      lock: current.activation.lock,
      lockDigest: current.activation.lockDigest,
      selectedResourcePackageDigest: selectedResource.packageDigest
    });
    this.#buildLaunchDescriptor(
      gameId,
      this.#materializeActivation(activation, current.packages, gameId)
    );
    await this.repository.activate(activation, options);
    await this.#publish();
    if (options.signal?.aborted) {
      const latest = await this.repository.getActive();
      if (activationRecordsEqual(latest, activation)) {
        await this.repository.activate(current.activation);
        await this.#publish();
      }
      options.signal.throwIfAborted();
    }
    return copyActivation(activation);
  }

  #buildLaunchDescriptor(
    gameId: PackageGameId,
    validated: ValidatedActivation
  ): PackageLaunchDescriptor {
    const gameManifest = validated.game.manifest;
    const rulesManifest = validated.rules.manifest;
    if (
      gameManifest.package.kind !== "game" ||
      rulesManifest.package.kind !== "rules"
    )
      throw packageFailure(
        "ACTIVATION_INVALID",
        "activation",
        "Launch packages have invalid kinds"
      );
    const rawGameConfig = validated.game.payloads[gameManifest.game.config];
    const rawRulesDefaults =
      validated.rules.payloads[rulesManifest.rules.defaults];
    if (rawGameConfig === undefined || rawRulesDefaults === undefined)
      throw packageFailure(
        "REPOSITORY_CORRUPT",
        "repository",
        "Launch package payload is missing"
      );
    const { gameConfig, rulesDefaults } = validatedTrustedDefinitions(
      gameId,
      rawGameConfig,
      rawRulesDefaults,
      validated.activation.lock.rulesApproval
    );
    let resourceTheme: JsonValue | null = null;
    if (validated.resource) {
      const manifest = validated.resource.manifest;
      if (manifest.package.kind !== "resource")
        throw packageFailure(
          "ACTIVATION_INVALID",
          "activation",
          "Selected resource has invalid kind"
        );
      const themePath = manifest.resource.locales.palette;
      if (themePath) {
        const theme = validated.resource.payloads[themePath];
        if (theme === undefined)
          throw packageFailure(
            "REPOSITORY_CORRUPT",
            "repository",
            "Selected resource payload is missing"
          );
        resourceTheme = cloneData(theme);
      }
    }
    try {
      findFirstPartyGameImplementation(
        gameId,
        validated.activation.lock.rulesApproval.rulesContract,
        validated.activation.lock.rulesApproval.implementationId
      )?.validateResourceTheme(resourceTheme);
    } catch {
      throw packageFailure(
        "ACTIVATION_INVALID",
        "activation",
        "Selected presentation resource failed schema validation",
        { gameId }
      );
    }
    return freezeData({
      gameId,
      activation: validated.activation,
      packages: validated.packages,
      gamePackage: validated.game,
      rulesPackage: validated.rules,
      resourcePackage: validated.resource,
      rulesApproval: validated.activation.lock.rulesApproval,
      gameConfig,
      rulesDefaults,
      resourceTheme,
      trustedInitialDefinitionDigest: computeTrustedInitialDefinitionDigest({
        gameConfig,
        rulesDefaults
      })
    });
  }

  async getLaunchDescriptorForActivation(
    gameId: PackageGameId,
    activation: ActivationRecord
  ): Promise<PackageLaunchDescriptor> {
    const validated = await this.#validatedActivation(activation, gameId);
    return this.#buildLaunchDescriptor(gameId, validated);
  }

  async activateExact(
    gameId: PackageGameId,
    activation: ActivationRecord,
    options: PackageActivationOptions = {}
  ): Promise<PackageLaunchDescriptor> {
    return this.#withActivationMutation(options, async () => {
      const descriptor = await this.getLaunchDescriptorForActivation(
        gameId,
        activation
      );
      await this.repository.activate(descriptor.activation, options);
      await this.#publish();
      return descriptor;
    });
  }

  async getLaunchDescriptor(
    gameId: PackageGameId,
    gamePackage?: PackageReference
  ): Promise<PackageLaunchDescriptor> {
    const active = await this.repository.getActive();
    let validated: ValidatedActivation | undefined;
    const selectedRootMatches =
      !gamePackage ||
      active?.lock.nodes.some(
        node =>
          node.packageDigest === active.lock.rootPackageDigest &&
          node.packageDigest === gamePackage.packageDigest &&
          node.archiveDigest === gamePackage.archiveDigest
      );
    if (active && selectedRootMatches) {
      try {
        validated = await this.#validatedActivation(active, gameId);
      } catch (error) {
        if (
          !(error instanceof PackageError) ||
          (error.code !== "ACTIVATION_INVALID" &&
            error.code !== "REPOSITORY_NOT_FOUND")
        )
          throw error;
      }
    }
    if (!validated) {
      const activation = await this.activateGame(
        gameId,
        undefined,
        gamePackage ? { gamePackage } : undefined
      );
      validated = await this.#validatedActivation(activation, gameId);
    }
    return this.#buildLaunchDescriptor(gameId, validated);
  }

  async deletePreflight(reference: PackageReference): Promise<DeletePreflight> {
    await this.initialize();
    return freezeData(await this.repository.deletePreflight(reference));
  }

  async deletePackage(
    reference: PackageReference,
    force = false
  ): Promise<DeleteResult> {
    await this.initialize();
    const result = await this.repository.deletePackage(reference, force);
    await this.#publish();
    return freezeData(result);
  }

  async reinstallBundledPackage(
    reference: PackageReference
  ): Promise<InstalledPackageSummary> {
    await this.initialize();
    const catalog = await this.#catalog();
    const bundled = catalog.packages.find(
      item =>
        item.packageDigest === reference.packageDigest &&
        item.archiveDigest === reference.archiveDigest
    );
    if (!bundled)
      throw packageFailure(
        "REPOSITORY_NOT_FOUND",
        "repository",
        "Exact bundled package is unknown",
        {
          packageDigest: reference.packageDigest,
          archiveDigest: reference.archiveDigest
        }
      );
    const exact = await this.#revalidate(bundled);
    const existing = await this.repository.getByArchiveDigest(
      exact.archiveDigest
    );
    if (!existing) await this.repository.installBatch([exact]);
    if (!(await this.repository.getActive()))
      await this.activateGame(catalog.defaultGameId);
    const summary = (await this.listInstalledPackages()).find(
      item =>
        item.packageDigest === exact.packageDigest &&
        item.archiveDigest === exact.archiveDigest
    );
    if (!summary)
      throw packageFailure(
        "REPOSITORY_CORRUPT",
        "repository",
        "Bundled reinstall did not persist the exact package"
      );
    await this.#publish();
    return summary;
  }
}
