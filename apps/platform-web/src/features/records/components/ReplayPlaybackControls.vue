<script setup lang="ts">
import { computed, onBeforeUnmount, shallowRef, watch } from "vue";
import type {
  ReplayPlaybackController,
  ReplayPlaybackView
} from "../replay-playback";

const props = defineProps<{
  playback: ReplayPlaybackController;
  disabled?: boolean;
}>();
const view = shallowRef<ReplayPlaybackView>(props.playback.view);
let unsubscribe: (() => void) | null = null;
watch(
  () => props.playback,
  playback => {
    unsubscribe?.();
    unsubscribe = playback.subscribe(next => {
      view.value = next;
    });
  },
  { immediate: true }
);
onBeforeUnmount(() => unsubscribe?.());
const progress = computed(() =>
  view.value.total === 0 ? 1 : view.value.index / view.value.total
);
const label = computed(() => {
  if (view.value.status === "completed") return "Replay complete";
  if (view.value.status === "playing") return "Playing replay";
  if (view.value.status === "error") return "Replay stopped";
  return "Replay paused";
});

function togglePlayback(): void {
  if (view.value.status === "playing") props.playback.pause();
  else props.playback.play();
}
</script>

<template>
  <section class="q-mb-md" aria-label="Replay playback">
    <div class="row items-center q-gutter-sm q-mb-sm">
      <q-btn
        outline
        :label="view.status === 'playing' ? 'Pause replay' : 'Play replay'"
        :disable="
          disabled || view.status === 'completed' || view.status === 'error'
        "
        @click="togglePlayback"
      />
      <q-btn
        flat
        label="Restart replay"
        :disable="disabled"
        @click="playback.restart()"
      />
      <span role="status" aria-live="polite">
        {{ label }} · {{ view.index }} / {{ view.total }} recorded inputs
      </span>
    </div>
    <q-linear-progress
      :value="progress"
      rounded
      color="primary"
      aria-label="Replay progress"
      :aria-valuenow="Math.round(progress * 100)"
      :aria-valuemin="0"
      :aria-valuemax="100"
    />
    <p class="text-caption q-mb-none">
      Read-only playback. Commands and logical ticks follow the verified record.
    </p>
    <p v-if="view.error" class="text-negative q-mb-none" role="alert">
      {{ view.error }}
    </p>
  </section>
</template>
