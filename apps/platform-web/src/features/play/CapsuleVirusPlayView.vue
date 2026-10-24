<script setup lang="ts">
import type { ReplayTranscript } from "@meshwork/core";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import {
  mapCapsuleVirusTouchAction,
  type CapsuleVirusSemanticAction
} from "../../input/capsule-virus";
import type { PackageLaunchDescriptor } from "../../platform/packages/launch-descriptor";
import { getBrowserRecordPlatformService } from "../../platform/records/browser-service";
import {
  createCapsuleVirusPixiRenderer,
  type CapsuleVirusAnimationMode,
  type CapsuleVirusRendererIntent,
  type MeshworkResourceTheme
} from "../../renderer/pixi";
import {
  cellsForCapsuleVirusActive,
  isCapsuleVirusConfig,
  type CapsuleVirusConfig
} from "../../rulesets/capsule-virus";
import {
  CAPSULE_VIRUS_DEFAULT_SEED,
  CapsuleVirusGameHost,
  type CapsuleVirusGameHostOptions,
  type CapsuleVirusHostView,
  type CapsuleVirusSession
} from "./capsule-virus-game-host";
import {
  createPackageLaunchController,
  parsePlayRecordRouteQuery
} from "./usePackageLaunch";
import ReplayPlaybackControls from "../records/components/ReplayPlaybackControls.vue";
type WithoutRevision<T> = T extends { readonly revision: number }
  ? Omit<T, "revision">
  : never;
type UnstampedCapsuleVirusIntent = WithoutRevision<CapsuleVirusRendererIntent>;

const route = useRoute();
const requestedRecordRoute = computed(() =>
  parsePlayRecordRouteQuery(route.query as Readonly<Record<string, unknown>>)
);
const recordRequestKey = computed(() => {
  const request = requestedRecordRoute.value;
  return JSON.stringify([
    request.error,
    request.identity?.kind ?? null,
    request.identity?.id ?? null
  ]);
});
const mountElement = ref<HTMLElement | null>(null);
const view = ref<CapsuleVirusHostView | null>(null);
const animationMode = ref<CapsuleVirusAnimationMode>("full");
const recordStatus = ref<"idle" | "loading" | "ready" | "error">("idle");
const recordError = ref<string | null>(null);
const recordWriteError = ref<string | null>(null);
const recordNotice = ref<string | null>(null);
const recordWriting = ref(false);
const openedRecordKind = ref<"save" | "replay" | null>(null);
const controlError = ref<string | null>(null);
const presentationRetrying = ref(false);
let initialSeed = CAPSULE_VIRUS_DEFAULT_SEED;
let pendingInitialSession: CapsuleVirusSession | null = null;
let pendingReplay: CapsuleVirusGameHostOptions["replay"];
let recordGeneration = 0;
let recordOpenController: AbortController | null = null;
let viewOperationGeneration = 0;
let unsubscribe: (() => void) | null = null;
let routeMounted = false;
let resizeObserver: ResizeObserver | null = null;
let wired = false;

const animationChoices: readonly Readonly<{
  mode: CapsuleVirusAnimationMode;
  label: string;
  description: string;
}>[] = Object.freeze([
  Object.freeze({
    mode: "full",
    label: "Full",
    description: "Show every deterministic lock, clear, and gravity step"
  }),
  Object.freeze({
    mode: "accelerated",
    label: "Accelerated",
    description: "Show the same authoritative events more quickly"
  }),
  Object.freeze({
    mode: "skipped",
    label: "Skipped",
    description: "Converge immediately to the authoritative board"
  })
]);

function errorMessage(value: unknown): string {
  return value instanceof Error ? value.message : "Operation failed";
}

function requireCapsuleVirusConfig(value: unknown): CapsuleVirusConfig {
  if (!isCapsuleVirusConfig(value))
    throw new Error("Activated Capsule / Virus rules defaults are invalid");
  return value;
}

function createCapsuleHost(
  theme: MeshworkResourceTheme,
  descriptor: PackageLaunchDescriptor
): CapsuleVirusGameHost {
  const initialSession = pendingInitialSession;
  const replay = pendingReplay;
  pendingReplay = undefined;
  pendingInitialSession = null;
  return new CapsuleVirusGameHost(
    () => createCapsuleVirusPixiRenderer(theme),
    requireCapsuleVirusConfig(descriptor.rulesDefaults),
    {
      seed: initialSeed,
      initialAnimationMode: animationMode.value,
      ...(replay ? { replay } : {}),
      ...(initialSession ? { initialSession } : {})
    }
  );
}

const launcher = createPackageLaunchController({
  gameId: "capsule-virus",
  createHost: createCapsuleHost,
  createRenderer: (theme: MeshworkResourceTheme) =>
    createCapsuleVirusPixiRenderer(theme),
  disposeHost: host => host.dispose()
});
const replayPlayback = computed(
  () => launcher.host.value?.replayPlayback ?? null
);

const recordModeLabel = computed(() => {
  if (openedRecordKind.value === "replay")
    return "Verified replay — read-only recorded playback";
  if (openedRecordKind.value === "save")
    return "Verified save — continued authoritative session";
  return null;
});
const operationBusy = computed(
  () =>
    launcher.switching.value ||
    presentationRetrying.value ||
    recordWriting.value
);
const canStoreRecord = computed(
  () =>
    launcher.status.value === "ready" &&
    !operationBusy.value &&
    launcher.descriptor.value !== null &&
    launcher.host.value?.currentTranscript != null
);
const presentationBusy = computed(
  () =>
    launcher.status.value !== "ready" ||
    operationBusy.value ||
    (view.value?.lifecycle !== "running" &&
      view.value?.lifecycle !== "suspended")
);
const activeCapsuleAvailable = computed(() => {
  if (view.value?.revision === null || view.value?.revision === undefined)
    return false;
  const active = launcher.host.value?.currentSnapshot?.state.active;
  return active !== null && active !== undefined;
});
const inputDisabled = computed(
  () =>
    launcher.status.value !== "ready" ||
    operationBusy.value ||
    openedRecordKind.value === "replay" ||
    view.value?.lifecycle !== "running" ||
    !activeCapsuleAvailable.value ||
    view.value.status !== "playing"
);
const selectedResourceIndex = computed(() =>
  launcher.resources.value.findIndex(
    resource =>
      resource.reference.packageDigest ===
        launcher.descriptor.value?.resourcePackage?.packageDigest &&
      resource.reference.archiveDigest ===
        launcher.descriptor.value?.resourcePackage?.archiveDigest
  )
);
const lifecycleLabel = computed(() => {
  if (!view.value) return "Not started";
  if (view.value.lifecycle === "starting") return "Starting";
  if (view.value.lifecycle === "running") return "Running";
  if (view.value.lifecycle === "suspended") return "Suspended";
  if (view.value.lifecycle === "error") return "Presentation error";
  if (view.value.lifecycle === "disposed") return "Disposed";
  return "Not started";
});
const statusLabel = computed(() => {
  if (!view.value || view.value.status === "not-started") return "Not started";
  if (view.value.status === "playing") return "Playing";
  if (view.value.status === "won") return "Won — all viruses cleared";
  if (view.value.status === "lost") return "Lost — spawn blocked";
  return "Presentation error";
});
const boardDescription = computed(() => {
  const revision = view.value?.revision;
  const state = launcher.host.value?.currentSnapshot?.state;
  if (revision === null || revision === undefined || state === undefined)
    return "The Capsule / Virus bottle is not available.";
  const occupied: string[] = [];
  for (let y = 0; y < state.board.length; y += 1)
    for (let x = 0; x < (state.board[y]?.length ?? 0); x += 1) {
      const cell = state.board[y]?.[x];
      if (!cell) continue;
      occupied.push(
        `${cell.color} ${cell.kind} at column ${x + 1}, row ${y + 1}${cell.partnerId === null ? ", unlinked" : ", linked"}`
      );
    }
  const active = state.active;
  const activeDescription =
    active === null
      ? "No active capsule."
      : `Active capsule orientation ${(["right", "down", "left", "up"] as const)[active.orientation]}: ${cellsForCapsuleVirusActive(
          active
        )
          .map(
            cell =>
              `${cell.color} half ${cell.slot} at column ${cell.x + 1}, row ${cell.y + 1}`
          )
          .join("; ")}.`;
  return `Bottle grid with 8 columns and 16 rows. ${activeDescription} ${
    occupied.length === 0
      ? "No settled cells."
      : `Settled cells in row order: ${occupied.join("; ")}.`
  }`;
});

const liveStatus = computed(() => {
  if (!view.value) return "Capsule / Virus is not started.";
  if (view.value.error) return "";
  if (view.value.status === "won")
    return `Game won at logical tick ${view.value.logicalTick}. All viruses are cleared.`;
  if (view.value.status === "lost")
    return `Game lost at logical tick ${view.value.logicalTick}. ${view.value.virusCount} viruses remain.`;
  return `${view.value.virusCount} viruses remain. ${view.value.capsuleHalves} capsule halves are settled or active.`;
});

function applyDocumentVisibility(): void {
  const host = launcher.host.value;
  if (!host || launcher.status.value !== "ready") return;
  if (document.visibilityState === "hidden") host.suspend("visibility");
  else host.resume("visibility");
}

function unwire(): void {
  if (wired)
    document.removeEventListener("visibilitychange", applyDocumentVisibility);
  wired = false;
  resizeObserver?.disconnect();
  resizeObserver = null;
  unsubscribe?.();
  unsubscribe = null;
}

function wire(host: CapsuleVirusGameHost, target: HTMLElement): void {
  unwire();
  unsubscribe = host.subscribe(nextView => {
    view.value = nextView;
  });
  resizeObserver = new ResizeObserver(entries => {
    const entry = entries[0];
    if (entry) host.resize(entry.contentRect.width, entry.contentRect.height);
  });
  resizeObserver.observe(target);
  document.addEventListener("visibilitychange", applyDocumentVisibility);
  wired = true;
  applyDocumentVisibility();
}

async function start(): Promise<void> {
  recordOpenController?.abort();
  recordOpenController = null;
  const mine = ++recordGeneration;
  const target = mountElement.value;
  if (!target) return;
  const recordRoute = requestedRecordRoute.value;
  viewOperationGeneration += 1;
  presentationRetrying.value = false;
  recordError.value = recordRoute.error;
  recordNotice.value = null;
  recordWriteError.value = null;
  controlError.value = null;
  pendingInitialSession = null;
  pendingReplay = undefined;
  initialSeed = CAPSULE_VIRUS_DEFAULT_SEED;
  openedRecordKind.value = null;
  if (recordRoute.error) {
    recordStatus.value = "error";
    return;
  }
  const controller = new AbortController();
  recordOpenController = controller;

  let restoredSession: CapsuleVirusSession | null = null;
  let restoredReplay: CapsuleVirusGameHostOptions["replay"];
  let restoredSeed = CAPSULE_VIRUS_DEFAULT_SEED;
  let restoredKind: "save" | "replay" | null = null;
  let expectedDescriptor: PackageLaunchDescriptor | undefined;
  if (recordRoute.identity) {
    recordStatus.value = "loading";
    try {
      const records = await getBrowserRecordPlatformService();
      await records.initialize();
      if (controller.signal.aborted || mine !== recordGeneration) {
        controller.abort();
        return;
      }
      const inspected = await records.open(recordRoute.identity, {
        signal: controller.signal
      });
      if (controller.signal.aborted || mine !== recordGeneration) {
        controller.abort();
        return;
      }
      if (!inspected)
        throw new Error(
          `The ${recordRoute.identity.kind} “${recordRoute.identity.id}” was not found on this device.`
        );
      if (inspected.record.gameId !== "capsule-virus")
        throw new Error(
          `This record belongs to ${inspected.record.gameId}, not Capsule / Virus.`
        );
      const opened = await records.activateAndOpen(recordRoute.identity, {
        signal: controller.signal
      });
      if (controller.signal.aborted || mine !== recordGeneration) {
        controller.abort();
        return;
      }
      if (!opened)
        throw new Error(
          `The ${recordRoute.identity.kind} “${recordRoute.identity.id}” was not found on this device.`
        );
      if (opened.record.gameId !== "capsule-virus")
        throw new Error(
          "The record changed games while it was being activated."
        );
      if (opened.record.kind === "replay") {
        restoredReplay = {
          createSession:
            opened.createReplaySession as () => CapsuleVirusSession,
          transcript: opened.record.transcript as ReturnType<
            CapsuleVirusSession["transcript"]
          >
        };
      } else restoredSession = opened.session as CapsuleVirusSession;
      restoredSeed = opened.record.initialSeed;
      restoredKind = opened.record.kind;
      expectedDescriptor = opened.descriptor;
    } catch (cause) {
      if (controller.signal.aborted || mine !== recordGeneration) return;
      recordStatus.value = "error";
      recordError.value = errorMessage(cause);
      return;
    }
  }

  if (controller.signal.aborted || mine !== recordGeneration) {
    controller.abort();
    return;
  }
  pendingInitialSession = restoredSession;
  pendingReplay = restoredReplay;
  initialSeed = restoredSeed;
  openedRecordKind.value = restoredKind;
  recordStatus.value = "ready";
  const host = await launcher.launch(target, expectedDescriptor);
  if (controller.signal.aborted || mine !== recordGeneration) {
    controller.abort();
    return;
  }
  if (recordOpenController === controller) recordOpenController = null;
  pendingInitialSession = null;
  pendingReplay = undefined;
  if (host) wire(host, target);
}

async function restart(): Promise<void> {
  if (openedRecordKind.value === "replay") return;
  const mine = ++viewOperationGeneration;
  controlError.value = null;
  try {
    await launcher.restart();
    if (mine === viewOperationGeneration) applyDocumentVisibility();
  } catch (cause) {
    if (mine === viewOperationGeneration)
      controlError.value = errorMessage(cause);
  }
}

async function retryPresentation(): Promise<void> {
  const host = launcher.host.value;
  if (
    !host ||
    launcher.status.value !== "ready" ||
    presentationRetrying.value ||
    view.value?.lifecycle !== "error"
  )
    return;
  const mine = ++viewOperationGeneration;
  presentationRetrying.value = true;
  controlError.value = null;
  try {
    await host.retryPresentation();
  } catch (cause) {
    if (mine === viewOperationGeneration && launcher.host.value === host)
      controlError.value = errorMessage(cause);
  } finally {
    if (mine === viewOperationGeneration && launcher.host.value === host)
      presentationRetrying.value = false;
  }
}

function unload(): void {
  recordOpenController?.abort();
  recordOpenController = null;
  recordGeneration += 1;
  viewOperationGeneration += 1;
  recordWriting.value = false;
  presentationRetrying.value = false;
  pendingInitialSession = null;
  pendingReplay = undefined;
  initialSeed = CAPSULE_VIRUS_DEFAULT_SEED;
  openedRecordKind.value = null;
  unwire();
  launcher.dispose();
  view.value = null;
}

function setAnimationMode(mode: CapsuleVirusAnimationMode): void {
  const host = launcher.host.value;
  if (!host || presentationBusy.value || mode === animationMode.value) return;
  controlError.value = null;
  try {
    host.setAnimationMode(mode);
    animationMode.value = mode;
  } catch (cause) {
    controlError.value = errorMessage(cause);
  }
}

function skipAnimations(): void {
  const host = launcher.host.value;
  if (!host || presentationBusy.value) return;
  controlError.value = null;
  host.skipAnimations();
}

function submitIntent(intent: UnstampedCapsuleVirusIntent): void {
  const host = launcher.host.value;
  const revision = host?.currentSnapshot?.revision;
  if (!host || revision === undefined || inputDisabled.value) return;
  controlError.value = null;
  if (!host.submitIntent({ ...intent, revision } as CapsuleVirusRendererIntent))
    controlError.value =
      "That capsule action is not legal in the current board position.";
}

function submitControlAction(action: CapsuleVirusSemanticAction): void {
  const command = mapCapsuleVirusTouchAction(action);
  switch (command.kind) {
    case "move":
      submitIntent({ kind: "move", deltaX: command.deltaX });
      return;
    case "rotate":
      submitIntent({ kind: "rotate", direction: command.direction });
      return;
    case "soft-drop":
      submitIntent({ kind: "soft-drop" });
      return;
    case "hard-drop":
      submitIntent({ kind: "hard-drop" });
  }
}

async function selectResource(event: Event): Promise<void> {
  const index = Number((event.target as HTMLSelectElement).value);
  const resource = launcher.resources.value[index];
  const host = launcher.host.value;
  if (!resource || !host || operationBusy.value) return;
  const mine = viewOperationGeneration;
  controlError.value = null;
  host.suspend("resource");
  try {
    await launcher.selectResource(resource.reference);
  } finally {
    if (mine === viewOperationGeneration && launcher.host.value === host) {
      host.resume("resource");
      applyDocumentVisibility();
    }
  }
}

async function storeRecord(kind: "save" | "replay"): Promise<void> {
  const host = launcher.host.value;
  const descriptor = launcher.descriptor.value;
  const transcript = host?.currentTranscript;
  if (!host || !descriptor || transcript == null || !canStoreRecord.value)
    return;
  const mine = recordGeneration;
  const owns = () => mine === recordGeneration && launcher.host.value === host;
  recordWriting.value = true;
  recordWriteError.value = null;
  recordNotice.value = null;
  try {
    const records = await getBrowserRecordPlatformService();
    const id = crypto.randomUUID();
    await records.createRecord({
      kind,
      id,
      title: `Capsule / Virus ${kind}`,
      gameId: "capsule-virus",
      initialSeed,
      transcript: transcript as ReplayTranscript,
      descriptor
    });
    if (owns())
      recordNotice.value = `${kind === "save" ? "Save" : "Replay"} stored locally as ${id}.`;
  } catch (cause) {
    if (owns()) recordWriteError.value = errorMessage(cause);
  } finally {
    if (owns()) recordWriting.value = false;
  }
}

watch(recordRequestKey, () => {
  if (!routeMounted) return;
  unload();
  void start();
});

onMounted(() => {
  routeMounted = true;
  void start();
});

onBeforeUnmount(() => {
  routeMounted = false;
  unload();
});
</script>

<template>
  <q-page padding>
    <div class="meshwork-page capsule-virus-play">
      <header class="meshwork-page-heading">
        <div>
          <p class="meshwork-eyebrow q-mb-xs">Verified package session</p>
          <h1 id="capsule-virus-title" class="text-h3 q-my-none">
            Capsule / Virus
          </h1>
          <p class="meshwork-lede q-mb-none">
            Guide each two-color capsule into the bottle. Every lock, match,
            sever, clear, and gravity chain resolves synchronously in authority.
          </p>
        </div>
        <div
          class="meshwork-actionbar"
          role="group"
          aria-label="Capsule / Virus session controls"
        >
          <q-btn
            outline
            color="primary"
            no-caps
            label="Start"
            aria-label="Start Capsule / Virus"
            :disable="
              launcher.status.value !== 'idle' || recordStatus === 'error'
            "
            data-testid="capsule-virus-start"
            @click="start"
          />
          <q-btn
            color="primary"
            no-caps
            label="New game"
            aria-label="Start a new Capsule / Virus game"
            :disable="
              launcher.status.value !== 'ready' ||
              operationBusy ||
              openedRecordKind === 'replay'
            "
            data-testid="capsule-virus-restart"
            @click="restart"
          />
          <q-btn
            outline
            color="primary"
            no-caps
            label="Save"
            aria-label="Save Capsule / Virus session"
            :loading="recordWriting"
            :disable="!canStoreRecord"
            data-testid="capsule-virus-save"
            @click="storeRecord('save')"
          />
          <q-btn
            outline
            color="primary"
            no-caps
            label="Store replay"
            aria-label="Store Capsule / Virus replay"
            :loading="recordWriting"
            :disable="!canStoreRecord"
            data-testid="capsule-virus-store-replay"
            @click="storeRecord('replay')"
          />
          <q-btn
            flat
            no-caps
            label="Unload"
            aria-label="Unload Capsule / Virus"
            :disable="
              launcher.status.value === 'idle' ||
              launcher.switching.value ||
              presentationRetrying ||
              recordWriting
            "
            data-testid="capsule-virus-unload"
            @click="unload"
          />
        </div>
      </header>

      <p
        v-if="recordStatus === 'loading'"
        class="meshwork-status"
        role="status"
        aria-live="polite"
        data-testid="record-loading"
      >
        Revalidating the complete local record and its exact offline packages…
      </p>
      <q-card
        v-if="recordStatus === 'error'"
        flat
        bordered
        class="meshwork-panel"
        role="alert"
        data-testid="record-error"
      >
        <q-card-section>
          <h2 class="text-h5 q-mt-none">Record open failed</h2>
          <p>{{ recordError }}</p>
          <p>No game was started and no fallback package was selected.</p>
          <div class="meshwork-actionbar">
            <q-btn
              color="primary"
              no-caps
              label="Retry record verification"
              @click="start"
            />
            <q-btn
              outline
              color="primary"
              no-caps
              to="/records"
              label="Open records"
            />
            <q-btn
              flat
              no-caps
              to="/play/capsule-virus"
              label="Start a new game"
            />
          </div>
        </q-card-section>
      </q-card>
      <p
        v-if="recordModeLabel"
        class="meshwork-status"
        role="status"
        aria-live="polite"
        id="record-mode-status"
        data-testid="record-mode"
      >
        {{ recordModeLabel }}
      </p>
      <ReplayPlaybackControls
        v-if="replayPlayback"
        :playback="replayPlayback"
        :disabled="presentationBusy"
      />
      <p
        v-if="recordNotice"
        class="meshwork-status capsule-virus-success"
        role="status"
        aria-live="polite"
        data-testid="record-write-success"
      >
        {{ recordNotice }}
      </p>
      <p
        v-if="recordWriteError"
        class="meshwork-status capsule-virus-error"
        role="alert"
        aria-live="assertive"
        data-testid="record-write-error"
      >
        Record storage failed: {{ recordWriteError }}. Play remains active;
        retry Save or Store replay.
      </p>
      <p
        v-if="launcher.status.value === 'loading'"
        class="meshwork-status"
        role="status"
        aria-live="polite"
        data-testid="package-loading"
      >
        Validating the exact Capsule / Virus package activation…
      </p>
      <q-card
        v-if="launcher.status.value === 'error'"
        flat
        bordered
        class="meshwork-panel"
        role="alert"
        data-testid="package-error"
      >
        <q-card-section>
          <h2 class="text-h5 q-mt-none">Game package launch failed</h2>
          <p>{{ launcher.error.value }}</p>
          <div class="meshwork-actionbar">
            <q-btn
              color="primary"
              no-caps
              label="Retry package launch"
              @click="start"
            />
            <q-btn
              outline
              color="primary"
              no-caps
              to="/library"
              label="Open package library"
            />
          </div>
        </q-card-section>
      </q-card>

      <q-card
        v-if="launcher.identity.value"
        flat
        bordered
        class="meshwork-panel"
        role="region"
        aria-labelledby="capsule-package-title"
      >
        <q-card-section>
          <p class="meshwork-eyebrow q-mb-xs">Exact launch identity</p>
          <h2 id="capsule-package-title" class="text-h5 q-my-none">
            Packages and resource
          </h2>
          <dl
            class="meshwork-meta-grid q-mt-md"
            aria-label="Exact package identity"
          >
            <div
              ><dt>Game package</dt
              ><dd>{{ launcher.identity.value.gamePackage }}</dd></div
            >
            <div
              ><dt>Rules package</dt
              ><dd>{{ launcher.identity.value.rulesPackage }}</dd></div
            >
            <div
              ><dt>Rules approval</dt
              ><dd>{{ launcher.identity.value.rulesApproval }}</dd></div
            >
            <div
              ><dt>Lock digest</dt
              ><dd>{{ launcher.identity.value.lockDigest }}</dd></div
            >
            <div
              ><dt>Resource</dt
              ><dd>{{ launcher.identity.value.resourcePackage }}</dd></div
            >
          </dl>
          <div class="capsule-virus-field q-mt-md">
            <label for="capsule-resource-select">Presentation resource</label>
            <select
              id="capsule-resource-select"
              :value="selectedResourceIndex"
              :disabled="operationBusy || launcher.status.value !== 'ready'"
              data-testid="capsule-resource-select"
              @change="selectResource"
            >
              <option
                v-for="(resource, index) in launcher.resources.value"
                :key="`${resource.reference.packageDigest}:${resource.reference.archiveDigest}`"
                :value="index"
              >
                {{ resource.id }} {{ resource.version }}
              </option>
            </select>
          </div>
          <p
            v-if="launcher.switching.value"
            class="meshwork-status q-mb-none"
            role="status"
            aria-live="polite"
            data-testid="resource-switching"
          >
            Switching Plain or Contrast presentation and verifying unchanged
            authority…
          </p>
          <p
            v-if="launcher.error.value && launcher.status.value === 'ready'"
            class="meshwork-status capsule-virus-error q-mb-none"
            role="alert"
            aria-live="assertive"
            data-testid="resource-error"
          >
            Resource switch failed: {{ launcher.error.value }}. The prior exact
            resource remains active; choose a resource to retry.
          </p>
        </q-card-section>
      </q-card>

      <div class="row q-col-gutter-xl items-start">
        <section class="col-12 col-md-7" aria-labelledby="capsule-board-title">
          <h2 id="capsule-board-title" class="text-h5 q-mt-none">Bottle</h2>
          <p id="capsule-board-help" class="meshwork-help">
            Left and Right move; Down soft-drops; Up or X rotates clockwise; Z
            rotates counterclockwise; Space hard-drops. Use the same actions on
            a gamepad or the labeled touch controls below. Replay records are
            view-only.
          </p>
          <p
            id="capsule-board-state"
            class="q-sr-only"
            data-testid="capsule-board-state"
          >
            {{ boardDescription }}
          </p>
          <div
            ref="mountElement"
            class="capsule-virus-mount"
            data-testid="capsule-virus-pixi-mount"
            role="group"
            aria-label="Capsule / Virus bottle"
            aria-describedby="capsule-board-help capsule-board-state record-mode-status"
          />
          <div
            class="meshwork-actionbar q-mt-md"
            role="group"
            aria-label="Capsule controls"
          >
            <q-btn
              outline
              no-caps
              label="Move left"
              aria-label="Move capsule left"
              :disable="inputDisabled"
              data-testid="capsule-move-left"
              @click="submitControlAction('move-left')"
            />
            <q-btn
              outline
              no-caps
              label="Move right"
              aria-label="Move capsule right"
              :disable="inputDisabled"
              data-testid="capsule-move-right"
              @click="submitControlAction('move-right')"
            />
            <q-btn
              outline
              no-caps
              label="Rotate left"
              aria-label="Rotate capsule counterclockwise"
              :disable="inputDisabled"
              data-testid="capsule-rotate-left"
              @click="submitControlAction('rotate-counterclockwise')"
            />
            <q-btn
              outline
              no-caps
              label="Rotate right"
              aria-label="Rotate capsule clockwise"
              :disable="inputDisabled"
              data-testid="capsule-rotate-right"
              @click="submitControlAction('rotate-clockwise')"
            />
            <q-btn
              outline
              no-caps
              label="Soft drop"
              :disable="inputDisabled"
              data-testid="capsule-soft-drop"
              @click="submitControlAction('soft-drop')"
            />
            <q-btn
              color="primary"
              no-caps
              label="Hard drop"
              :disable="inputDisabled"
              data-testid="capsule-hard-drop"
              @click="submitControlAction('hard-drop')"
            />
          </div>
          <p
            v-if="controlError"
            class="meshwork-status capsule-virus-error q-mb-none"
            role="alert"
            aria-live="assertive"
            data-testid="control-error"
          >
            {{ controlError }} The authoritative game remains unchanged.
          </p>
        </section>
        <div class="col-12 col-md-5">
          <q-card flat bordered class="meshwork-panel">
            <q-card-section>
              <p class="meshwork-eyebrow q-mb-xs">Authoritative state</p>
              <h2 class="text-h5 q-my-none">Game status</h2>
              <dl
                class="capsule-virus-summary q-mt-md"
                aria-label="Authoritative game state"
              >
                <div
                  ><dt>Lifecycle</dt
                  ><dd data-testid="capsule-lifecycle">{{
                    lifecycleLabel
                  }}</dd></div
                >
                <div
                  ><dt>Revision</dt
                  ><dd data-testid="capsule-revision">{{
                    view?.revision ?? "—"
                  }}</dd></div
                >
                <div
                  ><dt>Logical tick</dt
                  ><dd data-testid="capsule-logical-tick">{{
                    view?.logicalTick ?? 0
                  }}</dd></div
                >
                <div
                  ><dt>Viruses</dt
                  ><dd data-testid="capsule-virus-count">{{
                    view?.virusCount ?? 0
                  }}</dd></div
                >
                <div
                  ><dt>Capsule halves</dt
                  ><dd data-testid="capsule-half-count">{{
                    view?.capsuleHalves ?? 0
                  }}</dd></div
                >
                <div
                  ><dt>Status</dt
                  ><dd data-testid="capsule-status">{{ statusLabel }}</dd></div
                >
              </dl>
              <p
                class="q-sr-only"
                role="status"
                aria-live="polite"
                aria-atomic="true"
                data-testid="capsule-live-status"
              >
                {{ liveStatus }}
              </p>
            </q-card-section>
          </q-card>
        </div>
      </div>

      <q-card
        flat
        bordered
        class="meshwork-panel"
        role="region"
        aria-labelledby="capsule-animation-title"
      >
        <q-card-section>
          <p class="meshwork-eyebrow q-mb-xs">Presentation only</p>
          <h2 id="capsule-animation-title" class="text-h5 q-my-none"
            >Resolution animation</h2
          >
          <p id="capsule-animation-help" class="meshwork-help">
            Every mode consumes the same ordered authority events and never
            changes the board, RNG, scheduler, transcript, or result. Full shows
            every step; Accelerated shortens them; Skipped converges
            immediately. A system reduced-motion preference overrides these
            choices and skips presentation effects.
          </p>
          <div
            class="meshwork-actionbar"
            role="group"
            aria-label="Resolution animation mode"
            aria-describedby="capsule-animation-help"
          >
            <q-btn
              v-for="choice in animationChoices"
              :key="choice.mode"
              outline
              color="primary"
              no-caps
              :label="choice.label"
              :title="choice.description"
              :aria-label="`${choice.label} resolution animation`"
              :aria-pressed="animationMode === choice.mode"
              :disable="presentationBusy"
              :data-testid="`capsule-animation-${choice.mode}`"
              @click="setAnimationMode(choice.mode)"
            />
            <q-btn
              color="primary"
              no-caps
              label="Skip animations"
              aria-label="Skip current Capsule / Virus animations"
              :disable="presentationBusy"
              data-testid="capsule-skip-animations"
              @click="skipAnimations"
            />
          </div>
        </q-card-section>
      </q-card>

      <q-card
        v-if="view?.error"
        flat
        bordered
        class="meshwork-panel"
        role="alert"
        aria-live="assertive"
        data-testid="host-error"
      >
        <q-card-section>
          <h2 class="text-h5 q-mt-none">Presentation unavailable</h2>
          <p>
            Renderer unavailable: {{ view.error }}. The authoritative board,
            logical scheduler, RNG, snapshot, and transcript remain unchanged.
          </p>
          <q-btn
            color="primary"
            no-caps
            label="Retry presentation"
            aria-label="Retry Capsule / Virus presentation"
            :loading="presentationRetrying"
            :disable="launcher.status.value !== 'ready' || presentationRetrying"
            data-testid="capsule-retry-presentation"
            @click="retryPresentation"
          />
        </q-card-section>
      </q-card>
    </div>
  </q-page>
</template>

<style scoped>
.capsule-virus-play {
  max-width: var(--meshwork-content-max);
}

.capsule-virus-mount {
  width: min(100%, 32rem);
  aspect-ratio: 1 / 2;
  overflow: hidden;
  border: var(--meshwork-border-thin) solid var(--meshwork-line);
  border-radius: var(--meshwork-radius-sm);
  background: var(--meshwork-surface-strong);
}

:deep(canvas:focus-visible) {
  outline: var(--meshwork-space-1) solid var(--meshwork-accent);
  outline-offset: var(--meshwork-space-1);
}

.capsule-virus-summary {
  display: grid;
  gap: var(--meshwork-space-2);
  margin: 0;
}

.capsule-virus-summary > div {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
  gap: var(--meshwork-space-3);
}

.capsule-virus-summary dt,
.capsule-virus-field label {
  color: var(--meshwork-muted);
  font-size: var(--meshwork-font-code);
  font-weight: 700;
  letter-spacing: var(--meshwork-tracking-label);
  text-transform: uppercase;
}

.capsule-virus-summary dd {
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;
}

.capsule-virus-field {
  min-width: 0;
  display: grid;
  gap: var(--meshwork-space-1);
}

.capsule-virus-field select {
  width: 100%;
  min-width: 0;
  padding: var(--meshwork-space-2) var(--meshwork-space-3);
  border: var(--meshwork-border-thin) solid var(--meshwork-line);
  border-radius: var(--meshwork-radius-sm);
  background: var(--meshwork-surface);
  color: var(--meshwork-ink);
}

.capsule-virus-field select:focus-visible {
  outline: var(--meshwork-space-1) solid var(--meshwork-accent);
  outline-offset: var(--meshwork-space-1);
}

.capsule-virus-success {
  border-left-color: var(--q-positive);
  background: var(--meshwork-success-soft);
}

.capsule-virus-error {
  border-left-color: var(--meshwork-error);
  background: var(--meshwork-error-soft);
}
</style>
