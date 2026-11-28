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
    <q-btn
      v-for="control in controls"
      :key="control.id"
      class="absolute"
      :style="{
        left: `${control.x}%`,
        top: `${control.y}%`,
        width: `${control.width}%`,
        height: `${control.height}%`,
        minHeight: 0
      }"
      color="primary"
      :outline="!pressed.has(control.id)"
      :unelevated="pressed.has(control.id)"
      no-caps
      dense
      :ripple="false"
      tabindex="-1"
      :label="control.label"
      @click="pointerlessClick($event) && emit('activate', control.id)"
    />
  </div>
</template>
