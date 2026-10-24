<script setup lang="ts">
import { shortDigest } from "../usePackageLibrary";
import type { Sha256Digest } from "@meshwork/package-format";

withDefaults(
  defineProps<{
    digest: Sha256Digest;
    full?: boolean;
    label: string;
  }>(),
  { full: false }
);
</script>

<template>
  <code class="meshwork-digest" :title="digest"
    ><span aria-hidden="true">{{ full ? digest : shortDigest(digest) }}</span
    ><span class="q-sr-only">{{ label }}: {{ digest }}</span></code
  >
</template>
