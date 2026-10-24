import { canonicalHash } from "@meshwork/core";
import { describe, expect, test } from "bun:test";
import { zipSync, type Zippable } from "fflate";
import {
  packNmesh,
  validateNmeshArchive,
  type NmeshAuthorManifest,
  type NmeshDependency,
  type NmeshPackageKind,
  type Sha256Digest
} from "@meshwork/package-format";
import {
  createBundledPackageCatalog,
  type BundledPackageCatalog
} from "../../../src/platform/packages/bundled";
import { PackageError } from "../../../src/platform/packages/errors";
import { IndexedDbPackageRepository } from "../../../src/platform/packages/indexeddb-repository";
import { computeLockDigest } from "../../../src/platform/packages/lock";
import { MemoryPackageRepository } from "../../../src/platform/packages/memory-repository";
import {
  packageReference,
  type DeletePreflight,
  type DeleteResult,
  type PackageActivationOptions,
  type PackageDigest,
  type PackagePin,
  type PackageRepository,
  type PinOwnerKind
} from "../../../src/platform/packages/repository";
import { PackagePlatformService } from "../../../src/platform/packages/service";
import type {
  ActivationRecord,
  ExactLock,
  InstalledNmeshPackage,
  PackageReference
} from "../../../src/platform/packages/types";

const encoder = new TextEncoder();
const BUNDLED_PACKAGE_COUNT = 22;

async function declarativeArchive(options: {
  id: string;
  version?: string;
  kind: NmeshPackageKind;
  dependencies?: readonly NmeshDependency[];
  rulesContract?: string;
  gameId?: string;
  gameRulesId?: string;
  defaultResources?: readonly string[];
  gamePayload?: unknown;
  resourcePayload?: unknown;
  resourceContracts?: readonly string[];
}): Promise<Uint8Array> {
  const version = options.version ?? "0.1.0";
  const dependencies = options.dependencies ?? [];
  let payloadPath: string;
  let payload: unknown;
  let kindData: unknown;
  if (options.kind === "game") {
    payloadPath = "game/config.json";
    const defaultResources = options.defaultResources ?? ["@fixture/resources"];
    payload = options.gamePayload ?? {
      schemaVersion: 1,
      mode: "local-two-player",
      players: ["dark", "light"],
      ...(defaultResources[0]
        ? { defaultResourcePackage: defaultResources[0] }
        : {})
    };
    kindData = {
      gameId: options.gameId ?? "disk-flipping",
      rules: options.gameRulesId ?? "@fixture/rules",
      config: payloadPath,
      topology: "square",
      defaultResources
    };
  } else if (options.kind === "rules") {
    payloadPath = "rules/defaults.json";
    payload = { schemaVersion: 1, boardSize: 8, startingPlayer: "dark" };
    kindData = {
      contract: options.rulesContract ?? "@meshwork/rules-disk-flipping/v1",
      topologies: ["square"],
      defaults: payloadPath
    };
  } else {
    payloadPath = "resources/palette.json";
    payload = options.resourcePayload ?? { schemaVersion: 1, palettes: {} };
    kindData = {
      contracts: options.resourceContracts ?? [
        "@meshwork/rules-disk-flipping/v1"
      ],
      assets: {},
      locales: { palette: payloadPath }
    };
  }
  const payloadBytes = encoder.encode(JSON.stringify(payload));
  const packed = await packNmesh({
    manifest: {
      formatVersion: 1,
      apiVersion: 1,
      coreSemanticsVersion: 2,
      package: { id: options.id, version, kind: options.kind },
      compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
      dependencies,
      [options.kind]: kindData
    } as unknown as NmeshAuthorManifest,
    files: { [payloadPath]: payloadBytes }
  });
  return packed.bytes;
}

async function installed(bytes: Uint8Array): Promise<InstalledNmeshPackage> {
  return { ...(await validateNmeshArchive(bytes)), archiveBytes: bytes };
}

async function alternateArchive(
  record: InstalledNmeshPackage
): Promise<InstalledNmeshPackage> {
  const validated = await validateNmeshArchive(record.archiveBytes);
  const entries: Zippable = {
    "manifest.json": encoder.encode(JSON.stringify(validated.manifest)),
    ...validated.entries
  };
  const archiveBytes = zipSync(entries, {
    level: 0,
    mtime: new Date(2001, 0, 1)
  });
  const alternate = await installed(archiveBytes);
  expect(alternate.packageDigest).toBe(record.packageDigest);
  expect(alternate.archiveDigest).not.toBe(record.archiveDigest);
  return alternate;
}

function bundledById(
  catalog: BundledPackageCatalog,
  id: string,
  version = "0.1.0"
) {
  const record = catalog.packages.find(
    item =>
      item.manifest.package.id === id &&
      item.manifest.package.version === version
  );
  if (!record) throw new Error(`Missing bundled fixture ${id}@${version}`);
  return record;
}

async function overwriteIndexedDbActive(value: unknown): Promise<void> {
  if (!globalThis.indexedDB) throw new Error("IndexedDB unavailable");
  const open = globalThis.indexedDB.open("meshwork-packages", 1);
  const opened = Promise.withResolvers<IDBDatabase>();
  open.onsuccess = () => opened.resolve(open.result);
  open.onerror = () => opened.reject(open.error);
  const database = await opened.promise;
  const transaction = database.transaction("state", "readwrite");
  transaction.objectStore("state").put(value, "active");
  const completed = Promise.withResolvers<void>();
  transaction.oncomplete = () => completed.resolve();
  transaction.onabort = () => completed.reject(transaction.error);
  transaction.onerror = () => undefined;
  await completed.promise;
  database.close();
}
class CorruptOnListRepository implements PackageRepository {
  readonly inner = new MemoryPackageRepository();
  corrupt = false;
  activateCalls = 0;
  getActiveCalls = 0;

  installBatch(
    packages: readonly InstalledNmeshPackage[],
    activation?: ActivationRecord
  ): Promise<void> {
    return this.inner.installBatch(packages, activation);
  }

  activate(
    activation: ActivationRecord,
    options?: PackageActivationOptions
  ): Promise<void> {
    this.activateCalls += 1;
    return this.inner.activate(activation, options);
  }

  async list(): Promise<readonly InstalledNmeshPackage[]> {
    const packages = await this.inner.list();
    if (!this.corrupt || packages.length === 0) return packages;
    const first = packages[0]!;
    const archiveBytes = first.archiveBytes.slice();
    archiveBytes[0] = (archiveBytes[0] ?? 0) ^ 1;
    return [{ ...first, archiveBytes }, ...packages.slice(1)];
  }

  get(reference: PackageReference): Promise<InstalledNmeshPackage | undefined> {
    return this.inner.get(reference);
  }

  listByPackageDigest(
    digest: PackageDigest
  ): Promise<readonly InstalledNmeshPackage[]> {
    return this.inner.listByPackageDigest(digest);
  }

  getByArchiveDigest(
    digest: PackageDigest
  ): Promise<InstalledNmeshPackage | undefined> {
    return this.inner.getByArchiveDigest(digest);
  }

  getActive(): Promise<ActivationRecord | undefined> {
    this.getActiveCalls += 1;
    return this.inner.getActive();
  }

  setPinnedReferences(
    ownerKind: PinOwnerKind,
    ownerId: string,
    references: readonly PackageReference[]
  ): Promise<void> {
    return this.inner.setPinnedReferences(ownerKind, ownerId, references);
  }

  replacePinnedReferences(pins: readonly PackagePin[]): Promise<void> {
    return this.inner.replacePinnedReferences(pins);
  }

  deletePreflight(reference: PackageReference): Promise<DeletePreflight> {
    return this.inner.deletePreflight(reference);
  }

  deletePackage(
    reference: PackageReference,
    force?: boolean
  ): Promise<DeleteResult> {
    return this.inner.deletePackage(reference, force);
  }
}

class DelayedInstallRepository extends CorruptOnListRepository {
  #started: Promise<void> = Promise.resolve();
  activationInstallCommits = 0;
  #release: Promise<void> = Promise.resolve();
  #markStarted: (() => void) | null = null;
  #allowCommit: (() => void) | null = null;
  #pause = false;

  pauseNextInstall(): void {
    this.#pause = true;
    const started = Promise.withResolvers<void>();
    this.#started = started.promise;
    this.#markStarted = started.resolve;
    const release = Promise.withResolvers<void>();
    this.#release = release.promise;
    this.#allowCommit = release.resolve;
  }

  waitUntilInstallStarted(): Promise<void> {
    return this.#started;
  }

  releaseInstall(): void {
    this.#allowCommit?.();
  }

  override async installBatch(
    packages: readonly InstalledNmeshPackage[],
    activation?: ActivationRecord
  ): Promise<void> {
    if (this.#pause) {
      this.#pause = false;
      this.#markStarted?.();
      await this.#release;
    }
    await super.installBatch(packages, activation);
    if (activation) this.activationInstallCommits += 1;
  }
}

class PostCommitDelayedInstallRepository extends CorruptOnListRepository {
  #committed: Promise<void> = Promise.resolve();
  #release: Promise<void> = Promise.resolve();
  #markCommitted: (() => void) | null = null;
  #allowReturn: (() => void) | null = null;
  #pause = false;

  pauseNextInstallAfterCommit(): void {
    this.#pause = true;
    const committed = Promise.withResolvers<void>();
    this.#committed = committed.promise;
    this.#markCommitted = committed.resolve;
    const release = Promise.withResolvers<void>();
    this.#release = release.promise;
    this.#allowReturn = release.resolve;
  }

  waitUntilInstallCommitted(): Promise<void> {
    return this.#committed;
  }

  releaseInstall(): void {
    this.#allowReturn?.();
  }

  override async installBatch(
    packages: readonly InstalledNmeshPackage[],
    activation?: ActivationRecord
  ): Promise<void> {
    await super.installBatch(packages, activation);
    if (!this.#pause) return;
    this.#pause = false;
    this.#markCommitted?.();
    await this.#release;
  }
}

class PostCommitDelayedPublishRepository extends CorruptOnListRepository {
  #publishStarted: Promise<void> = Promise.resolve();
  #releaseList: Promise<void> = Promise.resolve();
  #markPublishStarted: (() => void) | null = null;
  #allowList: (() => void) | null = null;
  #pauseList = false;
  #armed = false;

  pausePublishAfterNextActivation(): void {
    this.#armed = true;
    const started = Promise.withResolvers<void>();
    this.#publishStarted = started.promise;
    this.#markPublishStarted = started.resolve;
    const release = Promise.withResolvers<void>();
    this.#releaseList = release.promise;
    this.#allowList = release.resolve;
  }

  waitUntilPublishStarted(): Promise<void> {
    return this.#publishStarted;
  }

  releasePublish(): void {
    this.#allowList?.();
  }

  override async activate(
    activation: ActivationRecord,
    options: PackageActivationOptions = {}
  ): Promise<void> {
    await super.activate(activation, options);
    if (!this.#armed) return;
    this.#armed = false;
    this.#pauseList = true;
  }

  override async list(): Promise<readonly InstalledNmeshPackage[]> {
    if (this.#pauseList) {
      this.#pauseList = false;
      this.#markPublishStarted?.();
      await this.#releaseList;
    }
    return super.list();
  }
}

class DeferredActivationRepository extends CorruptOnListRepository {
  readonly committedLockDigests: Sha256Digest[] = [];
  #started: Promise<void> = Promise.resolve();
  #release: Promise<void> = Promise.resolve();
  #markStarted: (() => void) | null = null;
  #allowCommit: (() => void) | null = null;
  #pause = false;

  pauseNextActivation(): void {
    this.#pause = true;
    const started = Promise.withResolvers<void>();
    this.#started = started.promise;
    this.#markStarted = started.resolve;
    const release = Promise.withResolvers<void>();
    this.#release = release.promise;
    this.#allowCommit = release.resolve;
  }

  waitUntilActivationStarted(): Promise<void> {
    return this.#started;
  }

  releaseActivation(): void {
    this.#allowCommit?.();
  }

  override async activate(
    activation: ActivationRecord,
    options: PackageActivationOptions = {}
  ): Promise<void> {
    if (this.#pause) {
      this.#pause = false;
      this.#markStarted?.();
      await this.#release;
    }
    options.signal?.throwIfAborted();
    await super.activate(activation, options);
    this.committedLockDigests.push(activation.lockDigest);
  }
}

class RejectingActiveRepository extends CorruptOnListRepository {
  rejectActive = true;
  failNextRepair = false;
  installCalls = 0;
  lastInstalled: readonly InstalledNmeshPackage[] = [];
  lastActivation: ActivationRecord | undefined;

  override async installBatch(
    packages: readonly InstalledNmeshPackage[],
    activation?: ActivationRecord
  ): Promise<void> {
    this.installCalls += 1;
    this.lastInstalled = packages;
    this.lastActivation = activation;
    if (this.failNextRepair) {
      this.failNextRepair = false;
      throw new Error("fixture repair write failed");
    }
    await super.installBatch(packages, activation);
    if (activation) this.rejectActive = false;
  }

  override getActive(): Promise<ActivationRecord | undefined> {
    this.getActiveCalls += 1;
    if (this.rejectActive)
      return Promise.reject(new Error("hostile persisted activation"));
    return this.inner.getActive();
  }
}

class CountingInstallRepository extends CorruptOnListRepository {
  installCalls = 0;

  override installBatch(
    packages: readonly InstalledNmeshPackage[],
    activation?: ActivationRecord
  ): Promise<void> {
    this.installCalls += 1;
    return super.installBatch(packages, activation);
  }
}

class CorruptBundledLookupRepository extends CorruptOnListRepository {
  installCalls = 0;

  override installBatch(
    packages: readonly InstalledNmeshPackage[],
    activation?: ActivationRecord
  ): Promise<void> {
    this.installCalls += 1;
    return super.installBatch(packages, activation);
  }

  override getByArchiveDigest(
    _digest: PackageDigest
  ): Promise<InstalledNmeshPackage | undefined> {
    return Promise.reject(new Error("Corrupt IndexedDB package wrapper"));
  }
}

describe("PackagePlatformService", () => {
  test("bootstraps the complete offline catalog once and defaults to Disk", async () => {
    const repository = new MemoryPackageRepository();
    const service = new PackagePlatformService(repository);
    await Promise.all([
      service.initialize(),
      service.initialize(),
      service.initialize()
    ]);

    const packages = await service.listInstalledPackages();
    expect(packages).toHaveLength(BUNDLED_PACKAGE_COUNT);
    expect(packages.every(item => item.source === "bundled")).toBe(true);
    expect(packages.every(item => item.trust === "bundled-reviewed")).toBe(
      true
    );
    const descriptor = await service.getLaunchDescriptor("disk-flipping");
    expect(descriptor.gameId).toBe("disk-flipping");
    expect(descriptor.gamePackage.manifest.package.id).toBe(
      "@meshwork/game-disk-flipping"
    );
    expect(descriptor.packages).toHaveLength(4);
    expect(descriptor.gameConfig).toEqual({
      schemaVersion: 1,
      mode: "local-two-player",
      players: ["dark", "light"],
      defaultResourcePackage: "@meshwork/resources-plain"
    });
    expect(descriptor.rulesDefaults).toEqual({
      schemaVersion: 1,
      boardSize: 8,
      startingPlayer: "dark"
    });
    expect(descriptor.trustedInitialDefinitionDigest).toBe(
      `sha256:${canonicalHash({
        domain: "Meshwork-Trusted-Initial-Definition-v1",
        gameConfig: descriptor.gameConfig,
        rulesDefaults: descriptor.rulesDefaults
      })}`
    );
    expect(Object.isFrozen(descriptor)).toBe(true);
  });

  test("repairs a rejected active row atomically to the exact revalidated bundled Disk activation", async () => {
    const catalog = await createBundledPackageCatalog();
    const defaultLock = catalog.gameLocks[catalog.defaultGameId];
    if (!defaultLock) throw new Error("Missing bundled default game lock");
    const repository = new RejectingActiveRepository();
    const service = new PackagePlatformService(repository, async () => catalog);

    await service.initialize();

    expect(repository.installCalls).toBe(1);
    expect(repository.lastInstalled).toHaveLength(BUNDLED_PACKAGE_COUNT);
    expect(repository.lastActivation?.lock).toEqual(defaultLock.lock);
    expect(repository.lastActivation?.lockDigest).toBe(defaultLock.lockDigest);
    const plain = bundledById(catalog, "@meshwork/resources-plain");
    expect(repository.lastActivation?.selectedResourcePackageDigest).toBe(
      plain.packageDigest
    );
    expect(await repository.inner.list()).toHaveLength(BUNDLED_PACKAGE_COUNT);
    expect(service.getSummary()).toEqual({
      initialized: true,
      activeGameId: "disk-flipping",
      activeLockDigest: defaultLock.lockDigest,
      installedCount: BUNDLED_PACKAGE_COUNT
    });
  });

  test("keeps failed active-state recovery uninitialized and retryable", async () => {
    const repository = new RejectingActiveRepository();
    repository.failNextRepair = true;
    const service = new PackagePlatformService(repository);

    const first = service.initialize();
    expect(first).rejects.toBeInstanceOf(PackageError);
    expect(first).rejects.toMatchObject({
      code: "REPOSITORY_CORRUPT",
      phase: "repository",
      context: {
        recovery: true,
        recoveryStage: "install",
        originalCauseMessage: "hostile persisted activation",
        recoveryCauseMessage: "fixture repair write failed"
      }
    });
    expect(service.getSummary().initialized).toBe(false);
    expect(await repository.inner.list()).toHaveLength(0);

    await service.initialize();
    expect(repository.installCalls).toBe(2);
    expect(service.getSummary()).toMatchObject({
      initialized: true,
      activeGameId: "disk-flipping",
      installedCount: BUNDLED_PACKAGE_COUNT
    });
  });

  test("does not mask corrupt bundled package wrappers as active-state recovery", async () => {
    const repository = new CorruptBundledLookupRepository();
    const service = new PackagePlatformService(repository);

    expect(service.initialize()).rejects.toThrow(
      "Corrupt IndexedDB package wrapper"
    );
    expect(repository.getActiveCalls).toBe(0);
    expect(repository.installCalls).toBe(0);
    expect(service.getSummary().initialized).toBe(false);
  });

  test("does not replace a readable activation whose exact lock is semantically invalid", async () => {
    const repository = new MemoryPackageRepository();
    await new PackagePlatformService(repository).initialize();
    const active = await repository.getActive();
    if (!active) throw new Error("Expected bundled activation");
    const incompatibleLock = {
      ...active.lock,
      rulesApproval: {
        ...active.lock.rulesApproval,
        implementationDigest: `sha256:${"f".repeat(64)}` as Sha256Digest
      }
    } satisfies ExactLock;
    const incompatibleActivation: ActivationRecord = {
      lock: incompatibleLock,
      lockDigest: computeLockDigest(incompatibleLock),
      selectedResourcePackageDigest: active.selectedResourcePackageDigest
    };
    await repository.activate(incompatibleActivation);

    const reopened = new PackagePlatformService(repository);
    await reopened.initialize();

    expect(await repository.getActive()).toEqual(incompatibleActivation);
    expect(reopened.getLaunchDescriptor("disk-flipping")).rejects.toMatchObject(
      {
        code: "APPROVAL_REJECTED",
        phase: "activation"
      }
    );
  });
  test("repairs a malformed IndexedDB active row without replacing bundled packages", async () => {
    if (!globalThis.indexedDB) return;
    const repository = new IndexedDbPackageRepository(globalThis.indexedDB);
    const initial = new PackagePlatformService(repository);
    await initial.initialize();
    const expected = await repository.getActive();
    expect(expected).toBeDefined();
    await overwriteIndexedDbActive({
      ...expected,
      lockDigest: `sha256:${"0".repeat(64)}`
    });

    const reopened = new PackagePlatformService(
      new IndexedDbPackageRepository(globalThis.indexedDB)
    );
    await reopened.initialize();

    expect(
      await new IndexedDbPackageRepository(globalThis.indexedDB).getActive()
    ).toEqual(expected);
    const installedPackages = await reopened.listInstalledPackages();
    expect(
      installedPackages.filter(item => item.source === "bundled")
    ).toHaveLength(BUNDLED_PACKAGE_COUNT);
    expect(reopened.getSummary()).toMatchObject({
      initialized: true,
      activeGameId: "disk-flipping",
      installedCount: installedPackages.length
    });
  });

  test("stages data-only review and commits only after explicit confirmation", async () => {
    const service = new PackagePlatformService(new MemoryPackageRepository());
    await service.initialize();
    const bytes = await declarativeArchive({
      id: "@fixture/resources",
      kind: "resource"
    });

    const review = await service.installer.stageLocalArchive(
      bytes,
      "fixture.nmesh"
    );
    expect(review.trust).toBe("local-untrusted-declarative");
    expect(review.id).toBe("@fixture/resources");
    expect(Object.isFrozen(review)).toBe(true);
    expect(
      (await service.listInstalledPackages()).some(
        item => item.id === review.id
      )
    ).toBe(false);

    await service.installer.confirmStagedInstall();
    const summary = (await service.listInstalledPackages()).find(
      item => item.id === review.id
    );
    expect(summary?.source).toBe("local");
    expect(summary?.active).toBe(false);
    expect(service.installer.getSummary().state).toBe("succeeded");
  });

  test("invalid archives and missing dependencies never commit or replace activation", async () => {
    const repository = new MemoryPackageRepository();
    const service = new PackagePlatformService(repository);
    await service.initialize();
    const before = await repository.getActive();
    expect(
      service.installer.stageLocalArchive(
        new Uint8Array([1, 2, 3]),
        "bad.nmesh"
      )
    ).rejects.toThrow();
    expect(await repository.getActive()).toEqual(before);

    const game = await declarativeArchive({
      id: "@fixture/game-upgrade",
      version: "0.2.0",
      kind: "game",
      dependencies: [
        { id: "@fixture/rules", range: "^0.1.0", role: "rules" },
        { id: "@fixture/resources", range: "^0.1.0", role: "resource" }
      ]
    });
    await service.installer.stageLocalArchive(game, "upgrade.nmesh");
    expect(service.installer.confirmStagedInstall()).rejects.toThrow();
    expect(await repository.getActive()).toEqual(before);
    expect(
      (await service.listInstalledPackages()).some(
        item => item.id === "@fixture/game-upgrade"
      )
    ).toBe(false);
  });

  test("activates both demos exactly and changes resource without changing lock", async () => {
    const service = new PackagePlatformService(new MemoryPackageRepository());
    await service.initialize();
    const falling = await service.activateGame("falling-blocks");
    const fallingDescriptor =
      await service.getLaunchDescriptor("falling-blocks");
    expect(fallingDescriptor.gamePackage.packageDigest).toBe(
      falling.lock.rootPackageDigest
    );
    expect(fallingDescriptor.resourcePackage?.manifest.package.id).toBe(
      "@meshwork/resources-plain"
    );
    const contrast = falling.lock.nodes.find(
      node => node.id === "@meshwork/resources-contrast"
    );
    if (!contrast) throw new Error("Missing contrast resource node");
    const selected = await service.selectResource("falling-blocks", {
      packageDigest: contrast.packageDigest,
      archiveDigest: contrast.archiveDigest
    });
    expect(selected.lockDigest).toBe(falling.lockDigest);
    expect(selected.lock).toEqual(falling.lock);
    expect(selected.selectedResourcePackageDigest).toBe(contrast.packageDigest);
    expect(
      (await service.getLaunchDescriptor("falling-blocks")).resourcePackage
        ?.packageDigest
    ).toBe(contrast.packageDigest);

    const disk = await service.activateGame("disk-flipping");
    expect(disk.lock.rootPackageDigest).not.toBe(
      falling.lock.rootPackageDigest
    );
  });

  test("aborted post-commit resource selection restores the exact prior activation", async () => {
    const repository = new PostCommitDelayedPublishRepository();
    const service = new PackagePlatformService(repository);
    await service.initialize();
    const prior = await service.activateGame("falling-blocks");
    const contrast = prior.lock.nodes.find(
      node => node.id === "@meshwork/resources-contrast"
    );
    if (!contrast) throw new Error("Missing contrast resource node");
    repository.pausePublishAfterNextActivation();
    const controller = new AbortController();

    const selection = service.selectResource(
      "falling-blocks",
      {
        packageDigest: contrast.packageDigest,
        archiveDigest: contrast.archiveDigest
      },
      { signal: controller.signal }
    );
    await repository.waitUntilPublishStarted();
    controller.abort();
    repository.releasePublish();

    expect(selection).rejects.toThrow();
    expect(await repository.getActive()).toEqual(prior);
  });

  test("aborted post-commit resource selection preserves a newer activation", async () => {
    const repository = new PostCommitDelayedPublishRepository();
    const selectionService = new PackagePlatformService(repository);
    const writerService = new PackagePlatformService(repository);
    await selectionService.initialize();
    await writerService.initialize();
    const falling = await selectionService.activateGame("falling-blocks");
    const contrast = falling.lock.nodes.find(
      node => node.id === "@meshwork/resources-contrast"
    );
    if (!contrast) throw new Error("Missing contrast resource node");
    repository.pausePublishAfterNextActivation();
    const controller = new AbortController();

    const selection = selectionService.selectResource(
      "falling-blocks",
      {
        packageDigest: contrast.packageDigest,
        archiveDigest: contrast.archiveDigest
      },
      { signal: controller.signal }
    );
    await repository.waitUntilPublishStarted();
    const newer = await writerService.activateGame("disk-flipping");
    controller.abort();
    repository.releasePublish();

    expect(selection).rejects.toThrow();
    expect(await repository.getActive()).toEqual(newer);
  });

  test("validates and atomically restores an exact inactive activation", async () => {
    const repository = new CorruptOnListRepository();
    const service = new PackagePlatformService(repository);
    await service.initialize();
    const falling = await service.activateGame("falling-blocks");
    const disk = await service.activateGame("disk-flipping");
    const beforeRead = await repository.getActive();
    const callsBeforeRead = repository.activateCalls;
    const getActiveCallsBeforeRead = repository.getActiveCalls;

    const descriptor = await service.getLaunchDescriptorForActivation(
      "falling-blocks",
      falling
    );
    expect(
      descriptor.packages.map(item => ({
        packageDigest: item.packageDigest,
        archiveDigest: item.archiveDigest
      }))
    ).toEqual(
      falling.lock.nodes.map(node => ({
        packageDigest: node.packageDigest,
        archiveDigest: node.archiveDigest
      }))
    );
    expect(descriptor.activation).toEqual(falling);
    expect(Object.isFrozen(descriptor)).toBe(true);
    expect(repository.getActiveCalls).toBe(getActiveCallsBeforeRead);
    expect(await repository.getActive()).toEqual(beforeRead);
    expect(repository.activateCalls).toBe(callsBeforeRead);
    const getActiveCallsBeforeFailure = repository.getActiveCalls;

    const missingArchive = `sha256:${"0".repeat(64)}` as PackageDigest;
    const forgedLock = {
      ...falling.lock,
      nodes: falling.lock.nodes.map((node, index) =>
        index === 0 ? { ...node, archiveDigest: missingArchive } : node
      )
    } satisfies ExactLock;
    const forged: ActivationRecord = {
      lock: forgedLock,
      lockDigest: computeLockDigest(forgedLock),
      selectedResourcePackageDigest: falling.selectedResourcePackageDigest
    };
    expect(
      service.getLaunchDescriptorForActivation("falling-blocks", forged)
    ).rejects.toThrow("no exact installed archive");
    expect(service.activateExact("falling-blocks", forged)).rejects.toThrow(
      "no exact installed archive"
    );
    expect(repository.getActiveCalls).toBe(getActiveCallsBeforeFailure);
    expect(await repository.getActive()).toEqual(beforeRead);
    expect(repository.activateCalls).toBe(callsBeforeRead);

    const restored = await service.activateExact("falling-blocks", falling);
    expect(restored.activation).toEqual(falling);
    expect(repository.activateCalls).toBe(callsBeforeRead + 1);
    expect(await repository.getActive()).toEqual(falling);
    expect((await repository.getActive())?.lock.rootPackageDigest).not.toBe(
      disk.lock.rootPackageDigest
    );
  });

  test("serializes activation commits and skips an aborted queued owner", async () => {
    const repository = new DeferredActivationRepository();
    const service = new PackagePlatformService(repository);
    await service.initialize();
    const falling = await service.activateGame("falling-blocks");
    const disk = await service.activateGame("disk-flipping");
    const commitsBeforeRace = repository.committedLockDigests.length;
    const controller = new AbortController();

    repository.pauseNextActivation();
    const stale = service.activateExact("falling-blocks", falling, {
      signal: controller.signal
    });
    await repository.waitUntilActivationStarted();
    controller.abort();
    const current = service.activateExact("disk-flipping", disk);
    expect(repository.committedLockDigests).toHaveLength(commitsBeforeRace);

    repository.releaseActivation();
    expect(stale).rejects.toHaveProperty("name", "AbortError");
    await current;

    expect(repository.committedLockDigests).toEqual([
      ...repository.committedLockDigests.slice(0, commitsBeforeRace),
      disk.lockDigest
    ]);
    expect(await repository.getActive()).toEqual(disk);
  });

  test("rejects unreviewed rules digests when confirming a custom game", async () => {
    const service = new PackagePlatformService(new MemoryPackageRepository());
    await service.initialize();
    const rulesBytes = await declarativeArchive({
      id: "@fixture/rules",
      kind: "rules"
    });
    const resourceBytes = await declarativeArchive({
      id: "@fixture/resources",
      kind: "resource"
    });
    for (const [bytes, label] of [
      [rulesBytes, "rules.nmesh"],
      [resourceBytes, "resources.nmesh"]
    ] as const) {
      await service.installer.stageLocalArchive(bytes, label);
      await service.installer.confirmStagedInstall();
    }
    const gameBytes = await declarativeArchive({
      id: "@fixture/game",
      kind: "game",
      dependencies: [
        { id: "@fixture/rules", range: "^0.1.0", role: "rules" },
        { id: "@fixture/resources", range: "^0.1.0", role: "resource" }
      ]
    });
    await service.installer.stageLocalArchive(gameBytes, "game.nmesh");
    expect(service.installer.confirmStagedInstall()).rejects.toThrow();
  });

  test("rejects a well-formed but unregistered game before installation or activation", async () => {
    const service = new PackagePlatformService(new MemoryPackageRepository());
    await service.initialize();
    const gameBytes = await declarativeArchive({
      id: "@fixture/unknown-game",
      version: "0.2.0",
      kind: "game",
      gameId: "unknown-well-formed-game",
      gameRulesId: "@meshwork/rules-disk-flipping",
      defaultResources: [],
      dependencies: [
        {
          id: "@meshwork/rules-disk-flipping",
          range: "^0.1.0",
          role: "rules"
        }
      ]
    });
    await service.installer.stageLocalArchive(gameBytes, "unknown-game.nmesh");
    expect(service.installer.confirmStagedInstall()).rejects.toThrow(
      "no reviewed first-party implementation"
    );
    expect(service.activateGame("unknown-well-formed-game")).rejects.toThrow(
      "no reviewed first-party implementation"
    );
  });

  test("installs and launches an approved rules-only game with no resource", async () => {
    const service = new PackagePlatformService(new MemoryPackageRepository());
    await service.initialize();
    const gameBytes = await declarativeArchive({
      id: "@fixture/rules-only-game",
      version: "0.2.0",
      kind: "game",
      gameRulesId: "@meshwork/rules-disk-flipping",
      defaultResources: [],
      dependencies: [
        {
          id: "@meshwork/rules-disk-flipping",
          range: "^0.1.0",
          role: "rules"
        }
      ]
    });
    await service.installer.stageLocalArchive(gameBytes, "rules-only.nmesh");
    await service.installer.confirmStagedInstall();
    const activation = await service.activateGame("disk-flipping");
    expect(activation.selectedResourcePackageDigest).toBeNull();
    await service.activateGame("falling-blocks");
    const descriptor = await service.activateExact("disk-flipping", activation);
    expect(
      (await service.getLaunchDescriptor("disk-flipping")).activation
    ).toEqual(activation);
    expect(descriptor.gamePackage.manifest.package.id).toBe(
      "@fixture/rules-only-game"
    );
    expect(descriptor.resourcePackage).toBeNull();
    expect(descriptor.resourceTheme).toBeNull();
  });

  test("rejects malformed trusted definitions before staged installation", async () => {
    const repository = new CorruptOnListRepository();
    const service = new PackagePlatformService(repository);
    await service.initialize();
    const beforeActivation = await repository.getActive();
    const beforePackages = await repository.list();
    const callsBefore = repository.activateCalls;
    const gameBytes = await declarativeArchive({
      id: "@fixture/malformed-definition-game",
      version: "0.3.0",
      kind: "game",
      gameRulesId: "@meshwork/rules-disk-flipping",
      defaultResources: [],
      gamePayload: { schemaVersion: 999 },
      dependencies: [
        {
          id: "@meshwork/rules-disk-flipping",
          range: "^0.1.0",
          role: "rules"
        }
      ]
    });
    await service.installer.stageLocalArchive(gameBytes, "malformed.nmesh");
    expect(service.installer.confirmStagedInstall()).rejects.toThrow(
      "schema validation"
    );
    expect(repository.activateCalls).toBe(callsBefore);
    expect(await repository.getActive()).toEqual(beforeActivation);
    expect((await repository.list()).map(packageReference)).toEqual(
      beforePackages.map(packageReference)
    );
  });

  test("detects same-coordinate substitution instead of choosing a nearby identity", async () => {
    const catalog = await createBundledPackageCatalog();
    const repository = new MemoryPackageRepository();
    const service = new PackagePlatformService(repository);
    await service.initialize();
    const duplicate = await installed(
      await declarativeArchive({
        id: "@meshwork/resources-plain",
        version: "0.1.0",
        kind: "resource"
      })
    );
    expect(duplicate.packageDigest).not.toBe(
      bundledById(catalog, "@meshwork/resources-plain").packageDigest
    );
    await repository.installBatch([duplicate]);
    expect(service.listInstalledPackages()).rejects.toThrow(
      "Multiple exact identities"
    );
  });

  test("keeps same-logical archive variants exact across all library operations", async () => {
    const catalog = await createBundledPackageCatalog();
    const repository = new MemoryPackageRepository();
    const service = new PackagePlatformService(repository);
    await service.initialize();
    const bundledGame = bundledById(catalog, "@meshwork/game-disk-flipping");
    const variant = await alternateArchive(bundledGame);
    await repository.installBatch([variant]);

    const summaries = (await service.listInstalledPackages()).filter(
      item => item.packageDigest === bundledGame.packageDigest
    );
    expect(summaries).toHaveLength(2);
    expect(
      summaries.find(item => item.archiveDigest === bundledGame.archiveDigest)
        ?.active
    ).toBe(true);
    expect(
      summaries.find(item => item.archiveDigest === variant.archiveDigest)
        ?.active
    ).toBe(false);
    expect(
      (await service.getPackageDetails(packageReference(variant))).archiveDigest
    ).toBe(variant.archiveDigest);

    const activation = await service.activateGame("disk-flipping");
    const root = activation.lock.nodes.find(
      node => node.packageDigest === activation.lock.rootPackageDigest
    );
    expect(root?.archiveDigest).toBe(bundledGame.archiveDigest);
    expect(
      (await service.getLaunchDescriptor("disk-flipping")).gamePackage
        .archiveDigest
    ).toBe(bundledGame.archiveDigest);
    expect(
      (await service.deletePackage(packageReference(variant))).deleted
    ).toBe(true);
    expect((await repository.getActive())?.lockDigest).toBe(
      activation.lockDigest
    );
  });
  test("rejects corrupt retained archive bytes on every library read", async () => {
    const repository = new CorruptOnListRepository();
    const service = new PackagePlatformService(repository);
    await service.initialize();
    repository.corrupt = true;
    expect(service.listInstalledPackages()).rejects.toThrow();
    expect(service.getLaunchDescriptor("disk-flipping")).rejects.toThrow();
  });

  test("honors pins, supports force deletion, and reinstalls exact bundled bytes", async () => {
    const catalog = await createBundledPackageCatalog();
    const repository = new MemoryPackageRepository();
    const service = new PackagePlatformService(repository);
    await service.initialize();
    const contrast = bundledById(catalog, "@meshwork/resources-contrast");
    const reference = packageReference(contrast);
    await repository.setPinnedReferences("save", "save-1", [reference]);
    expect((await service.deletePreflight(reference)).canDelete).toBe(false);
    expect((await service.deletePackage(reference)).deleted).toBe(false);
    expect((await service.deletePackage(reference, true)).deleted).toBe(true);
    const recovered = await service.reinstallBundledPackage(reference);
    expect(recovered.packageDigest).toBe(contrast.packageDigest);
    expect(recovered.archiveDigest).toBe(contrast.archiveDigest);
  });

  test("reinstalls exact later-generation and Capsule Virus coordinates without selecting by ID alone", async () => {
    const catalog = await createBundledPackageCatalog();
    const repository = new MemoryPackageRepository();
    const service = new PackagePlatformService(repository);
    await service.initialize();
    const activeBefore = await repository.getActive();
    for (const [id, version] of [
      ["@meshwork/resources-plain", "0.2.0"],
      ["@meshwork/resources-plain", "0.3.0"],
      ["@meshwork/resources-plain", "0.4.0"],
      ["@meshwork/game-capsule-virus", "0.1.0"],
      ["@meshwork/rules-capsule-virus", "0.1.0"]
    ] as const) {
      const bundled = bundledById(catalog, id, version);
      const reference = packageReference(bundled);
      expect((await service.deletePackage(reference, true)).deleted).toBe(true);
      const recovered = await service.reinstallBundledPackage(reference);
      expect(recovered.packageDigest).toBe(bundled.packageDigest);
      expect(recovered.archiveDigest).toBe(bundled.archiveDigest);
      const stored = await repository.getByArchiveDigest(bundled.archiveDigest);
      expect(Array.from(stored?.archiveBytes ?? [])).toEqual(
        Array.from(bundled.archiveBytes)
      );
    }
    expect(await repository.getActive()).toEqual(activeBefore);
    const v2 = bundledById(catalog, "@meshwork/resources-plain", "0.2.0");
    const v3 = bundledById(catalog, "@meshwork/resources-plain", "0.3.0");
    expect(
      service.reinstallBundledPackage({
        packageDigest: v3.packageDigest,
        archiveDigest: v2.archiveDigest
      })
    ).rejects.toThrow("Exact bundled package is unknown");
    expect(await repository.getActive()).toEqual(activeBefore);
  });

  test("preflights selected resource themes before activateGame writes", async () => {
    const repository = new CorruptOnListRepository();
    const service = new PackagePlatformService(repository);
    await service.initialize();
    const malformed = await declarativeArchive({
      id: "@meshwork/resources-plain",
      version: "0.1.1",
      kind: "resource",
      resourcePayload: { schemaVersion: 1, palettes: {} }
    });
    await service.installer.stageLocalArchive(
      malformed,
      "malformed-theme.nmesh"
    );
    await service.installer.confirmStagedInstall();
    const before = await repository.getActive();
    const callsBefore = repository.activateCalls;

    expect(service.activateGame("disk-flipping")).rejects.toThrow(
      "presentation resource failed schema validation"
    );
    expect(repository.activateCalls).toBe(callsBefore);
    expect(await repository.getActive()).toEqual(before);
  });

  test("preflights a newly selected resource theme before activation writes", async () => {
    const repository = new CorruptOnListRepository();
    const service = new PackagePlatformService(repository);
    await service.initialize();
    const malformedResource = await declarativeArchive({
      id: "@fixture/resources-malformed",
      kind: "resource",
      resourcePayload: { schemaVersion: 1, palettes: {} }
    });
    await service.installer.stageLocalArchive(
      malformedResource,
      "malformed-selected-theme.nmesh"
    );
    await service.installer.confirmStagedInstall();
    const game = await declarativeArchive({
      id: "@fixture/game-resource-preflight",
      version: "0.2.0",
      kind: "game",
      gameRulesId: "@meshwork/rules-disk-flipping",
      defaultResources: [
        "@meshwork/resources-plain",
        "@fixture/resources-malformed"
      ],
      dependencies: [
        {
          id: "@meshwork/rules-disk-flipping",
          range: "^0.1.0",
          role: "rules"
        },
        {
          id: "@meshwork/resources-plain",
          range: "^0.1.0",
          role: "resource"
        },
        {
          id: "@fixture/resources-malformed",
          range: "^0.1.0",
          role: "resource"
        }
      ]
    });
    await service.installer.stageLocalArchive(game, "resource-preflight.nmesh");
    await service.installer.confirmStagedInstall();
    const before = await repository.getActive();
    if (!before) throw new Error("Missing resource preflight activation");
    const malformedNode = before.lock.nodes.find(
      node => node.id === "@fixture/resources-malformed"
    );
    if (!malformedNode) throw new Error("Missing malformed resource lock node");
    const callsBefore = repository.activateCalls;

    expect(
      service.selectResource("disk-flipping", {
        packageDigest: malformedNode.packageDigest,
        archiveDigest: malformedNode.archiveDigest
      })
    ).rejects.toThrow("presentation resource failed schema validation");
    expect(repository.activateCalls).toBe(callsBefore);
    expect(await repository.getActive()).toEqual(before);
    expect(
      (await service.getLaunchDescriptor("disk-flipping")).resourceTheme
    ).toMatchObject({ schemaVersion: 1 });
  });

  test("rejects malformed and prior-generation Micro and Capsule themes without replacing activation", async () => {
    const catalog = await createBundledPackageCatalog();
    const diskV1 = bundledById(catalog, "@meshwork/resources-plain").payloads[
      "resources/palette.json"
    ];
    const matchV3 = bundledById(catalog, "@meshwork/resources-plain", "0.3.0")
      .payloads["resources/palette.json"];
    for (const { label, gameId, version, contract, resourcePayload } of [
      {
        label: "micro-malformed",
        gameId: "micro-tactics",
        version: "0.2.1",
        contract: "@meshwork/rules-micro-tactics/v1",
        resourcePayload: { schemaVersion: 2, palettes: {} }
      },
      {
        label: "micro-v1",
        gameId: "micro-tactics",
        version: "0.2.1",
        contract: "@meshwork/rules-micro-tactics/v1",
        resourcePayload: diskV1
      },
      {
        label: "capsule-malformed",
        gameId: "capsule-virus",
        version: "0.4.1",
        contract: "@meshwork/rules-capsule-virus/v1",
        resourcePayload: { schemaVersion: 4, palettes: {} }
      },
      {
        label: "capsule-v3",
        gameId: "capsule-virus",
        version: "0.4.1",
        contract: "@meshwork/rules-capsule-virus/v1",
        resourcePayload: matchV3
      }
    ] as const) {
      const repository = new CorruptOnListRepository();
      const service = new PackagePlatformService(repository);
      await service.initialize();
      const resource = await declarativeArchive({
        id: "@meshwork/resources-plain",
        version,
        kind: "resource",
        resourcePayload,
        resourceContracts: [contract]
      });
      await service.installer.stageLocalArchive(resource, `${label}.nmesh`);
      await service.installer.confirmStagedInstall();
      const before = await repository.getActive();
      const callsBefore = repository.activateCalls;

      expect(service.activateGame(gameId)).rejects.toThrow(
        "presentation resource failed schema validation"
      );
      expect(repository.activateCalls).toBe(callsBefore);
      expect(await repository.getActive()).toEqual(before);
    }
  });

  test("serializes installer activation commits with direct activation", async () => {
    const repository = new DelayedInstallRepository();
    const service = new PackagePlatformService(repository);
    await service.initialize();
    const activationInstalls = repository.activationInstallCommits;
    const gameBytes = await declarativeArchive({
      id: "@fixture/serialized-game",
      version: "0.2.0",
      kind: "game",
      gameRulesId: "@meshwork/rules-disk-flipping",
      defaultResources: [],
      dependencies: [
        {
          id: "@meshwork/rules-disk-flipping",
          range: "^0.1.0",
          role: "rules"
        }
      ]
    });
    await service.installer.stageLocalArchive(gameBytes, "serialized.nmesh");
    repository.pauseNextInstall();
    const confirmation = service.installer.confirmStagedInstall();
    await repository.waitUntilInstallStarted();
    const activationCalls = repository.activateCalls;
    const directActivation = service.activateGame("falling-blocks");
    expect(repository.activateCalls).toBe(activationCalls);

    repository.releaseInstall();
    await confirmation;
    expect(repository.activationInstallCommits).toBe(activationInstalls + 1);
    const falling = await directActivation;

    expect(await repository.getActive()).toEqual(falling);
  });

  test("accepts the exact bundled presentation theme generation for all five games", async () => {
    const service = new PackagePlatformService(new MemoryPackageRepository());
    await service.initialize();
    const expected = [
      ["disk-flipping", 1, "0.1.0"],
      ["falling-blocks", 4, "0.5.0"],
      ["micro-tactics", 2, "0.2.0"],
      ["match-three", 3, "0.3.0"],
      ["capsule-virus", 4, "0.4.0"]
    ] as const;
    for (const [gameId, schemaVersion, version] of expected) {
      await service.activateGame(gameId);
      const descriptor = await service.getLaunchDescriptor(gameId);
      expect(descriptor.gameId).toBe(gameId);
      expect(descriptor.resourceTheme).toMatchObject({ schemaVersion });
      expect(descriptor.resourcePackage?.manifest.package.version).toBe(
        version
      );
    }
  });

  test("preflights bundled defaults before initialization and recovery writes", async () => {
    const catalog = await createBundledPackageCatalog();
    const malformedPlain = await installed(
      await declarativeArchive({
        id: "@meshwork/resources-plain",
        version: "0.1.0",
        kind: "resource",
        resourcePayload: { schemaVersion: 1, palettes: {} }
      })
    );
    const hostileCatalog: BundledPackageCatalog = Object.freeze({
      ...catalog,
      packages: Object.freeze([
        ...catalog.packages.filter(
          item =>
            item.manifest.package.id !== "@meshwork/resources-plain" ||
            item.manifest.package.version !== "0.1.0"
        ),
        malformedPlain
      ])
    });
    for (const repository of [
      new CountingInstallRepository(),
      new RejectingActiveRepository()
    ]) {
      const service = new PackagePlatformService(
        repository,
        async () => hostileCatalog
      );
      expect(service.initialize()).rejects.toThrow(
        "presentation resource failed schema validation"
      );
      expect(repository.installCalls).toBe(0);
      expect(await repository.inner.list()).toEqual([]);
    }
  });

  test("cancel owns the generation and stale validation cannot become review", async () => {
    const service = new PackagePlatformService(new MemoryPackageRepository());
    await service.initialize();
    const catalog = await createBundledPackageCatalog();
    const bytes = bundledById(
      catalog,
      "@meshwork/resources-plain"
    ).archiveBytes;
    const staging = service.installer.stageLocalArchive(bytes, "plain.nmesh");
    service.installer.cancel();
    expect(staging).rejects.toThrow();
    expect(service.installer.getSummary().state).toBe("empty");
    expect(service.installer.getSummary().review).toBeNull();
  });

  test("cancelled confirmation cannot commit a stale generation", async () => {
    const repository = new DelayedInstallRepository();
    const service = new PackagePlatformService(repository);
    await service.initialize();
    repository.pauseNextInstall();
    const before = await service.listInstalledPackages();
    const bytes = await declarativeArchive({
      id: "@fixture/cancelled-resource",
      kind: "resource"
    });
    await service.installer.stageLocalArchive(bytes, "cancelled.nmesh");
    const confirmation = service.installer.confirmStagedInstall();
    await repository.waitUntilInstallStarted();
    service.installer.cancel();
    repository.releaseInstall();
    expect(confirmation).rejects.toThrow();
    expect(
      (await service.listInstalledPackages()).some(
        item => item.id === "@fixture/cancelled-resource"
      )
    ).toBe(false);
    expect(await service.listInstalledPackages()).toHaveLength(before.length);
  });

  test("cancelled non-game install cannot roll back a newer same-lock resource selection", async () => {
    const repository = new PostCommitDelayedInstallRepository();
    const installerService = new PackagePlatformService(repository);
    const selectionService = new PackagePlatformService(repository);
    await installerService.initialize();
    await selectionService.initialize();
    const prior = await installerService.activateGame("falling-blocks");
    const contrast = prior.lock.nodes.find(
      node => node.id === "@meshwork/resources-contrast"
    );
    if (!contrast) throw new Error("Missing contrast resource node");
    const bytes = await declarativeArchive({
      id: "@fixture/concurrent-cancelled-resource",
      kind: "resource"
    });
    await installerService.installer.stageLocalArchive(
      bytes,
      "concurrent-cancelled.nmesh"
    );
    repository.pauseNextInstallAfterCommit();

    const confirmation = installerService.installer.confirmStagedInstall();
    await repository.waitUntilInstallCommitted();
    installerService.installer.cancel();
    await selectionService.selectResource("falling-blocks", {
      packageDigest: contrast.packageDigest,
      archiveDigest: contrast.archiveDigest
    });
    repository.releaseInstall();

    expect(confirmation).rejects.toThrow();
    const active = await repository.getActive();
    expect(active?.lockDigest).toBe(prior.lockDigest);
    expect(active?.selectedResourcePackageDigest).toBe(contrast.packageDigest);
    expect(
      (await installerService.listInstalledPackages()).some(
        item => item.id === "@fixture/concurrent-cancelled-resource"
      )
    ).toBe(true);
  });

  test("a newer same-archive confirmation survives stale rollback", async () => {
    const repository = new DelayedInstallRepository();
    const service = new PackagePlatformService(repository);
    await service.initialize();
    repository.pauseNextInstall();
    const bytes = await declarativeArchive({
      id: "@fixture/reconfirmed-resource",
      kind: "resource"
    });
    await service.installer.stageLocalArchive(bytes, "first.nmesh");
    const first = service.installer.confirmStagedInstall();
    await repository.waitUntilInstallStarted();

    await service.installer.stageLocalArchive(bytes, "second.nmesh");
    const second = service.installer.confirmStagedInstall();
    repository.releaseInstall();
    expect(first).rejects.toThrow();
    await second;

    const installed = (await service.listInstalledPackages()).filter(
      item => item.id === "@fixture/reconfirmed-resource"
    );
    expect(installed).toHaveLength(1);
    expect(installed[0]?.active).toBe(false);
  });
});
