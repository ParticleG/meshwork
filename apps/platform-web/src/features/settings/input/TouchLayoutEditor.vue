<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  useId,
  watch
} from "vue";
import { useI18n } from "vue-i18n";
import { MAX_LABEL_LENGTH } from "../../../input/profile";
import {
  MAX_TOUCH_CONTROLS,
  type InputProfile,
  type TouchControl,
  type TouchOrientation,
  type TouchRect
} from "../../../input/types";
import type { ImageRef, Scene } from "../../../runtime/platform";
import SceneGrid from "../../play/SceneGrid.vue";
import {
  liveStageOrientation,
  playStageAspect,
  type PlayViewport
} from "../../play/stage-geometry";
import {
  addTouchControl,
  fitTouchRect,
  readLabel,
  removeTouchControl,
  resizeTouchRect,
  updateTouchControl
} from "../input-editing";

/**
 * Edits the on-screen controls on a scaled version of the immersive play area. The
 * preview uses the discovery session's first scene, so it never starts the
 * application a second time, and both orientations are laid out separately.
 */
const props = defineProps<{
  profile: InputProfile;
  /** The discovery session's first scene, shown behind the controls. */
  scene: Scene | null;
  /** Resolves the scene's images while the discovery session is open. */
  resolveAsset: (image: ImageRef) => string | undefined;
  /** Whether the preview's discovery session is still starting. */
  previewLoading: boolean;
}>();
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
const ORIENTATIONS: readonly TouchOrientation[] = ["portrait", "landscape"];
const orientationOptions = computed(() =>
  ORIENTATIONS.map(value => ({
    value,
    label: t(`settings.input.touch.${value}`)
  }))
);

const viewport = shallowRef<PlayViewport>();
const chosen = ref<TouchOrientation>();
const orientation = computed<TouchOrientation>({
  get: () =>
    chosen.value ??
    (viewport.value ? liveStageOrientation(viewport.value) : "portrait"),
  set: value => {
    chosen.value = value;
  }
});
const stageStyle = computed(() => ({
  "--touch-aspect": viewport.value
    ? playStageAspect(viewport.value, orientation.value)
    : 1
}));

function measureViewport(): void {
  const style = getComputedStyle(document.documentElement);
  const inset = (edge: string) =>
    parseFloat(style.getPropertyValue(`--meshwork-safe-${edge}`)) || 0;
  viewport.value = {
    width: window.innerWidth,
    height: window.innerHeight,
    insetX: inset("left") + inset("right"),
    insetY: inset("top") + inset("bottom")
  };
}

const page = new AbortController();
onMounted(() => {
  measureViewport();
  const { signal } = page;
  window.addEventListener("resize", measureViewport, { signal });
  window.visualViewport?.addEventListener("resize", measureViewport, {
    signal
  });
  window
    .matchMedia("(orientation: landscape)")
    .addEventListener("change", measureViewport, { signal });
});
onBeforeUnmount(() => page.abort());

const overlay = ref<HTMLElement | null>(null);
const selected = ref<string | null>(null);
const removing = ref(false);
/** The control under a pointer: its placement follows the pointer until it lifts. */
const drag = shallowRef<{
  id: string;
  pointer: number;
  orientation: TouchOrientation;
  resize: boolean;
  x: number;
  y: number;
  start: TouchRect;
  rect: TouchRect;
} | null>(null);
const current = computed(() =>
  props.profile.touch.find(control => control.id === selected.value)
);
const currentRect = computed(() => current.value?.[orientation.value]);
const uses = computed(() => {
  const control = current.value?.id;
  return props.profile.bindings.filter(({ chord }) =>
    chord.some(
      member => member.device === "touch" && member.control === control
    )
  ).length;
});

watch(orientation, () => {
  drag.value = null;
});

function placement(control: TouchControl): TouchRect {
  return drag.value?.id === control.id
    ? drag.value.rect
    : control[orientation.value];
}

function rectStyle(control: TouchControl): Record<string, string> {
  const rect = placement(control);
  return {
    left: `${rect.x}%`,
    top: `${rect.y}%`,
    width: `${rect.width}%`,
    height: `${rect.height}%`
  };
}

function controlLabel(control: TouchControl): string {
  const rect = control[orientation.value];
  return t("settings.input.touch.control", {
    label: control.label,
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height
  });
}

function start(
  event: PointerEvent,
  control: TouchControl,
  resize: boolean
): void {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  if (drag.value !== null) return;
  selected.value = control.id;
  try {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  } catch {
    return; // The pointer is no longer active.
  }
  const rect = control[orientation.value];
  drag.value = {
    id: control.id,
    pointer: event.pointerId,
    orientation: orientation.value,
    resize,
    x: event.clientX,
    y: event.clientY,
    start: rect,
    rect
  };
}

function move(event: PointerEvent): void {
  const active = drag.value;
  if (active === null || active.pointer !== event.pointerId) return;
  const box = overlay.value?.getBoundingClientRect();
  if (box === undefined || box.width <= 0 || box.height <= 0) return;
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
  if (active === null || active.pointer !== event.pointerId) return;
  drag.value = null;
  const { start: from, rect } = active;
  if (RECT_FIELDS.some(field => from[field] !== rect[field]))
    emit(
      "change",
      updateTouchControl(props.profile, active.id, active.orientation, rect)
    );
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
  const rect = control[orientation.value];
  emit(
    "change",
    updateTouchControl(
      props.profile,
      control.id,
      orientation.value,
      event.shiftKey
        ? { width: rect.width + dx, height: rect.height + dy }
        : { x: rect.x + dx, y: rect.y + dy }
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
  emit(
    "change",
    updateTouchControl(props.profile, control.id, orientation.value, change)
  );
}

function relabel(input: string | number | null): void {
  const label = readLabel(input === null ? "" : String(input));
  const control = current.value;
  if (control !== undefined && label !== undefined && label !== control.label)
    emit(
      "change",
      updateTouchControl(props.profile, control.id, orientation.value, {
        label
      })
    );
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
  drag.value = null;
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
      <fieldset class="q-ma-none q-pa-none q-mb-xs touch-orientation">
        <legend class="meshwork-visually-hidden">{{
          t("settings.input.touch.orientation")
        }}</legend>
        <div class="row">
          <q-radio
            v-for="option in orientationOptions"
            :key="option.value"
            v-model="orientation"
            :val="option.value"
            :label="option.label"
            :name="`${id}-orientation`"
            class="q-mr-md"
          />
        </div>
      </fieldset>
      <div
        class="meshwork-stage meshwork-stage--fitted meshwork-touch-surface touch-stage"
        :style="stageStyle"
      >
        <SceneGrid v-if="scene" :scene="scene" :resolve-asset="resolveAsset" />
        <div
          ref="overlay"
          class="meshwork-touch-overlay"
          role="group"
          :aria-label="t('settings.input.touch.preview')"
          :aria-describedby="`${id}-help`"
          @pointermove="move"
          @pointerup="end"
          @pointercancel="cancel"
          @lostpointercapture="cancel"
        >
          <div
            v-for="control in profile.touch"
            :key="control.id"
            class="meshwork-touch-control touch-editor-control"
            :class="{
              'meshwork-touch-control--active': control.id === selected,
              'touch-editor-control--dragging': drag?.id === control.id
            }"
            :style="rectStyle(control)"
            role="button"
            tabindex="0"
            :aria-pressed="control.id === selected"
            :aria-label="controlLabel(control)"
            @pointerdown="start($event, control, false)"
            @focus="selected = control.id"
            @keydown="nudge($event, control)"
          >
            <span class="touch-editor-control__label">{{ control.label }}</span>
            <span
              class="touch-editor-control__handle"
              aria-hidden="true"
              @pointerdown.stop="start($event, control, true)"
            />
          </div>
        </div>
      </div>
      <p v-if="!scene" class="meshwork-help q-mt-sm" role="status">{{
        previewLoading
          ? t("settings.input.touch.previewLoading")
          : t("settings.input.touch.previewUnavailable")
      }}</p>
      <p v-if="profile.touch.length === 0" class="meshwork-help q-mt-sm">{{
        t("settings.input.touch.empty")
      }}</p>
    </q-card-section>
    <q-card-section v-if="current && currentRect" class="q-pt-none">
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
            :model-value="currentRect[field]"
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
.touch-orientation {
  min-inline-size: 0;
  border: 0;
}

/* Keep the whole stage in reach below the app header and orientation switch. */
.meshwork-stage.touch-stage {
  --touch-aspect: 1;
  inline-size: min(100%, calc(min(80dvh, 100dvh - 7rem) * var(--touch-aspect)));
  block-size: auto;
  aspect-ratio: var(--touch-aspect);
  margin-inline: auto;
}

.touch-editor-control {
  cursor: grab;
}

.touch-editor-control--dragging {
  cursor: grabbing;
}

.touch-editor-control:focus-visible {
  outline: 2px solid var(--meshwork-accent);
  outline-offset: 2px;
}

.touch-editor-control__label {
  pointer-events: none;
}

.touch-editor-control__handle {
  position: absolute;
  inset: auto 0 0 auto;
  inline-size: 0.75rem;
  block-size: 0.75rem;
  background: var(--meshwork-ink);
  cursor: nwse-resize;
}
</style>
