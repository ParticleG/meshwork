<script setup lang="ts">
import { computed } from "vue";
import type { PackageReference } from "../../../platform/packages/types";
import type { InstalledPackageDetails } from "../../../platform/packages/service";

const props = defineProps<{
  package: InstalledPackageDetails;
  activeGameAvailable: boolean;
  selectedResource?: PackageReference | null;
  busy: boolean;
}>();

const resourceSelected = computed(
  () =>
    props.package.kind === "resource" &&
    props.selectedResource?.packageDigest === props.package.packageDigest &&
    props.selectedResource.archiveDigest === props.package.archiveDigest
);

const emit = defineEmits<{
  activate: [value: InstalledPackageDetails];
  launch: [value: InstalledPackageDetails];
  selectResource: [value: InstalledPackageDetails];
  reinstall: [value: InstalledPackageDetails];
  delete: [value: InstalledPackageDetails];
}>();
</script>

<template>
  <div class="meshwork-actionbar" role="group" aria-label="Package actions">
    <template v-if="package.kind === 'game'">
      <q-chip
        v-if="package.active"
        color="positive"
        text-color="dark"
        icon="check_circle"
        >Active exact lock</q-chip
      >
      <q-btn
        v-else
        outline
        color="primary"
        no-caps
        label="Activate"
        :disable="busy"
        @click="emit('activate', package)"
      />
      <q-btn
        color="primary"
        no-caps
        label="Verify and launch"
        :loading="busy"
        @click="emit('launch', package)"
      />
    </template>

    <q-btn
      v-if="package.kind === 'resource'"
      outline
      color="primary"
      no-caps
      :label="resourceSelected ? 'Selected resource' : 'Select resource'"
      :disable="busy || resourceSelected || !activeGameAvailable"
      @click="emit('selectResource', package)"
    />

    <q-btn
      v-if="package.source === 'bundled'"
      flat
      color="primary"
      no-caps
      label="Reinstall bundled copy"
      :disable="busy"
      @click="emit('reinstall', package)"
    />

    <q-btn
      flat
      color="negative"
      no-caps
      label="Review deletion"
      :disable="busy"
      @click="emit('delete', package)"
    />
  </div>

  <p
    v-if="package.kind === 'resource' && !activeGameAvailable"
    class="meshwork-help q-mb-none"
  >
    Activate a compatible game before selecting a resource package.
  </p>
</template>
