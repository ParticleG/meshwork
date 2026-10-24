<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";
import SessionRecordDetailView from "../../../features/records/SessionRecordDetailView.vue";

const route = useRoute();

const MAX_ROUTE_VALUE_LENGTH = 256;

function normalizedQueryValue(value: unknown): string {
  return typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_ROUTE_VALUE_LENGTH
    ? value
    : "";
}

const kind = computed(() => normalizedQueryValue(route.query.kind));
const recordId = computed(() => normalizedQueryValue(route.query.id));
</script>

<template>
  <SessionRecordDetailView :kind="kind" :record-id="recordId" />
</template>
