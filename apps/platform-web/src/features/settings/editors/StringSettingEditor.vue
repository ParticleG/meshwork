<script setup lang="ts">
import type { NmeshStringSetting } from "@meshwork/package-format";
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { StoredSettingValue } from "../../../runtime/platform";
import { stringProblem } from "../setting-values";

const props = defineProps<{
  spec: NmeshStringSetting;
  value: StoredSettingValue;
  readonly: boolean;
  labelledby: string;
  describedby?: string | undefined;
}>();
const emit = defineEmits<{ update: [value: string] }>();
const { t } = useI18n();
const current = computed(() =>
  typeof props.value === "string" ? props.value : props.spec.default
);
const text = ref(current.value);
const problem = computed(() => {
  const kind = stringProblem(props.spec, text.value);
  return kind === undefined
    ? undefined
    : t(`settings.string.${kind}`, { maximum: props.spec.maxLength });
});

watch(current, value => {
  text.value = value;
});

function input(value: string | number | null): void {
  text.value = value === null ? "" : String(value);
  if (
    stringProblem(props.spec, text.value) === undefined &&
    text.value !== current.value
  )
    emit("update", text.value);
}
</script>

<template>
  <q-input
    :model-value="text"
    :type="spec.multiline ? 'textarea' : 'text'"
    :autogrow="spec.multiline === true"
    outlined
    counter
    :maxlength="spec.maxLength"
    :readonly="readonly"
    :hint="
      spec.pattern === undefined
        ? undefined
        : t('settings.string.format', { pattern: spec.pattern })
    "
    :error="problem !== undefined"
    :error-message="problem"
    :aria-labelledby="labelledby"
    :aria-describedby="describedby"
    @update:model-value="input"
  />
</template>
