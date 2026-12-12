<script setup lang="ts">
import type {
  NmeshSettingSpec,
  StoredSettingValue,
  ValidatedNmeshPackage
} from "../../runtime/platform";
import BlobSettingEditor from "./editors/BlobSettingEditor.vue";
import BooleanSettingEditor from "./editors/BooleanSettingEditor.vue";
import ChoiceSettingEditor from "./editors/ChoiceSettingEditor.vue";
import JsonSettingEditor from "./editors/JsonSettingEditor.vue";
import NumberSettingEditor from "./editors/NumberSettingEditor.vue";
import StringSettingEditor from "./editors/StringSettingEditor.vue";

/** The editor for one setting value; it emits only values valid for `spec`. */
defineProps<{
  pkg: ValidatedNmeshPackage;
  spec: NmeshSettingSpec;
  value: StoredSettingValue;
  readonly: boolean;
  labelledby: string;
  describedby?: string | undefined;
}>();
const emit = defineEmits<{ update: [value: StoredSettingValue] }>();
</script>

<template>
  <BooleanSettingEditor
    v-if="spec.type === 'boolean'"
    :value="value"
    :readonly="readonly"
    :labelledby="labelledby"
    :describedby="describedby"
    @update="emit('update', $event)"
  />
  <NumberSettingEditor
    v-else-if="spec.type === 'integer' || spec.type === 'number'"
    :spec="spec"
    :value="value"
    :readonly="readonly"
    :labelledby="labelledby"
    :describedby="describedby"
    @update="emit('update', $event)"
  />
  <StringSettingEditor
    v-else-if="spec.type === 'string'"
    :spec="spec"
    :value="value"
    :readonly="readonly"
    :labelledby="labelledby"
    :describedby="describedby"
    @update="emit('update', $event)"
  />
  <ChoiceSettingEditor
    v-else-if="spec.type === 'choice'"
    :spec="spec"
    :value="value"
    :readonly="readonly"
    :labelledby="labelledby"
    :describedby="describedby"
    @update="emit('update', $event)"
  />
  <JsonSettingEditor
    v-else-if="spec.type === 'json'"
    :spec="spec"
    :value="value"
    :readonly="readonly"
    :labelledby="labelledby"
    :describedby="describedby"
    @update="emit('update', $event)"
  />
  <BlobSettingEditor
    v-else
    :pkg="pkg"
    :spec="spec"
    :value="value"
    :readonly="readonly"
    :labelledby="labelledby"
    :describedby="describedby"
    @update="emit('update', $event)"
  />
</template>
