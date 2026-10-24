<script setup lang="ts">
import { ref, watch } from "vue";
import type { PendingPackageDelete } from "../usePackageLibrary";
import DigestText from "./DigestText.vue";

const props = defineProps<{
  candidate: PendingPackageDelete;
  busy: boolean;
}>();

const emit = defineEmits<{
  cancel: [];
  confirm: [forcedImpactConfirmed: boolean];
}>();

const forcedImpactConfirmed = ref(false);
const hasAffectedReferences = () =>
  props.candidate.preflight.affectedReferences.length > 0;

watch(
  () => props.candidate.package.packageDigest,
  () => {
    forcedImpactConfirmed.value = false;
  }
);
</script>

<template>
  <q-card flat bordered class="meshwork-panel meshwork-delete-review q-mt-md">
    <q-card-section>
      <p class="meshwork-eyebrow q-mb-xs">Deletion review</p>
      <h3 class="text-h6 q-my-none">Confirm exact package removal</h3>
      <p class="q-mt-sm q-mb-none">
        This removes only
        <code>{{ candidate.package.id }}@{{ candidate.package.version }}</code
        >.
      </p>
    </q-card-section>

    <q-separator />

    <q-card-section>
      <p v-if="!hasAffectedReferences()" class="q-my-none">
        No active game, save, or replay reference pins this exact package.
      </p>
      <template v-else>
        <p class="text-weight-medium q-mt-none">
          Forced deletion affects these exact references:
        </p>
        <ul class="meshwork-plain-list">
          <li
            v-for="affected in candidate.preflight.affectedReferences"
            :key="`${affected.kind}:${affected.ownerId}:${affected.reference.packageDigest}:${affected.reference.archiveDigest}`"
          >
            <span>{{ affected.kind }} · {{ affected.ownerId }}</span>
            <DigestText
              :digest="affected.reference.packageDigest"
              label="Affected package digest"
            />
            <DigestText
              :digest="affected.reference.archiveDigest"
              label="Affected archive digest"
            />
          </li>
        </ul>
        <q-checkbox
          v-model="forcedImpactConfirmed"
          label="I understand that forced deletion affects the listed active game, save, or replay references"
          color="negative"
        />
      </template>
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
        label="Delete exact package"
        :loading="busy"
        :disable="hasAffectedReferences() && !forcedImpactConfirmed"
        @click="emit('confirm', forcedImpactConfirmed)"
      />
    </q-card-actions>
  </q-card>
</template>
