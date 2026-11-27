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
import {
  listPackages,
  listRecords,
  openRecord,
  startGame,
  type GameSession,
  type Grants,
  type ImageRef,
  type Input,
  type Scene,
  type StoredRecord,
  type ValidatedNmeshPackage
} from "../../runtime/platform";
import { readLaunchSeed } from "../../router/platform-paths";
import { selectGrants } from "./permissions";

export type SessionTarget =
  | { kind: "application"; id: string; version: string; seed: unknown }
  | { kind: "save" | "replay"; id: string };

const REPLAY_STEP_MS = 500;

export function useGameSession(target: SessionTarget) {
  const { t } = useI18n();
  const replay = target.kind === "replay";
  const requestedSeed =
    target.kind === "application" ? readLaunchSeed(target.seed) : undefined;
  const item = shallowRef<ValidatedNmeshPackage | null>(null);
  const record = shallowRef<StoredRecord | null>(null);
  const session = shallowRef<GameSession | null>(null);
  const scene = shallowRef<Scene | null>(null);
  const loading = ref(true);
  const ready = ref(false);
  const opening = ref(false);
  const operating = ref(false);
  const animating = ref(false);
  const failed = ref(false);
  const visible = ref(false);
  const playing = ref(false);
  const error = ref<string | null>(null);
  const notice = ref<string | null>(null);
  const position = ref(0);
  const length = ref(0);
  let disposed = false;
  let replayDeadline = 0;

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
    () => operating.value || failed.value || animating.value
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
  }

  function updateVisibility(): void {
    const active = document.visibilityState === "visible";
    if (active && !visible.value)
      replayDeadline = performance.now() + REPLAY_STEP_MS;
    visible.value = active;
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
      if (replay && position.value < length.value) {
        replayDeadline = performance.now() + REPLAY_STEP_MS;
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
      }
      ready.value = true;
      if (!needsConsent.value) await launch();
    } catch (cause) {
      if (!disposed)
        error.value =
          cause instanceof Error ? cause.message : t("game.openError");
    } finally {
      loading.value = false;
    }
  }

  async function run(
    operation: (current: GameSession) => Promise<void>,
    stopOnError: boolean
  ): Promise<boolean> {
    const current = session.value;
    if (!current || blocked.value) return false;
    operating.value = true;
    try {
      await operation(current);
      if (current !== session.value) return false;
      snapshot(current);
      return true;
    } catch (cause) {
      if (current === session.value) {
        if (stopOnError) {
          failed.value = true;
          playing.value = false;
        }
        error.value =
          cause instanceof Error ? cause.message : t("game.operationError");
      }
      return false;
    } finally {
      operating.value = false;
    }
  }

  async function sendInput(input: Input): Promise<void> {
    if (session.value?.mode === "live" && input.type !== "effect") {
      await run(current => current.input(input), true);
    }
  }

  async function save(kind: StoredRecord["kind"]): Promise<void> {
    if (session.value?.mode !== "live" || blocked.value) return;
    error.value = null;
    notice.value = null;
    if (await run(current => current.save(kind), false)) {
      notice.value = t(kind === "save" ? "game.saved" : "game.replaySaved");
    }
  }

  async function advance(): Promise<void> {
    if (canStep.value) await run(current => current.next(), true);
    if (position.value >= length.value) playing.value = false;
  }

  function togglePlayback(): void {
    if (playing.value) playing.value = false;
    else if (canStep.value) {
      replayDeadline = performance.now() + REPLAY_STEP_MS;
      playing.value = true;
    }
  }

  function step(): void {
    playing.value = false;
    void advance();
  }

  function close(): void {
    const current = session.value;
    session.value = null;
    scene.value = null;
    animating.value = false;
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

  // Stable cadence: a busy render or request can skip a tick, but never sends a backlog.
  const liveInterval = computed(() =>
    visible.value && !failed.value && session.value?.mode === "live"
      ? scene.value?.tickMs
      : undefined
  );
  watch(liveInterval, (interval, _, onCleanup) => {
    if (interval === undefined || !Number.isFinite(interval) || interval < 16)
      return;
    const handle = window.setInterval(
      () => void sendInput({ type: "tick" }),
      interval
    );
    onCleanup(() => window.clearInterval(handle));
  });

  // Playback consumes recorded inputs only, after the prior scene's frames have completed.
  watchEffect(
    onCleanup => {
      if (!playing.value || !visible.value || !canStep.value) return;
      const handle = window.setTimeout(
        () => {
          replayDeadline = performance.now() + REPLAY_STEP_MS;
          void advance();
        },
        Math.max(0, replayDeadline - performance.now())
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
    loading,
    ready,
    opening,
    blocked,
    operating,
    animating,
    error,
    notice,
    position,
    length,
    playing,
    canStep,
    load,
    launch,
    sendInput,
    save,
    togglePlayback,
    step,
    restartReplay,
    resolveAsset
  };
}
