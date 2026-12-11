import { onMounted, onUnmounted, ref, type InjectionKey } from "vue";
import { registerOfflineWorker } from "../boot/offline";

export const offlineUpdateKey: InjectionKey<
  ReturnType<typeof useOfflineUpdate>
> = Symbol("offlineUpdate");

/** Offer a reload without interrupting a session, even if another tab applies the update. */
export function useOfflineUpdate() {
  const state = ref<"current" | "available" | "applying">("current");
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  let applyUpdate: (() => void) | undefined;

  onMounted(async () => {
    const workers = navigator.serviceWorker;
    if (!window.isSecureContext || !workers) return;

    let controller = workers.controller;
    let registration: ServiceWorkerRegistration | undefined;
    let changed = false;
    let requested: ServiceWorker | null = null;
    let installing: ServiceWorker | null = null;

    function waiting(): ServiceWorker | null {
      const worker = registration?.waiting;
      // Skip the first install and a waiting worker that is being superseded.
      return registration?.active &&
        !registration.installing &&
        worker?.state === "installed"
        ? worker
        : null;
    }

    function sync(): void {
      if (requested?.state === "redundant") requested = null;
      state.value = requested
        ? "applying"
        : changed || waiting()
          ? "available"
          : "current";
    }

    workers.addEventListener(
      "controllerchange",
      () => {
        const next = workers.controller;
        if (!next || next === controller) return;
        changed ||= controller !== null;
        controller = next;
        if (requested) window.location.reload();
        else sync();
      },
      { signal }
    );

    const registered = await registerOfflineWorker();
    if (!registered || signal.aborted) return;

    const check = () => registered.update().catch(() => undefined);
    // A legacy worker may already be waiting without supporting SKIP_WAITING.
    await check();
    if (signal.aborted) return;
    registration = registered;

    function observe(): void {
      const worker = registration?.installing;
      if (worker && worker !== installing) {
        installing = worker;
        worker.addEventListener("statechange", sync, { signal });
      }
      sync();
    }

    applyUpdate = () => {
      if (requested) return;
      const worker = waiting();
      if (worker) {
        requested = worker;
        worker.addEventListener("statechange", sync, { signal });
        worker.postMessage({ type: "SKIP_WAITING" });
      } else if (changed) {
        window.location.reload();
      }
      sync();
    };

    registration.addEventListener("updatefound", observe, { signal });
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.visibilityState === "visible") void check();
      },
      { signal }
    );
    observe();
  });

  onUnmounted(() => lifecycle.abort());
  return { state, apply: () => applyUpdate?.() };
}
