import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
  watchEffect
} from "vue";
import { useI18n } from "vue-i18n";
import { createActiveClock } from "../../input/clock";
import { createDispatcher } from "../../input/dispatcher";
import { readLaunchSeed } from "../../router/platform-paths";
import {
  applicationGraph,
  listPackages,
  listRecords,
  openRecord,
  PLATFORM_SETTINGS_LAYER,
  startGame,
  type GameSession,
  type Grants,
  type HostSettingsChanges,
  type ImageRef,
  type Scene,
  type SettingsSnapshot,
  type StoredRecord,
  type ValidatedNmeshPackage
} from "../../runtime/platform";
import { updateAppSettings } from "./app-settings";
import { selectGrants } from "./permissions";
import {
  acceptsInput,
  mergeSettingValues,
  replayDelay,
  settingChanges,
  wakeDelay,
  type LiveInput,
  type LiveSession,
  type ReplaySpeed
} from "./play-input";
import { sceneAnimates } from "./scene-presentation";
import { useSessionInput, type SessionElements } from "./useSessionInput";

export type SessionTarget =
  | { kind: "application"; id: string; version: string; seed: unknown }
  | { kind: "save" | "replay"; id: string };

export function useGameSession(
  target: SessionTarget,
  elements: SessionElements
) {
  const { t } = useI18n();
  const replay = target.kind === "replay";
  const requestedSeed =
    target.kind === "application" ? readLaunchSeed(target.seed) : undefined;
  const item = shallowRef<ValidatedNmeshPackage | null>(null);
  const record = shallowRef<StoredRecord | null>(null);
  const session = shallowRef<GameSession | null>(null);
  const live = shallowRef<LiveSession | null>(null);
  const scene = shallowRef<Scene | null>(null);
  const settings = shallowRef<SettingsSnapshot | null>(null);
  /** The running application's packages, for the in-game settings dialog. */
  const graph = shallowRef<readonly ValidatedNmeshPackage[] | null>(null);
  const loading = ref(true);
  const ready = ref(false);
  const opening = ref(false);
  /** A replay step is in flight. */
  const operating = ref(false);
  const saving = ref(false);
  const animating = ref(false);
  const failed = ref(false);
  const visible = ref(false);
  const paused = ref(false);
  const playing = ref(false);
  const speed = ref<ReplaySpeed>(1);
  const error = ref<string | null>(null);
  const notice = ref<string | null>(null);
  const position = ref(0);
  const length = ref(0);
  const lastAt = ref(0);
  const nextAt = ref<number | undefined>(undefined);
  /** Counts waiting wakes dropped as stale, so the current scene's wake is scheduled again. */
  const staleWakes = ref(0);
  let disposed = false;
  /** When playback began waiting for the next recorded input, in `performance.now()` time. */
  let replayFrom = 0;

  const input = useSessionInput({
    live,
    paused,
    scene,
    elements,
    onError: message => {
      error.value = message;
    }
  });

  const title = computed(
    () =>
      record.value?.title ??
      item.value?.manifest.package.title ??
      item.value?.manifest.package.id ??
      t(replay ? "replay.title" : "game.title")
  );
  const coordinate = computed(() => {
    if (record.value)
      return { id: record.value.packageId, version: record.value.version };
    return item.value?.manifest.package;
  });
  const permissions = computed(() =>
    replay ? undefined : item.value?.manifest.permissions
  );
  const seed = computed(() =>
    replay ? undefined : (session.value?.seed ?? requestedSeed ?? undefined)
  );
  const needsConsent = computed(() =>
    Boolean(permissions.value?.network?.length || permissions.value?.userData)
  );
  const blocked = computed(
    () => paused.value || operating.value || failed.value || animating.value
  );
  const canStep = computed(
    () =>
      Boolean(session.value) &&
      replay &&
      !blocked.value &&
      position.value < length.value
  );

  function snapshot(current: GameSession): void {
    scene.value = current.scene;
    position.value = current.position;
    length.value = current.length;
    lastAt.value = current.lastAt;
    nextAt.value = current.nextAt;
    settings.value = current.settings;
  }

  function updateVisibility(): void {
    const active = document.visibilityState === "visible";
    // Back on the page, playback waits for the whole gap again.
    if (active && !visible.value) replayFrom = performance.now();
    visible.value = active;
  }

  /** Puts an active clock and an input dispatcher in front of a live session. */
  function connect(current: GameSession): LiveSession {
    const dispatcher = createDispatcher<LiveInput>({
      async deliver(value) {
        await current.input(value);
        if (current !== session.value) return false;
        snapshot(current);
        return sceneAnimates(current.scene);
      },
      accepts(value) {
        const accepted = acceptsInput(current, value);
        if (!accepted && value.type === "tick") staleWakes.value++;
        return accepted;
      },
      onError(cause) {
        if (current !== session.value) return;
        failed.value = true;
        error.value =
          cause instanceof Error ? cause.message : t("game.operationError");
      }
    });
    return {
      session: current,
      clock: createActiveClock(current.lastAt),
      dispatcher
    };
  }

  async function loadGraph(): Promise<void> {
    const root = item.value?.manifest.package;
    if (!root || graph.value) return;
    try {
      const packages = await applicationGraph(root.id, root.version);
      if (!disposed) graph.value = packages;
    } catch (cause) {
      if (!disposed)
        error.value =
          cause instanceof Error
            ? cause.message
            : t("game.settingsUnavailable");
    }
  }

  async function open(grants: Grants): Promise<void> {
    if (
      !ready.value ||
      disposed ||
      opening.value ||
      session.value ||
      requestedSeed === null
    )
      return;
    opening.value = true;
    error.value = null;
    try {
      const opened =
        target.kind === "application"
          ? await startGame(
              target.id,
              target.version,
              requestedSeed ?? crypto.getRandomValues(new Uint32Array(1))[0]!,
              grants
            )
          : await openRecord(target.id, grants);
      if (disposed) {
        opened.close();
        return;
      }
      if (opened.mode !== (replay ? "replay" : "live")) {
        opened.close();
        throw new Error(t("game.wrongMode"));
      }
      failed.value = false;
      session.value = opened;
      snapshot(opened);
      if (opened.mode === "live") {
        live.value = connect(opened);
        void loadGraph();
      } else if (position.value < length.value) {
        replayFrom = performance.now();
        playing.value = true;
      }
    } catch (cause) {
      if (!disposed)
        error.value =
          cause instanceof Error ? cause.message : t("game.openError");
    } finally {
      opening.value = false;
    }
  }

  function launch(
    origins: readonly string[] = [],
    allowUserData = false
  ): Promise<void> {
    return open(selectGrants(permissions.value, origins, allowUserData));
  }

  async function load(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
      if (requestedSeed === null) throw new Error(t("game.invalidSeed"));
      if (target.kind !== "application") {
        const found = (await listRecords()).find(
          entry => entry.id === target.id && entry.kind === target.kind
        );
        if (disposed) return;
        if (!found) throw new Error(t("records.notFound"));
        if (found.incompatibility) throw new Error(found.incompatibility);
        record.value = found;
      }
      if (!replay) {
        const id = record.value?.packageId ?? target.id;
        const version =
          record.value?.version ??
          (target.kind === "application" ? target.version : "");
        const installed = await listPackages();
        if (disposed) return;
        item.value =
          installed.find(
            ({ manifest: { package: pkg } }) =>
              pkg.kind === "application" &&
              pkg.id === id &&
              pkg.version === version
          ) ?? null;
        if (!item.value) throw new Error(t("game.missingPackage"));
        // Bindings are per application, shared by its versions.
        await input.loadProfile(id);
        if (disposed) return;
      }
      ready.value = true;
      if (replay) await launch();
    } catch (cause) {
      if (!disposed)
        error.value =
          cause instanceof Error ? cause.message : t("game.openError");
    } finally {
      loading.value = false;
    }
  }

  function setPaused(value: boolean): void {
    const current = live.value;
    if (!current) return;
    current.clock.setPaused(value);
    paused.value = value;
    current.dispatcher.setPaused(value);
  }

  function sendCell(x: number, y: number): void {
    const current = live.value;
    if (current && !paused.value)
      current.dispatcher.push({ type: "cell", x, y, at: current.clock.now() });
  }

  async function save(kind: StoredRecord["kind"]): Promise<void> {
    const current = live.value;
    if (!current || saving.value || failed.value) return;
    saving.value = true;
    error.value = null;
    notice.value = null;
    try {
      // A paused save captures the last committed input, not a waiting wake.
      await current.dispatcher.run(() => current.session.save(kind));
      if (current === live.value)
        notice.value = t(kind === "save" ? "game.saved" : "game.replaySaved");
    } catch (cause) {
      if (current === live.value)
        error.value =
          cause instanceof Error ? cause.message : t("game.operationError");
    } finally {
      saving.value = false;
    }
  }

  /** Sends settings changed in the in-game dialog as one input and keeps them for later games. */
  function applySettings(changes: HostSettingsChanges): void {
    const current = live.value;
    const root = item.value?.manifest.package;
    const packages = graph.value;
    const changed = settingChanges(changes);
    if (!current || !root || !packages || !changed || failed.value) return;
    error.value = null;
    notice.value = null;
    if (
      !current.dispatcher.push({
        type: "settings",
        at: current.clock.now(),
        changes: changed
      })
    ) {
      error.value = t("game.settingsBusy");
      return;
    }
    notice.value = t("game.settingsApplied");
    updateAppSettings(root.id, stored => ({
      ...stored,
      values: mergeSettingValues(
        stored.values,
        changed,
        packages.map(({ manifest }) => manifest.package),
        PLATFORM_SETTINGS_LAYER.locked
      )
    })).catch(() => {
      if (!disposed) error.value = t("game.settingsSaveError");
    });
  }

  /** Mirrors the board's frame playback; a live dispatcher holds inputs back meanwhile. */
  function setAnimating(value: boolean): void {
    animating.value = value;
    live.value?.dispatcher.setAnimating(value);
  }

  async function advance(): Promise<void> {
    const current = session.value;
    if (!current || !canStep.value) return;
    operating.value = true;
    try {
      await current.next();
      if (current !== session.value) return;
      snapshot(current);
      replayFrom = performance.now();
    } catch (cause) {
      if (current === session.value) {
        failed.value = true;
        playing.value = false;
        error.value =
          cause instanceof Error ? cause.message : t("game.operationError");
      }
    } finally {
      operating.value = false;
    }
    if (position.value >= length.value) playing.value = false;
  }

  function togglePlayback(): void {
    if (playing.value) playing.value = false;
    else if (canStep.value) {
      replayFrom = performance.now();
      playing.value = true;
    }
  }

  function step(): void {
    playing.value = false;
    void advance();
  }

  function close(): void {
    const current = session.value;
    const connected = live.value;
    session.value = null;
    live.value = null;
    scene.value = null;
    settings.value = null;
    animating.value = false;
    connected?.dispatcher.dispose();
    connected?.clock.dispose();
    current?.close();
  }

  async function restartReplay(): Promise<void> {
    if (!replay || operating.value) return;
    playing.value = false;
    close();
    await launch();
  }

  function resolveAsset(image: ImageRef): string | undefined {
    return session.value?.assetUrl(image);
  }

  // A scene's wake arrives once active time reaches it. A newer scene replaces it, and a late
  // timer sends one tick, never a backlog.
  watch(
    [live, scene, lastAt, visible, paused, failed, staleWakes],
    ([current, shown, from, active, stopped, broken], _, onCleanup) => {
      if (!current || !shown || !active || stopped || broken) return;
      let timer: number | undefined;
      const wake = (): void => {
        const now = current.clock.now();
        const delay = wakeDelay(shown.wakeMs, from, now);
        if (delay === undefined) return;
        if (delay > 0) timer = window.setTimeout(wake, delay);
        else current.dispatcher.push({ type: "tick", at: now });
      };
      wake();
      onCleanup(() => window.clearTimeout(timer));
    }
  );

  // Playback follows the recorded pace, and never before the previous scene's frames complete.
  watchEffect(
    onCleanup => {
      if (!playing.value || !visible.value || !canStep.value) return;
      const delay = replayDelay(
        lastAt.value,
        nextAt.value ?? lastAt.value,
        speed.value
      );
      const handle = window.setTimeout(
        () => void advance(),
        Math.max(0, replayFrom + delay - performance.now())
      );
      onCleanup(() => window.clearTimeout(handle));
    },
    { flush: "post" }
  );

  onMounted(() => {
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    void load();
  });
  onBeforeUnmount(() => {
    disposed = true;
    document.removeEventListener("visibilitychange", updateVisibility);
    close();
  });

  return {
    replay,
    title,
    coordinate,
    seed,
    permissions,
    needsConsent,
    session,
    scene,
    settings,
    graph,
    lockedSettings: PLATFORM_SETTINGS_LAYER.locked,
    loading,
    ready,
    opening,
    paused,
    setPaused,
    blocked,
    operating,
    saving,
    failed,
    error,
    notice,
    position,
    length,
    playing,
    speed,
    canStep,
    profile: input.profile,
    hints: input.hints,
    touchPressed: input.touchPressed,
    coarsePointer: input.coarsePointer,
    touchVisible: input.touchVisible,
    touchSurface: input.touchSurface,
    motion: input.motion,
    motionNeeded: input.motionNeeded,
    consume: input.consume,
    load,
    launch,
    save,
    sendCell,
    applySettings,
    setAnimating,
    pressAction: input.pressAction,
    releaseAction: input.releaseAction,
    activateAction: input.activateAction,
    activateTouch: input.activateTouch,
    enableMotion: input.enableMotion,
    togglePlayback,
    step,
    restartReplay,
    resolveAsset
  };
}
