import { readonly, ref, shallowRef } from "vue";
import { getBrowserPackageService } from "../../platform/packages/browser-service";
import { PackageError } from "../../platform/packages/errors";
import type {
  PackageInstallReview,
  PackageInstallerFailure,
  PackageInstallerSummary
} from "../../platform/packages/installer";
import type { PackageServiceSummary } from "../../platform/packages/service";
import { NMESH_ARCHIVE_MAX_BYTES } from "@meshwork/package-format";
import {
  packageFailureStatus,
  type PackageOperationStatus
} from "../library/usePackageLibrary";

export const MAX_LOCAL_ARCHIVE_FILE_BYTES = NMESH_ARCHIVE_MAX_BYTES;

export interface LocalArchiveFile {
  readonly name: string;
  readonly size: number;
  stream(): ReadableStream<Uint8Array>;
}

export interface PackageInstallerPort {
  getSummary(): PackageInstallerSummary;
  subscribe(listener: (summary: PackageInstallerSummary) => void): () => void;
  stageLocalArchive(
    bytes: Uint8Array,
    sourceLabel: string
  ): Promise<PackageInstallReview>;
  confirmStagedInstall(): Promise<void>;
  retryStagedInstall(): Promise<PackageInstallReview>;
  cancel(): void;
  removeStagedPackage(): void;
}

export interface PackageInstallerServicePort {
  readonly installer: PackageInstallerPort;
  initialize(): Promise<void>;
  getSummary(): PackageServiceSummary;
  subscribe(listener: (summary: PackageServiceSummary) => void): () => void;
}

export type PackageInstallerServiceProvider =
  () => Promise<PackageInstallerServicePort>;

function uiStatus(
  tone: PackageOperationStatus["tone"],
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

function archiveReadFailure(
  code: "ARCHIVE_INVALID" | "ARCHIVE_LIMIT",
  message: string
) {
  return new PackageError(code, "archive", message);
}

export async function readLocalArchiveFile(
  file: LocalArchiveFile,
  signal: AbortSignal,
  maximumBytes = MAX_LOCAL_ARCHIVE_FILE_BYTES
): Promise<Uint8Array> {
  signal.throwIfAborted();
  if (!Number.isSafeInteger(file.size) || file.size < 0)
    throw archiveReadFailure(
      "ARCHIVE_INVALID",
      "The selected file size is invalid."
    );
  if (file.size > maximumBytes)
    throw archiveReadFailure(
      "ARCHIVE_LIMIT",
      `The selected archive exceeds the ${maximumBytes} byte local read limit.`
    );

  const bytes = new Uint8Array(file.size);
  const reader = file.stream().getReader();
  let offset = 0;
  const abortRead = () => {
    void reader.cancel(signal.reason).catch(() => undefined);
  };
  signal.addEventListener("abort", abortRead, { once: true });

  try {
    while (true) {
      signal.throwIfAborted();
      const chunk = await reader.read();
      signal.throwIfAborted();
      if (chunk.done) break;
      if (offset + chunk.value.byteLength > maximumBytes)
        throw archiveReadFailure(
          "ARCHIVE_LIMIT",
          "The archive stream exceeded the local read limit."
        );
      if (offset + chunk.value.byteLength > bytes.byteLength)
        throw archiveReadFailure(
          "ARCHIVE_INVALID",
          "The archive stream exceeded its declared file size."
        );
      bytes.set(chunk.value, offset);
      offset += chunk.value.byteLength;
    }
    if (offset !== bytes.byteLength)
      throw archiveReadFailure(
        "ARCHIVE_INVALID",
        "The archive stream ended before its declared file size."
      );
    return bytes;
  } finally {
    signal.removeEventListener("abort", abortRead);
    reader.releaseLock();
  }
}

function emptyInstallerSummary(): PackageInstallerSummary {
  return Object.freeze({
    state: "empty",
    generation: 0,
    review: null,
    failure: null
  });
}

function defaultServiceProvider(): Promise<PackageInstallerServicePort> {
  return getBrowserPackageService();
}

export function createPackageInstallerController(
  serviceProvider: PackageInstallerServiceProvider = defaultServiceProvider
) {
  const serviceSummary = shallowRef<PackageServiceSummary | null>(null);
  const installerSummary = shallowRef<PackageInstallerSummary>(
    emptyInstallerSummary()
  );
  const operationStatus = shallowRef<PackageOperationStatus | null>(null);
  const selectedFileName = ref<string | null>(null);
  const initializing = ref(false);
  const readingFile = ref(false);

  let service: PackageInstallerServicePort | null = null;
  let installer: PackageInstallerPort | null = null;
  let unsubscribeService: (() => void) | null = null;
  let unsubscribeInstaller: (() => void) | null = null;
  let readController: AbortController | null = null;
  let lifecycleGeneration = 0;
  let fileGeneration = 0;
  let confirmPriorActivation: boolean | null = null;
  let confirmKind: PackageInstallReview["kind"] | null = null;

  function hasPriorActivation(): boolean | null {
    if (!serviceSummary.value) return null;
    return serviceSummary.value.activeGameId !== null;
  }

  function ownsLifecycle(owner: number): boolean {
    return owner === lifecycleGeneration && service !== null;
  }

  function applyInstallerSummary(nextSummary: PackageInstallerSummary): void {
    installerSummary.value = nextSummary;
    switch (nextSummary.state) {
      case "staging":
        operationStatus.value = uiStatus(
          "working",
          "staging",
          "STAGING_LOCAL_ARCHIVE",
          "The local archive is being staged.",
          hasPriorActivation()
        );
        break;
      case "validating":
        operationStatus.value = uiStatus(
          "working",
          "validation",
          "VALIDATING_LOCAL_ARCHIVE",
          "Validating manifest, files, compatibility, and exact digests.",
          hasPriorActivation()
        );
        break;
      case "review":
        operationStatus.value = uiStatus(
          "success",
          "review",
          "INSTALL_REVIEW_READY",
          "Validation passed. Review the package before confirming installation.",
          hasPriorActivation()
        );
        break;
      case "activating":
        operationStatus.value = uiStatus(
          "working",
          "installation",
          "INSTALL_CONFIRM_IN_PROGRESS",
          "Committing the reviewed package to local storage.",
          confirmPriorActivation
        );
        break;
      case "succeeded":
        operationStatus.value = uiStatus(
          "success",
          "installation",
          "INSTALL_SUCCEEDED",
          "The reviewed package was installed in the local library.",
          confirmPriorActivation === null ? null : confirmKind !== "game"
        );
        break;
      case "failed":
        operationStatus.value = installerFailureStatus(
          nextSummary.failure,
          hasPriorActivation()
        );
        break;
      case "empty":
        break;
    }
  }

  function installerFailureStatus(
    failure: PackageInstallerFailure | null,
    priorActivationRemains: boolean | null
  ): PackageOperationStatus {
    if (!failure)
      return uiStatus(
        "error",
        "installer",
        "INSTALLER_FAILED",
        "The installer failed without a structured failure.",
        priorActivationRemains
      );
    return uiStatus(
      "error",
      failure.phase,
      failure.code,
      failure.message,
      priorActivationRemains
    );
  }

  function stop(): void {
    lifecycleGeneration += 1;
    fileGeneration += 1;
    readController?.abort();
    readController = null;
    unsubscribeInstaller?.();
    unsubscribeInstaller = null;
    unsubscribeService?.();
    unsubscribeService = null;
    const activeInstaller = installer;
    installer = null;
    service = null;
    activeInstaller?.cancel();
    initializing.value = false;
    readingFile.value = false;
    serviceSummary.value = null;
    installerSummary.value = emptyInstallerSummary();
    operationStatus.value = null;
    selectedFileName.value = null;
    confirmPriorActivation = null;
    confirmKind = null;
  }

  async function start(): Promise<void> {
    stop();
    const lifecycleOwner = lifecycleGeneration;
    initializing.value = true;
    operationStatus.value = uiStatus(
      "working",
      "initialization",
      "INITIALIZING",
      "Opening local package storage and the installer.",
      null
    );
    try {
      const activeService = await serviceProvider();
      if (lifecycleOwner !== lifecycleGeneration) return;
      await activeService.initialize();
      if (lifecycleOwner !== lifecycleGeneration) return;
      service = activeService;
      installer = activeService.installer;
      serviceSummary.value = activeService.getSummary();
      unsubscribeService = activeService.subscribe(nextSummary => {
        if (!ownsLifecycle(lifecycleOwner)) return;
        serviceSummary.value = nextSummary;
      });
      unsubscribeInstaller = activeService.installer.subscribe(nextSummary => {
        if (!ownsLifecycle(lifecycleOwner)) return;
        applyInstallerSummary(nextSummary);
      });
      initializing.value = false;
      if (activeService.installer.getSummary().state === "empty")
        operationStatus.value = uiStatus(
          "success",
          "initialization",
          "INSTALLER_READY",
          "Choose a local .nmesh archive to begin.",
          hasPriorActivation()
        );
    } catch (error) {
      if (lifecycleOwner !== lifecycleGeneration) return;
      initializing.value = false;
      operationStatus.value = packageFailureStatus(
        error,
        "initialization",
        hasPriorActivation()
      );
    }
  }

  async function stageFile(file: LocalArchiveFile): Promise<void> {
    const activeInstaller = installer;
    if (!activeInstaller) {
      operationStatus.value = uiStatus(
        "error",
        "staging",
        "SERVICE_NOT_READY",
        "The local installer is not ready.",
        hasPriorActivation()
      );
      return;
    }

    fileGeneration += 1;
    const owner = fileGeneration;
    const lifecycleOwner = lifecycleGeneration;
    readController?.abort();
    activeInstaller.cancel();
    selectedFileName.value = file.name;

    if (!file.name.toLocaleLowerCase().endsWith(".nmesh")) {
      operationStatus.value = uiStatus(
        "error",
        "file-read",
        "ARCHIVE_EXTENSION_INVALID",
        "Choose a file with the .nmesh extension.",
        hasPriorActivation()
      );
      return;
    }
    if (file.size > MAX_LOCAL_ARCHIVE_FILE_BYTES) {
      operationStatus.value = packageFailureStatus(
        archiveReadFailure(
          "ARCHIVE_LIMIT",
          `The selected archive exceeds the ${MAX_LOCAL_ARCHIVE_FILE_BYTES} byte local read limit.`
        ),
        "file-read",
        hasPriorActivation()
      );
      return;
    }

    const controller = new AbortController();
    readController = controller;
    readingFile.value = true;
    operationStatus.value = uiStatus(
      "working",
      "file-read",
      "READING_LOCAL_ARCHIVE",
      `Reading ${file.name} within the local archive byte limit.`,
      hasPriorActivation()
    );

    try {
      const bytes = await readLocalArchiveFile(file, controller.signal);
      if (
        lifecycleOwner !== lifecycleGeneration ||
        owner !== fileGeneration ||
        controller.signal.aborted
      )
        return;
      await activeInstaller.stageLocalArchive(bytes, file.name);
    } catch (error) {
      if (
        lifecycleOwner === lifecycleGeneration &&
        owner === fileGeneration &&
        !controller.signal.aborted
      )
        operationStatus.value = packageFailureStatus(
          error,
          "file-read",
          hasPriorActivation()
        );
    } finally {
      if (lifecycleOwner === lifecycleGeneration && owner === fileGeneration) {
        readController = null;
        readingFile.value = false;
      }
    }
  }

  async function confirm(): Promise<void> {
    const activeInstaller = installer;
    const review = installerSummary.value.review;
    if (!activeInstaller || !review) {
      operationStatus.value = uiStatus(
        "error",
        "installation",
        "INSTALL_REVIEW_REQUIRED",
        "A current validated review is required before confirmation.",
        hasPriorActivation()
      );
      return;
    }
    confirmPriorActivation = hasPriorActivation();
    confirmKind = review.kind;
    try {
      await activeInstaller.confirmStagedInstall();
    } catch (error) {
      if (installerSummary.value.state !== "failed")
        operationStatus.value = packageFailureStatus(
          error,
          "installation",
          confirmPriorActivation
        );
    }
  }

  async function retry(): Promise<void> {
    const activeInstaller = installer;
    if (!activeInstaller) return;
    try {
      await activeInstaller.retryStagedInstall();
    } catch (error) {
      if (installerSummary.value.state !== "failed")
        operationStatus.value = packageFailureStatus(
          error,
          "validation",
          hasPriorActivation()
        );
    }
  }

  function cancel(): void {
    fileGeneration += 1;
    readController?.abort();
    readController = null;
    readingFile.value = false;
    installer?.cancel();
    selectedFileName.value = null;
    operationStatus.value = uiStatus(
      "success",
      "staging",
      "INSTALL_CANCELLED",
      "The staged package was cancelled and removed from memory.",
      hasPriorActivation()
    );
  }

  function remove(): void {
    fileGeneration += 1;
    readController?.abort();
    readController = null;
    readingFile.value = false;
    installer?.removeStagedPackage();
    selectedFileName.value = null;
    operationStatus.value = uiStatus(
      "success",
      "staging",
      "STAGED_PACKAGE_REMOVED",
      "The staged package was removed from memory.",
      hasPriorActivation()
    );
  }

  return {
    serviceSummary: readonly(serviceSummary),
    installerSummary: readonly(installerSummary),
    operationStatus: readonly(operationStatus),
    selectedFileName: readonly(selectedFileName),
    initializing: readonly(initializing),
    readingFile: readonly(readingFile),
    start,
    stop,
    stageFile,
    confirm,
    retry,
    cancel,
    remove
  };
}
