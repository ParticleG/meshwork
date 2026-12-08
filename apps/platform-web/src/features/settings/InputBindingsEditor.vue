<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  useId,
  watch
} from "vue";
import { useI18n } from "vue-i18n";
import {
  defaultProfile,
  discoverActions,
  findConflicts,
  readProfile
} from "../../input/profile";
import type { Control, InputProfile } from "../../input/types";
import {
  startGame,
  type AppSettings,
  type GameSession,
  type ImageRef,
  type Scene,
  type ValidatedNmeshPackage
} from "../../runtime/platform";
import type { SettingsUpdate } from "./app-settings";
import {
  applyCapture,
  bindingElementId,
  type CaptureRequest
} from "./input-editing";
import BindingsPanel from "./input/BindingsPanel.vue";
import CaptureDialog from "./input/CaptureDialog.vue";
import ConflictsPanel from "./input/ConflictsPanel.vue";
import DeviceSettingsPanel from "./input/DeviceSettingsPanel.vue";
import LayersPanel from "./input/LayersPanel.vue";
import TouchLayoutEditor from "./input/TouchLayoutEditor.vue";
import { useBindingText } from "./input/useBindingText";

/**
 * The input-binding editor of the `controls` category: the application's
 * input profile, shared by all of its versions. Every edit replaces the
 * stored profile and leaves the setting values untouched.
 */
const props = defineProps<{
  application: string;
  version: string;
  graph: readonly ValidatedNmeshPackage[];
  settings: AppSettings;
}>();
const emit = defineEmits<{ change: [update: SettingsUpdate] }>();
const { t } = useI18n();
const id = useId();
const text = useBindingText();
/** The stored profile; defaults when there is none or it cannot be read. */
const stored = computed(() => {
  const input = props.settings.input;
  if (input === undefined)
    return { profile: defaultProfile(props.application), invalid: false };
  try {
    return { profile: readProfile(input), invalid: false };
  } catch {
    return { profile: defaultProfile(props.application), invalid: true };
  }
});
const profile = computed(() => stored.value.profile);
const conflicts = computed(() => findConflicts(profile.value));
/** The worst conflict of each binding. */
const issues = computed(() => {
  const worst = new Map<number, "error" | "warning">();
  for (const { severity, bindings } of conflicts.value)
    for (const index of bindings)
      if (worst.get(index) !== "error") worst.set(index, severity);
  return worst;
});
const layer = ref(0);
const request = shallowRef<CaptureRequest | null>(null);
const capturing = ref(false);
const discovering = ref(false);
const resetting = ref(false);
const error = ref<string | null>(null);
const notice = ref<string | null>(null);
/** The throwaway discovery session kept open so the preview can resolve its images. */
const previewSession = shallowRef<GameSession | null>(null);
const previewScene = shallowRef<Scene | null>(null);
const previewLoading = ref(true);
let previewOpening: Promise<GameSession> | null = null;
let disposed = false;
const subject = computed((): string => {
  const value = request.value;
  const current = profile.value;
  if (value === null) return "";
  switch (value.kind) {
    case "action":
      return t("settings.input.capture.forAction", {
        action: text.target(current, { kind: "action", action: value.action }),
        layer: text.layer(current, value.layer)
      });
    case "switch":
      return t("settings.input.capture.forSwitch", {
        layer: text.layer(current, value.layer)
      });
    case "replace":
      return t("settings.input.capture.forBinding", {
        binding: text.binding(current, value.index)
      });
    default:
      return "";
  }
});

// A removed layer may have been the one shown.
watch(
  () => profile.value.layers.length,
  count => {
    if (layer.value >= count) layer.value = count - 1;
  }
);

function commit(next: InputProfile): void {
  emit("change", current => ({ ...current, input: next }));
}

function capture(value: CaptureRequest): void {
  request.value = value;
  capturing.value = true;
}

function captured(chord: Control[]): void {
  if (request.value !== null)
    commit(applyCapture(profile.value, request.value, chord));
}

/** Shows a binding named by the conflicts panel: its layer, then the binding itself. */
async function show(index: number): Promise<void> {
  const binding = profile.value.bindings[index];
  if (binding === undefined) return;
  layer.value = binding.layer;
  await nextTick();
  const element = document.getElementById(bindingElementId(index));
  element?.scrollIntoView({ block: "center" });
  element?.focus();
}

/**
 * Opens the throwaway session once. Its first scene backs the layout preview,
 * and the session stays open so the preview can resolve the scene's images;
 * discovery reuses it instead of starting the application a second time.
 */
function openPreview(): Promise<GameSession> {
  const open = previewSession.value;
  if (open !== null) return Promise.resolve(open);
  if (previewOpening !== null) return previewOpening;
  previewLoading.value = true;
  previewOpening = startGame(props.application, props.version, 0, {
    network: [],
    userData: false
  })
    .then(session => {
      if (disposed) {
        session.close();
        throw new Error(t("settings.input.discovery.error"));
      }
      previewSession.value = session;
      previewScene.value = session.scene;
      return session;
    })
    .finally(() => {
      previewLoading.value = false;
      previewOpening = null;
    });
  return previewOpening;
}

function resolvePreviewAsset(image: ImageRef): string | undefined {
  return previewSession.value?.assetUrl(image);
}

onMounted(() => {
  // The preview always opens once, so fresh profiles and cell-only games still
  // show their first scene behind the controls.
  void openPreview().catch(() => undefined);
});

onBeforeUnmount(() => {
  disposed = true;
  previewSession.value?.close();
  previewSession.value = null;
  previewScene.value = null;
});

/**
 * Starts the application without network or data access to read the actions
 * of its first scene. The session stays open for the preview. A reset starts
 * again from the default profile, which is stored even when the application
 * cannot start.
 */
async function discover(reset: boolean): Promise<void> {
  discovering.value = true;
  error.value = null;
  notice.value = null;
  let next: InputProfile | undefined = reset
    ? defaultProfile(props.application)
    : undefined;
  try {
    const session = await openPreview();
    // Discovered against the profile as it is now; it may have changed meanwhile.
    const base = next ?? profile.value;
    next = discoverActions(base, session.scene.actions);
    const found = next.actions.length - base.actions.length;
    notice.value =
      found > 0
        ? t("settings.input.discovery.found", found)
        : t("settings.input.discovery.none");
  } catch (cause) {
    error.value =
      cause instanceof Error
        ? cause.message
        : t("settings.input.discovery.error");
  } finally {
    discovering.value = false;
  }
  if (next !== undefined && next !== profile.value) commit(next);
}

function reset(): void {
  resetting.value = false;
  void discover(true);
}
</script>

<template>
  <section class="meshwork-stack" :aria-labelledby="`${id}-title`">
    <header>
      <h2 :id="`${id}-title`" class="text-h5 q-my-none">{{
        t("settings.input.title")
      }}</h2>
      <p class="meshwork-help q-mb-none">{{
        t("settings.input.description")
      }}</p>
    </header>
    <p
      v-if="stored.invalid"
      class="meshwork-status meshwork-status--error q-my-none"
      role="alert"
      >{{ t("settings.input.invalidStored") }}</p
    >
    <p
      v-if="error !== null"
      class="meshwork-status meshwork-status--error q-my-none"
      role="alert"
      >{{ error }}</p
    >
    <p v-if="notice !== null" class="meshwork-status q-my-none" role="status">{{
      notice
    }}</p>
    <div v-if="profile.actions.length === 0" class="meshwork-status">
      <p class="q-mb-sm">{{ t("settings.input.discovery.prompt") }}</p>
      <q-btn
        color="primary"
        no-caps
        icon="search"
        :loading="discovering"
        :label="t('settings.input.discovery.start')"
        @click="discover(false)"
      />
    </div>

    <BindingsPanel
      v-model:layer="layer"
      :profile="profile"
      :issues="issues"
      @change="commit"
      @capture="capture"
    />
    <ConflictsPanel
      :profile="profile"
      :conflicts="conflicts"
      @show="show"
      @change="commit"
    />
    <LayersPanel :profile="profile" @change="commit" />
    <TouchLayoutEditor
      :profile="profile"
      :scene="previewScene"
      :resolve-asset="resolvePreviewAsset"
      :preview-loading="previewLoading"
      @change="commit"
    />
    <DeviceSettingsPanel :profile="profile" @change="commit" />

    <q-card flat bordered class="meshwork-panel">
      <q-card-section>
        <h3 class="text-h6 q-my-none">{{ t("settings.input.reset.title") }}</h3>
        <p class="meshwork-help">{{ t("settings.input.reset.help") }}</p>
        <q-btn
          outline
          color="negative"
          no-caps
          :loading="discovering"
          :label="t('settings.input.reset.start')"
          @click="resetting = true"
        />
        <section
          v-if="resetting"
          class="meshwork-status q-mt-sm"
          :aria-labelledby="`${id}-reset`"
        >
          <p :id="`${id}-reset`" class="q-mb-sm">{{
            t("settings.input.reset.confirmText")
          }}</p>
          <div class="q-gutter-sm">
            <q-btn
              color="negative"
              no-caps
              :label="t('settings.input.reset.confirm')"
              @click="reset"
            />
            <q-btn
              flat
              no-caps
              :label="t('settings.cancel')"
              @click="resetting = false"
            />
          </div>
        </section>
      </q-card-section>
    </q-card>

    <CaptureDialog
      v-model="capturing"
      :subject="subject"
      :settings="profile.settings"
      :touch="profile.touch"
      @capture="captured"
    />
  </section>
</template>
