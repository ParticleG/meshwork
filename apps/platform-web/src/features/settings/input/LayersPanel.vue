<script setup lang="ts">
import { computed, ref, useId, watch } from "vue";
import { useI18n } from "vue-i18n";
import { MAX_LABEL_LENGTH } from "../../../input/profile";
import { MAX_LAYERS, type InputProfile } from "../../../input/types";
import {
  addLayer,
  readLabel,
  removeLayer,
  renameLayer
} from "../input-editing";

const props = defineProps<{ profile: InputProfile }>();
const emit = defineEmits<{ change: [profile: InputProfile] }>();
const { t } = useI18n();
const id = useId();
/** Names as typed; an invalid name is kept here and never stored. */
const names = ref<string[]>([...props.profile.layers]);
const removing = ref<number | null>(null);
const affected = computed(() => {
  const layer = removing.value;
  return layer === null
    ? 0
    : props.profile.bindings.filter(
        binding =>
          binding.layer === layer ||
          (binding.target.kind === "layer" && binding.target.layer === layer)
      ).length;
});

watch(
  () => props.profile.layers,
  layers => {
    names.value = [...layers];
  }
);

function rename(index: number, text: string | number | null): void {
  names.value[index] = text === null ? "" : String(text);
  const name = readLabel(names.value[index] ?? "");
  if (name !== undefined && name !== props.profile.layers[index])
    emit("change", renameLayer(props.profile, index, name));
}

function remove(): void {
  if (removing.value !== null)
    emit("change", removeLayer(props.profile, removing.value));
  removing.value = null;
}
</script>

<template>
  <q-card flat bordered class="meshwork-panel">
    <q-card-section>
      <h3 class="text-h6 q-my-none">{{ t("settings.input.layers.title") }}</h3>
      <p class="meshwork-help q-mb-none">{{
        t("settings.input.layers.help", { maximum: MAX_LAYERS })
      }}</p>
    </q-card-section>
    <q-card-section class="q-pt-none">
      <div
        v-for="(name, index) in profile.layers"
        :key="index"
        class="row items-start q-col-gutter-sm"
      >
        <div class="col">
          <q-input
            :model-value="names[index]"
            outlined
            dense
            :maxlength="MAX_LABEL_LENGTH"
            :label="
              index === 0
                ? t('settings.input.layers.base')
                : t('settings.input.layers.name', { number: index + 1 })
            "
            :error="readLabel(names[index] ?? '') === undefined"
            :error-message="t('settings.input.layers.invalid')"
            @update:model-value="rename(index, $event)"
          />
        </div>
        <div class="col-auto">
          <q-btn
            v-if="index > 0"
            flat
            round
            color="negative"
            icon="delete"
            :aria-label="t('settings.input.layers.remove', { layer: name })"
            @click="removing = index"
          />
        </div>
      </div>
      <section
        v-if="removing !== null"
        class="meshwork-status q-my-sm"
        :aria-labelledby="`${id}-remove`"
      >
        <p :id="`${id}-remove`" class="q-mb-sm">{{
          t("settings.input.layers.confirmRemove", {
            layer: profile.layers[removing] ?? "",
            count: affected
          })
        }}</p>
        <div class="q-gutter-sm">
          <q-btn
            color="negative"
            no-caps
            :label="t('settings.input.layers.removeConfirm')"
            @click="remove"
          />
          <q-btn
            flat
            no-caps
            :label="t('settings.cancel')"
            @click="removing = null"
          />
        </div>
      </section>
      <q-btn
        outline
        color="primary"
        no-caps
        icon="add"
        :disable="profile.layers.length >= MAX_LAYERS"
        :label="t('settings.input.layers.add')"
        @click="
          emit(
            'change',
            addLayer(
              profile,
              t('settings.input.layers.name', {
                number: profile.layers.length + 1
              })
            )
          )
        "
      />
    </q-card-section>
  </q-card>
</template>
