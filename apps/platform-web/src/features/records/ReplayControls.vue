<script setup lang="ts">
import { useI18n } from "vue-i18n";

defineProps<{
  position: number;
  length: number;
  playing: boolean;
  canStep: boolean;
  busy: boolean;
}>();

defineEmits<{
  toggle: [];
  step: [];
  restart: [];
}>();

const { t } = useI18n();
</script>

<template>
  <section
    class="meshwork-stack q-gutter-xs"
    aria-labelledby="replay-controls-title"
  >
    <div>
      <h2 id="replay-controls-title" class="text-h6 q-my-none">{{
        t("replay.controls")
      }}</h2>
      <p class="meshwork-help q-mb-sm">{{ t("replay.description") }}</p>
      <div class="row items-center q-gutter-sm">
        <q-btn
          color="primary"
          no-caps
          :label="t(playing ? 'replay.pause' : 'replay.play')"
          :icon="playing ? 'pause' : 'play_arrow'"
          :disable="!playing && !canStep"
          @click="$emit('toggle')"
        />
        <q-btn
          outline
          color="primary"
          no-caps
          :label="t('replay.step')"
          :disable="!canStep"
          @click="$emit('step')"
        />
        <q-btn
          flat
          color="primary"
          no-caps
          :label="t('replay.restart')"
          :disable="busy"
          @click="$emit('restart')"
        />
      </div>
    </div>
    <div>
      <p class="q-mb-none" role="status">
        {{ t("replay.progress", { position, length }) }}
        <span v-if="position === length"> · {{ t("replay.complete") }}</span>
      </p>
      <progress
        class="full-width"
        :aria-label="t('replay.progressLabel')"
        :value="length === 0 ? 1 : position"
        :max="length || 1"
      />
    </div>
  </section>
</template>
