<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";
import AppSettingsView from "../../features/settings/AppSettingsView.vue";
import { routeValue } from "../../router/platform-paths";

const route = useRoute();
const application = computed(() => routeValue(route.query.app));
const version = computed(() => routeValue(route.query.version));
</script>

<template>
  <AppSettingsView
    :key="`${application}@${version}`"
    :application="application"
    :version="version"
  />
</template>
