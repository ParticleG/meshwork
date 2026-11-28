<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch
} from "vue";
import { useI18n } from "vue-i18n";
import type { Control } from "../../input/types";
import type { Cell, ImageRef, Scene } from "../../runtime/platform";
import { pointerlessClick } from "./play-input";
import { neighborCell } from "./scene-controls";
import { boardArea, drawCells, sceneAnimates } from "./scene-presentation";

const props = defineProps<{
  scene: Scene;
  interactive: boolean;
  blocked: boolean;
  resolveAsset: (image: ImageRef) => string | undefined;
  /** The binding shown on each action's button, by action id. */
  hints: ReadonlyMap<string, string>;
  /** Whether the input profile binds a control; bound arrow keys never move between cells. */
  isBound: (control: Control) => boolean;
  /** The board interprets touches itself (gestures are bound), so it never scrolls the page. */
  touchSurface?: boolean;
  /** Leaves room below the board for on-screen controls. */
  compact?: boolean;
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

const area = computed(() => boardArea(props.scene));
const frameCells = shallowRef<Cell[] | null>(null);
const motionMs = ref(120);
const drawn = computed<ReturnType<typeof drawCells>>(previous =>
  drawCells(
    frameCells.value ?? props.scene.cells,
    props.scene.width,
    props.scene.height,
    props.resolveAsset,
    previous
  )
);
const root = shallowRef<HTMLElement | null>(null);
const grid = shallowRef<HTMLDivElement | null>(null);
const activeCell = ref(0);
const tabCell = computed(() => Math.min(activeCell.value, area.value - 1));

watch(
  () => props.scene,
  (scene, _, onCleanup) => {
    const frames = sceneAnimates(scene) ? scene.frames : undefined;
    let timer: number | undefined;
    function showFrame(index: number): void {
      const frame = frames?.[index];
      if (!frame) {
        frameCells.value = null;
        motionMs.value = 120;
        emit("animating", false);
        return;
      }
      frameCells.value = frame.cells;
      motionMs.value = frame.duration;
      timer = window.setTimeout(() => showFrame(index + 1), frame.duration);
    }
    if (frames) emit("animating", true);
    showFrame(0);
    onCleanup(() => window.clearTimeout(timer));
  },
  { immediate: true }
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

/** Arrow keys move between cells unless the profile binds them; bound keys reach the application. */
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
  if (next === undefined || props.isBound({ device: "key", code: event.code }))
    return;
  event.preventDefault();
  focusCell(next);
}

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
  focusCell(tabCell.value);
});
onBeforeUnmount(() => page.abort());

defineExpose({ root, grid });
</script>

<template>
  <section ref="root" class="meshwork-stack" @keydown="keydown">
    <p
      class="scene-status text-subtitle1 q-mb-none meshwork-wrap"
      role="status"
      >{{ scene.status }}</p
    >
    <template v-if="area > 0">
      <div
        ref="grid"
        class="scene-grid"
        :class="{
          'scene-grid--compact': compact,
          'meshwork-touch-surface': touchSurface
        }"
        :aria-label="t('game.board')"
        :aria-describedby="interactive ? 'scene-keyboard-help' : undefined"
        role="group"
        :style="{
          '--columns': scene.width,
          '--rows': scene.height,
          '--motion': `${motionMs}ms`
        }"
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
        <div
          class="scene-tiles"
          :aria-hidden="interactive ? 'true' : undefined"
        >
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
      <template v-if="interactive">
        <slot />
        <div
          v-if="scene.actions.length > 0"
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
          class="text-caption meshwork-help q-mb-none"
          >{{ t("game.keyboardHint") }}</p
        >
      </template>
    </template>
    <p v-else class="meshwork-status meshwork-status--error" role="alert">{{
      t("game.invalidScene")
    }}</p>
  </section>
</template>

<style scoped>
.scene-grid {
  --board-height: 72vh;
  position: relative;
  container-type: inline-size;
  inline-size: min(
    100%,
    calc(var(--columns) * 3rem),
    calc(var(--board-height) * var(--columns) / var(--rows))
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

.scene-grid--compact {
  --board-height: 48vh;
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

.scene-status {
  white-space: pre-line;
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
