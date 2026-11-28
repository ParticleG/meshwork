<script setup lang="ts">
import type { NmeshSettingCategory } from "@meshwork/package-format";
import { computed, ref, shallowRef, type Component } from "vue";
import { useI18n } from "vue-i18n";
import { packagePlayTarget, settingsPath } from "../../router/platform-paths";
import {
  checkStoredValue,
  PLATFORM_SETTINGS_LAYER,
  type NmeshSettingSpec,
  type StoredSettingValue,
  type ValidatedNmeshPackage
} from "../../runtime/platform";
import {
  removeUserValue,
  resetUserValues,
  setUserValue,
  userValue
} from "./app-settings";
import { settingsTabs, type SpecialEditorId } from "./categories";
import InputBindingsEditor from "./InputBindingsEditor.vue";
import { isLocked } from "./setting-values";
import SettingRow from "./SettingRow.vue";
import {
  applyImport,
  exportSettings,
  MAX_SETTINGS_FILE_BYTES,
  readSettingsFile,
  type ImportedSettings
} from "./settings-file";
import { useAppSettings } from "./useAppSettings";

/** Platform editors by id; each receives the application, its graph and its stored settings. */
const SPECIAL_COMPONENTS: Readonly<Record<SpecialEditorId, Component>> = {
  "input-bindings": InputBindingsEditor
};
/** Keeps an export link alive long enough for every browser to start the download. */
const EXPORT_URL_LIFETIME_MS = 40_000;

const props = defineProps<{ application: string; version: string }>();
const { t } = useI18n();
const {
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
} = useAppSettings(props.application, props.version);
const { locked } = PLATFORM_SETTINGS_LAYER;
const tabs = computed(() => settingsTabs(graph.value, props.application));
const chosenTab = ref<NmeshSettingCategory | null>(null);
const tab = computed(() => chosenTab.value ?? tabs.value[0]?.category);
const title = computed(
  () => root.value?.manifest.package.title ?? props.application
);
const picker = ref<HTMLInputElement | null>(null);
const importing = ref(false);
const fileError = ref<string | null>(null);
const imported = shallowRef<ImportedSettings | null>(null);
const resettingAll = ref(false);

function customized(
  pkg: ValidatedNmeshPackage,
  key: string,
  spec: NmeshSettingSpec
): boolean {
  const value = userValue(stored.value, pkg.manifest.package.id, key);
  return value !== undefined && checkStoredValue(pkg, spec, value);
}

/** Stores a value the user chose; only values valid for the declaring package are kept. */
function update(
  pkg: ValidatedNmeshPackage,
  key: string,
  spec: NmeshSettingSpec,
  value: StoredSettingValue
): void {
  const { id } = pkg.manifest.package;
  if (checkStoredValue(pkg, spec, value) && !isLocked(locked, id, key))
    change(current => setUserValue(current, id, key, value));
}

function resetAll(): void {
  resettingAll.value = false;
  const ids = graph.value.map(pkg => pkg.manifest.package.id);
  change(current => resetUserValues(current, ids, locked));
}

function exportFile(): void {
  const url = URL.createObjectURL(
    new Blob([exportSettings(stored.value)], { type: "application/json" })
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${
    props.application.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+/, "") ||
    "application"
  }-settings.json`;
  // Some browsers only follow links that are in the document.
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), EXPORT_URL_LIFETIME_MS);
}

async function importFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  // Choosing the same file again must fire `change` again.
  input.value = "";
  if (file === undefined) return;
  fileError.value = null;
  imported.value = null;
  if (file.size > MAX_SETTINGS_FILE_BYTES) {
    fileError.value = t("settings.file.tooLarge");
    return;
  }
  importing.value = true;
  try {
    const packages = graph.value;
    const result = await readSettingsFile(
      new Uint8Array(await file.arrayBuffer()),
      props.application,
      packages,
      locked
    );
    change(current => applyImport(current, result, packages, locked));
    imported.value = result;
  } catch (cause) {
    fileError.value =
      cause instanceof Error ? cause.message : t("settings.file.importError");
  } finally {
    importing.value = false;
  }
}
</script>

<template>
  <q-page padding>
    <main class="meshwork-page" aria-labelledby="settings-title">
      <nav class="row q-gutter-sm" :aria-label="t('settings.navigation')">
        <q-btn
          flat
          color="primary"
          no-caps
          to="/"
          icon="arrow_back"
          :label="t('settings.back')"
        />
        <q-btn
          v-if="root"
          flat
          color="primary"
          no-caps
          icon="play_arrow"
          :to="packagePlayTarget(root)"
          :label="t('settings.play')"
        />
      </nav>

      <p v-if="loading" class="meshwork-loading" role="status">{{
        t("settings.loading")
      }}</p>
      <p
        v-if="error !== null"
        class="meshwork-status meshwork-status--error"
        role="alert"
        >{{ error }}</p
      >

      <template v-if="!loading && !version && versions.length > 0">
        <h1 id="settings-title" class="text-h4 q-my-none meshwork-wrap">{{
          t("settings.chooseVersion", { application })
        }}</h1>
        <ul class="meshwork-fact-list">
          <li v-for="item in versions" :key="item.packageDigest">
            <router-link
              :to="
                settingsPath(
                  item.manifest.package.id,
                  item.manifest.package.version
                )
              "
              >{{ item.manifest.package.title ?? item.manifest.package.id }} ·
              {{ item.manifest.package.version }}</router-link
            >
          </li>
        </ul>
      </template>

      <template v-else-if="root">
        <header class="meshwork-page-heading">
          <div>
            <h1 id="settings-title" class="text-h3 q-my-none meshwork-wrap">{{
              t("settings.title", { title })
            }}</h1>
            <p class="meshwork-muted q-mb-sm">
              <code>{{ application }}</code> · {{ version }}
            </p>
            <p class="meshwork-lede q-mb-none">{{
              t("settings.description")
            }}</p>
          </div>
          <div class="row q-gutter-sm">
            <q-btn
              outline
              color="primary"
              no-caps
              icon="download"
              :label="t('settings.file.export')"
              @click="exportFile"
            />
            <q-btn
              outline
              color="primary"
              no-caps
              icon="upload"
              :loading="importing"
              :label="t('settings.file.import')"
              @click="picker?.click()"
            />
            <input
              ref="picker"
              type="file"
              class="hidden"
              accept="application/json,.json"
              @change="importFile"
            />
          </div>
        </header>

        <p class="meshwork-help q-my-none" role="status">{{
          t(saving ? "settings.saving" : "settings.saved")
        }}</p>
        <p
          v-if="fileError !== null"
          class="meshwork-status meshwork-status--error q-my-none"
          role="alert"
          >{{ fileError }}</p
        >
        <section
          v-if="imported"
          class="meshwork-status"
          role="status"
          :aria-label="t('settings.file.reportTitle')"
        >
          <p class="q-mb-none">{{
            t(
              imported.input
                ? "settings.file.importedWithInput"
                : "settings.file.imported",
              Object.values(imported.values).reduce(
                (total, values) => total + Object.keys(values).length,
                0
              )
            )
          }}</p>
          <template v-if="imported.skipped.length > 0">
            <p class="q-mt-sm q-mb-none">{{ t("settings.file.skipped") }}</p>
            <ul class="q-my-none">
              <li
                v-for="skip in imported.skipped"
                :key="`${skip.packageId}/${skip.key}`"
                class="meshwork-wrap"
              >
                <code>{{ skip.packageId }}</code> · <code>{{ skip.key }}</code
                >: {{ t(`settings.file.skip.${skip.reason}`) }}
              </li>
            </ul>
          </template>
        </section>

        <q-tabs
          :model-value="tab"
          align="left"
          no-caps
          outside-arrows
          mobile-arrows
          active-color="primary"
          indicator-color="primary"
          :aria-label="t('settings.categories')"
          @update:model-value="chosenTab = $event"
        >
          <q-tab
            v-for="entry in tabs"
            :key="entry.category"
            :name="entry.category"
            :label="t(`settings.category.${entry.category}`)"
          />
        </q-tabs>
        <q-tab-panels :model-value="tab" class="bg-transparent">
          <q-tab-panel
            v-for="entry in tabs"
            :key="entry.category"
            :name="entry.category"
            class="q-px-none"
          >
            <div class="meshwork-stack">
              <component
                :is="SPECIAL_COMPONENTS[editor]"
                v-for="editor in entry.special"
                :key="editor"
                :application="application"
                :version="version"
                :graph="graph"
                :settings="stored"
                @change="change"
              />
              <q-card
                v-for="group in entry.packages"
                :key="group.coordinate"
                flat
                bordered
                class="meshwork-panel"
              >
                <q-card-section>
                  <h2 class="text-h6 q-my-none meshwork-wrap">{{
                    group.pkg.manifest.package.title ??
                    group.pkg.manifest.package.id
                  }}</h2>
                  <p class="meshwork-muted q-mb-none">
                    <code>{{ group.pkg.manifest.package.id }}</code> ·
                    {{ group.pkg.manifest.package.version }}
                  </p>
                </q-card-section>
                <q-separator />
                <q-card-section class="q-py-none">
                  <template
                    v-for="({ key, spec }, index) in group.settings"
                    :key="key"
                  >
                    <q-separator v-if="index > 0" />
                    <SettingRow
                      :pkg="group.pkg"
                      :spec="spec"
                      :value="snapshot[group.coordinate]?.[key] ?? null"
                      :customized="customized(group.pkg, key, spec)"
                      :locked="
                        isLocked(locked, group.pkg.manifest.package.id, key)
                      "
                      resettable
                      @update="update(group.pkg, key, spec, $event)"
                      @reset="
                        change(current =>
                          removeUserValue(
                            current,
                            group.pkg.manifest.package.id,
                            key
                          )
                        )
                      "
                    />
                  </template>
                </q-card-section>
              </q-card>
            </div>
          </q-tab-panel>
        </q-tab-panels>

        <section class="meshwork-status" aria-labelledby="settings-reset-all">
          <h2 id="settings-reset-all" class="text-h6 q-my-none">{{
            t("settings.resetAll.title")
          }}</h2>
          <p class="q-mb-sm">{{ t("settings.resetAll.help") }}</p>
          <div v-if="resettingAll" class="q-gutter-sm">
            <q-btn
              color="negative"
              no-caps
              :label="t('settings.resetAll.confirm')"
              @click="resetAll"
            />
            <q-btn
              flat
              no-caps
              :label="t('settings.cancel')"
              @click="resettingAll = false"
            />
          </div>
          <q-btn
            v-else
            outline
            color="negative"
            no-caps
            :label="t('settings.resetAll.start')"
            @click="resettingAll = true"
          />
        </section>
      </template>

      <div v-else-if="!loading" class="q-gutter-sm">
        <h1 id="settings-title" class="text-h4 q-my-none">{{
          t("settings.notInstalled")
        }}</h1>
        <q-btn
          outline
          color="primary"
          no-caps
          :label="t('settings.retry')"
          @click="load"
        />
      </div>
    </main>
  </q-page>
</template>
