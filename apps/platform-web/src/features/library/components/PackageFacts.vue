<script setup lang="ts">
import { packageCoordinate } from "../usePackageLibrary";
import type { InstalledPackageDetails } from "../../../platform/packages/service";
import DigestText from "./DigestText.vue";

withDefaults(
  defineProps<{
    package: InstalledPackageDetails;
    compact?: boolean;
  }>(),
  { compact: false }
);
</script>

<template>
  <dl class="meshwork-meta-grid">
    <dt>Exact coordinate</dt>
    <dd>
      <code>{{ packageCoordinate(package) }}</code>
    </dd>
    <dt>Kind</dt>
    <dd>{{ package.kind }}</dd>
    <dt>Source</dt>
    <dd>{{ package.source }}</dd>
    <dt>Trust</dt>
    <dd>{{ package.trust }}</dd>
    <dt>Integrity</dt>
    <dd>Validated exact package and archive digests</dd>
    <dt>Package digest</dt>
    <dd>
      <DigestText
        :digest="package.packageDigest"
        label="Full package digest"
        :full="!compact"
      />
    </dd>
    <dt>Archive digest</dt>
    <dd>
      <DigestText
        :digest="package.archiveDigest"
        label="Full archive digest"
        :full="!compact"
      />
    </dd>
    <dt>Compatibility</dt>
    <dd>
      Platform API {{ package.compatibility.platformApi }} · Core semantics
      {{ package.compatibility.coreSemantics.join(", ") }}
    </dd>
    <dt>Active lock</dt>
    <dd>{{
      package.active ? "Referenced by the active exact lock" : "Not active"
    }}</dd>
  </dl>

  <section v-if="package.manifest.dependencies.length > 0" class="q-mt-md">
    <h3 class="text-subtitle2 q-my-none">Dependencies</h3>
    <ul class="meshwork-plain-list q-mt-sm">
      <li
        v-for="dependency in package.manifest.dependencies"
        :key="`${dependency.role}:${dependency.id}`"
      >
        <code>{{ dependency.id }}</code>
        <span>{{ dependency.range }} · {{ dependency.role }}</span>
      </li>
    </ul>
  </section>
  <p v-else class="meshwork-muted q-mb-none">No declared dependencies.</p>
</template>
