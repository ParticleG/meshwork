import { describe, expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import type {
  NmeshGameManifest,
  NmeshResourceManifest,
  NmeshRulesManifest,
  Sha256Digest
} from "@meshwork/package-format";
import { createBundledPackageCatalog } from "../src/platform/packages/bundled";
import { PackageError } from "../src/platform/packages/errors";
import type { PackageGameId } from "../src/platform/packages/launch-descriptor";
import { MemoryPackageRepository } from "../src/platform/packages/memory-repository";
import { PackagePlatformService } from "../src/platform/packages/service";
import type {
  AffectedPackageReference,
  DeletePreflight,
  DeleteResult
} from "../src/platform/packages/repository";
import type {
  InstalledPackageDetails,
  PackageServiceSummary
} from "../src/platform/packages/service";
import type {
  ActivationRecord,
  ExactLock,
  PackageReference,
  RulesApprovalEntry
} from "../src/platform/packages/types";
import {
  createPackageLibraryController,
  type PackageServicePort
} from "../src/features/library/usePackageLibrary";

function digest(character: string): Sha256Digest {
  return `sha256:${character.repeat(64)}` as Sha256Digest;
}

const gameDigest = digest("a");
const rulesDigest = digest("b");
const resourceDigest = digest("c");
const archiveGameDigest = digest("d");
const archiveRulesDigest = digest("e");
const archiveResourceDigest = digest("f");
const archiveGameVariantDigest = digest("0");

const gamePackage = Object.freeze({
  id: "@meshwork/game-disk-flipping",
  version: "1.0.0",
  kind: "game",
  title: "Disk Flipping",
  packageDigest: gameDigest,
  archiveDigest: archiveGameDigest,
  active: false,
  source: "bundled",
  trust: "bundled-reviewed",
  compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
  manifest: {
    formatVersion: 1,
    apiVersion: 1,
    coreSemanticsVersion: 2,
    package: {
      id: "@meshwork/game-disk-flipping",
      version: "1.0.0",
      kind: "game",
      title: "Disk Flipping",
      description: "Local fixture game"
    },
    compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
    dependencies: [
      { id: "@meshwork/rules-disk-flipping", range: "^1.0.0", role: "rules" },
      { id: "@meshwork/resource-board", range: "^1.0.0", role: "resource" }
    ],
    files: {
      "game/config.json": {
        sha256: digest("1"),
        bytes: 12,
        mediaType: "application/json"
      }
    },
    game: {
      gameId: "disk-flipping",
      rules: "@meshwork/disk-flipping",
      config: "game/config.json",
      topology: "square",
      defaultResources: ["@meshwork/resource-board"]
    }
  } satisfies NmeshGameManifest,
  payloadPaths: ["game/config.json"],
  imagePaths: []
} satisfies InstalledPackageDetails);

const gameArchiveVariant = Object.freeze({
  ...gamePackage,
  archiveDigest: archiveGameVariantDigest,
  active: true
} satisfies InstalledPackageDetails);

const rulesPackage = Object.freeze({
  id: "@meshwork/rules-disk-flipping",
  version: "1.0.0",
  kind: "rules",
  title: "Disk rules",
  packageDigest: rulesDigest,
  archiveDigest: archiveRulesDigest,
  active: false,
  source: "bundled",
  trust: "bundled-reviewed",
  compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
  manifest: {
    formatVersion: 1,
    apiVersion: 1,
    coreSemanticsVersion: 2,
    package: {
      id: "@meshwork/rules-disk-flipping",
      version: "1.0.0",
      kind: "rules"
    },
    compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
    dependencies: [],
    files: {
      "rules/defaults.json": {
        sha256: digest("2"),
        bytes: 8,
        mediaType: "application/json"
      }
    },
    rules: {
      contract: "@meshwork/disk-flipping",
      topologies: ["square"],
      defaults: "rules/defaults.json"
    }
  } satisfies NmeshRulesManifest,
  payloadPaths: ["rules/defaults.json"],
  imagePaths: []
} satisfies InstalledPackageDetails);

const resourcePackage = Object.freeze({
  id: "@meshwork/resource-board",
  version: "1.0.0",
  kind: "resource",
  title: "Board resource",
  packageDigest: resourceDigest,
  archiveDigest: archiveResourceDigest,
  active: false,
  source: "local",
  trust: "local-untrusted-declarative",
  compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
  manifest: {
    formatVersion: 1,
    apiVersion: 1,
    coreSemanticsVersion: 2,
    package: {
      id: "@meshwork/resource-board",
      version: "1.0.0",
      kind: "resource"
    },
    compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
    dependencies: [],
    files: {
      "resource/palette.json": {
        sha256: digest("3"),
        bytes: 9,
        mediaType: "application/json"
      }
    },
    resource: {
      contracts: ["@meshwork/disk-flipping"],
      assets: {},
      locales: { palette: "resource/palette.json" }
    }
  } satisfies NmeshResourceManifest,
  payloadPaths: ["resource/palette.json"],
  imagePaths: []
} satisfies InstalledPackageDetails);

function activation(
  selectedResource = resourceDigest,
  gameArchiveDigest = archiveGameDigest
): ActivationRecord {
  return Object.freeze({
    lock: {
      lockVersion: 1,
      rootPackageDigest: gameDigest,
      platformApiVersion: 1,
      coreSemanticsVersion: 2,
      nodes: [
        {
          id: gamePackage.id,
          version: gamePackage.version,
          kind: "game",
          packageDigest: gameDigest,
          archiveDigest: gameArchiveDigest,
          dependencies: [
            { role: "rules", id: rulesPackage.id, packageDigest: rulesDigest },
            {
              role: "resource",
              id: resourcePackage.id,
              packageDigest: resourceDigest
            }
          ]
        },
        {
          id: rulesPackage.id,
          version: rulesPackage.version,
          kind: "rules",
          packageDigest: rulesDigest,
          archiveDigest: archiveRulesDigest,
          dependencies: []
        },
        {
          id: resourcePackage.id,
          version: resourcePackage.version,
          kind: "resource",
          packageDigest: resourceDigest,
          archiveDigest: archiveResourceDigest,
          dependencies: []
        }
      ],
      rulesApproval: {
        rulesPackageDigest: rulesDigest,
        rulesContract: "@meshwork/disk-flipping",
        apiVersion: 1,
        coreSemanticsVersion: 2,
        implementationId: "disk-flipping",
        implementationDigest: digest("4"),
        schemas: {
          command: digest("5"),
          config: digest("6"),
          state: digest("7"),
          event: digest("8")
        }
      } satisfies RulesApprovalEntry
    } satisfies ExactLock,
    lockDigest: digest("9"),
    selectedResourcePackageDigest: selectedResource
  } satisfies ActivationRecord);
}

class FakePackageService implements PackageServicePort {
  summary: PackageServiceSummary = Object.freeze({
    initialized: true,
    activeGameId: null,
    activeLockDigest: null,
    installedCount: 3
  });
  packages: InstalledPackageDetails[] = [
    gamePackage,
    rulesPackage,
    resourcePackage
  ];
  readonly listeners = new Set<(summary: PackageServiceSummary) => void>();
  initializeCalls = 0;
  unsubscribeCalls = 0;
  activateCalls: PackageGameId[] = [];
  selectedResources: PackageReference[] = [];
  launchCalls: PackageGameId[] = [];
  launchActivation = activation();
  deleteCalls: { reference: PackageReference; force: boolean }[] = [];
  failInitialize = false;
  failActivation = false;
  listGate: Promise<void> | null = null;
  affectedReferences: readonly AffectedPackageReference[] = [];

  async initialize(): Promise<void> {
    this.initializeCalls += 1;
    if (this.failInitialize)
      throw new PackageError(
        "REPOSITORY_CORRUPT",
        "repository",
        "Local package storage is corrupt"
      );
  }

  getSummary(): PackageServiceSummary {
    return this.summary;
  }

  subscribe(listener: (summary: PackageServiceSummary) => void): () => void {
    this.listeners.add(listener);
    listener(this.summary);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      this.unsubscribeCalls += 1;
      this.listeners.delete(listener);
    };
  }

  async listInstalledPackages(): Promise<readonly InstalledPackageDetails[]> {
    await this.listGate;
    return this.packages;
  }

  async getPackageDetails(
    reference: PackageReference
  ): Promise<InstalledPackageDetails> {
    const result = this.packages.find(
      item =>
        item.packageDigest === reference.packageDigest &&
        item.archiveDigest === reference.archiveDigest
    );
    if (!result)
      throw new PackageError(
        "REPOSITORY_NOT_FOUND",
        "repository",
        "Package is not installed"
      );
    return result;
  }

  async activateGame(gameId: PackageGameId): Promise<ActivationRecord> {
    this.activateCalls.push(gameId);
    if (this.failActivation)
      throw new PackageError(
        "APPROVAL_REJECTED",
        "resolver",
        "Rules approval rejected activation"
      );
    const nextActivation = activation();
    this.summary = Object.freeze({
      initialized: true,
      activeGameId: gameId,
      activeLockDigest: nextActivation.lockDigest,
      installedCount: this.packages.length
    });
    for (const listener of this.listeners) listener(this.summary);
    return nextActivation;
  }

  async selectResource(
    gameId: PackageGameId,
    reference: PackageReference
  ): Promise<ActivationRecord> {
    this.selectedResources.push(reference);
    this.summary = Object.freeze({ ...this.summary, activeGameId: gameId });
    return activation(reference.packageDigest);
  }

  async getLaunchDescriptor(gameId: PackageGameId) {
    this.launchCalls.push(gameId);
    return { gameId, activation: this.launchActivation };
  }

  async deletePreflight(reference: PackageReference): Promise<DeletePreflight> {
    return Object.freeze({
      reference,
      affectedReferences: this.affectedReferences,
      canDelete: this.affectedReferences.length === 0
    });
  }

  async deletePackage(
    reference: PackageReference,
    force = false
  ): Promise<DeleteResult> {
    this.deleteCalls.push({ reference, force });
    this.packages = this.packages.filter(
      item =>
        item.packageDigest !== reference.packageDigest ||
        item.archiveDigest !== reference.archiveDigest
    );
    this.summary = Object.freeze({
      ...this.summary,
      installedCount: this.packages.length
    });
    return Object.freeze({
      reference,
      affectedReferences: this.affectedReferences,
      canDelete: force || this.affectedReferences.length === 0,
      deleted: true
    });
  }

  async reinstallBundledPackage(
    _reference: PackageReference
  ): Promise<InstalledPackageDetails> {
    return gamePackage;
  }
}

function deferred<T>() {
  let resolvePromise!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>(resolve => {
    resolvePromise = resolve;
  });
  return { promise, resolve: resolvePromise };
}

describe("package library composable", () => {
  test("initializes a clean offline catalog and filters exact details", async () => {
    const service = new FakePackageService();
    const library = createPackageLibraryController(async () => service);

    await library.start();

    expect(service.initializeCalls).toBe(1);
    expect(library.operationStatus.value?.code).toBe("CATALOG_READY");
    expect(library.packages.value).toHaveLength(3);
    expect(
      library.packageByReference(gameDigest, archiveGameDigest)?.payloadPaths
    ).toEqual(["game/config.json"]);

    library.kindFilter.value = "resource";
    expect(library.filteredPackages.value.map(item => item.id)).toEqual([
      "@meshwork/resource-board"
    ]);
    library.kindFilter.value = "all";
    library.sourceFilter.value = "bundled";
    library.filterQuery.value = "disk rules";
    expect(library.filteredPackages.value.map(item => item.id)).toEqual([
      "@meshwork/rules-disk-flipping"
    ]);
  });

  test("keeps two archive variants with one package digest distinct and marks only the exact active pair", async () => {
    const service = new FakePackageService();
    service.packages = [gamePackage, gameArchiveVariant];
    service.launchActivation = activation(
      resourceDigest,
      archiveGameVariantDigest
    );
    service.summary = Object.freeze({
      initialized: true,
      activeGameId: "disk-flipping",
      activeLockDigest: service.launchActivation.lockDigest,
      installedCount: 2
    });
    const library = createPackageLibraryController(async () => service);

    await library.start();

    expect(library.packages.value).toHaveLength(2);
    expect(
      library.packageByReference(gameDigest, archiveGameDigest)?.active
    ).toBe(false);
    expect(
      library.packageByReference(gameDigest, archiveGameVariantDigest)?.active
    ).toBe(true);
    expect(
      library.activeLock.value?.nodes.find(
        node => node.packageDigest === gameDigest
      )?.archiveDigest
    ).toBe(archiveGameVariantDigest);
    expect(
      library.packages.value.map(item => [
        item.packageDigest,
        item.archiveDigest
      ])
    ).toEqual([
      [gameDigest, archiveGameDigest],
      [gameDigest, archiveGameVariantDigest]
    ]);
  });

  test("activates, selects a resource, recovers from activation failure, and launches only a fixed route", async () => {
    const service = new FakePackageService();
    const library = createPackageLibraryController(async () => service);
    await library.start();

    await library.activatePackage(gamePackage);
    expect(service.activateCalls).toEqual(["disk-flipping"]);
    expect(library.operationStatus.value?.code).toBe("ACTIVATION_SUCCEEDED");

    await library.selectResourcePackage(resourcePackage);
    expect(service.selectedResources).toEqual([
      {
        packageDigest: resourceDigest,
        archiveDigest: archiveResourceDigest
      }
    ]);
    expect(library.operationStatus.value?.code).toBe(
      "RESOURCE_SELECTION_SUCCEEDED"
    );

    service.failActivation = true;
    await library.activatePackage(gamePackage);
    expect(library.operationStatus.value).toMatchObject({
      tone: "error",
      stage: "resolver",
      code: "APPROVAL_REJECTED",
      priorActivationRemains: true
    });

    service.failActivation = false;
    await library.activatePackage(gamePackage);
    const route = await library.launchPackage(gamePackage);
    expect(route).toBe("/play/disk-flipping");
    expect(service.launchCalls.at(-1)).toBe("disk-flipping");
    expect(library.operationStatus.value?.code).toBe("LAUNCH_READY");
  });

  test("launches the selected exact release instead of another active release of the same game", async () => {
    const repository = new MemoryPackageRepository();
    const catalog = await createBundledPackageCatalog();
    const service = new PackagePlatformService(repository, async () => ({
      ...catalog,
      defaultGameId: "falling-blocks",
      packages: catalog.packages.filter(
        item =>
          item.manifest.package.id.endsWith("falling-blocks") ||
          (item.manifest.package.kind === "resource" &&
            ["0.1.0", "0.5.0"].includes(item.manifest.package.version))
      )
    }));
    const library = createPackageLibraryController(async () => service);
    await library.start();
    try {
      const installed = await service.listInstalledPackages();
      const legacy = installed.find(
        item =>
          item.id === "@meshwork/game-falling-blocks" &&
          item.version === "0.1.0"
      )!;
      const current = installed.find(
        item =>
          item.id === "@meshwork/game-falling-blocks" &&
          item.version === "0.2.0"
      )!;
      const legacyDetails = await service.getPackageDetails(legacy);
      const currentDetails = await service.getPackageDetails(current);
      await library.activatePackage(currentDetails);
      expect((await repository.getActive())?.lock.rootPackageDigest).toBe(
        current.packageDigest
      );

      expect(await library.launchPackage(legacyDetails)).toBe(
        "/play/falling-blocks"
      );
      const legacyLaunch = await service.getLaunchDescriptor("falling-blocks");
      expect(legacyLaunch.gamePackage.archiveDigest).toBe(legacy.archiveDigest);
      expect(legacyLaunch.rulesApproval.implementationId).toBe(
        "meshwork.rules.falling-blocks.g2"
      );
      expect(legacyLaunch.resourcePackage?.manifest.package.version).toBe(
        "0.1.0"
      );

      await library.activatePackage(currentDetails);
      await library.activatePackage(legacyDetails);
      expect((await repository.getActive())?.lock.rootPackageDigest).toBe(
        legacy.packageDigest
      );
      expect(await library.launchPackage(currentDetails)).toBe(
        "/play/falling-blocks"
      );
      const currentLaunch = await service.getLaunchDescriptor("falling-blocks");
      expect(currentLaunch.gamePackage.archiveDigest).toBe(
        current.archiveDigest
      );
      expect(currentLaunch.rulesApproval.implementationId).toBe(
        "meshwork.rules.falling-blocks.v2"
      );

      const before = await repository.getActive();
      await rejects(
        service.getLaunchDescriptor("falling-blocks", {
          packageDigest: legacy.packageDigest,
          archiveDigest: digest("f")
        }),
        /Requested exact game package is not installed/
      );
      expect(await repository.getActive()).toEqual(before);
    } finally {
      library.stop();
    }
  });

  test("recovers after initialization storage failure", async () => {
    const service = new FakePackageService();
    service.failInitialize = true;
    const library = createPackageLibraryController(async () => service);

    await library.start();
    expect(library.operationStatus.value).toMatchObject({
      stage: "repository",
      code: "REPOSITORY_CORRUPT"
    });

    service.failInitialize = false;
    await library.start();
    expect(library.operationStatus.value?.code).toBe("CATALOG_READY");
    expect(library.packages.value).toHaveLength(3);
  });

  test("requires explicit pin impact confirmation before forced deletion", async () => {
    const service = new FakePackageService();
    service.affectedReferences = [
      {
        kind: "save",
        ownerId: "save-fixture",
        reference: {
          packageDigest: gameDigest,
          archiveDigest: archiveGameDigest
        }
      }
    ];
    const library = createPackageLibraryController(async () => service);
    await library.start();

    await library.requestDelete(gamePackage);
    expect(
      library.pendingDelete.value?.preflight.affectedReferences
    ).toHaveLength(1);

    await library.confirmDelete(false);
    expect(service.deleteCalls).toHaveLength(0);
    expect(library.operationStatus.value?.code).toBe(
      "PIN_CONFIRMATION_REQUIRED"
    );

    await library.confirmDelete(true);
    expect(service.deleteCalls).toEqual([
      {
        reference: {
          packageDigest: gameDigest,
          archiveDigest: archiveGameDigest
        },
        force: true
      }
    ]);
    expect(library.operationStatus.value?.code).toBe("DELETE_SUCCEEDED");
  });

  test("does not return a stale launch route after losing ownership during refresh", async () => {
    const service = new FakePackageService();
    const library = createPackageLibraryController(async () => service);
    await library.start();
    const refreshGate = deferred<void>();
    service.listGate = refreshGate.promise;

    const launch = library.launchPackage(gamePackage);
    await Promise.resolve();
    await Promise.resolve();
    library.stop();
    refreshGate.resolve();

    expect(await launch).toBeNull();
    expect(library.operationStatus.value).toBeNull();
  });

  test("cleans subscriptions exactly once and ignores a stale catalog result", async () => {
    const service = new FakePackageService();
    const listGate = deferred<void>();
    service.listGate = listGate.promise;
    const library = createPackageLibraryController(async () => service);

    const start = library.start();
    await Promise.resolve();
    await Promise.resolve();
    library.stop();
    listGate.resolve();
    await start;

    expect(service.unsubscribeCalls).toBe(1);
    expect(service.listeners.size).toBe(0);
    expect(library.packages.value).toEqual([]);
    expect(library.operationStatus.value).toBeNull();

    library.stop();
    expect(service.unsubscribeCalls).toBe(1);
  });

  test("does not initialize a provider result that lost generation ownership", async () => {
    const service = new FakePackageService();
    const provider = deferred<PackageServicePort>();
    const library = createPackageLibraryController(() => provider.promise);

    const start = library.start();
    library.stop();
    provider.resolve(service);
    await start;

    expect(service.initializeCalls).toBe(0);
    expect(library.operationStatus.value).toBeNull();
  });
});
