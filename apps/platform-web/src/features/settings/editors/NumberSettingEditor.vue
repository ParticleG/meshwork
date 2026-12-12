<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { StoredSettingValue } from "../../../runtime/platform";
import {
  numberStep,
  readNumberInput,
  snapNumber,
  type NumericSetting
} from "../setting-values";

const props = defineProps<{
  spec: NumericSetting;
  value: StoredSettingValue;
  readonly: boolean;
  labelledby: string;
  describedby?: string | undefined;
}>();
const emit = defineEmits<{ update: [value: number] }>();
const { t } = useI18n();
const current = computed(() =>
  typeof props.value === "number" ? props.value : props.spec.default
);
const step = computed(() => numberStep(props.spec));
/** The typed text; it stays as typed while it means the current value. */
const text = ref(String(current.value));
/** The slider position, which follows a drag before it is released. */
const position = ref(current.value);
const typed = computed(() => readNumberInput(props.spec, text.value));
const problem = computed(() =>
  "problem" in typed.value
    ? t(`settings.number.${typed.value.problem}`, {
        minimum: props.spec.minimum,
        maximum: props.spec.maximum,
        step: step.value
      })
    : undefined
);
const unit = computed(() =>
  props.spec.unit === undefined ? "" : ` ${props.spec.unit}`
);

watch(current, value => {
  position.value = value;
  const shown = readNumberInput(props.spec, text.value);
  if (!("value" in shown) || shown.value !== value) text.value = String(value);
});

function type(input: string | number | null): void {
  text.value = input === null ? "" : String(input);
  const result = readNumberInput(props.spec, text.value);
  if ("value" in result && result.value !== current.value)
    emit("update", result.value);
}
function slide(input: number | null): void {
  if (input === null) return;
  position.value = snapNumber(props.spec, input);
  text.value = String(position.value);
}
function release(input: number | null): void {
  if (input === null) return;
  const value = snapNumber(props.spec, input);
  if (value !== current.value) emit("update", value);
}
</script>

<template>
  <div class="row items-center q-col-gutter-md">
    <div class="col-12 col-sm">
      <q-slider
        :model-value="position"
        :min="spec.minimum"
        :max="spec.maximum"
        :step="step"
        :disable="readonly"
        label
        :label-value="`${position}${unit}`"
        :aria-labelledby="labelledby"
        :aria-describedby="describedby"
        @update:model-value="slide"
        @change="release"
      />
    </div>
    <div class="col-12 col-sm-4">
      <q-input
        :model-value="text"
        type="number"
        outlined
        dense
        :min="spec.minimum"
        :max="spec.maximum"
        :step="spec.step ?? (spec.type === 'integer' ? 1 : 'any')"
        :suffix="spec.unit"
        :readonly="readonly"
        :error="problem !== undefined"
        :error-message="problem"
        :aria-labelledby="labelledby"
        :aria-describedby="describedby"
        @update:model-value="type"
      />
    </div>
  </div>
</template>
