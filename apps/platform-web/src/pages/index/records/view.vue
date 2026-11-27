<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";
import GameSessionView from "../../../features/play/GameSessionView.vue";
import { routeValue } from "../../../router/platform-paths";

const route = useRoute();
const id = computed(() => routeValue(route.query.id));
</script>

<template>
  <GameSessionView :key="id" :target="{ kind: 'save', id }" />
</template>
