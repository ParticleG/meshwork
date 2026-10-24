<script setup lang="ts">
import type { ReplayTranscript } from "@meshwork/core";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import type { PackageLaunchDescriptor } from "../../platform/packages/launch-descriptor";
import { getBrowserRecordPlatformService } from "../../platform/records/browser-service";
import {
  createMatchThreePixiRenderer,
  type MatchThreeAnimationMode,
  type MeshworkResourceTheme
} from "../../renderer/pixi";
import {
  isMatchThreeConfig,
  type MatchThreeConfig
} from "../../rulesets/match-three";
import {
  MATCH_THREE_DEFAULT_SEED,
  MatchThreeGameHost,
  type MatchThreeGameHostOptions,
  type MatchThreeHostView,
  type MatchThreeSession
} from "./match-three-game-host";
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
const view = ref<MatchThreeHostView | null>(null);
const animationMode = ref<MatchThreeAnimationMode>("full");
const recordStatus = ref<"idle" | "loading" | "ready" | "error">("idle");
const recordError = ref<string | null>(null);
const recordWriteError = ref<string | null>(null);
const recordNotice = ref<string | null>(null);
const recordWriting = ref(false);
const openedRecordKind = ref<"save" | "replay" | null>(null);
const controlError = ref<string | null>(null);
const presentationRetrying = ref(false);
let initialSeed = MATCH_THREE_DEFAULT_SEED;
let pendingInitialSession: MatchThreeSession | null = null;
let pendingReplay: MatchThreeGameHostOptions["replay"];
let recordGeneration = 0;
let recordOpenController: AbortController | null = null;
let viewOperationGeneration = 0;
let unsubscribe: (() => void) | null = null;
let routeMounted = false;
let resizeObserver: ResizeObserver | null = null;
let wired = false;

const animationChoices: readonly Readonly<{
  mode: MatchThreeAnimationMode;
  label: string;
  description: string;
}>[] = Object.freeze([
  Object.freeze({
    mode: "full",
    label: "Full",
    description: "Show every deterministic cascade step"
  }),
  Object.freeze({
    mode: "accelerated",
    label: "Accelerated",
    description: "Show the same steps more quickly"
  }),
  Object.freeze({
    mode: "skipped",
    label: "Skipped",
    description: "Converge immediately to authority"
  })
]);

function errorMessage(value: unknown): string {
  return value instanceof Error ? value.message : "Operation failed";
}

function requireMatchConfig(value: unknown): MatchThreeConfig {
  if (!isMatchThreeConfig(value))
    throw new Error("Activated Match Three rules defaults are invalid");
  return value;
}

function createMatchHost(
  theme: MeshworkResourceTheme,
  descriptor: PackageLaunchDescriptor
): MatchThreeGameHost {
  const initialSession = pendingInitialSession;
  const replay = pendingReplay;
  pendingReplay = undefined;
  pendingInitialSession = null;
  return new MatchThreeGameHost(
    () => createMatchThreePixiRenderer(theme),
    requireMatchConfig(descriptor.rulesDefaults),
    {
      seed: initialSeed,
      initialAnimationMode: animationMode.value,
      ...(replay ? { replay } : {}),
      ...(initialSession ? { initialSession } : {})
    }
  );
}

const launcher = createPackageLaunchController({
  gameId: "match-three",
  createHost: createMatchHost,
  createRenderer: (theme: MeshworkResourceTheme) =>
    createMatchThreePixiRenderer(theme),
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
  if (view.value.status === "finished") return "Finished";
  return "Presentation error";
});
const resultLabel = computed(() => {
  if (view.value?.result === "won") return "Target reached — won";
  if (view.value?.result === "lost") return "Moves exhausted — lost";
  return "In progress";
});
const liveStatus = computed(() => {
  if (!view.value) return "Match Three is not started.";
  if (view.value.error)
    return `Presentation unavailable. Score ${view.value.score}; ${view.value.movesRemaining} moves remaining.`;
  if (view.value.status === "finished")
    return `Game finished. ${resultLabel.value}. Final score ${view.value.score}.`;
  return `Score ${view.value.score}. ${view.value.movesRemaining} moves remaining. Target ${view.value.targetScore}.`;
});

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

function wire(host: MatchThreeGameHost, target: HTMLElement): void {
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
  initialSeed = MATCH_THREE_DEFAULT_SEED;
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
      if (inspected.record.gameId !== "match-three")
        throw new Error(
          `This record belongs to ${inspected.record.gameId}, not Match Three.`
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
      if (opened.record.gameId !== "match-three")
        throw new Error(
          "The record changed games while it was being activated."
        );
      if (opened.record.kind === "replay") {
        pendingReplay = {
          createSession: opened.createReplaySession as () => MatchThreeSession,
          transcript: opened.record.transcript as ReturnType<
            MatchThreeSession["transcript"]
          >
        };
      } else pendingInitialSession = opened.session as MatchThreeSession;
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
  presentationRetrying.value = false;
  pendingInitialSession = null;
  pendingReplay = undefined;
  unwire();
  launcher.dispose();
  view.value = null;
}

function setAnimationMode(mode: MatchThreeAnimationMode): void {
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

async function selectResource(event: Event): Promise<void> {
  const index = Number((event.target as HTMLSelectElement).value);
  const resource = launcher.resources.value[index];
  const host = launcher.host.value;
  if (!resource || !host || operationBusy.value) return;
  const mine = viewOperationGeneration;
  controlError.value = null;
  host.suspend();
  try {
    await launcher.selectResource(resource.reference);
  } finally {
    if (mine === viewOperationGeneration && launcher.host.value === host) {
      if (launcher.status.value === "error") host.suspend();
      else applyDocumentVisibility();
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
      title: `Match Three ${kind}`,
      gameId: "match-three",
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
    <div class="meshwork-page match-three-play">
      <header class="meshwork-page-heading">
        <div>
          <p class="meshwork-eyebrow q-mb-xs">Verified package session</p>
          <h1 id="match-three-title" class="text-h3 q-my-none">Match Three</h1>
          <p class="meshwork-lede q-mb-none">
            Swap orthogonally adjacent pieces. Rules resolve every cascade
            immediately; presentation plays the exact resulting events.
          </p>
        </div>
        <div
          class="meshwork-actionbar"
          role="group"
          aria-label="Match Three session controls"
        >
          <q-btn
            outline
            color="primary"
            no-caps
            label="Start"
            aria-label="Start Match Three"
            :disable="
              launcher.status.value !== 'idle' || recordStatus === 'error'
            "
            data-testid="match-three-start"
            @click="start"
          />
          <q-btn
            color="primary"
            no-caps
            label="New game"
            aria-label="Start a new Match Three game"
            :disable="
              launcher.status.value !== 'ready' ||
              operationBusy ||
              openedRecordKind === 'replay'
            "
            data-testid="match-three-restart"
            @click="restart"
          />
          <q-btn
            outline
            color="primary"
            no-caps
            label="Save"
            aria-label="Save Match Three session"
            :loading="recordWriting"
            :disable="!canStoreRecord"
            data-testid="match-three-save"
            @click="storeRecord('save')"
          />
          <q-btn
            outline
            color="primary"
            no-caps
            label="Store replay"
            aria-label="Store Match Three replay"
            :loading="recordWriting"
            :disable="!canStoreRecord"
            data-testid="match-three-store-replay"
            @click="storeRecord('replay')"
          />
          <q-btn
            flat
            no-caps
            label="Unload"
            aria-label="Unload Match Three"
            :disable="
              launcher.status.value === 'idle' ||
              launcher.switching.value ||
              presentationRetrying ||
              recordWriting
            "
            data-testid="match-three-unload"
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
              to="/play/match-three"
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
        class="meshwork-status match-three-success"
        role="status"
        aria-live="polite"
        data-testid="record-write-success"
      >
        {{ recordNotice }}
      </p>
      <p
        v-if="recordWriteError"
        class="meshwork-status match-three-error"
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
        Validating the exact Match Three package activation…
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
        aria-labelledby="match-package-title"
      >
        <q-card-section>
          <p class="meshwork-eyebrow q-mb-xs">Exact launch identity</p>
          <h2 id="match-package-title" class="text-h5 q-my-none"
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
          <div class="match-three-field q-mt-md">
            <label for="match-resource-select">Presentation resource</label>
            <select
              id="match-resource-select"
              :value="selectedResourceIndex"
              :disabled="operationBusy || launcher.status.value !== 'ready'"
              data-testid="match-resource-select"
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
            class="meshwork-status match-three-error q-mb-none"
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
        <section class="col-12 col-lg-8" aria-labelledby="match-board-title">
          <h2 id="match-board-title" class="text-h5 q-mt-none">Board</h2>
          <p id="match-board-help" class="meshwork-help">
            Focus the board, then select or drag between two orthogonally
            adjacent pieces.
          </p>
          <div
            ref="mountElement"
            class="match-three-mount"
            data-testid="match-three-pixi-mount"
            role="group"
            aria-label="Interactive Match Three board"
            aria-describedby="match-board-help"
          />
        </section>
        <div class="col-12 col-lg-4">
          <q-card flat bordered class="meshwork-panel">
            <q-card-section>
              <p class="meshwork-eyebrow q-mb-xs">Authoritative state</p>
              <h2 class="text-h5 q-my-none">Game status</h2>
              <dl
                class="match-three-summary q-mt-md"
                aria-label="Authoritative game state"
              >
                <div
                  ><dt>Lifecycle</dt
                  ><dd data-testid="match-lifecycle">{{
                    lifecycleLabel
                  }}</dd></div
                >
                <div
                  ><dt>Revision</dt
                  ><dd data-testid="match-revision">{{
                    view?.revision ?? "—"
                  }}</dd></div
                >
                <div
                  ><dt>Score</dt
                  ><dd data-testid="match-score">{{
                    view?.score ?? 0
                  }}</dd></div
                >
                <div
                  ><dt>Target</dt
                  ><dd data-testid="match-target">{{
                    view?.targetScore ?? 0
                  }}</dd></div
                >
                <div
                  ><dt>Moves</dt
                  ><dd data-testid="match-moves">{{
                    view?.movesRemaining ?? 0
                  }}</dd></div
                >
                <div
                  ><dt>Status</dt
                  ><dd data-testid="match-status">{{ statusLabel }}</dd></div
                >
                <div
                  ><dt>Result</dt
                  ><dd data-testid="match-result">{{ resultLabel }}</dd></div
                >
              </dl>
              <p
                class="q-sr-only"
                role="status"
                aria-live="polite"
                aria-atomic="true"
                data-testid="match-live-status"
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
        aria-labelledby="animation-title"
      >
        <q-card-section>
          <p class="meshwork-eyebrow q-mb-xs">Presentation only</p>
          <h2 id="animation-title" class="text-h5 q-my-none"
            >Cascade animation</h2
          >
          <p class="meshwork-help">
            Every mode consumes the same authoritative events. Changing or
            skipping animation never changes score, moves, replay, or
            randomness.
          </p>
          <div
            class="meshwork-actionbar"
            role="group"
            aria-label="Cascade animation mode"
          >
            <q-btn
              v-for="choice in animationChoices"
              :key="choice.mode"
              outline
              color="primary"
              no-caps
              :label="choice.label"
              :title="choice.description"
              :aria-label="`${choice.label} cascade animation`"
              :aria-pressed="animationMode === choice.mode"
              :disable="presentationBusy || animationMode === choice.mode"
              :data-testid="`match-animation-${choice.mode}`"
              @click="setAnimationMode(choice.mode)"
            />
            <q-btn
              color="primary"
              no-caps
              label="Skip animations"
              aria-label="Skip current Match Three animations"
              :disable="presentationBusy"
              data-testid="match-skip-animations"
              @click="skipAnimations"
            />
          </div>
          <p
            v-if="controlError"
            class="meshwork-status match-three-error q-mb-none"
            role="alert"
            aria-live="assertive"
            data-testid="control-error"
          >
            {{ controlError }} The authoritative game remains unchanged.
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
            Renderer unavailable: {{ view.error }}. The authoritative score,
            snapshot, and transcript remain unchanged.
          </p>
          <q-btn
            color="primary"
            no-caps
            label="Retry presentation"
            aria-label="Retry Match Three presentation"
            :loading="presentationRetrying"
            :disable="launcher.status.value !== 'ready' || presentationRetrying"
            data-testid="match-retry-presentation"
            @click="retryPresentation"
          />
        </q-card-section>
      </q-card>
    </div>
  </q-page>
</template>

<style scoped>
.match-three-play {
  max-width: var(--meshwork-content-max);
}

.match-three-mount {
  width: min(100%, var(--meshwork-copy-max));
  aspect-ratio: 1;
  overflow: hidden;
  border: var(--meshwork-border-thin) solid var(--meshwork-line);
  border-radius: var(--meshwork-radius-sm);
  background: var(--meshwork-surface-strong);
}

.match-three-mount:focus-visible {
  outline: var(--meshwork-space-1) solid var(--meshwork-accent);
  outline-offset: var(--meshwork-space-1);
}

.match-three-summary {
  display: grid;
  gap: var(--meshwork-space-2);
  margin: 0;
}

.match-three-summary > div {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
  gap: var(--meshwork-space-3);
}

.match-three-summary dt,
.match-three-field label {
  color: var(--meshwork-muted);
  font-size: var(--meshwork-font-code);
  font-weight: 700;
  letter-spacing: var(--meshwork-tracking-label);
  text-transform: uppercase;
}

.match-three-summary dd {
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;
}

.match-three-field {
  min-width: 0;
  display: grid;
  gap: var(--meshwork-space-1);
}

.match-three-field select {
  width: 100%;
  min-width: 0;
  padding: var(--meshwork-space-2) var(--meshwork-space-3);
  border: var(--meshwork-border-thin) solid var(--meshwork-line);
  border-radius: var(--meshwork-radius-sm);
  background: var(--meshwork-surface);
  color: var(--meshwork-ink);
}

.match-three-field select:focus-visible {
  outline: var(--meshwork-space-1) solid var(--meshwork-accent);
  outline-offset: var(--meshwork-space-1);
}

.match-three-success {
  border-left-color: var(--q-positive);
  background: var(--meshwork-success-soft);
}

.match-three-error {
  border-left-color: var(--meshwork-error);
  background: var(--meshwork-error-soft);
}
</style>
