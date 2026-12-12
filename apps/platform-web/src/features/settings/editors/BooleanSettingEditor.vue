<script setup lang="ts">
import { useI18n } from "vue-i18n";
import type { StoredSettingValue } from "../../../runtime/platform";

defineProps<{
  value: StoredSettingValue;
  readonly: boolean;
  labelledby: string;
  describedby?: string | undefined;
}>();
const emit = defineEmits<{ update: [value: boolean] }>();
const { t } = useI18n();
</script>

<template>
  <q-toggle
    :model-value="value === true"
    :disable="readonly"
    :label="t(value === true ? 'settings.on' : 'settings.off')"
    :aria-labelledby="labelledby"
    :aria-describedby="describedby"
    @update:model-value="emit('update', $event === true)"
  />
</template>
