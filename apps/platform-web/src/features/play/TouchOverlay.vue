<script setup lang="ts">
import { shallowRef } from "vue";
import { useI18n } from "vue-i18n";
import type { TouchControl } from "../../input/types";
import { pointerlessClick } from "./play-input";

defineProps<{
  /** The profile's layout, in percent of the overlay; later controls are drawn on top. */
  controls: readonly TouchControl[];
  /** Ids of the controls held right now. */
  pressed: ReadonlySet<string>;
}>();
const emit = defineEmits<{
  /** A keyboard or assistive activation of a control, which has no pointer to follow. */
  activate: [id: string];
}>();
const { t } = useI18n();
/** Pointers are tracked on this container by the touch device adapter. */
const container = shallowRef<HTMLDivElement | null>(null);

defineExpose({ container });
</script>

<template>
  <div
    ref="container"
    class="meshwork-touch-overlay meshwork-touch-surface"
    role="group"
    :aria-label="t('game.touchControls')"
  >
    <button
      v-for="control in controls"
      :key="control.id"
      type="button"
      class="meshwork-touch-control"
      :class="{ 'meshwork-touch-control--active': pressed.has(control.id) }"
      :aria-pressed="pressed.has(control.id)"
      :style="{
        '--portrait-x': `${control.portrait.x}%`,
        '--portrait-y': `${control.portrait.y}%`,
        '--portrait-width': `${control.portrait.width}%`,
        '--portrait-height': `${control.portrait.height}%`,
        '--landscape-x': `${control.landscape.x}%`,
        '--landscape-y': `${control.landscape.y}%`,
        '--landscape-width': `${control.landscape.width}%`,
        '--landscape-height': `${control.landscape.height}%`
      }"
      @click="pointerlessClick($event) && emit('activate', control.id)"
      >{{ control.label }}</button
    >
  </div>
</template>

<style scoped>
.meshwork-touch-control {
  left: var(--portrait-x);
  top: var(--portrait-y);
  width: var(--portrait-width);
  height: var(--portrait-height);
}

/* The adapter hit-tests this same box; a square stage uses portrait. */
@container (orientation: landscape) {
  .meshwork-touch-control {
    left: var(--landscape-x);
    top: var(--landscape-y);
    width: var(--landscape-width);
    height: var(--landscape-height);
  }
}
</style>
