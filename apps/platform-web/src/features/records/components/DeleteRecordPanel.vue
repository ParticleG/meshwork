<script setup lang="ts">
import { ref, watch } from "vue";
import type { PendingSessionRecordDelete } from "../useSessionRecordLibrary";
import { sessionRecordOwner } from "../useSessionRecordLibrary";

const props = defineProps<{
  candidate: PendingSessionRecordDelete;
  busy: boolean;
}>();

const emit = defineEmits<{
  cancel: [];
  confirm: [];
}>();

const confirmed = ref(false);

watch(
  () => sessionRecordOwner(props.candidate.identity),
  () => {
    confirmed.value = false;
  }
);
</script>

<template>
  <q-card flat bordered class="meshwork-panel meshwork-delete-review q-mt-md">
    <q-card-section>
      <p class="meshwork-eyebrow q-mb-xs">Deletion review</p>
      <h3 class="text-h6 q-my-none">Confirm exact record deletion</h3>
      <p class="q-mt-sm">
        This deletes only the composite owner
        <code>{{ sessionRecordOwner(candidate.identity) }}</code
        >. A save and replay with the same ID are different owners.
      </p>
      <p class="q-mb-none">
        This record pins the exact package releases needed for verification.
        Deleting it releases only this owner's pins; it does not delete package
        releases, the other record kind, or another record ID.
      </p>
    </q-card-section>

    <q-separator />

    <q-card-section>
      <q-checkbox
        v-model="confirmed"
        color="negative"
        :label="`Delete only ${sessionRecordOwner(candidate.identity)} and release its exact package pins`"
        :disable="busy"
      />
    </q-card-section>

    <q-card-actions align="right" class="q-pa-md">
      <q-btn
        flat
        no-caps
        label="Cancel deletion"
        :disable="busy"
        @click="emit('cancel')"
      />
      <q-btn
        color="negative"
        no-caps
        :label="`Delete ${candidate.identity.kind}`"
        :loading="busy"
        :disable="!confirmed"
        @click="emit('confirm')"
      />
    </q-card-actions>
  </q-card>
</template>
