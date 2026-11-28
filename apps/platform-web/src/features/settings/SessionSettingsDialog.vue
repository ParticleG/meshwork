<script setup lang="ts">
import { computed, shallowRef, useId, watch } from "vue";
import { useI18n } from "vue-i18n";
import type {
  HostSettingsChanges,
  PlatformSettingsLayer,
  SettingsSnapshot,
  StoredSettingValue,
  ValidatedNmeshPackage
} from "../../runtime/platform";
import { settingsTabs } from "./categories";
import { isLocked, sessionChanges } from "./setting-values";
import SettingRow from "./SettingRow.vue";

/**
 * The settings of a running game. Live settings are edited in a draft and
 * applied together as one `apply` event with only the changed, valid values;
 * launch-only and locked settings are shown read-only. Nothing is stored here.
 */
const props = defineProps<{
  modelValue: boolean;
  graph: readonly ValidatedNmeshPackage[];
  snapshot: SettingsSnapshot;
  locked?: PlatformSettingsLayer["locked"];
}>();
const emit = defineEmits<{
  "update:modelValue": [value: boolean];
  apply: [changes: HostSettingsChanges];
}>();
const { t } = useI18n();
const titleId = useId();
const draft = shallowRef<SettingsSnapshot>(props.snapshot);
const root = computed(
  () =>
    props.graph.findLast(pkg => pkg.manifest.package.kind === "application")
      ?.manifest.package.id ?? ""
);
const sections = computed(() => settingsTabs(props.graph, root.value, []));
const changes = computed(() =>
  sessionChanges(props.graph, props.snapshot, draft.value, props.locked)
);
const changed = computed(() => Object.keys(changes.value).length > 0);

watch(
  () => props.modelValue,
  open => {
    if (open) draft.value = props.snapshot;
  }
);

function edit(
  coordinate: string,
  key: string,
  value: StoredSettingValue
): void {
  draft.value = {
    ...draft.value,
    [coordinate]: { ...draft.value[coordinate], [key]: value }
  };
}

function apply(): void {
  if (changed.value) emit("apply", changes.value);
  emit("update:modelValue", false);
}
</script>

<template>
  <q-dialog
    :model-value="modelValue"
    :aria-labelledby="titleId"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <q-card class="meshwork-panel full-width">
      <q-card-section>
        <h2 :id="titleId" class="text-h6 q-my-none">{{
          t("settings.session.title")
        }}</h2>
        <p class="meshwork-help q-mb-none">{{
          t("settings.session.description")
        }}</p>
      </q-card-section>
      <q-separator />
      <q-card-section>
        <p v-if="sections.length === 0" class="q-mb-none">{{
          t("settings.empty")
        }}</p>
        <section
          v-for="section in sections"
          :key="section.category"
          class="q-mb-md"
        >
          <h3 class="text-subtitle1 text-weight-bold q-my-none">{{
            t(`settings.category.${section.category}`)
          }}</h3>
          <div
            v-for="group in section.packages"
            :key="group.coordinate"
            role="group"
            :aria-label="
              group.pkg.manifest.package.title ?? group.pkg.manifest.package.id
            "
          >
            <p class="meshwork-muted q-mb-none q-mt-sm meshwork-wrap">
              {{
                group.pkg.manifest.package.title ??
                group.pkg.manifest.package.id
              }}
              · <code>{{ group.coordinate }}</code>
            </p>
            <SettingRow
              v-for="{ key, spec } in group.settings"
              :key="key"
              :pkg="group.pkg"
              :spec="spec"
              :value="draft[group.coordinate]?.[key] ?? null"
              :locked="isLocked(locked, group.pkg.manifest.package.id, key)"
              :readonly="spec.live !== true"
              :hint="
                spec.live === true ? undefined : t('settings.session.nextGame')
              "
              @update="edit(group.coordinate, key, $event)"
            />
          </div>
        </section>
      </q-card-section>
      <q-separator />
      <q-card-actions align="right" class="q-pa-md">
        <q-btn
          flat
          no-caps
          :label="t('settings.cancel')"
          @click="emit('update:modelValue', false)"
        />
        <q-btn
          color="primary"
          no-caps
          :disable="!changed"
          :label="t('settings.session.apply')"
          @click="apply"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>
