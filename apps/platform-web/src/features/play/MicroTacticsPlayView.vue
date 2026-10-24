<script setup lang="ts">
import type { ReplayTranscript } from "@meshwork/core";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { getBrowserRecordPlatformService } from "../../platform/records/browser-service";
import type { PackageLaunchDescriptor } from "../../platform/packages/launch-descriptor";
import {
  createMicroTacticsRenderer,
  type MeshworkResourceTheme,
  type MicroTacticsProjectionMode
} from "../../renderer/pixi";
import {
  isMicroTacticsConfig,
  type MicroTacticsConfig
} from "../../rulesets/micro-tactics";
import {
  MICRO_TACTICS_DEFAULT_SEED,
  MicroTacticsGameHost,
  type MicroTacticsGameHostOptions,
  type MicroTacticsHostView,
  type MicroTacticsSession
} from "./micro-tactics-game-host";
import {
  createPackageLaunchController,
  parsePlayRecordRouteQuery
} from "./usePackageLaunch";
import ReplayPlaybackControls from "../records/components/ReplayPlaybackControls.vue";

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
const view = ref<MicroTacticsHostView | null>(null);
const recordStatus = ref<"idle" | "loading" | "ready" | "error">(
  requestedRecordRoute.value.error ? "error" : "idle"
);
const recordError = ref<string | null>(requestedRecordRoute.value.error);
const recordWriteError = ref<string | null>(null);
const recordNotice = ref<string | null>(null);
const recordWriting = ref(false);
const openedRecordKind = ref<"save" | "replay" | null>(null);
const controlError = ref<string | null>(null);
const projectionError = ref<string | null>(null);
const projectionSwitching = ref(false);
const presentationRetrying = ref(false);
const requestedProjection = ref<MicroTacticsProjectionMode | null>(null);
let initialSeed = MICRO_TACTICS_DEFAULT_SEED;
let pendingInitialSession: MicroTacticsSession | null = null;
let pendingReplay: MicroTacticsGameHostOptions["replay"];
let recordGeneration = 0;
let recordOpenController: AbortController | null = null;
let routeMounted = false;
let viewOperationGeneration = 0;
let unsubscribe: (() => void) | null = null;
let resizeObserver: ResizeObserver | null = null;
let wired = false;

const projectionChoices: readonly Readonly<{
  mode: MicroTacticsProjectionMode;
  label: string;
}>[] = Object.freeze([
  Object.freeze({ mode: "hex", label: "Hex" }),
  Object.freeze({
    mode: "square-orthographic",
    label: "Orthographic"
  }),
  Object.freeze({ mode: "square-isometric", label: "Isometric" })
]);

function errorMessage(value: unknown): string {
  return value instanceof Error ? value.message : "Operation failed";
}

function requireMicroTacticsConfig(value: unknown): MicroTacticsConfig {
  if (!isMicroTacticsConfig(value))
    throw new Error("Activated Micro Tactics rules defaults are invalid");
  return value;
}

function createMicroHost(
  theme: MeshworkResourceTheme,
  descriptor: PackageLaunchDescriptor
): MicroTacticsGameHost {
  const initialSession = pendingInitialSession;
  const replay = pendingReplay;
  pendingReplay = undefined;
  pendingInitialSession = null;
  const config = requireMicroTacticsConfig(descriptor.rulesDefaults);
  const initialProjection: MicroTacticsProjectionMode =
    config.topology.kind === "square" ? "square-orthographic" : "hex";
  return new MicroTacticsGameHost(
    () => createMicroTacticsRenderer(theme),
    config,
    {
      seed: initialSeed,
      initialProjection,
      ...(replay ? { replay } : {}),
      ...(initialSession ? { initialSession } : {})
    }
  );
}

const launcher = createPackageLaunchController({
  gameId: "micro-tactics",
  createHost: createMicroHost,
  createRenderer: (theme: MeshworkResourceTheme) =>
    createMicroTacticsRenderer(theme),
  disposeHost: host => host.dispose()
});
const replayPlayback = computed(
  () => launcher.host.value?.replayPlayback ?? null
);

const recordModeLabel = computed(() => {
  if (openedRecordKind.value === "replay")
    return "Verified replay — read-only recorded playback";
  if (openedRecordKind.value === "save")
    return "Verified save — continued session";
  return null;
});
const canStoreRecord = computed(
  () =>
    launcher.status.value === "ready" &&
    !launcher.switching.value &&
    !projectionSwitching.value &&
    !presentationRetrying.value &&
    !recordWriting.value &&
    launcher.descriptor.value !== null &&
    launcher.host.value?.currentTranscript != null
);
const operationBusy = computed(
  () =>
    launcher.switching.value ||
    projectionSwitching.value ||
    presentationRetrying.value ||
    recordWriting.value
);
const commandBusy = computed(
  () =>
    launcher.status.value !== "ready" ||
    operationBusy.value ||
    openedRecordKind.value === "replay" ||
    view.value?.lifecycle !== "running" ||
    view.value.status !== "playing"
);
const presentationBusy = computed(
  () =>
    launcher.status.value !== "ready" ||
    operationBusy.value ||
    (view.value?.lifecycle !== "running" &&
      view.value?.lifecycle !== "suspended")
);
const canSkipMove = computed(
  () =>
    !commandBusy.value &&
    view.value?.phase === "move" &&
    view.value.activeUnitId !== null
);
const canSkipAct = computed(
  () =>
    !commandBusy.value &&
    view.value?.phase === "act" &&
    view.value.activeUnitId !== null
);
const canEndTurn = computed(
  () => !commandBusy.value && view.value?.phase === "end-turn"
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
  if (view.value.lifecycle === "error") return "Error";
  return "Not started";
});
const phaseLabel = computed(() => {
  const phase = view.value?.phase;
  if (!phase) return "—";
  if (phase === "end-turn") return "End turn";
  return `${phase[0]!.toUpperCase()}${phase.slice(1)}`;
});
const winnerLabel = computed(() => {
  const result = view.value?.result;
  if (!result)
    return view.value?.status === "finished" ? "Finished" : "In progress";
  return result.kind === "draw" ? "Draw" : `${result.winnerPlayerId} wins`;
});
const selectionLabel = computed(() => {
  if (!view.value?.activeUnitId) return "No unit selected";
  return view.value.selectedEffectId
    ? `${view.value.activeUnitId} · ${view.value.selectedEffectId}`
    : view.value.activeUnitId;
});

function projectionAllowed(mode: MicroTacticsProjectionMode): boolean {
  const current = view.value?.projection;
  if (!current) return false;
  return current === "hex" ? mode === "hex" : mode !== "hex";
}

function applyDocumentVisibility(): void {
  const host = launcher.host.value;
  if (!host || launcher.status.value !== "ready") return;
  if (document.visibilityState === "hidden") host.suspend();
  else host.resume();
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

function wire(host: MicroTacticsGameHost, target: HTMLElement): void {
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
  const recordRoute = requestedRecordRoute.value;
  if (!target) return;
  viewOperationGeneration += 1;
  presentationRetrying.value = false;
  projectionSwitching.value = false;
  requestedProjection.value = null;
  recordError.value = recordRoute.error;
  recordNotice.value = null;
  recordWriteError.value = null;
  controlError.value = null;
  projectionError.value = null;
  pendingInitialSession = null;
  pendingReplay = undefined;
  initialSeed = MICRO_TACTICS_DEFAULT_SEED;
  openedRecordKind.value = null;
  if (recordRoute.error) {
    recordStatus.value = "error";
    return;
  }
  const controller = new AbortController();
  recordOpenController = controller;
  let expectedDescriptor: PackageLaunchDescriptor | undefined;
  if (recordRoute.identity) {
    recordStatus.value = "loading";
    try {
      const records = await getBrowserRecordPlatformService();
      await records.initialize();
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
      if (inspected.record.gameId !== "micro-tactics")
        throw new Error(
          `This record belongs to ${inspected.record.gameId}, not Micro Tactics.`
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
      if (opened.record.gameId !== "micro-tactics")
        throw new Error(
          "The record changed games while it was being activated."
        );
      if (opened.record.kind === "replay") {
        pendingReplay = {
          createSession:
            opened.createReplaySession as () => MicroTacticsSession,
          transcript: opened.record.transcript as ReturnType<
            MicroTacticsSession["transcript"]
          >
        };
      } else pendingInitialSession = opened.session as MicroTacticsSession;
      initialSeed = opened.record.initialSeed;
      openedRecordKind.value = opened.record.kind;
      expectedDescriptor = opened.descriptor;
      recordStatus.value = "ready";
    } catch (cause) {
      if (controller.signal.aborted || mine !== recordGeneration) return;
      recordStatus.value = "error";
      recordError.value = errorMessage(cause);
      return;
    }
  } else recordStatus.value = "ready";
  const host = await launcher.launch(target, expectedDescriptor);
  if (controller.signal.aborted || mine !== recordGeneration) {
    controller.abort();
    return;
  }
  if (recordOpenController === controller) recordOpenController = null;
  if (host) wire(host, target);
}

async function restart(): Promise<void> {
  viewOperationGeneration += 1;
  controlError.value = null;
  projectionError.value = null;
  await launcher.restart();
  applyDocumentVisibility();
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
    if (
      mine === viewOperationGeneration &&
      launcher.host.value === host &&
      view.value?.error === null
    )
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
  projectionSwitching.value = false;
  presentationRetrying.value = false;
  requestedProjection.value = null;
  pendingInitialSession = null;
  pendingReplay = undefined;
  unwire();
  launcher.dispose();
  view.value = null;
}

function runPhaseControl(kind: "skip-move" | "skip-act" | "end-turn"): void {
  const host = launcher.host.value;
  if (!host || commandBusy.value) return;
  const accepted = kind === "end-turn" ? host.endTurn() : host.skipPhase();
  controlError.value = accepted
    ? null
    : "The command was not accepted because the authoritative phase changed.";
}

async function switchProjection(
  mode: MicroTacticsProjectionMode
): Promise<void> {
  const host = launcher.host.value;
  if (
    !host ||
    presentationBusy.value ||
    !projectionAllowed(mode) ||
    view.value?.projection === mode
  )
    return;
  const mine = ++viewOperationGeneration;
  const owns = () =>
    mine === viewOperationGeneration && launcher.host.value === host;
  projectionSwitching.value = true;
  requestedProjection.value = mode;
  projectionError.value = null;
  try {
    await host.setProjection(mode);
  } catch (cause) {
    if (owns()) projectionError.value = errorMessage(cause);
  } finally {
    if (owns()) {
      projectionSwitching.value = false;
      requestedProjection.value = null;
    }
  }
}

async function selectResource(event: Event): Promise<void> {
  const index = Number((event.target as HTMLSelectElement).value);
  const resource = launcher.resources.value[index];
  const host = launcher.host.value;
  if (!resource || !host || operationBusy.value) return;
  const mine = viewOperationGeneration;
  controlError.value = null;
  projectionError.value = null;
  await launcher.selectResource(resource.reference);
  if (
    mine === viewOperationGeneration &&
    launcher.host.value === host &&
    launcher.status.value === "error"
  )
    host.suspend();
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
      title: `Micro Tactics ${kind}`,
      gameId: "micro-tactics",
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
    <div class="meshwork-page micro-tactics-play">
      <header class="meshwork-page-heading">
        <div>
          <p class="meshwork-eyebrow q-mb-xs">Verified package session</p>
          <h1 id="micro-tactics-title" class="text-h3 q-my-none"
            >Micro Tactics</h1
          >
          <p class="meshwork-lede q-mb-none">
            Select units and destinations on the board. Use the named controls
            to advance phases.
          </p>
        </div>
        <div
          class="meshwork-actionbar"
          role="group"
          aria-label="Session controls"
        >
          <q-btn
            outline
            color="primary"
            no-caps
            label="Start"
            aria-label="Start Micro Tactics"
            :disable="
              launcher.status.value !== 'idle' || recordStatus === 'error'
            "
            data-testid="micro-tactics-start"
            @click="start"
          />
          <q-btn
            color="primary"
            no-caps
            label="New game"
            aria-label="Start a new Micro Tactics game"
            :disable="
              launcher.status.value !== 'ready' ||
              operationBusy ||
              openedRecordKind === 'replay'
            "
            data-testid="micro-tactics-restart"
            @click="restart"
          />
          <q-btn
            outline
            color="primary"
            no-caps
            label="Save"
            aria-label="Save Micro Tactics session"
            :loading="recordWriting"
            :disable="!canStoreRecord"
            data-testid="micro-tactics-save"
            @click="storeRecord('save')"
          />
          <q-btn
            outline
            color="primary"
            no-caps
            label="Store replay"
            aria-label="Store Micro Tactics replay"
            :loading="recordWriting"
            :disable="!canStoreRecord"
            data-testid="micro-tactics-store-replay"
            @click="storeRecord('replay')"
          />
          <q-btn
            flat
            no-caps
            label="Unload"
            aria-label="Unload Micro Tactics"
            :disable="
              launcher.status.value === 'idle' ||
              launcher.switching.value ||
              projectionSwitching ||
              presentationRetrying ||
              recordWriting
            "
            data-testid="micro-tactics-unload"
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
              to="/play/micro-tactics"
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
        class="meshwork-status micro-tactics-success"
        role="status"
        aria-live="polite"
        data-testid="record-write-success"
      >
        {{ recordNotice }}
      </p>
      <p
        v-if="recordWriteError"
        class="meshwork-status micro-tactics-error"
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
        Validating the exact package activation…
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
        aria-labelledby="micro-package-title"
      >
        <q-card-section>
          <p class="meshwork-eyebrow q-mb-xs">Exact launch identity</p>
          <h2 id="micro-package-title" class="text-h5 q-my-none"
            >Packages and resource</h2
          >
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
          <div class="micro-tactics-field q-mt-md">
            <label for="micro-resource-select">Presentation resource</label>
            <select
              id="micro-resource-select"
              :value="selectedResourceIndex"
              :disabled="operationBusy || launcher.status.value !== 'ready'"
              data-testid="micro-resource-select"
              @change="selectResource"
            >
              <option
                v-for="(resource, index) in launcher.resources.value"
                :key="`${resource.reference.packageDigest}:${resource.reference.archiveDigest}`"
                :value="index"
              >
                {{ resource.label }}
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
            Switching the presentation resource and verifying unchanged
            authority…
          </p>
          <p
            v-if="launcher.error.value && launcher.status.value === 'ready'"
            class="meshwork-status micro-tactics-error q-mb-none"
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
        <section class="col-12 col-lg-8" aria-labelledby="micro-board-title">
          <h2 id="micro-board-title" class="text-h5 q-mt-none">Battlefield</h2>
          <div
            ref="mountElement"
            class="micro-tactics-mount"
            data-testid="micro-tactics-pixi-mount"
            role="group"
            aria-label="Micro Tactics battlefield renderer"
          />
        </section>
        <div class="col-12 col-lg-4">
          <q-card flat bordered class="meshwork-panel">
            <q-card-section>
              <p class="meshwork-eyebrow q-mb-xs">Authoritative state</p>
              <h2 class="text-h5 q-my-none">Turn status</h2>
              <dl
                class="micro-tactics-summary q-mt-md"
                aria-label="Authoritative game state"
              >
                <div
                  ><dt>Lifecycle</dt
                  ><dd data-testid="micro-lifecycle">{{
                    lifecycleLabel
                  }}</dd></div
                >
                <div
                  ><dt>Revision</dt
                  ><dd data-testid="micro-revision">{{
                    view?.revision ?? "—"
                  }}</dd></div
                >
                <div
                  ><dt>Turn</dt
                  ><dd data-testid="micro-turn">{{
                    view?.turnNumber ?? "—"
                  }}</dd></div
                >
                <div
                  ><dt>Player</dt
                  ><dd data-testid="micro-player">{{
                    view?.activePlayerId ?? "None"
                  }}</dd></div
                >
                <div
                  ><dt>Phase</dt
                  ><dd data-testid="micro-phase">{{ phaseLabel }}</dd></div
                >
                <div
                  ><dt>Selection</dt
                  ><dd data-testid="micro-selection">{{
                    selectionLabel
                  }}</dd></div
                >
                <div
                  ><dt>Winner</dt
                  ><dd data-testid="micro-winner">{{ winnerLabel }}</dd></div
                >
                <div
                  ><dt>Reachable cells</dt
                  ><dd>{{ view?.reachableLocations.length ?? 0 }}</dd></div
                >
                <div
                  ><dt>Effect targets</dt
                  ><dd>{{ view?.effectTargets.length ?? 0 }}</dd></div
                >
              </dl>
            </q-card-section>
          </q-card>
        </div>
      </div>

      <q-card
        flat
        bordered
        class="meshwork-panel"
        role="region"
        aria-labelledby="projection-title"
      >
        <q-card-section>
          <p class="meshwork-eyebrow q-mb-xs">Presentation only</p>
          <h2 id="projection-title" class="text-h5 q-my-none">Projection</h2>
          <p class="meshwork-help">
            Projection remounts the renderer without changing the authoritative
            snapshot or transcript.
          </p>
          <div
            class="meshwork-actionbar"
            role="group"
            aria-label="Battlefield projection"
          >
            <q-btn
              v-for="choice in projectionChoices"
              :key="choice.mode"
              outline
              color="primary"
              no-caps
              :label="choice.label"
              :aria-label="`${choice.label} projection`"
              :aria-pressed="view?.projection === choice.mode"
              :loading="
                projectionSwitching && requestedProjection === choice.mode
              "
              :disable="
                presentationBusy ||
                !projectionAllowed(choice.mode) ||
                view?.projection === choice.mode
              "
              :data-testid="`micro-projection-${choice.mode}`"
              @click="switchProjection(choice.mode)"
            />
          </div>
          <p
            v-if="projectionError"
            class="meshwork-status micro-tactics-error q-mb-none"
            role="alert"
            aria-live="assertive"
            data-testid="projection-error"
          >
            Projection change failed: {{ projectionError }}. The prior
            projection remains selected; choose another projection to retry.
          </p>
        </q-card-section>
      </q-card>

      <q-card
        flat
        bordered
        class="meshwork-panel"
        role="region"
        aria-labelledby="phase-controls-title"
      >
        <q-card-section>
          <p class="meshwork-eyebrow q-mb-xs">Semantic commands</p>
          <h2 id="phase-controls-title" class="text-h5 q-my-none"
            >Phase controls</h2
          >
          <p class="meshwork-help">
            Buttons are enabled only when the corresponding authoritative phase
            accepts the command.
          </p>
          <div
            class="meshwork-actionbar"
            role="group"
            aria-label="Micro Tactics phase controls"
          >
            <q-btn
              outline
              color="primary"
              no-caps
              label="Skip move"
              aria-label="Skip movement phase"
              :disable="!canSkipMove"
              data-testid="micro-skip-move"
              @click="runPhaseControl('skip-move')"
            />
            <q-btn
              outline
              color="primary"
              no-caps
              label="Skip action"
              aria-label="Skip action phase"
              :disable="!canSkipAct"
              data-testid="micro-skip-act"
              @click="runPhaseControl('skip-act')"
            />
            <q-btn
              color="primary"
              no-caps
              label="End turn"
              aria-label="End current turn"
              :disable="!canEndTurn"
              data-testid="micro-end-turn"
              @click="runPhaseControl('end-turn')"
            />
          </div>
          <p
            v-if="controlError"
            class="meshwork-status micro-tactics-error q-mb-none"
            role="alert"
            aria-live="assertive"
            data-testid="control-error"
          >
            {{ controlError }} Review the current phase and retry.
          </p>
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
            Renderer unavailable: {{ view.error }}. The authoritative snapshot
            and transcript remain unchanged.
          </p>
          <q-btn
            color="primary"
            no-caps
            label="Retry presentation"
            aria-label="Retry Micro Tactics presentation"
            :loading="presentationRetrying"
            :disable="launcher.status.value !== 'ready' || presentationRetrying"
            data-testid="micro-retry-presentation"
            @click="retryPresentation"
          />
        </q-card-section>
      </q-card>
    </div>
  </q-page>
</template>

<style scoped>
.micro-tactics-play {
  max-width: var(--meshwork-content-max);
}

.micro-tactics-mount {
  width: min(100%, var(--meshwork-copy-max));
  aspect-ratio: 1;
  overflow: hidden;
  border: var(--meshwork-border-thin) solid var(--meshwork-line);
  border-radius: var(--meshwork-radius-sm);
  background: var(--meshwork-surface-strong);
}

.micro-tactics-summary {
  display: grid;
  gap: var(--meshwork-space-2);
  margin: 0;
}

.micro-tactics-summary > div {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
  gap: var(--meshwork-space-3);
}

.micro-tactics-summary dt,
.micro-tactics-field label {
  color: var(--meshwork-muted);
  font-size: var(--meshwork-font-code);
  font-weight: 700;
  letter-spacing: var(--meshwork-tracking-label);
  text-transform: uppercase;
}

.micro-tactics-summary dd {
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;
}

.micro-tactics-field {
  min-width: 0;
  display: grid;
  gap: var(--meshwork-space-1);
}

.micro-tactics-field select {
  max-width: 100%;
  width: 100%;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: var(--meshwork-space-2) var(--meshwork-space-3);
  border: var(--meshwork-border-thin) solid var(--meshwork-line);
  border-radius: var(--meshwork-radius-sm);
  background: var(--meshwork-surface);
  color: var(--meshwork-ink);
  transition: border-color var(--meshwork-transition);
}

.micro-tactics-field select:focus-visible {
  outline: var(--meshwork-space-1) solid var(--meshwork-accent);
  outline-offset: var(--meshwork-space-1);
}

.micro-tactics-success {
  border-left-color: var(--q-positive);
  background: var(--meshwork-success-soft);
}

.micro-tactics-error {
  border-left-color: var(--meshwork-error);
  background: var(--meshwork-error-soft);
}
</style>
