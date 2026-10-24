<script setup lang="ts">
import type { ReplayTranscript } from "@meshwork/core";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import {
  createPixiDiskFlippingRenderer,
  type MeshworkResourceTheme
} from "../../renderer/pixi";
import {
  DISK_FLIPPING_DEFAULT_SEED,
  DiskFlippingGameHost,
  type DiskFlippingGameHostOptions,
  type DiskFlippingSession,
  type GameHostView
} from "./game-host";
import {
  createPackageLaunchController,
  parsePlayRecordRouteQuery
} from "./usePackageLaunch";
import { getBrowserRecordPlatformService } from "../../platform/records/browser-service";
import type { PackageLaunchDescriptor } from "../../platform/packages/launch-descriptor";
import ReplayPlaybackControls from "../records/components/ReplayPlaybackControls.vue";

const props = defineProps<{ gameId: string }>();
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

const supported = computed(() => props.gameId === "disk-flipping");
const view = ref<GameHostView | null>(null);
const mountElement = ref<HTMLElement | null>(null);
const recordStatus = ref<"idle" | "loading" | "ready" | "error">(
  requestedRecordRoute.value.error ? "error" : "idle"
);
const recordError = ref<string | null>(requestedRecordRoute.value.error);
const recordWriteError = ref<string | null>(null);
const recordNotice = ref<string | null>(null);
const recordWriting = ref(false);
const openedRecordKind = ref<"save" | "replay" | null>(null);
let initialSeed = DISK_FLIPPING_DEFAULT_SEED;
let pendingInitialSession: DiskFlippingSession | null = null;
let pendingReplay: DiskFlippingGameHostOptions["replay"];
let recordGeneration = 0;
let recordOpenController: AbortController | null = null;
let routeMounted = false;

function recordErrorMessage(value: unknown): string {
  return value instanceof Error ? value.message : "Record operation failed";
}

function createDiskHost(theme: MeshworkResourceTheme): DiskFlippingGameHost {
  const initialSession = pendingInitialSession;
  const replay = pendingReplay;
  pendingReplay = undefined;
  pendingInitialSession = null;
  return new DiskFlippingGameHost(() => createPixiDiskFlippingRenderer(theme), {
    seed: initialSeed,
    ...(replay ? { replay } : {}),
    ...(initialSession ? { initialSession } : {})
  });
}

const recordModeLabel = computed(() => {
  if (openedRecordKind.value === "replay")
    return "Verified replay — read-only recorded playback";
  if (openedRecordKind.value === "save")
    return "Verified save — continued session";
  return null;
});

const launcher = createPackageLaunchController({
  gameId: "disk-flipping",
  createHost: createDiskHost,
  createRenderer: (theme: MeshworkResourceTheme) =>
    createPixiDiskFlippingRenderer(theme),
  disposeHost: host => host.unload()
});
const replayPlayback = computed(
  () => launcher.host.value?.replayPlayback ?? null
);
const canStoreRecord = computed(
  () =>
    launcher.status.value === "ready" &&
    !launcher.switching.value &&
    !recordWriting.value &&
    launcher.descriptor.value !== null &&
    launcher.host.value?.currentTranscript != null
);
let unsubscribe: (() => void) | null = null;
let wired = false;

const turnLabel = computed(() => {
  if (!view.value?.activePlayer) return "None";
  return view.value.activePlayer === "dark" ? "Dark" : "Light";
});
const resultLabel = computed(() => {
  const result = view.value?.result;
  if (!result) return "In progress";
  return result.winner === "draw"
    ? `Draw, ${result.dark}–${result.light}`
    : `${result.winner === "dark" ? "Dark" : "Light"} wins, ${result.dark}–${result.light}`;
});
const legalMovesLabel = computed(() => {
  const moves = view.value?.legalMoves ?? [];
  return moves.length === 0
    ? "Legal moves: none"
    : `Legal moves: ${moves.map(move => `(${move.x},${move.y})`).join(" ")}`;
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
  unsubscribe?.();
  unsubscribe = null;
}

function wire(host: DiskFlippingGameHost): void {
  unwire();
  unsubscribe = host.subscribe(nextView => {
    view.value = nextView;
  });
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
  if (!target || !supported.value) return;
  recordError.value = recordRoute.error;
  recordNotice.value = null;
  pendingInitialSession = null;
  pendingReplay = undefined;
  initialSeed = DISK_FLIPPING_DEFAULT_SEED;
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
      if (inspected.record.gameId !== "disk-flipping")
        throw new Error(
          `This record belongs to ${inspected.record.gameId}, not Disk Flipping.`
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
      if (opened.record.gameId !== "disk-flipping")
        throw new Error(
          "The record changed games while it was being activated."
        );
      if (opened.record.kind === "replay") {
        pendingReplay = {
          createSession:
            opened.createReplaySession as () => DiskFlippingSession,
          transcript: opened.record.transcript as ReturnType<
            DiskFlippingSession["transcript"]
          >
        };
      } else pendingInitialSession = opened.session as DiskFlippingSession;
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
  if (host) wire(host);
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
      title: `Disk Flipping ${kind}`,
      gameId: "disk-flipping",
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

async function restart(): Promise<void> {
  await launcher.restart();
  applyDocumentVisibility();
}

function unload(): void {
  recordOpenController?.abort();
  recordOpenController = null;
  recordGeneration += 1;
  recordWriting.value = false;
  pendingInitialSession = null;
  pendingReplay = undefined;
  unwire();
  launcher.dispose();
  view.value = null;
}

async function selectResource(event: Event): Promise<void> {
  const index = Number((event.target as HTMLSelectElement).value);
  const resource = launcher.resources.value[index];
  if (!resource) return;
  await launcher.selectResource(resource.reference);
  if (launcher.status.value === "error") launcher.host.value?.suspend();
}

watch(recordRequestKey, () => {
  if (!routeMounted) return;
  unload();
  void start();
});

onMounted(() => {
  routeMounted = true;
  if (supported.value) void start();
});

onBeforeUnmount(() => {
  routeMounted = false;
  unload();
});
</script>

<template>
  <q-page padding>
    <section
      v-if="supported"
      class="disk-flipping-play"
      aria-labelledby="game-title"
    >
      <header class="row items-center justify-between q-col-gutter-md">
        <div>
          <h1 id="game-title" class="text-h4 q-my-none">Disk Flipping</h1>
          <p class="text-subtitle1 q-mb-none"
            >Place a disk by clicking a legal board cell.</p
          >
        </div>
        <div class="row q-gutter-sm">
          <q-btn
            label="Start"
            color="primary"
            :disable="
              launcher.status.value !== 'idle' || recordStatus === 'error'
            "
            data-testid="start-game"
            @click="start"
          />
          <q-btn
            label="Restart"
            outline
            color="primary"
            :disable="
              launcher.status.value !== 'ready' ||
              launcher.switching.value ||
              openedRecordKind === 'replay'
            "
            data-testid="restart-game"
            @click="restart"
          />
          <q-btn
            label="Save"
            outline
            color="primary"
            :disable="!canStoreRecord"
            data-testid="save-game"
            @click="storeRecord('save')"
          />
          <q-btn
            label="Store replay"
            outline
            color="primary"
            :disable="!canStoreRecord"
            data-testid="store-replay"
            @click="storeRecord('replay')"
          />
          <q-btn
            label="Unload"
            flat
            :disable="launcher.status.value === 'idle'"
            data-testid="unload-game"
            @click="unload"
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
        v-if="replayPlayback"
        :playback="replayPlayback"
        :disabled="
          launcher.status.value !== 'ready' || launcher.switching.value
        "
      />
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
        aria-labelledby="disk-package-title"
      >
        <h2 id="disk-package-title" class="text-h6 q-my-sm"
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
        <label for="disk-resource-select">Presentation resource</label>
        <select
          id="disk-resource-select"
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
          data-testid="disk-resource-select"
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

      <div class="row q-col-gutter-xl q-mt-md items-start">
        <div class="col-12 col-md-auto">
          <div
            ref="mountElement"
            class="pixi-mount"
            data-testid="disk-flipping-pixi-mount"
            role="img"
            aria-label="Disk Flipping Pixi board mount"
          />
        </div>
        <dl class="col game-summary" aria-label="Authoritative game state">
          <div
            ><dt>Revision</dt
            ><dd data-testid="revision">{{ view?.revision ?? "—" }}</dd></div
          >
          <div
            ><dt>Current turn</dt
            ><dd data-testid="current-turn">{{ turnLabel }}</dd></div
          >
          <div
            ><dt>Dark score</dt
            ><dd data-testid="dark-score">{{ view?.darkScore ?? 0 }}</dd></div
          >
          <div
            ><dt>Light score</dt
            ><dd data-testid="light-score">{{ view?.lightScore ?? 0 }}</dd></div
          >
          <div
            ><dt>Result</dt
            ><dd data-testid="terminal-result">{{ resultLabel }}</dd></div
          >
        </dl>
      </div>

      <p class="q-mt-md" aria-live="polite" data-testid="legal-moves">{{
        legalMovesLabel
      }}</p>
      <p v-if="view?.error" class="text-negative" role="alert">
        Game failed to start: {{ view.error }}. Unload and try Start again.
      </p>
    </section>

    <section v-else aria-labelledby="unsupported-title">
      <h1 id="unsupported-title" class="text-h4">Unsupported game</h1>
      <p>
        “{{ gameId }}” is not available. Open the supported Disk Flipping game
        or return home.
      </p>
      <div class="row q-gutter-sm">
        <q-btn
          color="primary"
          to="/play/disk-flipping"
          label="Open Disk Flipping"
        />
        <q-btn flat to="/" label="Return home" />
      </div>
    </section>
  </q-page>
</template>

<style scoped>
.disk-flipping-play {
  max-width: 1120px;
  margin: 0 auto;
}

.pixi-mount {
  width: min(80vw, 640px);
  aspect-ratio: 1;
  min-height: 240px;
  overflow: hidden;
}

.game-summary {
  min-width: 16rem;
}

.game-summary > div {
  display: grid;
  grid-template-columns: 8rem 1fr;
  gap: 1rem;
  margin-bottom: 0.5rem;
}

.game-summary dt {
  font-weight: 600;
}

.game-summary dd {
  margin: 0;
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
