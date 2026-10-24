import { computed, readonly, ref, shallowRef } from "vue";
import { findFirstPartyPlayRoute } from "../../platform/play-routes";
import { getBrowserPackageService } from "../../platform/packages/browser-service";
import { PackageError } from "../../platform/packages/errors";
import type {
  PackageGameId,
  PackageLaunchDescriptor
} from "../../platform/packages/launch-descriptor";
import {
  isNmeshGameManifest,
  type Sha256Digest
} from "@meshwork/package-format";
import type {
  DeletePreflight,
  DeleteResult
} from "../../platform/packages/repository";
import type {
  InstalledPackageDetails,
  InstalledPackageSummary,
  PackageGameActivationOptions,
  PackageServiceSummary
} from "../../platform/packages/service";
import type {
  ActivationRecord,
  ExactLockNode,
  PackageReference,
  RulesApprovalEntry
} from "../../platform/packages/types";

export type PackageKindFilter = "all" | "game" | "rules" | "resource";
export type PackageSourceFilter = "all" | "bundled" | "local";
export type PackageActiveFilter = "all" | "active" | "inactive";
export type PackageOperationTone = "working" | "success" | "error";

export interface PackageOperationStatus {
  readonly tone: PackageOperationTone;
  readonly stage: string;
  readonly code: string;
  readonly message: string;
  readonly priorActivationRemains: boolean | null;
}

export interface ActiveLockFacts {
  readonly gameId: PackageGameId;
  readonly lockVersion: 1;
  readonly lockDigest: Sha256Digest;
  readonly rootPackageDigest: Sha256Digest;
  readonly platformApiVersion: 1;
  readonly coreSemanticsVersion: 2;
  readonly selectedResource: PackageReference | null;
  readonly rulesApproval: RulesApprovalEntry;
  readonly nodes: readonly ExactLockNode[];
}

export interface PendingPackageDelete {
  readonly package: InstalledPackageDetails;
  readonly preflight: DeletePreflight;
}

export interface PackageServicePort {
  initialize(): Promise<void>;
  getSummary(): PackageServiceSummary;
  subscribe(listener: (summary: PackageServiceSummary) => void): () => void;
  listInstalledPackages(): Promise<readonly InstalledPackageSummary[]>;
  getPackageDetails(
    reference: PackageReference
  ): Promise<InstalledPackageDetails>;
  activateGame(
    gameId: PackageGameId,
    selectedResource?: PackageReference,
    options?: PackageGameActivationOptions
  ): Promise<ActivationRecord>;
  selectResource(
    gameId: PackageGameId,
    reference: PackageReference
  ): Promise<ActivationRecord>;
  getLaunchDescriptor(
    gameId: PackageGameId,
    gamePackage?: PackageReference
  ): Promise<Pick<PackageLaunchDescriptor, "gameId" | "activation">>;
  deletePreflight(reference: PackageReference): Promise<DeletePreflight>;
  deletePackage(
    reference: PackageReference,
    force?: boolean
  ): Promise<DeleteResult>;
  reinstallBundledPackage(
    reference: PackageReference
  ): Promise<InstalledPackageSummary>;
}

export type PackageServiceProvider = () => Promise<PackageServicePort>;

function status(
  tone: PackageOperationTone,
  stage: string,
  code: string,
  message: string,
  priorActivationRemains: boolean | null
): PackageOperationStatus {
  return Object.freeze({
    tone,
    stage,
    code,
    message,
    priorActivationRemains
  });
}

function errorField(
  error: unknown,
  field: "code" | "phase" | "message"
): string | null {
  if (error instanceof PackageError) return error[field];
  if (error instanceof Error && field === "message") return error.message;
  if (typeof error !== "object" || error === null) return null;
  const value = (error as Readonly<Record<string, unknown>>)[field];
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function packageFailureStatus(
  error: unknown,
  fallbackStage: string,
  priorActivationRemains: boolean | null
): PackageOperationStatus {
  const message = errorField(error, "message") ?? "The operation failed.";
  return status(
    "error",
    errorField(error, "phase") ?? fallbackStage,
    errorField(error, "code") ?? "UNEXPECTED_ERROR",
    message,
    priorActivationRemains
  );
}

export function shortDigest(digest: Sha256Digest): string {
  const hexadecimal = digest.slice("sha256:".length);
  return `sha256:${hexadecimal.slice(0, 10)}…${hexadecimal.slice(-8)}`;
}

export function packageCoordinate(
  value: Pick<InstalledPackageSummary, "id" | "version">
): string {
  return `${value.id}@${value.version}`;
}

export function packageReferenceOf(
  value: Pick<InstalledPackageSummary, "packageDigest" | "archiveDigest">
): PackageReference {
  return Object.freeze({
    packageDigest: value.packageDigest,
    archiveDigest: value.archiveDigest
  });
}

export function routeForGame(gameId: PackageGameId): string | null {
  return findFirstPartyPlayRoute(gameId) ?? null;
}

function activeLockFacts(
  gameId: PackageGameId,
  activation: ActivationRecord
): ActiveLockFacts {
  const nodes = activation.lock.nodes.map(node =>
    Object.freeze({
      ...node,
      dependencies: node.dependencies.map(dependency =>
        Object.freeze({ ...dependency })
      )
    })
  );
  const selectedResourceNode = activation.selectedResourcePackageDigest
    ? nodes.find(
        node =>
          node.kind === "resource" &&
          node.packageDigest === activation.selectedResourcePackageDigest
      )
    : undefined;
  return Object.freeze({
    gameId,
    lockVersion: activation.lock.lockVersion,
    lockDigest: activation.lockDigest,
    rootPackageDigest: activation.lock.rootPackageDigest,
    platformApiVersion: activation.lock.platformApiVersion,
    coreSemanticsVersion: activation.lock.coreSemanticsVersion,
    selectedResource: selectedResourceNode
      ? Object.freeze({
          packageDigest: selectedResourceNode.packageDigest,
          archiveDigest: selectedResourceNode.archiveDigest
        })
      : null,
    rulesApproval: Object.freeze({
      ...activation.lock.rulesApproval,
      schemas: Object.freeze({ ...activation.lock.rulesApproval.schemas })
    }),
    nodes
  });
}

function defaultServiceProvider(): Promise<PackageServicePort> {
  return getBrowserPackageService();
}

export function createPackageLibraryController(
  serviceProvider: PackageServiceProvider = defaultServiceProvider
) {
  const serviceSummary = shallowRef<PackageServiceSummary | null>(null);
  const packages = shallowRef<readonly InstalledPackageDetails[]>([]);
  const activeLock = shallowRef<ActiveLockFacts | null>(null);
  const operationStatus = shallowRef<PackageOperationStatus | null>(null);
  const pendingDelete = shallowRef<PendingPackageDelete | null>(null);
  const loading = ref(false);
  const busyAction = ref<string | null>(null);
  const filterQuery = ref("");
  const kindFilter = ref<PackageKindFilter>("all");
  const sourceFilter = ref<PackageSourceFilter>("all");
  const activeFilter = ref<PackageActiveFilter>("all");

  let service: PackageServicePort | null = null;
  let unsubscribe: (() => void) | null = null;
  let lifecycleGeneration = 0;
  let refreshGeneration = 0;
  let actionGeneration = 0;

  const filteredPackages = computed(() => {
    const query = filterQuery.value.trim().toLocaleLowerCase();
    return packages.value.filter(item => {
      if (kindFilter.value !== "all" && item.kind !== kindFilter.value)
        return false;
      if (sourceFilter.value !== "all" && item.source !== sourceFilter.value)
        return false;
      if (
        activeFilter.value !== "all" &&
        item.active !== (activeFilter.value === "active")
      )
        return false;
      if (query.length === 0) return true;
      return (
        item.id.toLocaleLowerCase().includes(query) ||
        item.version.toLocaleLowerCase().includes(query) ||
        (item.title?.toLocaleLowerCase().includes(query) ?? false) ||
        item.packageDigest.includes(query) ||
        item.archiveDigest.includes(query)
      );
    });
  });

  function hasPriorActivation(): boolean | null {
    if (!serviceSummary.value) return null;
    return serviceSummary.value.activeGameId !== null;
  }

  function ownsLifecycle(owner: number): boolean {
    return owner === lifecycleGeneration && service !== null;
  }

  function ownsAction(lifecycleOwner: number, actionOwner: number): boolean {
    return ownsLifecycle(lifecycleOwner) && actionOwner === actionGeneration;
  }

  async function readActiveLock(
    activeService: PackageServicePort,
    summary: PackageServiceSummary,
    lifecycleOwner: number,
    refreshOwner: number
  ): Promise<ActiveLockFacts | null> {
    if (!summary.activeGameId) return null;
    const descriptor = await activeService.getLaunchDescriptor(
      summary.activeGameId
    );
    if (!ownsLifecycle(lifecycleOwner) || refreshOwner !== refreshGeneration)
      return null;
    return activeLockFacts(descriptor.gameId, descriptor.activation);
  }

  async function refreshCatalog(
    announce = true,
    lifecycleOwner = lifecycleGeneration
  ): Promise<boolean> {
    const activeService = service;
    if (!activeService || !ownsLifecycle(lifecycleOwner)) return false;
    const refreshOwner = ++refreshGeneration;
    loading.value = true;
    try {
      const summaries = await activeService.listInstalledPackages();
      const details = await Promise.all(
        summaries.map(item =>
          activeService.getPackageDetails(packageReferenceOf(item))
        )
      );
      if (!ownsLifecycle(lifecycleOwner) || refreshOwner !== refreshGeneration)
        return false;
      const nextSummary = activeService.getSummary();
      const nextActiveLock = await readActiveLock(
        activeService,
        nextSummary,
        lifecycleOwner,
        refreshOwner
      );
      if (!ownsLifecycle(lifecycleOwner) || refreshOwner !== refreshGeneration)
        return false;
      packages.value = Object.freeze([...details]);
      serviceSummary.value = nextSummary;
      activeLock.value = nextActiveLock;
      if (announce)
        operationStatus.value = status(
          "success",
          "catalog",
          "CATALOG_READY",
          `${details.length} installed package${details.length === 1 ? "" : "s"} available offline.`,
          hasPriorActivation()
        );
      return true;
    } catch (error) {
      if (ownsLifecycle(lifecycleOwner) && refreshOwner === refreshGeneration)
        operationStatus.value = packageFailureStatus(
          error,
          "catalog",
          hasPriorActivation()
        );
      return false;
    } finally {
      if (ownsLifecycle(lifecycleOwner) && refreshOwner === refreshGeneration)
        loading.value = false;
    }
  }

  function stop(): void {
    lifecycleGeneration += 1;
    refreshGeneration += 1;
    actionGeneration += 1;
    unsubscribe?.();
    unsubscribe = null;
    service = null;
    loading.value = false;
    busyAction.value = null;
    serviceSummary.value = null;
    packages.value = [];
    activeLock.value = null;
    pendingDelete.value = null;
    operationStatus.value = null;
  }

  async function start(): Promise<void> {
    stop();
    const lifecycleOwner = lifecycleGeneration;
    loading.value = true;
    operationStatus.value = status(
      "working",
      "initialization",
      "INITIALIZING",
      "Opening the local package catalog.",
      null
    );
    try {
      const activeService = await serviceProvider();
      if (lifecycleOwner !== lifecycleGeneration) return;
      await activeService.initialize();
      if (lifecycleOwner !== lifecycleGeneration) return;
      service = activeService;
      serviceSummary.value = activeService.getSummary();
      unsubscribe = activeService.subscribe(nextSummary => {
        if (!ownsLifecycle(lifecycleOwner)) return;
        serviceSummary.value = nextSummary;
      });
      await refreshCatalog(true, lifecycleOwner);
    } catch (error) {
      if (lifecycleOwner !== lifecycleGeneration) return;
      loading.value = false;
      operationStatus.value = packageFailureStatus(
        error,
        "initialization",
        hasPriorActivation()
      );
    }
  }

  async function runAction<T>(options: {
    readonly stage: string;
    readonly pendingCode: string;
    readonly successCode: string;
    readonly pendingMessage: string;
    readonly successMessage: string;
    readonly work: (activeService: PackageServicePort) => Promise<T>;
    readonly onSuccess?: (value: T) => void;
    readonly priorRemainsOnSuccess: boolean | null;
    readonly refreshAfter?: boolean;
  }): Promise<T | null> {
    const activeService = service;
    if (!activeService) {
      operationStatus.value = status(
        "error",
        options.stage,
        "SERVICE_NOT_READY",
        "The local package service is not ready.",
        hasPriorActivation()
      );
      return null;
    }
    const lifecycleOwner = lifecycleGeneration;
    const actionOwner = ++actionGeneration;
    const priorActivation = hasPriorActivation();
    busyAction.value = options.stage;
    operationStatus.value = status(
      "working",
      options.stage,
      options.pendingCode,
      options.pendingMessage,
      priorActivation
    );
    try {
      const result = await options.work(activeService);
      if (!ownsAction(lifecycleOwner, actionOwner)) return null;
      options.onSuccess?.(result);
      operationStatus.value = status(
        "success",
        options.stage,
        options.successCode,
        options.successMessage,
        options.priorRemainsOnSuccess
      );
      busyAction.value = null;
      if (options.refreshAfter !== false)
        await refreshCatalog(false, lifecycleOwner);
      return ownsAction(lifecycleOwner, actionOwner) ? result : null;
    } catch (error) {
      if (ownsAction(lifecycleOwner, actionOwner)) {
        busyAction.value = null;
        operationStatus.value = packageFailureStatus(
          error,
          options.stage,
          priorActivation
        );
      }
      return null;
    }
  }

  async function activatePackage(
    item: InstalledPackageDetails
  ): Promise<ActivationRecord | null> {
    const manifest = item.manifest;
    if (!isNmeshGameManifest(manifest)) {
      operationStatus.value = status(
        "error",
        "activation",
        "PACKAGE_KIND_UNSUPPORTED",
        "Only game packages can be activated directly.",
        hasPriorActivation()
      );
      return null;
    }
    const gameId = manifest.game.gameId;
    return runAction({
      stage: "activation",
      pendingCode: "ACTIVATION_IN_PROGRESS",
      successCode: "ACTIVATION_SUCCEEDED",
      pendingMessage: `Activating ${packageCoordinate(item)}.`,
      successMessage: `${packageCoordinate(item)} is active.`,
      work: activeService =>
        activeService.activateGame(gameId, undefined, {
          gamePackage: packageReferenceOf(item)
        }),
      onSuccess: activation => {
        activeLock.value = activeLockFacts(gameId, activation);
      },
      priorRemainsOnSuccess: false
    });
  }

  async function selectResourcePackage(
    item: InstalledPackageDetails
  ): Promise<ActivationRecord | null> {
    const gameId = serviceSummary.value?.activeGameId;
    if (item.manifest.package.kind !== "resource" || !gameId) {
      operationStatus.value = status(
        "error",
        "resource-selection",
        "RESOURCE_SELECTION_UNAVAILABLE",
        "Activate a game before selecting a compatible resource package.",
        hasPriorActivation()
      );
      return null;
    }
    return runAction({
      stage: "resource-selection",
      pendingCode: "RESOURCE_SELECTION_IN_PROGRESS",
      successCode: "RESOURCE_SELECTION_SUCCEEDED",
      pendingMessage: `Selecting ${packageCoordinate(item)}.`,
      successMessage: `${packageCoordinate(item)} is selected.`,
      work: activeService =>
        activeService.selectResource(gameId, packageReferenceOf(item)),
      onSuccess: activation => {
        activeLock.value = activeLockFacts(gameId, activation);
      },
      priorRemainsOnSuccess: false
    });
  }

  async function launchGame(
    gameId: PackageGameId,
    gamePackage?: PackageReference
  ): Promise<string | null> {
    const priorGameId = serviceSummary.value?.activeGameId ?? null;
    const descriptor = await runAction({
      stage: "launch",
      pendingCode: "LAUNCH_CHECK_IN_PROGRESS",
      successCode: "LAUNCH_READY",
      pendingMessage: "Verifying the installed packages and active exact lock.",
      successMessage: "The local launch descriptor is ready.",
      work: activeService =>
        activeService.getLaunchDescriptor(gameId, gamePackage),
      onSuccess: value => {
        activeLock.value = activeLockFacts(value.gameId, value.activation);
      },
      priorRemainsOnSuccess:
        priorGameId === null ? null : priorGameId === gameId
    });
    return descriptor ? routeForGame(descriptor.gameId) : null;
  }

  function launchPackage(
    item: InstalledPackageDetails
  ): Promise<string | null> {
    const manifest = item.manifest;
    if (!isNmeshGameManifest(manifest)) {
      operationStatus.value = status(
        "error",
        "launch",
        "PACKAGE_KIND_UNSUPPORTED",
        "Only game packages have launch routes.",
        hasPriorActivation()
      );
      return Promise.resolve(null);
    }
    return launchGame(manifest.game.gameId, packageReferenceOf(item));
  }

  async function requestDelete(
    item: InstalledPackageDetails
  ): Promise<DeletePreflight | null> {
    return runAction({
      stage: "delete-preflight",
      pendingCode: "DELETE_PREFLIGHT_IN_PROGRESS",
      successCode: "DELETE_PREFLIGHT_READY",
      pendingMessage: `Checking exact references to ${packageCoordinate(item)}.`,
      successMessage: "Deletion impact is ready for review.",
      work: activeService =>
        activeService.deletePreflight(packageReferenceOf(item)),
      onSuccess: preflight => {
        pendingDelete.value = Object.freeze({ package: item, preflight });
      },
      priorRemainsOnSuccess: hasPriorActivation(),
      refreshAfter: false
    });
  }

  function cancelDelete(): void {
    pendingDelete.value = null;
    actionGeneration += 1;
    busyAction.value = null;
    operationStatus.value = status(
      "success",
      "delete-preflight",
      "DELETE_CANCELLED",
      "Deletion was cancelled. No package data changed.",
      hasPriorActivation()
    );
  }

  async function confirmDelete(
    forcedImpactConfirmed: boolean
  ): Promise<DeleteResult | null> {
    const candidate = pendingDelete.value;
    if (!candidate) {
      operationStatus.value = status(
        "error",
        "deletion",
        "DELETE_PREFLIGHT_REQUIRED",
        "Review deletion impact before deleting a package.",
        hasPriorActivation()
      );
      return null;
    }
    const hasAffectedReferences =
      candidate.preflight.affectedReferences.length > 0;
    if (hasAffectedReferences && !forcedImpactConfirmed) {
      operationStatus.value = status(
        "error",
        "deletion",
        "PIN_CONFIRMATION_REQUIRED",
        "Confirm the affected active game, save, and replay references before forcing deletion.",
        hasPriorActivation()
      );
      return null;
    }
    const affectsActive = candidate.preflight.affectedReferences.some(
      affected => affected.kind === "active"
    );
    return runAction({
      stage: "deletion",
      pendingCode: "DELETE_IN_PROGRESS",
      successCode: "DELETE_SUCCEEDED",
      pendingMessage: `Deleting ${packageCoordinate(candidate.package)}.`,
      successMessage: `${packageCoordinate(candidate.package)} was deleted.`,
      work: activeService =>
        activeService.deletePackage(
          candidate.preflight.reference,
          hasAffectedReferences
        ),
      onSuccess: () => {
        pendingDelete.value = null;
        if (affectsActive) activeLock.value = null;
      },
      priorRemainsOnSuccess:
        hasPriorActivation() === null ? null : !affectsActive
    });
  }

  async function reinstallBundledPackage(
    item: InstalledPackageDetails
  ): Promise<InstalledPackageSummary | null> {
    if (item.source !== "bundled") {
      operationStatus.value = status(
        "error",
        "reinstall",
        "REINSTALL_UNAVAILABLE",
        "Only bundled packages can be reinstalled from the offline catalog.",
        hasPriorActivation()
      );
      return null;
    }
    return runAction({
      stage: "reinstall",
      pendingCode: "REINSTALL_IN_PROGRESS",
      successCode: "REINSTALL_SUCCEEDED",
      pendingMessage: `Reinstalling ${packageCoordinate(item)} from the bundled catalog.`,
      successMessage: `${packageCoordinate(item)} was reinstalled.`,
      work: activeService =>
        activeService.reinstallBundledPackage(packageReferenceOf(item)),
      priorRemainsOnSuccess: hasPriorActivation()
    });
  }

  function packageByReference(
    packageDigest: string,
    archiveDigest: string
  ): InstalledPackageDetails | null {
    return (
      packages.value.find(
        item =>
          item.packageDigest === packageDigest &&
          item.archiveDigest === archiveDigest
      ) ?? null
    );
  }

  return {
    serviceSummary: readonly(serviceSummary),
    packages: readonly(packages),
    filteredPackages,
    activeLock: readonly(activeLock),
    operationStatus: readonly(operationStatus),
    pendingDelete: readonly(pendingDelete),
    loading: readonly(loading),
    busyAction: readonly(busyAction),
    filterQuery,
    kindFilter,
    sourceFilter,
    activeFilter,
    start,
    stop,
    refreshCatalog,
    activatePackage,
    selectResourcePackage,
    launchGame,
    launchPackage,
    requestDelete,
    cancelDelete,
    confirmDelete,
    reinstallBundledPackage,
    packageByReference
  };
}
