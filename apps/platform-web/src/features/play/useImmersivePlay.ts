import { computed, ref, watch } from "vue";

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

      // Native fullscreen needs a user gesture. Use the document so Quasar's
      // portaled menu and settings dialog remain inside the fullscreen element.
      if (
        choice.value !== true ||
        !root.requestFullscreen ||
        document.fullscreenElement
      )
        return;
      let closed = false;
      function exitNative(): void {
        if (document.fullscreenElement === root)
          void document.exitFullscreen().catch(() => undefined);
      }
      function nativeChanged(): void {
        if (!document.fullscreenElement) choice.value = false;
      }
      document.addEventListener("fullscreenchange", nativeChanged);
      void root.requestFullscreen().then(
        () => {
          if (closed) exitNative();
        },
        () => undefined
      );
      onCleanup(() => {
        closed = true;
        document.removeEventListener("fullscreenchange", nativeChanged);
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
