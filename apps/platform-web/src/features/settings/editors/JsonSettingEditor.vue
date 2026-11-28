<script setup lang="ts">
import { canonicalSerialize, type JsonValue } from "@meshwork/core";
import type { NmeshJsonSetting } from "@meshwork/package-format";
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { StoredSettingValue } from "../../../runtime/platform";
import { readJsonInput } from "../setting-values";

const props = defineProps<{
  spec: NmeshJsonSetting;
  value: StoredSettingValue;
  readonly: boolean;
  labelledby: string;
  describedby?: string | undefined;
}>();
const emit = defineEmits<{ update: [value: JsonValue] }>();
const { t } = useI18n();
/** Resolved values of a JSON setting are JSON. */
const current = computed(() => props.value as JsonValue);
const text = ref(JSON.stringify(current.value, null, 2));
const typed = computed(() => readJsonInput(props.spec, text.value));
const problem = computed(() => {
  const result = typed.value;
  if (!("problem" in result)) return undefined;
  return result.problem === "syntax"
    ? t("settings.json.syntax", { message: result.message })
    : t("settings.json.size", {
        bytes: result.bytes,
        maximum: props.spec.maxBytes
      });
});

watch(current, value => {
  const shown = readJsonInput(props.spec, text.value);
  if (
    !("value" in shown) ||
    canonicalSerialize(shown.value) !== canonicalSerialize(value)
  )
    text.value = JSON.stringify(value, null, 2);
});

function input(value: string | number | null): void {
  text.value = value === null ? "" : String(value);
  const result = readJsonInput(props.spec, text.value);
  if (
    "value" in result &&
    canonicalSerialize(result.value) !== canonicalSerialize(current.value)
  )
    emit("update", result.value);
}
</script>

<template>
  <q-input
    :model-value="text"
    type="textarea"
    autogrow
    outlined
    spellcheck="false"
    :readonly="readonly"
    :hint="t('settings.json.hint', { maximum: spec.maxBytes })"
    :error="problem !== undefined"
    :error-message="problem"
    :aria-labelledby="labelledby"
    :aria-describedby="describedby"
    @update:model-value="input"
  />
</template>
