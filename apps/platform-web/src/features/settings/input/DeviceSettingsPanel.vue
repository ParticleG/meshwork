<script setup lang="ts">
import { ref, useId } from "vue";
import { useI18n } from "vue-i18n";
import { captureNeutral } from "../../../input/devices/motion";
import { INPUT_SETTING_LIMITS } from "../../../input/profile";
import type { InputProfile, InputSettings } from "../../../input/types";
import { updateInputSettings, type ThresholdSetting } from "../input-editing";
import { useMotionAccess } from "../motion-access";

const props = defineProps<{ profile: InputProfile }>();
const emit = defineEmits<{ change: [profile: InputProfile] }>();
const { t } = useI18n();
const id = useId();
const { permission, request } = useMotionAccess();

/** Slider steps and units of the thresholds; their bounds come from the profile format. */
const THRESHOLDS: readonly {
  key: ThresholdSetting;
  step: number;
  unit: string;
}[] = [
  { key: "axisThreshold", step: 0.05, unit: "" },
  { key: "tiltThreshold", step: 1, unit: "°" },
  { key: "tiltDeadZone", step: 1, unit: "°" },
  { key: "shakeThreshold", step: 1, unit: " m/s²" },
  { key: "swipeDistance", step: 4, unit: " px" },
  { key: "longPressMs", step: 50, unit: " ms" },
  { key: "doubleTapMs", step: 10, unit: " ms" }
];
/** The slider being dragged; its value is stored on release. */
const drag = ref<{ key: ThresholdSetting; value: number } | null>(null);
const requesting = ref(false);
const calibrating = ref(false);
const calibration = ref<string | null>(null);

function shown(key: ThresholdSetting): number {
  return drag.value?.key === key
    ? drag.value.value
    : props.profile.settings[key];
}

function slide(key: ThresholdSetting, value: number | null): void {
  if (value !== null) drag.value = { key, value };
}

function release(key: ThresholdSetting, value: number | null): void {
  drag.value = null;
  if (value === null || value === props.profile.settings[key]) return;
  const change: Partial<InputSettings> = {};
  change[key] = value;
  emit("change", updateInputSettings(props.profile, change));
}

async function allowMotion(): Promise<void> {
  requesting.value = true;
  try {
    await request();
  } finally {
    requesting.value = false;
  }
}

async function calibrate(): Promise<void> {
  calibrating.value = true;
  calibration.value = null;
  try {
    // Asked first, inside the click that allows it.
    if (permission.value !== "granted" && (await request()) !== "granted") {
      calibration.value = t("settings.input.devices.calibrationDenied");
      return;
    }
    const neutral = await captureNeutral();
    if (neutral === undefined) {
      calibration.value = t("settings.input.devices.calibrationMissing");
      return;
    }
    const tiltNeutral = {
      beta: Math.round(neutral.beta * 10) / 10,
      gamma: Math.round(neutral.gamma * 10) / 10
    };
    emit("change", updateInputSettings(props.profile, { tiltNeutral }));
    calibration.value = t("settings.input.devices.calibrated", tiltNeutral);
  } finally {
    calibrating.value = false;
  }
}
</script>

<template>
  <q-card flat bordered class="meshwork-panel">
    <q-card-section>
      <h3 class="text-h6 q-my-none">{{ t("settings.input.devices.title") }}</h3>
      <p class="meshwork-help q-mb-none">{{
        t("settings.input.devices.help")
      }}</p>
    </q-card-section>
    <q-card-section class="q-pt-none">
      <div v-for="{ key, step, unit } in THRESHOLDS" :key="key" class="q-mb-md">
        <div :id="`${id}-${key}`" class="text-body2 text-weight-medium">
          {{ t(`settings.input.devices.${key}`) }}: {{ shown(key) }}{{ unit }}
        </div>
        <q-slider
          :model-value="shown(key)"
          :min="INPUT_SETTING_LIMITS[key].minimum"
          :max="INPUT_SETTING_LIMITS[key].maximum"
          :step="step"
          :aria-labelledby="`${id}-${key}`"
          @update:model-value="slide(key, $event)"
          @change="release(key, $event)"
        />
      </div>
    </q-card-section>
    <q-separator />
    <q-card-section>
      <h4 class="text-subtitle1 text-weight-bold q-my-none">{{
        t("settings.input.devices.motionTitle")
      }}</h4>
      <p class="meshwork-help">{{
        t("settings.input.devices.neutral", profile.settings.tiltNeutral)
      }}</p>
      <div class="row items-center q-gutter-sm">
        <q-btn
          v-if="permission !== 'granted'"
          outline
          no-caps
          color="primary"
          icon="screen_rotation"
          :loading="requesting"
          :label="t('settings.input.motion.allow')"
          @click="allowMotion"
        />
        <q-btn
          outline
          no-caps
          color="primary"
          icon="my_location"
          :loading="calibrating"
          :label="t('settings.input.devices.calibrate')"
          @click="calibrate"
        />
        <q-btn
          flat
          no-caps
          color="primary"
          :disable="
            profile.settings.tiltNeutral.beta === 0 &&
            profile.settings.tiltNeutral.gamma === 0
          "
          :label="t('settings.input.devices.resetCalibration')"
          @click="
            emit(
              'change',
              updateInputSettings(profile, {
                tiltNeutral: { beta: 0, gamma: 0 }
              })
            )
          "
        />
      </div>
      <p class="q-mt-sm q-mb-none" role="status">{{
        calibration ??
        (permission === "denied" || permission === "unsupported"
          ? t(`settings.input.motion.${permission}`)
          : "")
      }}</p>
    </q-card-section>
    <q-separator />
    <q-card-section>
      <q-toggle
        :model-value="profile.settings.showTouchControls"
        :label="t('settings.input.devices.showTouchControls')"
        @update:model-value="
          emit(
            'change',
            updateInputSettings(profile, { showTouchControls: $event === true })
          )
        "
      />
      <p class="meshwork-help q-mb-none">{{
        t("settings.input.devices.showTouchControlsHelp")
      }}</p>
    </q-card-section>
  </q-card>
</template>
