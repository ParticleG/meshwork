<script setup lang="ts">
import type { ReplayTranscript } from "@meshwork/core";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import {
  mapFallingBlocksGamepadSnapshot,
  mapFallingBlocksKeyboardCode,
  type FallingBlocksGamepadSnapshot
} from "../../input/falling-blocks";
import {
  DEFAULT_MESHWORK_RESOURCE_THEME,
  parseMeshworkResourceTheme,
  createPixiFallingBlocksRenderer,
  type MeshworkResourceTheme
} from "../../renderer/pixi";
import {
  FALLING_BLOCKS_DEFAULT_SEED,
  FallingBlocksGameHost,
  type FallingBlocksHostView,
  type FallingBlocksSession
} from "./falling-blocks-game-host";
import {
  createPackageLaunchController,
  parsePlayRecordRouteQuery
} from "./usePackageLaunch";
import { getBrowserRecordPlatformService } from "../../platform/records/browser-service";
import type { PackageLaunchDescriptor } from "../../platform/packages/launch-descriptor";
import { getBrowserPackageService } from "../../platform/packages/browser-service";
import { FALLING_BLOCKS_APPROVAL as LEGACY_APPROVAL } from "../../rulesets/falling-blocks";
import {
  FALLING_BLOCKS_APPROVAL,
  type FallingBlocksSchedulerPayload
} from "../../rulesets/falling-blocks-v2";
import type {
  FallingBlocksRuntimeState,
  FallingBlocksRuntimeCommand,
  FallingBlocksRuntimeEvent
} from "../../rulesets/falling-blocks-runtime";
import type { ReplayPlaybackSource } from "../records/replay-playback";
import ReplayPlaybackControls from "../records/components/ReplayPlaybackControls.vue";
import FallingBlocksPiecePreview from "./FallingBlocksPiecePreview.vue";

type FallingBlocksReplaySource = ReplayPlaybackSource<
  FallingBlocksRuntimeState,
  FallingBlocksRuntimeCommand,
  FallingBlocksRuntimeEvent,
  FallingBlocksSchedulerPayload
>;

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
const view = ref<FallingBlocksHostView | null>(null);
const userPaused = ref(false);
const recordStatus = ref<"idle" | "loading" | "ready" | "error">(
  requestedRecordRoute.value.error ? "error" : "idle"
);
const recordError = ref<string | null>(requestedRecordRoute.value.error);
const recordWriteError = ref<string | null>(null);
const recordNotice = ref<string | null>(null);
const recordWriting = ref(false);
const openedRecordKind = ref<"save" | "replay" | null>(null);
const updatingDemo = ref(false);
const demoUpdateError = ref<string | null>(null);
let initialSeed = FALLING_BLOCKS_DEFAULT_SEED;
let pendingInitialSession: FallingBlocksSession | null = null;
let pendingReplay: FallingBlocksReplaySource | null = null;
let recordGeneration = 0;
let recordOpenController: AbortController | null = null;
let routeMounted = false;

function recordErrorMessage(value: unknown): string {
  return value instanceof Error ? value.message : "Record operation failed";
}

function createFallingHost(
  theme: MeshworkResourceTheme,
  descriptor: PackageLaunchDescriptor
): FallingBlocksGameHost {
  const initialSession = pendingInitialSession;
  pendingInitialSession = null;
  const replay = pendingReplay;
  pendingReplay = null;
  const approval =
    descriptor.rulesApproval.implementationId ===
    LEGACY_APPROVAL.implementationId
      ? LEGACY_APPROVAL
      : FALLING_BLOCKS_APPROVAL;
  const host = new FallingBlocksGameHost(
    () => createPixiFallingBlocksRenderer(theme),
    {
      seed: initialSeed,
      approval,
      ...(replay ? { replay } : {}),
      ...(initialSession ? { initialSession } : {})
    }
  );
  if (!replay && userPaused.value) host.suspend("user");
  return host;
}
const launcher = createPackageLaunchController({
  gameId: "falling-blocks",
  createHost: createFallingHost,
  createRenderer: (theme: MeshworkResourceTheme) =>
    createPixiFallingBlocksRenderer(theme),
  disposeHost: host => host.dispose()
});
const previewTheme = computed(() => {
  const theme = launcher.descriptor.value?.resourceTheme;
  return theme === null || theme === undefined
    ? DEFAULT_MESHWORK_RESOURCE_THEME
    : parseMeshworkResourceTheme(theme);
});
const canStoreRecord = computed(
  () =>
    launcher.status.value === "ready" &&
    !launcher.switching.value &&
    !recordWriting.value &&
    openedRecordKind.value !== "replay" &&
    launcher.descriptor.value !== null &&
    launcher.host.value?.currentTranscript != null
);
const recordModeLabel = computed(() => {
  if (openedRecordKind.value === "replay")
    return "Verified replay — playing the recorded inputs";
  if (openedRecordKind.value === "save")
    return "Verified save — continued session";
  return null;
});
let unsubscribe: (() => void) | null = null;
let resizeObserver: ResizeObserver | null = null;
let gamepadFrame: number | null = null;
let previousGamepads = new Map<number, FallingBlocksGamepadSnapshot>();
let wired = false;

const statusLabel = computed(() => {
  if (!view.value) return "Not started";
  if (view.value.lifecycle === "starting") return "Starting";
  if (view.value.lifecycle === "suspended") return "Paused";
  if (view.value.status === "game-over") return "Game over";
  if (view.value.status === "playing") return "Playing";
  return "Not started";
});

function inputEnabled(): boolean {
  return (
    launcher.status.value === "ready" &&
    !launcher.switching.value &&
    openedRecordKind.value !== "replay" &&
    view.value?.lifecycle === "running" &&
    view.value.status === "playing" &&
    document.visibilityState !== "hidden"
  );
}

function submitKeyboardCode(code: string): void {
  const host = launcher.host.value;
  if (!host || !inputEnabled()) return;
  const input = mapFallingBlocksKeyboardCode(code, view.value?.rulesVersion);
  if (input) host.submitCommand(input);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const host = launcher.host.value;
  const input = mapFallingBlocksKeyboardCode(
    event.code,
    view.value?.rulesVersion
  );
  if (!host || !input || !inputEnabled()) return;
  event.preventDefault();
  host.submitCommand(input);
}

function readGamepad(gamepad: Gamepad): FallingBlocksGamepadSnapshot {
  return Object.freeze({
    axes: Object.freeze(Array.from(gamepad.axes)),
    buttons: Object.freeze(gamepad.buttons.map(button => button.pressed))
  });
}

function stopGamepadPolling(): void {
  if (gamepadFrame !== null) cancelAnimationFrame(gamepadFrame);
  gamepadFrame = null;
  previousGamepads.clear();
}

function pollGamepads(): void {
  gamepadFrame = null;
  const host = launcher.host.value;
  if (!host || !inputEnabled()) {
    previousGamepads.clear();
    return;
  }
  const connected = new Set<number>();
  for (const gamepad of navigator.getGamepads?.() ?? []) {
    if (!gamepad) continue;
    connected.add(gamepad.index);
    const current = readGamepad(gamepad);
    const previous = previousGamepads.get(gamepad.index);
    for (const input of mapFallingBlocksGamepadSnapshot(
      current,
      previous,
      view.value?.rulesVersion
    ))
      host.submitCommand(input);
    previousGamepads.set(gamepad.index, current);
  }
  for (const index of previousGamepads.keys()) {
    if (!connected.has(index)) previousGamepads.delete(index);
  }
  gamepadFrame = requestAnimationFrame(pollGamepads);
}

function syncInputProduction(): void {
  if (inputEnabled()) {
    if (gamepadFrame === null)
      gamepadFrame = requestAnimationFrame(pollGamepads);
  } else stopGamepadPolling();
}

function applyDocumentVisibility(): void {
  const host = launcher.host.value;
  if (!host || launcher.status.value !== "ready") return;
  if (document.visibilityState === "hidden") host.suspend("visibility");
  else host.resume("visibility");
  syncInputProduction();
}

function togglePause(): void {
  const host = launcher.host.value;
  if (!host || launcher.status.value !== "ready") return;
  userPaused.value = !userPaused.value;
  if (userPaused.value) host.suspend("user");
  else host.resume("user");
  syncInputProduction();
}

async function restart(): Promise<void> {
  await launcher.restart();
  applyDocumentVisibility();
}

async function useUpdatedDemo(): Promise<void> {
  if (updatingDemo.value || openedRecordKind.value !== null) return;
  updatingDemo.value = true;
  demoUpdateError.value = null;
  const previousHost = launcher.host.value;
  previousHost?.suspend("updated-demo");
  try {
    const packages = await getBrowserPackageService();
    await packages.activateGame("falling-blocks");
    await start();
  } catch (cause) {
    demoUpdateError.value = recordErrorMessage(cause);
  } finally {
    previousHost?.resume("updated-demo");
    updatingDemo.value = false;
  }
}
function unwire(): void {
  if (wired) {
    document.removeEventListener("visibilitychange", applyDocumentVisibility);
    window.removeEventListener("keydown", onKeydown);
  }
  wired = false;
  stopGamepadPolling();
  resizeObserver?.disconnect();
  resizeObserver = null;
  unsubscribe?.();
  unsubscribe = null;
}

function wire(host: FallingBlocksGameHost, target: HTMLElement): void {
  unwire();
  unsubscribe = host.subscribe(nextView => {
    view.value = nextView;
    syncInputProduction();
  });
  document.addEventListener("visibilitychange", applyDocumentVisibility);
  window.addEventListener("keydown", onKeydown);
  resizeObserver = new ResizeObserver(entries => {
    const entry = entries[0];
    if (entry) host.resize(entry.contentRect.width, entry.contentRect.height);
  });
  resizeObserver.observe(target);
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
  recordError.value = recordRoute.error;
  recordNotice.value = null;
  pendingInitialSession = null;
  pendingReplay = null;
  initialSeed = FALLING_BLOCKS_DEFAULT_SEED;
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
      if (inspected.record.gameId !== "falling-blocks")
        throw new Error(
          `This record belongs to ${inspected.record.gameId}, not Falling Blocks.`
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
      if (opened.record.gameId !== "falling-blocks")
        throw new Error(
          "The record changed games while it was being activated."
        );
      if (opened.record.kind === "replay") {
        pendingReplay = {
          createSession: () =>
            opened.createReplaySession() as unknown as FallingBlocksSession,
          transcript: opened.record
            .transcript as unknown as FallingBlocksReplaySource["transcript"]
        };
      } else
        pendingInitialSession =
          opened.session as unknown as FallingBlocksSession;
      initialSeed = opened.record.initialSeed;
      openedRecordKind.value = opened.record.kind;
      expectedDescriptor = opened.descriptor;
      recordStatus.value = "ready";
    } catch (cause) {
      if (controller.signal.aborted || mine !== recordGeneration) return;
      recordStatus.value = "error";
      recordError.value = recordErrorMessage(cause);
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

async function storeRecord(kind: "save" | "replay"): Promise<void> {
  const host = launcher.host.value;
  const descriptor = launcher.descriptor.value;
  const transcript = host?.currentTranscript;
  if (!host || !descriptor || transcript == null || !canStoreRecord.value)
    return;
  const mine = recordGeneration;
  recordWriting.value = true;
  recordWriteError.value = null;
  recordNotice.value = null;
  try {
    const records = await getBrowserRecordPlatformService();
    const id = crypto.randomUUID();
    await records.createRecord({
      kind,
      id,
      title: `Falling Blocks ${kind}`,
      gameId: "falling-blocks",
      initialSeed,
      transcript: transcript as ReplayTranscript,
      descriptor
    });
    if (mine === recordGeneration)
      recordNotice.value = `${kind === "save" ? "Save" : "Replay"} stored locally as ${id}.`;
  } catch (cause) {
    if (mine === recordGeneration)
      recordWriteError.value = recordErrorMessage(cause);
  } finally {
    if (mine === recordGeneration) recordWriting.value = false;
  }
}

async function selectResource(event: Event): Promise<void> {
  const index = Number((event.target as HTMLSelectElement).value);
  const resource = launcher.resources.value[index];
  if (!resource) return;
  await launcher.selectResource(resource.reference);
  if (launcher.status.value === "error")
    launcher.host.value?.suspend("package-integrity");
  syncInputProduction();
}

function unload(): void {
  recordOpenController?.abort();
  recordOpenController = null;
  recordGeneration += 1;
  recordWriting.value = false;
  pendingInitialSession = null;
  pendingReplay = null;
  unwire();
  launcher.dispose();
  view.value = null;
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
    <section class="falling-blocks-play" aria-labelledby="falling-blocks-title">
      <header class="row items-center justify-between q-col-gutter-md">
        <div>
          <h1 id="falling-blocks-title" class="text-h4 q-my-none">
            Falling Blocks
          </h1>
          <p
            v-if="openedRecordKind !== 'replay'"
            class="text-subtitle1 q-mb-none"
          >
            Use the arrow keys, Z/X, Space, a gamepad, or the controls below.
            <span v-if="view?.rulesVersion === 2">Hold with C or Shift.</span>
          </p>
        </div>
        <div class="row q-gutter-sm">
          <q-btn
            :label="userPaused ? 'Resume' : 'Pause'"
            outline
            color="primary"
            :disable="
              launcher.status.value !== 'ready' ||
              launcher.switching.value ||
              openedRecordKind === 'replay'
            "
            data-testid="falling-blocks-pause"
            @click="togglePause"
          />
          <q-btn
            label="Restart"
            color="primary"
            :disable="
              launcher.status.value !== 'ready' ||
              launcher.switching.value ||
              openedRecordKind === 'replay'
            "
            data-testid="falling-blocks-restart"
            @click="restart"
          />
          <q-btn
            label="Save"
            outline
            color="primary"
            :disable="!canStoreRecord"
            data-testid="falling-blocks-save"
            @click="storeRecord('save')"
          />
          <q-btn
            label="Store replay"
            outline
            color="primary"
            :disable="!canStoreRecord"
            data-testid="falling-blocks-store-replay"
            @click="storeRecord('replay')"
          />
        </div>
      </header>
      <p
        v-if="recordStatus === 'loading'"
        class="q-mt-md"
        role="status"
        data-testid="record-loading"
      >
        Revalidating the complete local record and its exact offline packages…
      </p>
      <div
        v-if="recordStatus === 'error'"
        class="q-mt-md"
        role="alert"
        data-testid="record-error"
      >
        <p>Record open failed: {{ recordError }}</p>
        <p>No game was started and no fallback package was selected.</p>
        <div class="row q-gutter-sm">
          <q-btn color="primary" label="Retry" @click="start" />
          <q-btn outline color="primary" to="/records" label="Records" />
          <q-btn flat :href="route.path" label="Start new game" />
        </div>
      </div>
      <p
        v-if="recordModeLabel"
        class="q-mt-md"
        role="status"
        data-testid="record-mode"
      >
        {{ recordModeLabel }}
      </p>
      <ReplayPlaybackControls
        v-if="launcher.host.value?.replayPlayback"
        :playback="launcher.host.value.replayPlayback"
        :disabled="launcher.switching.value"
      />
      <q-banner
        v-if="view?.rulesVersion === 1 && openedRecordKind === null"
        class="bg-grey-2 q-mt-md"
        rounded
        data-testid="falling-blocks-legacy-package"
      >
        This exact package uses the original v1 rules. The updated demo adds
        Hold, five-piece preview, and Guideline SRS; your stored v1 records keep
        their original rules.
        <template #action>
          <q-btn
            flat
            color="primary"
            label="Use updated demo"
            :loading="updatingDemo"
            :disable="launcher.switching.value"
            data-testid="falling-blocks-use-updated-demo"
            @click="useUpdatedDemo"
          />
        </template>
      </q-banner>
      <p v-if="demoUpdateError" class="text-negative q-mt-md" role="alert">
        Updated demo activation failed: {{ demoUpdateError }}
      </p>
      <p
        v-if="recordNotice"
        class="text-positive q-mt-md"
        role="status"
        data-testid="record-write-success"
      >
        {{ recordNotice }}
      </p>
      <p
        v-if="recordWriteError"
        class="text-negative q-mt-md"
        role="alert"
        data-testid="record-write-error"
      >
        Record storage failed: {{ recordWriteError }}. Play remains active;
        retry Save or Store replay.
      </p>
      <p
        v-if="launcher.status.value === 'loading'"
        class="q-mt-md"
        role="status"
        data-testid="package-loading"
      >
        Validating the exact package activation…
      </p>
      <div
        v-if="launcher.status.value === 'error'"
        class="q-mt-md"
        role="alert"
        data-testid="package-error"
      >
        <p>Game package launch failed: {{ launcher.error.value }}</p>
        <div class="row q-gutter-sm">
          <q-btn color="primary" to="/library" label="Library" />
          <q-btn outline color="primary" label="Retry" @click="start" />
        </div>
      </div>

      <section
        v-if="launcher.identity.value"
        class="package-identity q-mt-md"
        aria-labelledby="falling-package-title"
      >
        <h2 id="falling-package-title" class="text-h6 q-my-sm"
          >Packages and resource</h2
        >
        <dl aria-label="Exact package identity">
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
        <label for="falling-resource-select">Presentation resource</label>
        <select
          id="falling-resource-select"
          :value="
            launcher.resources.value.findIndex(
              resource =>
                resource.reference.packageDigest ===
                  launcher.descriptor.value?.resourcePackage?.packageDigest &&
                resource.reference.archiveDigest ===
                  launcher.descriptor.value?.resourcePackage?.archiveDigest
            )
          "
          :disabled="
            launcher.switching.value || launcher.status.value !== 'ready'
          "
          data-testid="falling-resource-select"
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
      </section>
      <p
        v-if="launcher.error.value && launcher.status.value === 'ready'"
        class="text-negative"
        role="alert"
        data-testid="resource-error"
      >
        Resource switch failed: {{ launcher.error.value }}. The prior resource
        remains active.
      </p>

      <div class="row q-col-gutter-xl q-mt-md items-start justify-center">
        <div class="col-auto">
          <div
            ref="mountElement"
            class="pixi-mount"
            data-testid="falling-blocks-pixi-mount"
            role="img"
            aria-label="Falling Blocks Pixi board mount"
          />
        </div>
        <dl class="col game-summary" aria-label="Authoritative game state">
          <div
            ><dt>Status</dt
            ><dd data-testid="falling-blocks-status">{{ statusLabel }}</dd></div
          >
          <div
            ><dt>Score</dt
            ><dd data-testid="falling-blocks-score">{{
              view?.score ?? 0
            }}</dd></div
          >
          <div
            ><dt>Lines</dt
            ><dd data-testid="falling-blocks-lines">{{
              view?.lines ?? 0
            }}</dd></div
          >
          <div
            ><dt>Tick</dt
            ><dd data-testid="falling-blocks-tick">{{
              view?.logicalTick ?? 0
            }}</dd></div
          >
          <div v-if="view?.rulesVersion === 2">
            <dt>Hold</dt>
            <dd data-testid="falling-blocks-held-piece" aria-live="polite">
              <FallingBlocksPiecePreview
                v-if="view.heldPiece"
                :piece="view.heldPiece"
                :theme="previewTheme"
                label="Hold"
              />
              <span v-else>Empty</span>
              <p class="text-caption q-my-xs">{{
                view.canHold ? "Ready · C / Shift" : "Available after lock"
              }}</p>
            </dd>
          </div>
          <div v-if="view?.rulesVersion === 2">
            <dt>Next 5</dt>
            <dd data-testid="falling-blocks-next-pieces">
              <ol class="q-ma-none q-pl-md" aria-label="Next five pieces">
                <li v-for="(piece, index) in view.nextPieces" :key="index">
                  <FallingBlocksPiecePreview
                    :piece="piece"
                    :theme="previewTheme"
                    :label="`Next ${index + 1}`"
                  />
                </li>
              </ol>
              <span v-if="view.nextPieces.length === 0"
                >Waiting for first piece</span
              >
            </dd>
          </div>
        </dl>
      </div>

      <div
        v-if="openedRecordKind !== 'replay'"
        class="controls q-mt-lg"
        role="group"
        aria-label="Falling Blocks controls"
      >
        <q-btn
          v-if="view?.rulesVersion === 2"
          label="Hold"
          aria-label="Hold piece (C or Shift)"
          :disable="!view.canHold || !inputEnabled()"
          data-testid="falling-blocks-hold"
          @click="submitKeyboardCode('KeyC')"
        />
        <q-btn
          label="Left"
          icon="arrow_left"
          @click="submitKeyboardCode('ArrowLeft')"
        />
        <q-btn
          label="Right"
          icon="arrow_right"
          @click="submitKeyboardCode('ArrowRight')"
        />
        <q-btn
          label="Soft drop"
          icon="arrow_downward"
          @click="submitKeyboardCode('ArrowDown')"
        />
        <q-btn
          label="Rotate left"
          icon="rotate_left"
          @click="submitKeyboardCode('KeyZ')"
        />
        <q-btn
          label="Rotate right"
          icon="rotate_right"
          @click="submitKeyboardCode('KeyX')"
        />
        <q-btn
          label="Hard drop"
          color="primary"
          @click="submitKeyboardCode('Space')"
        />
      </div>

      <p v-if="view?.error" class="text-negative q-mt-md" role="alert">
        Renderer unavailable: {{ view.error }}. Gameplay remains authoritative;
        restart to remount.
      </p>
    </section>
  </q-page>
</template>

<style scoped>
.falling-blocks-play {
  max-width: 1120px;
  margin: 0 auto;
}

.pixi-mount {
  width: min(74vw, 360px);
  height: min(148vw, 720px);
  min-width: 200px;
  min-height: 400px;
  overflow: hidden;
}

.game-summary {
  min-width: 14rem;
  max-width: 20rem;
}

.game-summary > div {
  display: grid;
  grid-template-columns: 6rem 1fr;
  gap: 1rem;
  margin-bottom: 0.5rem;
}

.game-summary dt {
  font-weight: 600;
}

.game-summary dd {
  margin: 0;
}

.controls {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.5rem;
}

.package-identity dl > div {
  display: grid;
  grid-template-columns: minmax(8rem, 12rem) minmax(0, 1fr);
  gap: 1rem;
}

.package-identity dt {
  font-weight: 600;
}

.package-identity dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.package-identity select {
  display: block;
  max-width: 100%;
  margin-top: 0.25rem;
}
</style>
