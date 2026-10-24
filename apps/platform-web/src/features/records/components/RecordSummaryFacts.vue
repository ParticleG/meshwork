<script setup lang="ts">
import { computed } from "vue";
import type { BrowserSessionRecordSummary } from "../../../platform/records/browser-service";
import { sessionRecordOwner } from "../useSessionRecordLibrary";

const props = defineProps<{
  summary: BrowserSessionRecordSummary;
}>();

const MAX_ERROR_MESSAGE_CHARACTERS = 320;
const MAX_ERROR_CODE_CHARACTERS = 80;
const boundedErrorCode = computed(() => {
  const code = props.summary.error?.code;
  if (!code || code.length <= MAX_ERROR_CODE_CHARACTERS) return code;
  return `${code.slice(0, MAX_ERROR_CODE_CHARACTERS - 1)}…`;
});
const boundedErrorMessage = computed(() => {
  const message = props.summary.error?.message;
  if (!message || message.length <= MAX_ERROR_MESSAGE_CHARACTERS)
    return message;
  return `${message.slice(0, MAX_ERROR_MESSAGE_CHARACTERS - 1)}…`;
});
</script>

<template>
  <dl class="meshwork-meta-grid">
    <dt>Record kind</dt>
    <dd>{{ summary.kind }}</dd>
    <dt>Exact composite owner</dt>
    <dd
      ><code>{{ sessionRecordOwner(summary.identity) }}</code></dd
    >
    <dt>Game ID</dt>
    <dd
      ><code v-if="summary.gameId">{{ summary.gameId }}</code
      ><span v-else>Unavailable</span></dd
    >
    <dt>Verification state</dt>
    <dd>
      {{
        summary.quarantined
          ? "Quarantined — strict verification is required"
          : "Stored locally — strict verification is required before play"
      }}
    </dd>
    <dt>Record digest</dt>
    <dd
      ><code v-if="summary.recordDigest">{{ summary.recordDigest }}</code
      ><span v-else>Unavailable</span></dd
    >
    <dt>Exact lock digest</dt>
    <dd
      ><code v-if="summary.lockDigest">{{ summary.lockDigest }}</code
      ><span v-else>Unavailable</span></dd
    >
    <template v-if="summary.error">
      <dt>Stored error code</dt>
      <dd
        ><code>{{ boundedErrorCode }}</code></dd
      >
      <dt>Stored error detail</dt>
      <dd>{{ boundedErrorMessage }}</dd>
    </template>
  </dl>
</template>
