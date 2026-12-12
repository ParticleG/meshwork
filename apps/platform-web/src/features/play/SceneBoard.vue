<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  shallowRef,
  useTemplateRef,
  watch
} from "vue";
import { useI18n } from "vue-i18n";
import type { Control } from "../../input/types";
import type { ImageRef, Scene } from "../../runtime/platform";
import { pointerlessClick } from "./play-input";
import SceneGrid from "./SceneGrid.vue";

const props = defineProps<{
  scene: Scene;
  interactive: boolean;
  paused: boolean;
  blocked: boolean;
  resolveAsset: (image: ImageRef) => string | undefined;
  /** The binding shown on each action's button, by action id. */
  hints: ReadonlyMap<string, string>;
  /** Whether the input profile binds a control; bound arrow keys never move between cells. */
  isBound: (control: Control) => boolean;
  /** The board interprets touches itself (gestures are bound), so it never scrolls the page. */
  touchSurface?: boolean;
  /** Fit the board in the remaining viewport rather than sizing the page from its content. */
  immersive?: boolean;
  /** The floating controls replace the separate row of action buttons. */
  touchControls?: boolean;
}>();
const emit = defineEmits<{
  cell: [x: number, y: number];
  /** An on-screen action button is held by `holder` (one per pointer). */
  press: [action: string, holder: string];
  release: [action: string, holder: string];
  /** A keyboard or assistive activation: a press and its release at once. */
  activate: [action: string];
  animating: [animating: boolean];
}>();
const { t } = useI18n();

const root = shallowRef<HTMLElement | null>(null);
const board = useTemplateRef<InstanceType<typeof SceneGrid>>("board");
const grid = computed(() => board.value?.grid ?? null);

// Restore keyboard and gamepad input after the overlay or toolbar loses focus.
watch(
  [() => props.immersive, () => props.paused],
  () => {
    if (!props.paused) board.value?.focusActiveCell();
  },
  { flush: "post" }
);

/** Action buttons held by pointers, by pointer id: each pointer holds its button until it lifts. */
const holding = new Map<number, string>();
const page = new AbortController();

function letGo(event: PointerEvent): void {
  const action = holding.get(event.pointerId);
  if (action === undefined) return;
  holding.delete(event.pointerId);
  emit("release", action, `pointer:${event.pointerId}`);
}

function holdAction(action: string, event: PointerEvent): void {
  if (event.button !== 0) return;
  // A pointer that never reported lifting starts over.
  letGo(event);
  try {
    if (event.currentTarget instanceof Element)
      event.currentTarget.setPointerCapture(event.pointerId);
  } catch {
    // The pointer is gone already; its release arrives uncaptured.
  }
  holding.set(event.pointerId, action);
  emit("press", action, `pointer:${event.pointerId}`);
}

onMounted(() => {
  if (!props.interactive) return;
  // Watched page-wide, since a button can leave the scene while a pointer still holds it.
  for (const type of [
    "pointerup",
    "pointercancel",
    "lostpointercapture"
  ] as const)
    window.addEventListener(type, letGo, {
      capture: true,
      signal: page.signal
    });
});
onBeforeUnmount(() => page.abort());

defineExpose({ root, grid });
</script>

<template>
  <section
    ref="root"
    :inert="paused"
    class="meshwork-stack"
    :class="{ 'meshwork-board--immersive': immersive }"
  >
    <p
      class="scene-status text-subtitle1 q-mb-none meshwork-wrap"
      role="status"
      >{{ scene.status }}</p
    >
    <div
      class="meshwork-stage"
      :class="{
        'meshwork-stage--fitted': immersive,
        'flex flex-center': touchControls && !immersive
      }"
    >
      <SceneGrid
        ref="board"
        :scene="scene"
        :interactive="interactive"
        :paused="paused"
        :blocked="blocked"
        :resolve-asset="resolveAsset"
        :is-bound="isBound"
        :touch-surface="touchSurface"
        @cell="(x, y) => emit('cell', x, y)"
        @animating="emit('animating', $event)"
      />
      <slot v-if="interactive && grid" />
    </div>
    <template v-if="interactive && grid">
      <div
        v-if="!touchControls && scene.actions.length > 0"
        class="row items-center q-gutter-sm meshwork-touch-surface"
        :aria-label="t('game.actions')"
        role="group"
      >
        <q-btn
          v-for="(action, index) in scene.actions"
          :key="`${action.id}:${index}`"
          outline
          color="primary"
          no-caps
          :aria-disabled="blocked"
          @pointerdown="holdAction(action.id, $event)"
          @click="pointerlessClick($event) && emit('activate', action.id)"
        >
          {{ action.label }}
          <kbd v-if="hints.has(action.id)" class="q-ml-sm">{{
            hints.get(action.id)
          }}</kbd>
        </q-btn>
      </div>
      <p
        id="scene-keyboard-help"
        :class="
          immersive
            ? 'meshwork-visually-hidden'
            : 'text-caption meshwork-help q-mb-none'
        "
        >{{ t("game.keyboardHint") }}</p
      >
    </template>
  </section>
</template>

<style scoped>
.scene-status {
  white-space: pre-line;
}
</style>
