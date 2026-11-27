<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";
import GameSessionView from "../../../features/play/GameSessionView.vue";
import { routeValue } from "../../../router/platform-paths";

const route = useRoute();
const id = computed(() => routeValue(Reflect.get(route.params, "gameId")));
const version = computed(() => routeValue(route.query.version));
</script>

<template>
  <GameSessionView
    :key="route.fullPath"
    :target="{ kind: 'application', id, version, seed: route.query.seed }"
  />
</template>
