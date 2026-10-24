import { computed, readonly, ref, shallowRef } from "vue";
import { findFirstPartyPlayRoute } from "../../platform/play-routes";
import {
  getBrowserRecordPlatformService,
  type BrowserSessionRecordSummary,
  type OpenedBrowserSessionRecord
} from "../../platform/records/browser-service";
import type { PackageActivationOptions } from "../../platform/packages/repository";
import type {
  SessionGameId,
  SessionRecordIdentity,
  SessionRecordKind
} from "../../platform/records/types";

export type SessionRecordOperationTone = "working" | "success" | "error";
export type SessionRecordAction =
  | "initialization"
  | "refresh"
  | "open"
  | "retry"
  | "play"
  | "deletion";

export interface SessionRecordOperationStatus {
  readonly tone: SessionRecordOperationTone;
  readonly action: SessionRecordAction;
  readonly code: string;
  readonly message: string;
}

export interface SessionRecordServicePort {
  initialize(): Promise<void>;
  listRecords(): Promise<readonly BrowserSessionRecordSummary[]>;
  open(
    identity: SessionRecordIdentity,
    options?: PackageActivationOptions
  ): Promise<OpenedBrowserSessionRecord | null>;
  activateAndOpen(
    identity: SessionRecordIdentity,
    options?: PackageActivationOptions
  ): Promise<OpenedBrowserSessionRecord | null>;
  delete(identity: SessionRecordIdentity): Promise<void>;
}

export interface SessionRecordNetworkPort {
  isOnline(): boolean;
  subscribe(listener: (online: boolean) => void): () => void;
}

export interface PendingSessionRecordDelete {
  readonly identity: SessionRecordIdentity;
  readonly summary: BrowserSessionRecordSummary | null;
}

export type SessionRecordServiceProvider =
  () => Promise<SessionRecordServicePort>;

const MAX_STATUS_CODE_CHARACTERS = 80;
const MAX_STATUS_MESSAGE_CHARACTERS = 320;

function defaultServiceProvider(): Promise<SessionRecordServicePort> {
  return getBrowserRecordPlatformService();
}

function browserNetworkPort(): SessionRecordNetworkPort {
  return {
    isOnline: () => typeof navigator === "undefined" || navigator.onLine,
    subscribe(listener) {
      if (typeof window === "undefined") return () => undefined;
      const update = () => listener(navigator.onLine);
      window.addEventListener("online", update);
      window.addEventListener("offline", update);
      return () => {
        window.removeEventListener("online", update);
        window.removeEventListener("offline", update);
      };
    }
  };
}

function bounded(value: string, limit: number): string {
  if (value.length <= limit) return value;
  return `${value.slice(0, limit - 1)}…`;
}

function errorField(
  error: unknown,
  field: "code" | "phase" | "message"
): string | null {
  if (error instanceof Error && field === "message") return error.message;
  if (typeof error !== "object" || error === null) return null;
  const value = (error as Readonly<Record<string, unknown>>)[field];
  return typeof value === "string" && value.length > 0 ? value : null;
}
function operationStatus(
  tone: SessionRecordOperationTone,
  action: SessionRecordAction,
  code: string,
  message: string
): SessionRecordOperationStatus {
  return Object.freeze({
    tone,
    action,
    code: bounded(code, MAX_STATUS_CODE_CHARACTERS),
    message: bounded(message, MAX_STATUS_MESSAGE_CHARACTERS)
  });
}

export function recordFailureStatus(
  error: unknown,
  action: SessionRecordAction
): SessionRecordOperationStatus {
  const code = errorField(error, "code") ?? "UNEXPECTED_RECORD_ERROR";
  const phase = errorField(error, "phase");
  const detail =
    errorField(error, "message") ?? "The local record operation failed.";
  const guidance =
    code === "missing-package" || code === "REPOSITORY_NOT_FOUND"
      ? "The exact pinned package release is missing. Restore that release from the offline package catalog, then retry verification."
      : action === "open" || action === "retry" || action === "play"
        ? "Verification failed. The record remains local and no play action is available."
        : detail;
  return operationStatus(
    "error",
    action,
    code,
    phase
      ? `${guidance} Stage: ${phase}. ${detail}`
      : guidance === detail
        ? detail
        : `${guidance} ${detail}`
  );
}

export function isSessionRecordKind(
  value: unknown
): value is SessionRecordKind {
  return value === "save" || value === "replay";
}

export function isKnownSessionGameId(value: unknown): value is SessionGameId {
  return (
    typeof value === "string" && findFirstPartyPlayRoute(value) !== undefined
  );
}

export function sessionRecordIdentity(
  kind: unknown,
  id: unknown
): SessionRecordIdentity | null {
  if (!isSessionRecordKind(kind) || typeof id !== "string" || id.length === 0)
    return null;
  return Object.freeze({ kind, id });
}

export function sameSessionRecordIdentity(
  left: SessionRecordIdentity | null,
  right: SessionRecordIdentity | null
): boolean {
  return left?.kind === right?.kind && left?.id === right?.id;
}

export function sessionRecordOwner(identity: SessionRecordIdentity): string {
  return `${identity.kind}:${identity.id}`;
}

export function sessionRecordDetailRoute(
  identity: SessionRecordIdentity
): string {
  return `/records/view?kind=${encodeURIComponent(identity.kind)}&id=${encodeURIComponent(identity.id)}`;
}

export function sessionRecordPlayRoute(
  record: Pick<OpenedBrowserSessionRecord["record"], "gameId" | "kind" | "id">
): string | null {
  if (
    !isSessionRecordKind(record.kind) ||
    typeof record.id !== "string" ||
    record.id.length === 0
  )
    return null;
  const route = findFirstPartyPlayRoute(record.gameId);
  if (route === undefined) return null;
  return `${route}?recordKind=${encodeURIComponent(record.kind)}&recordId=${encodeURIComponent(record.id)}`;
}

function compareSummaries(
  left: BrowserSessionRecordSummary,
  right: BrowserSessionRecordSummary
): number {
  const leftTitle = left.title ?? left.id;
  const rightTitle = right.title ?? right.id;
  return (
    leftTitle.localeCompare(rightTitle) ||
    (left.gameId ?? "").localeCompare(right.gameId ?? "") ||
    left.id.localeCompare(right.id)
  );
}

export function createSessionRecordLibraryController(
  serviceProvider: SessionRecordServiceProvider = defaultServiceProvider,
  network: SessionRecordNetworkPort = browserNetworkPort()
) {
  const records = shallowRef<readonly BrowserSessionRecordSummary[]>([]);
  const selectedIdentity = shallowRef<SessionRecordIdentity | null>(null);
  const openedRecord = shallowRef<OpenedBrowserSessionRecord | null>(null);
  const pendingDelete = shallowRef<PendingSessionRecordDelete | null>(null);
  const status = shallowRef<SessionRecordOperationStatus | null>(null);
  const loading = ref(false);
  const busyAction = ref<SessionRecordAction | null>(null);
  const ready = ref(false);
  const offline = ref(!network.isOnline());

  let service: SessionRecordServicePort | null = null;
  let unsubscribeNetwork: (() => void) | null = null;
  let lifecycleGeneration = 0;
  let refreshGeneration = 0;
  let selectionGeneration = 0;
  let actionGeneration = 0;
  let selectionController: AbortController | null = null;

  const saves = computed(() =>
    Object.freeze(
      records.value
        .filter(record => record.kind === "save")
        .slice()
        .sort(compareSummaries)
    )
  );
  const replays = computed(() =>
    Object.freeze(
      records.value
        .filter(record => record.kind === "replay")
        .slice()
        .sort(compareSummaries)
    )
  );
  const selectedSummary = computed(
    () =>
      records.value.find(record =>
        sameSessionRecordIdentity(record.identity, selectedIdentity.value)
      ) ?? null
  );
  const selectedCanPlay = computed(
    () =>
      openedRecord.value !== null &&
      sameSessionRecordIdentity(
        openedRecord.value.record,
        selectedIdentity.value
      ) &&
      isKnownSessionGameId(openedRecord.value.record.gameId)
  );

  function ownsLifecycle(owner: number): boolean {
    return owner === lifecycleGeneration && service !== null;
  }

  function ownsSelection(
    lifecycleOwner: number,
    selectionOwner: number
  ): boolean {
    return (
      ownsLifecycle(lifecycleOwner) && selectionOwner === selectionGeneration
    );
  }

  function ownsAction(lifecycleOwner: number, actionOwner: number): boolean {
    return ownsLifecycle(lifecycleOwner) && actionOwner === actionGeneration;
  }

  async function refreshRecords(
    announce = true,
    lifecycleOwner = lifecycleGeneration
  ): Promise<boolean> {
    const activeService = service;
    if (!activeService || !ownsLifecycle(lifecycleOwner)) return false;
    const refreshOwner = ++refreshGeneration;
    loading.value = true;
    if (announce)
      status.value = operationStatus(
        "working",
        "refresh",
        "RECORD_REFRESH_IN_PROGRESS",
        "Reading local saves and replays. No network connection is required."
      );
    try {
      const nextRecords = await activeService.listRecords();
      if (!ownsLifecycle(lifecycleOwner) || refreshOwner !== refreshGeneration)
        return false;
      records.value = Object.freeze([...nextRecords]);
      if (announce)
        status.value = operationStatus(
          "success",
          "refresh",
          "RECORDS_READY",
          `${nextRecords.length} local record${nextRecords.length === 1 ? "" : "s"} available.`
        );
      return true;
    } catch (error) {
      if (
        announce &&
        ownsLifecycle(lifecycleOwner) &&
        refreshOwner === refreshGeneration
      )
        status.value = recordFailureStatus(error, "refresh");
      return false;
    } finally {
      if (ownsLifecycle(lifecycleOwner) && refreshOwner === refreshGeneration)
        loading.value = false;
    }
  }

  function abortSelectionOperation(): void {
    selectionController?.abort();
    selectionController = null;
  }

  function stop(): void {
    abortSelectionOperation();
    lifecycleGeneration += 1;
    refreshGeneration += 1;
    selectionGeneration += 1;
    actionGeneration += 1;
    unsubscribeNetwork?.();
    unsubscribeNetwork = null;
    service = null;
    records.value = [];
    selectedIdentity.value = null;
    openedRecord.value = null;
    pendingDelete.value = null;
    status.value = null;
    loading.value = false;
    busyAction.value = null;
    ready.value = false;
  }

  async function start(): Promise<void> {
    stop();
    const lifecycleOwner = lifecycleGeneration;
    offline.value = !network.isOnline();
    unsubscribeNetwork = network.subscribe(online => {
      if (lifecycleOwner !== lifecycleGeneration) return;
      offline.value = !online;
    });
    loading.value = true;
    busyAction.value = "initialization";
    status.value = operationStatus(
      "working",
      "initialization",
      "RECORD_LIBRARY_INITIALIZING",
      "Opening the local record library."
    );
    try {
      const activeService = await serviceProvider();
      if (lifecycleOwner !== lifecycleGeneration) return;
      await activeService.initialize();
      if (lifecycleOwner !== lifecycleGeneration) return;
      service = activeService;
      ready.value = true;
      busyAction.value = null;
      await refreshRecords(true, lifecycleOwner);
    } catch (error) {
      if (lifecycleOwner !== lifecycleGeneration) return;
      loading.value = false;
      busyAction.value = null;
      ready.value = false;
      status.value = recordFailureStatus(error, "initialization");
    }
  }

  function clearSelection(): void {
    abortSelectionOperation();
    selectionGeneration += 1;
    actionGeneration += 1;
    selectedIdentity.value = null;
    openedRecord.value = null;
    pendingDelete.value = null;
    if (
      busyAction.value === "open" ||
      busyAction.value === "retry" ||
      busyAction.value === "play"
    )
      busyAction.value = null;
  }

  async function openRecord(
    identity: SessionRecordIdentity,
    action: "open" | "retry" = "open"
  ): Promise<OpenedBrowserSessionRecord | null> {
    const activeService = service;
    abortSelectionOperation();
    actionGeneration += 1;
    pendingDelete.value = null;
    selectedIdentity.value = Object.freeze({
      kind: identity.kind,
      id: identity.id
    });
    openedRecord.value = null;
    const lifecycleOwner = lifecycleGeneration;
    const selectionOwner = ++selectionGeneration;
    if (!activeService || !ownsLifecycle(lifecycleOwner)) {
      status.value = operationStatus(
        "error",
        action,
        "RECORD_SERVICE_NOT_READY",
        "The local record library is not ready. Retry local initialization."
      );
      return null;
    }
    const controller = new AbortController();
    selectionController = controller;
    busyAction.value = action;
    status.value = operationStatus(
      "working",
      action,
      action === "retry"
        ? "RECORD_RETRY_IN_PROGRESS"
        : "RECORD_OPEN_IN_PROGRESS",
      `Strictly verifying ${sessionRecordOwner(identity)} against its pinned exact package release.`
    );
    try {
      const opened = await activeService.open(identity, {
        signal: controller.signal
      });
      if (!ownsSelection(lifecycleOwner, selectionOwner)) return null;
      if (opened === null) {
        busyAction.value = null;
        status.value = operationStatus(
          "error",
          action,
          "RECORD_NOT_FOUND",
          `No local record exists for the exact owner ${sessionRecordOwner(identity)}.`
        );
        return null;
      }
      if (!sameSessionRecordIdentity(opened.record, identity)) {
        busyAction.value = null;
        status.value = operationStatus(
          "error",
          action,
          "RECORD_IDENTITY_MISMATCH",
          "Verification returned a different composite owner. No play action is available."
        );
        return null;
      }
      openedRecord.value = opened;
      busyAction.value = null;
      status.value = operationStatus(
        "success",
        action,
        "RECORD_VERIFIED",
        `${sessionRecordOwner(identity)} passed strict local verification.`
      );
      return opened;
    } catch (error) {
      if (
        !controller.signal.aborted &&
        ownsSelection(lifecycleOwner, selectionOwner)
      ) {
        openedRecord.value = null;
        busyAction.value = null;
        status.value = recordFailureStatus(error, action);
      }
      return null;
    } finally {
      if (selectionController === controller) selectionController = null;
    }
  }

  function selectRecord(
    identity: SessionRecordIdentity
  ): Promise<OpenedBrowserSessionRecord | null> {
    return openRecord(identity, "open");
  }

  function retrySelected(): Promise<OpenedBrowserSessionRecord | null> {
    const identity = selectedIdentity.value;
    if (!identity) {
      status.value = operationStatus(
        "error",
        "retry",
        "RECORD_SELECTION_REQUIRED",
        "Choose an exact save or replay before retrying verification."
      );
      return Promise.resolve(null);
    }
    return openRecord(identity, "retry");
  }

  async function activateSelectedForPlay(): Promise<string | null> {
    abortSelectionOperation();
    const activeService = service;
    const identity = selectedIdentity.value;
    if (!activeService || !identity || !selectedCanPlay.value) {
      status.value = operationStatus(
        "error",
        "play",
        "VERIFIED_RECORD_REQUIRED",
        "Strict verification must succeed before a resume or replay action is available."
      );
      return null;
    }
    const controller = new AbortController();
    selectionController = controller;
    const lifecycleOwner = lifecycleGeneration;
    const selectionOwner = selectionGeneration;
    const actionOwner = ++actionGeneration;
    openedRecord.value = null;
    busyAction.value = "play";
    status.value = operationStatus(
      "working",
      "play",
      "RECORD_PLAY_CHECK_IN_PROGRESS",
      `Revalidating ${sessionRecordOwner(identity)} and activating its pinned exact package release.`
    );
    try {
      const opened = await activeService.activateAndOpen(identity, {
        signal: controller.signal
      });
      if (
        !ownsAction(lifecycleOwner, actionOwner) ||
        selectionOwner !== selectionGeneration
      )
        return null;
      if (
        opened === null ||
        !sameSessionRecordIdentity(opened.record, identity)
      ) {
        busyAction.value = null;
        status.value = operationStatus(
          "error",
          "play",
          "RECORD_PLAY_CHECK_FAILED",
          "Strict revalidation did not return the requested composite owner. No play action is available."
        );
        return null;
      }
      const route = sessionRecordPlayRoute(opened.record);
      if (route === null) {
        busyAction.value = null;
        status.value = operationStatus(
          "error",
          "play",
          "UNKNOWN_GAME_ID",
          "The verified record does not name a fixed platform game route. No play action is available."
        );
        return null;
      }
      openedRecord.value = opened;
      busyAction.value = null;
      status.value = operationStatus(
        "success",
        "play",
        "RECORD_PLAY_READY",
        `${sessionRecordOwner(identity)} is verified and its exact package release is active.`
      );
      return route;
    } catch (error) {
      if (
        !controller.signal.aborted &&
        ownsAction(lifecycleOwner, actionOwner) &&
        selectionOwner === selectionGeneration
      ) {
        openedRecord.value = null;
        busyAction.value = null;
        status.value = recordFailureStatus(error, "play");
      }
      return null;
    } finally {
      if (selectionController === controller) selectionController = null;
    }
  }

  function requestDelete(identity: SessionRecordIdentity): void {
    abortSelectionOperation();
    actionGeneration += 1;
    selectionGeneration += 1;
    if (
      busyAction.value === "open" ||
      busyAction.value === "retry" ||
      busyAction.value === "play"
    )
      busyAction.value = null;
    const summary =
      records.value.find(record =>
        sameSessionRecordIdentity(record.identity, identity)
      ) ?? null;
    pendingDelete.value = Object.freeze({
      identity: Object.freeze({ kind: identity.kind, id: identity.id }),
      summary
    });
    status.value = operationStatus(
      "success",
      "deletion",
      "RECORD_DELETE_REVIEW",
      `Review deletion of the exact owner ${sessionRecordOwner(identity)}.`
    );
  }

  function cancelDelete(): void {
    actionGeneration += 1;
    pendingDelete.value = null;
    if (busyAction.value === "deletion") busyAction.value = null;
    status.value = operationStatus(
      "success",
      "deletion",
      "RECORD_DELETE_CANCELLED",
      "Deletion was cancelled. No local record or package pin changed."
    );
  }

  async function confirmDelete(): Promise<boolean> {
    const activeService = service;
    const candidate = pendingDelete.value;
    if (!activeService || !candidate) {
      status.value = operationStatus(
        "error",
        "deletion",
        "RECORD_DELETE_REVIEW_REQUIRED",
        "Review the exact composite owner before deleting a local record."
      );
      return false;
    }
    const lifecycleOwner = lifecycleGeneration;
    const actionOwner = ++actionGeneration;
    busyAction.value = "deletion";
    status.value = operationStatus(
      "working",
      "deletion",
      "RECORD_DELETE_IN_PROGRESS",
      `Deleting only ${sessionRecordOwner(candidate.identity)} and releasing its package pins.`
    );
    try {
      await activeService.delete(candidate.identity);
      if (!ownsAction(lifecycleOwner, actionOwner)) return false;
      const deletedSelected = sameSessionRecordIdentity(
        selectedIdentity.value,
        candidate.identity
      );
      pendingDelete.value = null;
      if (deletedSelected) clearSelection();
      busyAction.value = null;
      await refreshRecords(false, lifecycleOwner);
      if (!ownsLifecycle(lifecycleOwner)) return false;
      status.value = operationStatus(
        "success",
        "deletion",
        "RECORD_DELETED",
        `${sessionRecordOwner(candidate.identity)} was deleted. Its pinned package releases were not deleted.`
      );
      return true;
    } catch (error) {
      if (ownsAction(lifecycleOwner, actionOwner)) {
        busyAction.value = null;
        status.value = recordFailureStatus(error, "deletion");
      }
      return false;
    }
  }

  return {
    records: readonly(records),
    saves,
    replays,
    selectedIdentity: readonly(selectedIdentity),
    selectedSummary,
    openedRecord: readonly(openedRecord),
    selectedCanPlay,
    pendingDelete: readonly(pendingDelete),
    status: readonly(status),
    loading: readonly(loading),
    busyAction: readonly(busyAction),
    ready: readonly(ready),
    offline: readonly(offline),
    start,
    stop,
    refreshRecords,
    clearSelection,
    selectRecord,
    retrySelected,
    activateSelectedForPlay,
    requestDelete,
    cancelDelete,
    confirmDelete
  };
}

export const useSessionRecordLibrary = createSessionRecordLibraryController;
