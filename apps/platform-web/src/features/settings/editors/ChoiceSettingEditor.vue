<script setup lang="ts">
import type { NmeshChoiceSetting } from "@meshwork/package-format";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { StoredSettingValue } from "../../../runtime/platform";
import { isSingleChoice, toggleChoice } from "../setting-values";

/** More options than this use a select instead of radio buttons. */
const RADIO_OPTIONS = 6;

const props = defineProps<{
  spec: NmeshChoiceSetting;
  value: StoredSettingValue;
  readonly: boolean;
  labelledby: string;
  describedby?: string | undefined;
}>();
const emit = defineEmits<{ update: [value: string[]] }>();
const { t } = useI18n();
const selected = computed<readonly string[]>(() =>
  Array.isArray(props.value) &&
  props.value.every(item => typeof item === "string")
    ? (props.value as readonly string[])
    : props.spec.default
);
const single = computed(() => isSingleChoice(props.spec));
const options = computed(() =>
  props.spec.options.map(({ value, label }) => ({ value, label }))
);

function choose(value: unknown): void {
  if (typeof value === "string" && value !== selected.value[0])
    emit("update", [value]);
}
function toggle(value: string, checked: boolean): void {
  const next = toggleChoice(props.spec, selected.value, value, checked);
  if (next !== undefined) emit("update", next);
}
</script>

<template>
  <template v-if="single">
    <q-option-group
      v-if="spec.options.length <= RADIO_OPTIONS"
      :model-value="selected[0]"
      :options="options"
      type="radio"
      :disable="readonly"
      :aria-labelledby="labelledby"
      :aria-describedby="describedby"
      @update:model-value="choose"
    />
    <q-select
      v-else
      :model-value="selected[0]"
      :options="options"
      emit-value
      map-options
      outlined
      dense
      :label="spec.label"
      :readonly="readonly"
      :aria-describedby="describedby"
      @update:model-value="choose"
    />
  </template>
  <div
    v-else
    role="group"
    :aria-labelledby="labelledby"
    :aria-describedby="describedby"
  >
    <p class="meshwork-help q-mb-xs">{{
      t("settings.choice.count", {
        minimum: spec.minItems,
        maximum: spec.maxItems
      })
    }}</p>
    <div class="column">
      <q-checkbox
        v-for="option in spec.options"
        :key="option.value"
        :model-value="selected.includes(option.value)"
        :label="option.label"
        :disable="
          readonly ||
          toggleChoice(
            spec,
            selected,
            option.value,
            !selected.includes(option.value)
          ) === undefined
        "
        @update:model-value="toggle(option.value, $event === true)"
      />
    </div>
  </div>
</template>
