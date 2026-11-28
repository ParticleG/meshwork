<script setup lang="ts">
import { computed, ref, shallowRef, useId } from "vue";
import { useI18n } from "vue-i18n";
import { MAX_LABEL_LENGTH } from "../../../input/profile";
import {
  MAX_TOUCH_CONTROLS,
  type InputProfile,
  type TouchControl
} from "../../../input/types";
import {
  addTouchControl,
  fitTouchRect,
  readLabel,
  removeTouchControl,
  resizeTouchRect,
  updateTouchControl,
  type TouchRect
} from "../input-editing";

/**
 * Lays out the on-screen controls in a box shaped like the play overlay:
 * drag a control to move it, drag its corner to resize it, or use the arrow
 * keys (with Shift to resize) and the numeric fields.
 */
const props = defineProps<{ profile: InputProfile }>();
const emit = defineEmits<{ change: [profile: InputProfile] }>();
const { t } = useI18n();
const id = useId();
const RECT_FIELDS = ["x", "y", "width", "height"] as const;
const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1]
};
const overlay = ref<HTMLElement | null>(null);
const selected = ref<string | null>(null);
const removing = ref(false);
/** The control under a pointer: its placement follows the pointer until it lifts. */
const drag = shallowRef<{
  id: string;
  pointer: number;
  resize: boolean;
  x: number;
  y: number;
  start: TouchRect;
  rect: TouchRect;
} | null>(null);
const current = computed(() =>
  props.profile.touch.find(control => control.id === selected.value)
);
const uses = computed(() => {
  const control = current.value?.id;
  return props.profile.bindings.filter(({ chord }) =>
    chord.some(
      member => member.device === "touch" && member.control === control
    )
  ).length;
});

function placement(control: TouchControl): TouchRect {
  return drag.value?.id === control.id ? drag.value.rect : control;
}

function start(
  event: PointerEvent,
  control: TouchControl,
  resize: boolean
): void {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  selected.value = control.id;
  try {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  } catch {
    return; // The pointer is no longer active.
  }
  const { x, y, width, height } = control;
  drag.value = {
    id: control.id,
    pointer: event.pointerId,
    resize,
    x: event.clientX,
    y: event.clientY,
    start: { x, y, width, height },
    rect: { x, y, width, height }
  };
}

function move(event: PointerEvent): void {
  const active = drag.value;
  const box = overlay.value?.getBoundingClientRect();
  if (
    active?.pointer !== event.pointerId ||
    box === undefined ||
    box.width <= 0 ||
    box.height <= 0
  )
    return;
  const dx = ((event.clientX - active.x) / box.width) * 100;
  const dy = ((event.clientY - active.y) / box.height) * 100;
  const { start: from } = active;
  drag.value = {
    ...active,
    rect: active.resize
      ? resizeTouchRect(from, from.width + dx, from.height + dy)
      : fitTouchRect({ ...from, x: from.x + dx, y: from.y + dy })
  };
}

function end(event: PointerEvent): void {
  const active = drag.value;
  if (active?.pointer !== event.pointerId) return;
  drag.value = null;
  const { start: from, rect } = active;
  if (RECT_FIELDS.some(field => from[field] !== rect[field]))
    emit("change", updateTouchControl(props.profile, active.id, rect));
}

function cancel(event: PointerEvent): void {
  if (drag.value?.pointer === event.pointerId) drag.value = null;
}

function nudge(event: KeyboardEvent, control: TouchControl): void {
  const arrow = Object.hasOwn(ARROWS, event.key)
    ? ARROWS[event.key]
    : undefined;
  if (arrow === undefined) return;
  event.preventDefault();
  const [dx, dy] = arrow;
  emit(
    "change",
    updateTouchControl(
      props.profile,
      control.id,
      event.shiftKey
        ? { width: control.width + dx, height: control.height + dy }
        : { x: control.x + dx, y: control.y + dy }
    )
  );
}

function place(
  field: (typeof RECT_FIELDS)[number],
  input: string | number | null
): void {
  const value = Number(input);
  const control = current.value;
  if (
    control === undefined ||
    input === null ||
    input === "" ||
    !Number.isFinite(value)
  )
    return;
  const change: Partial<TouchRect> = {};
  change[field] = value;
  emit("change", updateTouchControl(props.profile, control.id, change));
}

function relabel(input: string | number | null): void {
  const label = readLabel(input === null ? "" : String(input));
  const control = current.value;
  if (control !== undefined && label !== undefined && label !== control.label)
    emit("change", updateTouchControl(props.profile, control.id, { label }));
}

function add(): void {
  const next = addTouchControl(
    props.profile,
    t("settings.input.touch.newLabel")
  );
  if (next === props.profile) return;
  selected.value = next.touch.at(-1)?.id ?? null;
  emit("change", next);
}

function remove(): void {
  const control = current.value;
  removing.value = false;
  if (control === undefined) return;
  selected.value = null;
  emit("change", removeTouchControl(props.profile, control.id));
}
</script>

<template>
  <q-card flat bordered class="meshwork-panel">
    <q-card-section>
      <h3 class="text-h6 q-my-none">{{ t("settings.input.touch.title") }}</h3>
      <p :id="`${id}-help`" class="meshwork-help q-mb-none">{{
        t("settings.input.touch.help")
      }}</p>
    </q-card-section>
    <q-card-section class="q-pt-none">
      <div
        ref="overlay"
        class="meshwork-touch-overlay meshwork-touch-surface touch-preview"
        role="group"
        :aria-label="t('settings.input.touch.preview')"
        :aria-describedby="`${id}-help`"
        @pointermove="move"
        @pointerup="end"
        @pointercancel="cancel"
      >
        <div
          v-for="control in profile.touch"
          :key="control.id"
          class="touch-control"
          :class="{ 'touch-control--selected': control.id === selected }"
          :style="{
            left: `${placement(control).x}%`,
            top: `${placement(control).y}%`,
            width: `${placement(control).width}%`,
            height: `${placement(control).height}%`
          }"
          role="button"
          tabindex="0"
          :aria-pressed="control.id === selected"
          :aria-label="
            t('settings.input.touch.control', {
              label: control.label,
              x: control.x,
              y: control.y,
              width: control.width,
              height: control.height
            })
          "
          @pointerdown="start($event, control, false)"
          @focus="selected = control.id"
          @keydown="nudge($event, control)"
        >
          <span class="touch-control__label">{{ control.label }}</span>
          <span
            class="touch-control__handle"
            aria-hidden="true"
            @pointerdown.stop="start($event, control, true)"
          />
        </div>
      </div>
      <p v-if="profile.touch.length === 0" class="meshwork-help q-mt-sm">{{
        t("settings.input.touch.empty")
      }}</p>
    </q-card-section>
    <q-card-section v-if="current" class="q-pt-none">
      <h4 class="text-subtitle1 text-weight-bold q-my-none">{{
        t("settings.input.touch.selected", { label: current.label })
      }}</h4>
      <div class="row q-col-gutter-sm q-mt-xs">
        <div class="col-12 col-sm-4">
          <q-input
            :model-value="current.label"
            outlined
            dense
            :debounce="300"
            :maxlength="MAX_LABEL_LENGTH"
            :label="t('settings.input.touch.label')"
            @update:model-value="relabel"
          />
        </div>
        <div v-for="field in RECT_FIELDS" :key="field" class="col-6 col-sm-2">
          <q-input
            :model-value="current[field]"
            type="number"
            outlined
            dense
            :debounce="300"
            min="0"
            max="100"
            step="0.1"
            suffix="%"
            :label="t(`settings.input.touch.${field}`)"
            @update:model-value="place(field, $event)"
          />
        </div>
      </div>
    </q-card-section>
    <q-card-section class="q-pt-none">
      <div class="row q-gutter-sm">
        <q-btn
          outline
          no-caps
          color="primary"
          icon="add"
          :disable="profile.touch.length >= MAX_TOUCH_CONTROLS"
          :label="t('settings.input.touch.add')"
          @click="add"
        />
        <q-btn
          v-if="current"
          flat
          no-caps
          color="negative"
          icon="delete"
          :label="t('settings.input.touch.remove')"
          @click="removing = true"
        />
      </div>
      <section
        v-if="removing && current"
        class="meshwork-status q-mt-sm"
        :aria-labelledby="`${id}-remove`"
      >
        <p :id="`${id}-remove`" class="q-mb-sm">{{
          t("settings.input.touch.confirmRemove", {
            label: current.label,
            count: uses
          })
        }}</p>
        <div class="q-gutter-sm">
          <q-btn
            color="negative"
            no-caps
            :label="t('settings.input.touch.removeConfirm')"
            @click="remove"
          />
          <q-btn
            flat
            no-caps
            :label="t('settings.cancel')"
            @click="removing = false"
          />
        </div>
      </section>
    </q-card-section>
  </q-card>
</template>

<style scoped>
.touch-preview {
  overflow: hidden;
  border: var(--meshwork-border-thin) solid var(--meshwork-line);
  border-radius: var(--meshwork-radius-md);
  background: var(--meshwork-surface-strong);
}

.touch-control {
  position: absolute;
  display: grid;
  place-items: center;
  box-sizing: border-box;
  overflow: hidden;
  border: 0.125rem solid var(--meshwork-accent);
  border-radius: var(--meshwork-radius-sm);
  background: var(--meshwork-accent-soft);
  color: var(--meshwork-ink);
  font-size: var(--meshwork-font-code);
  cursor: grab;
}

.touch-control--selected {
  background: var(--meshwork-accent);
  color: var(--meshwork-surface);
}

.touch-control__label {
  padding: var(--meshwork-space-1);
  overflow-wrap: anywhere;
  text-align: center;
}

.touch-control__handle {
  position: absolute;
  inset: auto 0 0 auto;
  inline-size: 0.75rem;
  block-size: 0.75rem;
  background: var(--meshwork-ink);
  cursor: nwse-resize;
}
</style>
