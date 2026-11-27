<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";
import PackageMetadata from "../../../features/library/PackageMetadata.vue";
import { routeValue } from "../../../router/platform-paths";

const route = useRoute();
const digest = computed(() =>
  routeValue(Reflect.get(route.params, "packageDigest"))
);
</script>

<template>
  <PackageMetadata :key="digest" :digest="digest" />
</template>
