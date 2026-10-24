<script setup lang="ts">
import { computed } from "vue";
import type { PackageOperationStatus } from "../usePackageLibrary";

const props = defineProps<{
  status: PackageOperationStatus | null;
}>();

const priorActivationLabel = computed(() => {
  if (props.status?.priorActivationRemains === null)
    return "No prior activation was available.";
  return props.status?.priorActivationRemains
    ? "The prior activation remains available."
    : "The prior activation does not remain active.";
});
</script>

<template>
  <div
    v-if="status?.tone === 'error'"
    class="meshwork-status meshwork-status--error"
    role="alert"
    aria-live="assertive"
    aria-atomic="true"
  >
    <strong>{{ status.message }}</strong>
    <span>Stage: {{ status.stage }} · Code: {{ status.code }}</span>
    <span>{{ priorActivationLabel }}</span>
  </div>
  <div
    v-else
    class="meshwork-status"
    role="status"
    aria-live="polite"
    aria-atomic="true"
  >
    <template v-if="status">
      <strong>{{ status.message }}</strong>
      <span>Stage: {{ status.stage }} · Code: {{ status.code }}</span>
      <span>{{ priorActivationLabel }}</span>
    </template>
    <span v-else class="q-sr-only">No package operation is in progress.</span>
  </div>
</template>
