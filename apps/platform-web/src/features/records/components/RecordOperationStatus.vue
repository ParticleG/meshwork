<script setup lang="ts">
import type { SessionRecordOperationStatus } from "../useSessionRecordLibrary";

defineProps<{
  status: SessionRecordOperationStatus | null;
}>();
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
    <span>Action: {{ status.action }} · Code: {{ status.code }}</span>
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
      <span>Action: {{ status.action }} · Code: {{ status.code }}</span>
    </template>
    <span v-else class="q-sr-only">No record operation is in progress.</span>
  </div>
</template>
