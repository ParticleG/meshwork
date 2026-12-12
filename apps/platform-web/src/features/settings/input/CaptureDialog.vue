<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, useId } from "vue";
import { useI18n } from "vue-i18n";
import { createActiveClock } from "../../../input/clock";
import { attachDevices } from "../../../input/devices";
import type {
  Control,
  InputSettings,
  TouchControl
} from "../../../input/types";
import { GESTURES, TILT_DIRECTIONS } from "../../../runtime/scene";
import {
  awaitsDoubleTap,
  captureEvent,
  capturePick,
  EMPTY_CAPTURE,
  type ChordCapture
} from "../chord-capture";
import { describeChord, describeControl } from "../control-labels";
import { useMotionAccess } from "../motion-access";

/**
 * Captures one chord from every device: keys, mouse buttons, the wheel and
 * touch gestures inside the capture area, gamepads, and tilt and shake once
 * motion access is allowed. On-screen controls, and gestures or sensors this
 * browser cannot produce, are chosen from lists. Escape and every other key
 * are capturable, so the dialog closes only through its buttons.
 */
const props = defineProps<{
  modelValue: boolean;
  /** What the chord is for, for example the action it binds. */
  subject: string;
  settings: InputSettings;
  touch: readonly TouchControl[];
}>();
const emit = defineEmits<{
  "update:modelValue": [value: boolean];
  capture: [chord: Control[]];
}>();
const { t } = useI18n();
const id = useId();
const { permission, request } = useMotionAccess();
const zone = ref<HTMLElement | null>(null);
const capture = shallowRef<ChordCapture>(EMPTY_CAPTURE);
const listening = ref(false);
const requesting = ref(false);
let detach: (() => void) | undefined;
/** Counts attachments; devices of an earlier one are ignored, including their releases on detach. */
let session = 0;

/** Controls that may not be producible here: every gesture, tilt direction and shake. */
const OTHER_CONTROLS: readonly Control[] = [
  ...GESTURES.map(gesture => ({ device: "gesture" as const, gesture })),
  ...TILT_DIRECTIONS.map(direction => ({ device: "tilt" as const, direction })),
  { device: "shake" }
];
const otherOptions = OTHER_CONTROLS.map((control, index) => ({
  label: describeControl(control),
  value: index
}));

const chordText = computed(() =>
  describeChord(capture.value.chord, props.touch)
);
const status = computed(() => {
  if (capture.value.done)
    return t("settings.input.capture.done", { chord: chordText.value });
  if (capture.value.chord.length > 0)
    return t("settings.input.capture.holding", { chord: chordText.value });
  return t(
    listening.value
      ? "settings.input.capture.waiting"
      : "settings.input.capture.paused"
  );
});

function stop(): void {
  session += 1;
  const attached = detach;
  detach = undefined;
  attached?.();
  listening.value = false;
}

/** Starts a fresh capture with every available device attached to the capture area. */
function listen(): void {
  stop();
  capture.value = EMPTY_CAPTURE;
  const target = zone.value;
  if (target === null) return;
  const own = session;
  let finishing = false;
  const clock = createActiveClock(0);
  const motion = permission.value === "granted";
  const dispose = attachDevices(target, {
    emit: event => {
      if (own !== session) return;
      capture.value = captureEvent(capture.value, event);
      if (!capture.value.done || finishing) return;
      finishing = true;
      // A tap may be the first of a double tap, whose second tap must start
      // within `doubleTapMs` and lift before it counts as a long press.
      const { doubleTapMs, longPressMs } = props.settings;
      window.setTimeout(
        () => {
          if (own === session) stop();
        },
        awaitsDoubleTap(capture.value) ? doubleTapMs + longPressMs : 0
      );
    },
    now: () => clock.now(),
    settings: props.settings,
    // Every control is being captured, so none keeps its browser default.
    consume: () => true,
    devices: {
      keyboard: true,
      gamepad: true,
      mouse: true,
      gestures: true,
      tilt: motion,
      shake: motion
    }
  });
  detach = () => {
    dispose();
    clock.dispose();
  };
  listening.value = true;
  target.focus();
}

function pick(control: Control): void {
  capture.value = capturePick(capture.value, control);
  if (capture.value.done) stop();
}

function pickOther(index: unknown): void {
  const control = typeof index === "number" ? OTHER_CONTROLS[index] : undefined;
  if (control !== undefined) pick(control);
}

/** Whether the on-screen control `id` is part of the chord. */
function picked(id: string): boolean {
  return capture.value.chord.some(
    member => member.device === "touch" && member.control === id
  );
}

async function allowMotion(): Promise<void> {
  requesting.value = true;
  try {
    // Requested first, inside the click that allows it.
    const result = await request();
    if (result === "granted" && props.modelValue && !capture.value.done)
      listen();
  } finally {
    requesting.value = false;
  }
}

function save(): void {
  if (capture.value.chord.length === 0) return;
  emit("capture", [...capture.value.chord]);
  emit("update:modelValue", false);
}

onBeforeUnmount(stop);
</script>

<template>
  <q-dialog
    :model-value="modelValue"
    persistent
    no-shake
    :aria-labelledby="`${id}-title`"
    @update:model-value="emit('update:modelValue', $event)"
    @show="listen"
    @hide="stop"
  >
    <q-card class="meshwork-panel full-width">
      <q-card-section>
        <h2 :id="`${id}-title`" class="text-h6 q-my-none meshwork-wrap">{{
          subject
        }}</h2>
        <p :id="`${id}-help`" class="meshwork-help q-mb-none">{{
          t("settings.input.capture.help")
        }}</p>
      </q-card-section>
      <q-card-section>
        <div
          ref="zone"
          class="capture-zone meshwork-touch-surface q-pa-lg"
          :class="{ 'capture-zone--listening': listening }"
          tabindex="0"
          role="application"
          data-autofocus
          :aria-label="t('settings.input.capture.zone')"
          :aria-describedby="`${id}-help`"
        >
          <span class="text-h6 meshwork-wrap">{{
            chordText ||
            t(
              listening
                ? "settings.input.capture.prompt"
                : "settings.input.capture.paused"
            )
          }}</span>
        </div>
        <p class="q-mt-sm q-mb-none" role="status">{{ status }}</p>
        <p
          v-if="capture.overflow"
          class="meshwork-status meshwork-status--error q-mt-sm q-mb-none"
          role="alert"
          >{{ t("settings.input.capture.overflow") }}</p
        >
      </q-card-section>
      <q-card-section v-if="touch.length > 0">
        <h3 class="text-subtitle1 q-my-none">{{
          t("settings.input.capture.touch")
        }}</h3>
        <div class="row q-gutter-sm q-mt-xs">
          <q-btn
            v-for="control in touch"
            :key="control.id"
            no-caps
            color="primary"
            :outline="!picked(control.id)"
            :aria-pressed="picked(control.id)"
            :disable="capture.done"
            :label="control.label"
            @click="pick({ device: 'touch', control: control.id })"
          />
        </div>
      </q-card-section>
      <q-card-section>
        <q-select
          :model-value="null"
          :options="otherOptions"
          emit-value
          map-options
          outlined
          dense
          :disable="capture.done"
          :label="t('settings.input.capture.other')"
          @update:model-value="pickOther"
        />
        <div
          v-if="permission !== 'granted'"
          class="row items-center q-gutter-sm q-mt-sm"
        >
          <q-btn
            outline
            no-caps
            color="primary"
            icon="screen_rotation"
            :loading="requesting"
            :label="t('settings.input.motion.allow')"
            @click="allowMotion"
          />
          <span
            v-if="permission === 'denied' || permission === 'unsupported'"
            class="meshwork-help"
            role="status"
            >{{ t(`settings.input.motion.${permission}`) }}</span
          >
        </div>
      </q-card-section>
      <q-separator />
      <q-card-actions align="right" class="q-pa-md">
        <q-btn
          flat
          no-caps
          :label="t('settings.cancel')"
          @click="emit('update:modelValue', false)"
        />
        <q-btn
          flat
          no-caps
          color="primary"
          :label="t('settings.input.capture.clear')"
          @click="listen"
        />
        <q-btn
          color="primary"
          no-caps
          :disable="capture.chord.length === 0"
          :label="t('settings.input.capture.save')"
          @click="save"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<style scoped>
.capture-zone {
  display: grid;
  min-block-size: 8rem;
  place-items: center;
  border: 0.125rem dashed var(--meshwork-line);
  border-radius: var(--meshwork-radius-md);
  background: var(--meshwork-surface-strong);
  text-align: center;
}

.capture-zone--listening {
  border-color: var(--meshwork-accent);
}
</style>
