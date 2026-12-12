import { useQuasar } from "quasar";
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter } from "vue-router";

const BACK_WINDOW_MS = 2000;

/** Immersive layout is independent of the browser's native fullscreen state. */
export function useImmersivePlay(
  live: () => boolean,
  preferred: () => boolean,
  parent: string
) {
  const choice = ref<boolean>();
  const immersive = computed(() => live() && (choice.value ?? preferred()));
  const fullscreen = ref(false);
  const { t } = useI18n();
  const $q = useQuasar();
  const history = useRouter().options.history;
  let confirmUntil = 0;
  let dismiss: (() => void) | undefined;
  let leavingFullscreen = false;
  let disposed = false;

  function clearWarning(): void {
    confirmUntil = 0;
    dismiss?.();
    dismiss = undefined;
  }

  function warn(): void {
    clearWarning();
    confirmUntil = performance.now() + BACK_WINDOW_MS;
    dismiss = $q.notify({
      message: t("game.backAgain"),
      timeout: BACK_WINDOW_MS,
      group: false,
      classes: "no-pointer-events",
      attrs: { role: "status" }
    });
  }

  // Only a backward history traversal needs confirmation. Vue Router restores
  // the current entry when the guard cancels it, without adding a new entry.
  let goingBack = false;
  const stop = history.listen((_, __, info) => {
    goingBack = info.delta < 0;
  });
  function allowNavigation(): boolean {
    const back = goingBack;
    goingBack = false;
    if (!back || !live() || performance.now() < confirmUntil) return true;
    warn();
    return false;
  }
  onBeforeRouteLeave(allowNavigation);
  onBeforeRouteUpdate(allowNavigation);

  watch(
    immersive,
    (active, _, onCleanup) => {
      if (!active) return;
      const root = document.documentElement;
      root.classList.add("meshwork-play-locked");
      onCleanup(() => root.classList.remove("meshwork-play-locked"));
    },
    { flush: "sync" }
  );

  function syncFullscreen(): void {
    const wasFullscreen = fullscreen.value;
    fullscreen.value = document.fullscreenElement === document.documentElement;
    // Android may consume Back itself and send only fullscreenchange.
    if (wasFullscreen && !fullscreen.value && !leavingFullscreen) warn();
    leavingFullscreen = false;
  }

  function exitFullscreen(): void {
    if (document.fullscreenElement !== document.documentElement) return;
    leavingFullscreen = true;
    void document.exitFullscreen().catch(() => {
      leavingFullscreen = false;
    });
  }

  function enterFullscreen(): void {
    if (!document.fullscreenEnabled || document.fullscreenElement) return;
    // Keep Quasar's portaled menus and dialogs inside the fullscreen element.
    void document.documentElement.requestFullscreen().then(
      () => {
        if (disposed) exitFullscreen();
      },
      () => undefined // A denied request must not prevent play.
    );
  }

  function startPlay(): void {
    // A direct link has no in-app destination for a browser Back action.
    if (!history.state.back) {
      const current = history.location;
      history.replace(parent);
      history.push(current);
    }
    document.addEventListener("fullscreenchange", syncFullscreen);
    enterFullscreen();
  }

  function toggleFullscreen(): void {
    clearWarning();
    if (fullscreen.value) exitFullscreen();
    else enterFullscreen();
  }

  function toggleImmersive(): void {
    choice.value = !immersive.value;
  }

  onBeforeUnmount(() => {
    disposed = true;
    stop();
    clearWarning();
    document.removeEventListener("fullscreenchange", syncFullscreen);
    if (fullscreen.value) exitFullscreen();
  });

  return {
    immersive,
    toggleImmersive,
    fullscreen,
    startPlay,
    toggleFullscreen
  };
}
