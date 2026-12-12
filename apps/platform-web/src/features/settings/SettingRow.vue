<script setup lang="ts">
import { useId } from "vue";
import { useI18n } from "vue-i18n";
import type {
  NmeshSettingSpec,
  StoredSettingValue,
  ValidatedNmeshPackage
} from "../../runtime/platform";
import SettingValueEditor from "./SettingValueEditor.vue";

defineProps<{
  pkg: ValidatedNmeshPackage;
  spec: NmeshSettingSpec;
  value: StoredSettingValue;
  /** The user's own value is in effect, so resetting changes something. */
  customized?: boolean;
  /** The platform layer manages the key: it is shown read-only. */
  locked?: boolean;
  readonly?: boolean;
  /** Why the value cannot change here, shown under the description. */
  hint?: string | undefined;
  resettable?: boolean;
}>();
const emit = defineEmits<{ update: [value: StoredSettingValue]; reset: [] }>();
const { t } = useI18n();
const id = useId();
</script>

<template>
  <div class="q-py-md">
    <div class="row items-center q-gutter-sm">
      <span :id="`${id}-label`" class="text-subtitle1 text-weight-medium">{{
        spec.label
      }}</span>
      <q-badge
        v-if="spec.live"
        outline
        color="primary"
        :label="t('settings.live')"
      />
      <q-badge v-if="locked" color="grey-8" :label="t('settings.locked')" />
    </div>
    <p
      v-if="spec.description"
      :id="`${id}-description`"
      class="meshwork-help q-mb-sm"
      >{{ spec.description }}</p
    >
    <p v-if="locked" class="meshwork-help q-mb-sm">{{
      t("settings.lockedHint")
    }}</p>
    <p v-else-if="hint" class="meshwork-help q-mb-sm">{{ hint }}</p>
    <SettingValueEditor
      :pkg="pkg"
      :spec="spec"
      :value="value"
      :readonly="readonly || locked"
      :labelledby="`${id}-label`"
      :describedby="spec.description ? `${id}-description` : undefined"
      @update="emit('update', $event)"
    />
    <q-btn
      v-if="resettable && !locked"
      class="q-mt-xs"
      flat
      dense
      no-caps
      color="primary"
      icon="restart_alt"
      :disable="!customized"
      :label="t('settings.reset')"
      :aria-label="t('settings.resetSetting', { label: spec.label })"
      @click="emit('reset')"
    />
  </div>
</template>
