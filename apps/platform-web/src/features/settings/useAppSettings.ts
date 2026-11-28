import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import { useI18n } from "vue-i18n";
import {
  applicationGraph,
  listPackages,
  PLATFORM_SETTINGS_LAYER,
  readAppSettings,
  resolveSettings,
  writeAppSettings,
  type AppSettings,
  type ValidatedNmeshPackage
} from "../../runtime/platform";
import { emptyAppSettings, type SettingsUpdate } from "./app-settings";

/**
 * The settings of one installed application version: its package graph and
 * the application's stored document. Changes show at once and are written in
 * order, each applied to the latest stored document, so concurrent writes
 * (a running game remembering new actions) are kept. Without a version, only
 * the installed versions are listed.
 */
export function useAppSettings(application: string, version: string) {
  const { t } = useI18n();
  const graph = shallowRef<readonly ValidatedNmeshPackage[]>([]);
  const stored = shallowRef<AppSettings>(emptyAppSettings(application));
  const versions = shallowRef<readonly ValidatedNmeshPackage[]>([]);
  const loading = ref(true);
  const saving = ref(false);
  const error = ref<string | null>(null);
  const root = computed(() =>
    graph.value.find(
      ({ manifest: { package: pkg } }) =>
        pkg.id === application && pkg.version === version
    )
  );
  const snapshot = computed(() =>
    resolveSettings(graph.value, PLATFORM_SETTINGS_LAYER, stored.value.values)
  );
  let pending: SettingsUpdate[] = [];
  let flushing = false;
  let disposed = false;

  async function load(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
      if (!version) {
        const installed = await listPackages();
        if (disposed) return;
        versions.value = installed.filter(
          ({ manifest: { package: pkg } }) =>
            pkg.kind === "application" && pkg.id === application
        );
        return;
      }
      const [packages, settings] = await Promise.all([
        applicationGraph(application, version),
        readAppSettings(application)
      ]);
      if (disposed) return;
      graph.value = packages;
      stored.value = settings ?? emptyAppSettings(application);
    } catch (cause) {
      if (!disposed)
        error.value =
          cause instanceof Error ? cause.message : t("settings.loadError");
    } finally {
      loading.value = false;
    }
  }

  async function flush(): Promise<void> {
    if (flushing) return;
    flushing = true;
    saving.value = true;
    try {
      while (pending.length > 0) {
        const batch = pending;
        pending = [];
        const latest =
          (await readAppSettings(application)) ?? emptyAppSettings(application);
        const next = batch.reduce((current, update) => update(current), latest);
        await writeAppSettings(next);
        // Later changes are already shown; they land with the next write.
        if (pending.length === 0 && !disposed) stored.value = next;
      }
    } catch (cause) {
      pending = [];
      if (!disposed) {
        error.value =
          cause instanceof Error ? cause.message : t("settings.saveError");
        stored.value =
          (await readAppSettings(application).catch(() => undefined)) ??
          stored.value;
      }
    } finally {
      flushing = false;
      saving.value = false;
    }
  }

  /** Shows a change at once and stores it; `update` must not mutate its argument. */
  function change(update: SettingsUpdate): void {
    error.value = null;
    stored.value = update(stored.value);
    pending.push(update);
    void flush();
  }

  onMounted(load);
  // Queued writes still complete after the page is left.
  onBeforeUnmount(() => {
    disposed = true;
  });

  return {
    graph,
    stored,
    versions,
    root,
    snapshot,
    loading,
    saving,
    error,
    load,
    change
  };
}
