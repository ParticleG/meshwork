import { computed, ref, watch } from "vue";

/** Events that carry the user activation native fullscreen needs. */
const GESTURES = ["pointerup", "keydown"] as const;

/** CSS provides the immersive viewport even on browsers without native fullscreen. */
export function useImmersivePlay(
  live: () => boolean,
  preferred: () => boolean
) {
  const choice = ref<boolean>();
  const immersive = computed(() => live() && (choice.value ?? preferred()));

  watch(
    immersive,
    (active, _, onCleanup) => {
      if (!active) return;
      const root = document.documentElement;
      root.classList.add("meshwork-play-locked");
      onCleanup(() => root.classList.remove("meshwork-play-locked"));

      // Use the document so Quasar's portaled menu and settings dialog remain
      // inside the fullscreen element.
      if (!root.requestFullscreen || document.fullscreenElement) return;
      const controller = new AbortController();
      const { signal } = controller;
      const gestures = new AbortController();
      function exitNative(): void {
        if (document.fullscreenElement === root)
          void document.exitFullscreen().catch(() => undefined);
      }
      function enterNative(): void {
        if (document.fullscreenElement) return;
        void root.requestFullscreen().then(
          () => {
            gestures.abort();
            if (signal.aborted) exitNative();
          },
          () => undefined // No activation yet, or not allowed here.
        );
      }
      document.addEventListener(
        "fullscreenchange",
        () => {
          if (document.fullscreenElement) return;
          // Leaving native fullscreen returns to the default and is not undone by the next touch.
          gestures.abort();
          choice.value = undefined;
        },
        { signal }
      );
      // Entered by default, there is no gesture yet: the first one inside the game provides it.
      for (const type of GESTURES)
        document.addEventListener(type, enterNative, {
          capture: true,
          signal: gestures.signal
        });
      if (choice.value === true) enterNative();
      onCleanup(() => {
        controller.abort();
        gestures.abort();
        exitNative();
      });
    },
    { flush: "sync" }
  );

  function toggleImmersive(): void {
    choice.value = !immersive.value;
  }
  return { immersive, toggleImmersive };
}
