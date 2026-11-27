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
import type { Cell, ImageRef, Input, Scene } from "../../runtime/platform";
import {
  gamepadAction,
  keyboardAction,
  neighborCell,
  sampleGamepadButtons
} from "./scene-controls";
import { boardArea, drawCells } from "./scene-presentation";

const props = defineProps<{
  scene: Scene;
  interactive: boolean;
  blocked: boolean;
  resolveAsset: (image: ImageRef) => string | undefined;
}>();
const emit = defineEmits<{
  input: [input: Input];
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
const boardFocused = ref(false);
const windowFocused = ref(false);
const hasGamepadBindings = computed(() =>
  props.scene.actions.some(action => action.buttons?.length)
);

watch(
  () => props.scene,
  (scene, _, onCleanup) => {
    const frames = area.value === 0 ? undefined : scene.frames;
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
    if (frames?.length) emit("animating", true);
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
  emit("input", {
    type: "cell",
    x: index % props.scene.width,
    y: Math.floor(index / props.scene.width)
  });
}

function focusCell(index: number): void {
  grid.value
    ?.querySelector<HTMLButtonElement>(`[data-slot="${index}"]`)
    ?.focus({ preventScroll: true });
}

function keydown(event: KeyboardEvent): void {
  if (!props.interactive || event.defaultPrevented) return;
  const focusedCell =
    event.target instanceof HTMLElement &&
    event.target.hasAttribute("data-slot");
  if ((event.key === " " || event.key === "Enter") && !focusedCell) return;
  if (event.key === "Enter" && event.shiftKey) return;
  if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing)
    return;
  const next = focusedCell
    ? neighborCell(
        event.key,
        tabCell.value,
        props.scene.width,
        props.scene.height
      )
    : undefined;
  const action =
    event.shiftKey && next !== undefined
      ? undefined
      : keyboardAction(props.scene.actions, event);
  if (action) {
    event.preventDefault();
    if (!props.blocked) emit("input", { type: "action", id: action.id });
  } else if (next !== undefined) {
    event.preventDefault();
    focusCell(next);
  }
}

function leaveBoard(event: FocusEvent): void {
  boardFocused.value =
    event.relatedTarget instanceof Node &&
    (root.value?.contains(event.relatedTarget) ?? false);
}

function updateFocus(): void {
  windowFocused.value =
    document.hasFocus() && document.visibilityState === "visible";
}

watch(
  () =>
    props.interactive &&
    boardFocused.value &&
    windowFocused.value &&
    hasGamepadBindings.value,
  (polling, _, onCleanup) => {
    if (!polling || typeof navigator.getGamepads !== "function") return;
    let before = new Set<number>();
    let current = new Set<number>();
    let sampled = false;
    let handle = requestAnimationFrame(poll);
    function poll(): void {
      let pads: ReturnType<typeof navigator.getGamepads>;
      try {
        pads = navigator.getGamepads();
      } catch {
        return; // Browser policy may disable gamepad access.
      }
      sampleGamepadButtons(pads, current);
      if (sampled && !props.blocked) {
        const action = gamepadAction(props.scene.actions, current, before);
        if (action) emit("input", { type: "action", id: action.id });
      }
      sampled = true;
      const retained = before;
      before = current;
      current = retained;
      handle = requestAnimationFrame(poll);
    }
    onCleanup(() => cancelAnimationFrame(handle));
  }
);

onMounted(() => {
  if (!props.interactive) return;
  window.addEventListener("focus", updateFocus);
  window.addEventListener("blur", updateFocus);
  document.addEventListener("visibilitychange", updateFocus);
  updateFocus();
  focusCell(tabCell.value);
});
onBeforeUnmount(() => {
  window.removeEventListener("focus", updateFocus);
  window.removeEventListener("blur", updateFocus);
  document.removeEventListener("visibilitychange", updateFocus);
});
</script>

<template>
  <section
    ref="root"
    class="meshwork-stack"
    @focusin="boardFocused = true"
    @focusout="leaveBoard"
    @keydown="keydown"
  >
    <p
      class="scene-status text-subtitle1 q-mb-none meshwork-wrap"
      role="status"
      >{{ scene.status }}</p
    >
    <template v-if="area > 0">
      <div
        ref="grid"
        class="scene-grid"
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
        <div
          v-if="scene.actions.length > 0"
          class="row items-center q-gutter-sm"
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
            @click="
              !blocked && emit('input', { type: 'action', id: action.id })
            "
          >
            {{ action.label }}
            <kbd v-if="action.key ?? action.keys?.[0]" class="q-ml-sm">
              {{
                (action.key ?? action.keys?.[0]) === " "
                  ? "Space"
                  : (action.key ?? action.keys?.[0])
              }}
            </kbd>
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
