<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { ProfileConflict } from "../../../input/profile";
import type { InputProfile } from "../../../input/types";
import { describeChord } from "../control-labels";
import { bindingElementId, removeBinding } from "../input-editing";
import { useBindingText } from "./useBindingText";

const props = defineProps<{
  profile: InputProfile;
  conflicts: readonly ProfileConflict[];
}>();
const emit = defineEmits<{
  /** Shows the binding at this index in the bindings panel. */
  show: [index: number];
  change: [profile: InputProfile];
}>();
const { t } = useI18n();
const text = useBindingText();
const MESSAGES: Readonly<Record<ProfileConflict["kind"], string>> = {
  "invalid-chord": "settings.input.conflicts.invalidChord",
  "layer-range": "settings.input.conflicts.layerRange",
  "hold-impulse": "settings.input.conflicts.holdImpulse",
  "unknown-touch": "settings.input.conflicts.unknownTouch",
  "toggle-trap": "settings.input.conflicts.toggleTrap",
  "duplicate-chord": "settings.input.conflicts.duplicateChord",
  "subset-chord": "settings.input.conflicts.subsetChord",
  "unknown-action": "settings.input.conflicts.unknownAction"
};
const errors = computed(
  () => props.conflicts.filter(({ severity }) => severity === "error").length
);

function message(conflict: ProfileConflict): string {
  const [first = 0, second = 0] = conflict.bindings;
  const binding = props.profile.bindings[first];
  return t(MESSAGES[conflict.kind], {
    binding: text.binding(props.profile, first),
    chord: describeChord(binding?.chord ?? [], props.profile.touch),
    longer: describeChord(
      props.profile.bindings[second]?.chord ?? [],
      props.profile.touch
    ),
    count: conflict.bindings.length,
    layer: text.layer(props.profile, binding?.layer ?? 0)
  });
}

/** Bindings on a layer that no longer exists are not shown anywhere else. */
function shown(index: number): boolean {
  const layer = props.profile.bindings[index]?.layer;
  return layer !== undefined && layer < props.profile.layers.length;
}
</script>

<template>
  <q-card flat bordered class="meshwork-panel">
    <q-card-section>
      <h3 class="text-h6 q-my-none">{{
        t("settings.input.conflicts.title")
      }}</h3>
      <p class="meshwork-help q-mb-none" role="status">{{
        conflicts.length === 0
          ? t("settings.input.conflicts.none")
          : t("settings.input.conflicts.summary", {
              errors,
              warnings: conflicts.length - errors
            })
      }}</p>
      <ul v-if="conflicts.length > 0" class="meshwork-fact-list">
        <li v-for="(conflict, number) in conflicts" :key="number">
          <span>
            <q-icon
              :name="conflict.severity === 'error' ? 'error' : 'warning'"
              :color="conflict.severity === 'error' ? 'negative' : 'orange-9'"
              size="xs"
            />
            <strong>
              {{ t(`settings.input.conflicts.${conflict.severity}`) }}</strong
            >
            {{ message(conflict) }}
          </span>
          <ul class="q-pl-md q-my-none">
            <li v-for="index in conflict.bindings" :key="index">
              <a
                v-if="shown(index)"
                :href="`#${bindingElementId(index)}`"
                @click.prevent="emit('show', index)"
                >{{ text.binding(profile, index) }}</a
              >
              <span v-else>{{ text.binding(profile, index) }}</span>
              <q-btn
                flat
                dense
                no-caps
                size="sm"
                color="negative"
                :label="t('settings.input.conflicts.remove')"
                :aria-label="
                  t('settings.input.bindings.remove', {
                    binding: text.binding(profile, index)
                  })
                "
                @click="emit('change', removeBinding(profile, index))"
              />
            </li>
          </ul>
        </li>
      </ul>
    </q-card-section>
  </q-card>
</template>
