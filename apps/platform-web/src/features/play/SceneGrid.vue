<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { Control } from "../../input/types";
import type { ImageRef, Scene } from "../../runtime/platform";
import { neighborCell } from "./scene-controls";
import { boardArea, drawCells, sceneAnimates } from "./scene-presentation";

const props = defineProps<{
  scene: Scene;
  resolveAsset: (image: ImageRef) => string | undefined;
  interactive?: boolean;
  paused?: boolean;
  blocked?: boolean;
  isBound?: (control: Control) => boolean;
  touchSurface?: boolean;
}>();
const emit = defineEmits<{
  cell: [x: number, y: number];
  animating: [animating: boolean];
}>();
const { t } = useI18n();
const grid = shallowRef<HTMLDivElement | null>(null);
const area = computed(() => boardArea(props.scene));
const activeCell = ref(0);
const tabCell = computed(() => Math.min(activeCell.value, area.value - 1));
const frameIndex = ref(0);
const frame = computed(() =>
  sceneAnimates(props.scene)
    ? props.scene.frames?.[frameIndex.value]
    : undefined
);
const drawn = computed<ReturnType<typeof drawCells>>(previous =>
  drawCells(
    frame.value?.cells ?? props.scene.cells,
    props.scene.width,
    props.scene.height,
    props.resolveAsset,
    previous
  )
);

watch(
  () => props.scene,
  () => {
    frameIndex.value = 0;
  }
);

let remaining = 0;
watch(
  [frame, () => props.paused],
  ([current, paused], [previous], onCleanup) => {
    if (current !== previous) {
      remaining = current?.duration ?? 0;
      emit("animating", !!current);
    }
    if (!current || paused) return;
    const started = performance.now();
    const timer = window.setTimeout(() => frameIndex.value++, remaining);
    onCleanup(() => {
      window.clearTimeout(timer);
      remaining = Math.max(0, remaining - (performance.now() - started));
    });
  },
  { immediate: true }
);

// Freeze both CSS transitions and entry animations between frame boundaries.
watch(
  () => props.paused,
  (paused, _, onCleanup) => {
    if (!paused || !grid.value) return;
    const animations = grid.value.getAnimations({ subtree: true });
    for (const animation of animations) animation.pause();
    onCleanup(() => {
      for (const animation of animations) animation.play();
    });
  },
  { flush: "post" }
);

function cellLabel(index: number): string {
  const column = (index % props.scene.width) + 1;
  const row = Math.floor(index / props.scene.width) + 1;
  const label = drawn.value.labels.get(index);
  return label
    ? t("game.labelledCell", { column, row, label })
    : t("game.cell", { column, row });
}

function clickCell(index: number): void {
  if (!props.interactive || props.blocked) return;
  emit(
    "cell",
    index % props.scene.width,
    Math.floor(index / props.scene.width)
  );
}

function focusCell(index: number): void {
  grid.value
    ?.querySelector<HTMLButtonElement>(`[data-slot="${index}"]`)
    ?.focus({ preventScroll: true });
}

/** Bound arrows reach the application; unbound ones navigate between cells. */
function keydown(event: KeyboardEvent): void {
  if (
    !props.interactive ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.isComposing ||
    !(event.target instanceof HTMLElement) ||
    !event.target.hasAttribute("data-slot")
  )
    return;
  const next = neighborCell(
    event.key,
    tabCell.value,
    props.scene.width,
    props.scene.height
  );
  if (
    next === undefined ||
    props.isBound?.({ device: "key", code: event.code })
  )
    return;
  event.preventDefault();
  focusCell(next);
}

function focusActiveCell(): void {
  if (props.interactive) focusCell(tabCell.value);
}

onMounted(focusActiveCell);
defineExpose({ grid, focusActiveCell });
</script>

<template>
  <div
    v-if="area > 0"
    ref="grid"
    class="scene-grid"
    :class="{ 'meshwork-touch-surface': touchSurface }"
    :aria-label="t('game.board')"
    :aria-describedby="interactive ? 'scene-keyboard-help' : undefined"
    role="group"
    :style="{
      '--columns': scene.width,
      '--rows': scene.height,
      '--motion': `${frame?.duration ?? 120}ms`
    }"
    @keydown="keydown"
  >
    <div v-if="interactive" class="scene-slots">
      <button
        v-for="slot in area"
        :key="slot"
        type="button"
        class="scene-slot"
        :data-slot="slot - 1"
        :tabindex="tabCell === slot - 1 ? 0 : -1"
        :aria-label="cellLabel(slot - 1)"
        :aria-disabled="blocked"
        @focus="activeCell = slot - 1"
        @click="clickCell(slot - 1)"
      />
    </div>
    <div class="scene-tiles" :aria-hidden="interactive ? 'true' : undefined">
      <div
        v-for="tile in drawn.tiles"
        :key="tile.id"
        class="scene-tile"
        :class="{ 'scene-tile--entering': tile.entering }"
        :style="tile.style"
        :title="tile.label"
      >
        <div class="scene-face">
          <img
            v-if="tile.src"
            :src="tile.src"
            :alt="tile.label ?? tile.text ?? ''"
            draggable="false"
          />
          <span v-if="tile.text">{{ tile.text }}</span>
        </div>
      </div>
    </div>
  </div>
  <p v-else class="meshwork-status meshwork-status--error" role="alert">{{
    t("game.invalidScene")
  }}</p>
</template>

<style scoped>
.scene-grid {
  position: relative;
  container-type: inline-size;
  inline-size: min(
    100%,
    calc(var(--columns) * 3rem),
    calc(72vh * var(--columns) / var(--rows))
  );
  aspect-ratio: var(--columns) / var(--rows);
  border: 1px solid var(--meshwork-line);
  border-radius: var(--meshwork-radius-sm);
  background-color: var(--meshwork-surface-strong);
  background-image:
    linear-gradient(to right, var(--meshwork-line) 1px, transparent 1px),
    linear-gradient(to bottom, var(--meshwork-line) 1px, transparent 1px);
  background-size: calc(100% / var(--columns)) calc(100% / var(--rows));
}

/* Both play and the editor contain the same board in the stage's content box. */
.meshwork-stage--fitted > .scene-grid {
  inline-size: min(100cqw, calc(100cqh * var(--columns) / var(--rows)));
}

.scene-slots,
.scene-tiles {
  position: absolute;
  inset: 0;
}

.scene-slots {
  display: grid;
  grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
  grid-template-rows: repeat(var(--rows), minmax(0, 1fr));
}

.scene-slot {
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  touch-action: manipulation;
}

.scene-slot:hover {
  background-color: var(--meshwork-accent-soft);
}

.scene-slot:focus-visible {
  position: relative;
  z-index: 1;
  outline: 2px solid var(--meshwork-accent);
  outline-offset: -2px;
}

.scene-slot[aria-disabled="true"] {
  cursor: default;
}

.scene-tiles {
  overflow: hidden;
  pointer-events: none;
}

.scene-tile {
  position: absolute;
  inset: 0 auto auto 0;
  inline-size: calc(100% / var(--columns));
  block-size: calc(100% / var(--rows));
  padding: 1px;
  transform: translate(calc(var(--tile-x) * 100%), calc(var(--tile-y) * 100%));
  transition: transform var(--motion) ease-out;
}

.scene-tile--entering {
  animation: slide-in var(--motion) ease-out;
}

.scene-face {
  display: grid;
  height: 100%;
  place-items: center;
  overflow: hidden;
  border-radius: var(--meshwork-radius-sm);
  background-color: var(--tile-color, transparent);
  font-size: clamp(0.625rem, calc(58cqi / var(--columns)), 1.5rem);
  font-weight: 700;
  line-height: 1;
  text-align: center;
  white-space: pre-line;
  overflow-wrap: anywhere;
  text-shadow:
    0 0 1px white,
    0 0 2px white;
  user-select: none;
}

.scene-face > * {
  grid-area: 1 / 1;
  min-width: 0;
  min-height: 0;
}

.scene-face img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

@keyframes slide-in {
  from {
    transform: translate(
      calc(var(--tile-entry-x) * 100%),
      calc(var(--tile-entry-y) * 100%)
    );
  }
}

@media (prefers-reduced-motion: reduce) {
  .scene-tile {
    animation: none;
    transition: none;
  }
}
</style>
