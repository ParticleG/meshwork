<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";
import PackageDetailView from "../../../features/library/PackageDetailView.vue";
const route = useRoute();

const MAX_ROUTE_VALUE_LENGTH = 256;

function normalizedRouteValue(value: unknown): string {
  return typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_ROUTE_VALUE_LENGTH
    ? value
    : "";
}

const packageDigest = computed(() => {
  const value: unknown = Reflect.get(route.params, "packageDigest");
  return normalizedRouteValue(value);
});
const archiveDigest = computed(() =>
  normalizedRouteValue(route.query.archiveDigest)
);
</script>

<template>
  <PackageDetailView
    :package-digest="packageDigest"
    :archive-digest="archiveDigest"
  />
</template>
