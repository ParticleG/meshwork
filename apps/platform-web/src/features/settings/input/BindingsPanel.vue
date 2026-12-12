<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import {
  MAX_PROFILE_BINDINGS,
  type InputProfile,
  type LayerMode
} from "../../../input/types";
import { isImpulseControl } from "../../../runtime/scene";
import { describeChord } from "../control-labels";
import {
  bindingElementId,
  layerBindings,
  removeBinding,
  replaceBinding,
  type CaptureRequest
} from "../input-editing";
import { useBindingText } from "./useBindingText";

const props = defineProps<{
  profile: InputProfile;
  /** The layer shown. */
  layer: number;
  /** Bindings with a conflict, by index. */
  issues: ReadonlyMap<number, "error" | "warning">;
}>();
const emit = defineEmits<{
  "update:layer": [layer: number];
  change: [profile: InputProfile];
  capture: [request: CaptureRequest];
}>();
const { t } = useI18n();
const text = useBindingText();
const MODES: readonly LayerMode[] = ["hold", "toggle", "oneshot"];
const full = computed(
  () => props.profile.bindings.length >= MAX_PROFILE_BINDINGS
);
const layers = computed(() =>
  props.profile.layers.map((name, index) => ({
    name,
    index,
    ...layerBindings(props.profile, index)
  }))
);
const targets = computed(() =>
  props.profile.layers
    .map((name, index) => ({ label: name, value: index }))
    .slice(1)
);

function chord(index: number): string {
  return describeChord(
    props.profile.bindings[index]?.chord ?? [],
    props.profile.touch
  );
}

/** Conflicted bindings are outlined in the color of their worst problem. */
function issueStyle(index: number) {
  const issue = props.issues.get(index);
  if (issue === undefined) return {};
  return issue === "error"
    ? { outline: true, color: "negative", icon: "error" }
    : { outline: true, color: "orange-9", icon: "warning" };
}

function switchTarget(index: number) {
  const target = props.profile.bindings[index]?.target;
  return target?.kind === "layer" ? target : undefined;
}

function modes(index: number) {
  const impulse =
    props.profile.bindings[index]?.chord.some(control =>
      isImpulseControl(control)
    ) ?? false;
  return MODES.map(mode => ({
    label: t(`settings.input.mode.${mode}`),
    value: mode,
    // A chord ending in an impulse cannot be held.
    disable: mode === "hold" && impulse
  }));
}

function retarget(
  index: number,
  change: { layer?: number; mode?: LayerMode }
): void {
  const binding = props.profile.bindings[index];
  const target = switchTarget(index);
  if (binding === undefined || target === undefined) return;
  emit(
    "change",
    replaceBinding(props.profile, index, {
      ...binding,
      target: { ...target, ...change }
    })
  );
}
</script>

<template>
  <q-card flat bordered class="meshwork-panel">
    <q-card-section>
      <h3 class="text-h6 q-my-none">{{
        t("settings.input.bindings.title")
      }}</h3>
      <p class="meshwork-help q-mb-none">{{
        t("settings.input.bindings.help")
      }}</p>
      <p v-if="full" class="meshwork-status q-mt-sm q-mb-none" role="status">{{
        t("settings.input.bindings.full", { maximum: MAX_PROFILE_BINDINGS })
      }}</p>
    </q-card-section>
    <q-tabs
      :model-value="layer"
      align="left"
      no-caps
      dense
      active-color="primary"
      indicator-color="primary"
      class="q-px-sm"
      :aria-label="t('settings.input.layers.title')"
      @update:model-value="emit('update:layer', $event)"
    >
      <q-tab
        v-for="{ name, index } in layers"
        :key="index"
        :name="index"
        :label="name"
      />
    </q-tabs>
    <q-separator />
    <q-tab-panels :model-value="layer">
      <q-tab-panel
        v-for="{ name, index, actions, switches, unknown } in layers"
        :key="index"
        :name="index"
      >
        <p v-if="index > 0" class="meshwork-help">{{
          t("settings.input.bindings.layerHelp", { layer: name })
        }}</p>
        <h4 class="text-subtitle1 text-weight-bold q-my-none">{{
          t("settings.input.bindings.actions")
        }}</h4>
        <p v-if="profile.actions.length === 0" class="meshwork-help">{{
          t("settings.input.bindings.noActions")
        }}</p>
        <q-list v-else separator>
          <q-item
            v-for="action in profile.actions"
            :key="action.id"
            class="q-px-none"
          >
            <q-item-section>
              <q-item-label class="meshwork-wrap">{{
                action.label || action.id
              }}</q-item-label>
              <q-item-label caption class="meshwork-wrap"
                ><code>{{ action.id }}</code></q-item-label
              >
            </q-item-section>
            <q-item-section>
              <div class="row items-center q-gutter-xs">
                <q-chip
                  v-for="binding in actions.get(action.id) ?? []"
                  :id="bindingElementId(binding)"
                  :key="binding"
                  v-bind="issueStyle(binding)"
                  clickable
                  removable
                  :label="chord(binding)"
                  :aria-label="
                    t('settings.input.bindings.change', {
                      binding: text.binding(profile, binding)
                    })
                  "
                  :remove-aria-label="
                    t('settings.input.bindings.remove', {
                      binding: text.binding(profile, binding)
                    })
                  "
                  @click="emit('capture', { kind: 'replace', index: binding })"
                  @remove="emit('change', removeBinding(profile, binding))"
                />
                <q-btn
                  flat
                  dense
                  no-caps
                  color="primary"
                  icon="add"
                  :disable="full"
                  :label="t('settings.input.bindings.add')"
                  :aria-label="
                    t('settings.input.bindings.addFor', {
                      action: action.label || action.id
                    })
                  "
                  @click="
                    emit('capture', {
                      kind: 'action',
                      layer: index,
                      action: action.id
                    })
                  "
                />
              </div>
            </q-item-section>
          </q-item>
        </q-list>

        <h4 class="text-subtitle1 text-weight-bold q-mt-md q-mb-none">{{
          t("settings.input.bindings.switches")
        }}</h4>
        <p v-if="profile.layers.length < 2" class="meshwork-help">{{
          t("settings.input.bindings.noLayers")
        }}</p>
        <template v-else>
          <p class="meshwork-help">{{
            t("settings.input.bindings.switchHelp")
          }}</p>
          <q-list v-if="switches.length > 0" separator>
            <q-item
              v-for="binding in switches"
              :key="binding"
              class="q-px-none"
            >
              <q-item-section>
                <div class="row items-center q-col-gutter-sm">
                  <div class="col-12 col-sm-auto">
                    <q-chip
                      :id="bindingElementId(binding)"
                      v-bind="issueStyle(binding)"
                      clickable
                      removable
                      :label="chord(binding)"
                      :aria-label="
                        t('settings.input.bindings.change', {
                          binding: text.binding(profile, binding)
                        })
                      "
                      :remove-aria-label="
                        t('settings.input.bindings.remove', {
                          binding: text.binding(profile, binding)
                        })
                      "
                      @click="
                        emit('capture', { kind: 'replace', index: binding })
                      "
                      @remove="emit('change', removeBinding(profile, binding))"
                    />
                  </div>
                  <div class="col-6 col-sm">
                    <q-select
                      :model-value="switchTarget(binding)?.layer"
                      :options="targets"
                      emit-value
                      map-options
                      outlined
                      dense
                      :label="t('settings.input.bindings.target')"
                      @update:model-value="retarget(binding, { layer: $event })"
                    />
                  </div>
                  <div class="col-6 col-sm">
                    <q-select
                      :model-value="switchTarget(binding)?.mode"
                      :options="modes(binding)"
                      emit-value
                      map-options
                      outlined
                      dense
                      :label="t('settings.input.bindings.mode')"
                      @update:model-value="retarget(binding, { mode: $event })"
                    />
                  </div>
                </div>
              </q-item-section>
            </q-item>
          </q-list>
          <q-btn
            class="q-mt-sm"
            outline
            no-caps
            color="primary"
            icon="add"
            :disable="full"
            :label="t('settings.input.bindings.addSwitch')"
            @click="emit('capture', { kind: 'switch', layer: index })"
          />
        </template>

        <template v-if="unknown.length > 0">
          <h4 class="text-subtitle1 text-weight-bold q-mt-md q-mb-none">{{
            t("settings.input.bindings.unknown")
          }}</h4>
          <p class="meshwork-help">{{
            t("settings.input.bindings.unknownHelp")
          }}</p>
          <div class="row items-center q-gutter-xs">
            <q-chip
              v-for="binding in unknown"
              :id="bindingElementId(binding)"
              :key="binding"
              removable
              outline
              color="orange-9"
              :label="text.binding(profile, binding)"
              :remove-aria-label="
                t('settings.input.bindings.remove', {
                  binding: text.binding(profile, binding)
                })
              "
              @remove="emit('change', removeBinding(profile, binding))"
            />
          </div>
        </template>
      </q-tab-panel>
    </q-tab-panels>
  </q-card>
</template>
