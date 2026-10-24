<script setup lang="ts">
import { computed, type Component } from "vue";
import { useRoute } from "vue-router";
import CapsuleVirusPlayView from "../../../features/play/CapsuleVirusPlayView.vue";
import DiskFlippingPlayView from "../../../features/play/DiskFlippingPlayView.vue";
import FallingBlocksPlayView from "../../../features/play/FallingBlocksPlayView.vue";
import MatchThreePlayView from "../../../features/play/MatchThreePlayView.vue";
import MicroTacticsPlayView from "../../../features/play/MicroTacticsPlayView.vue";
import { FIRST_PARTY_PLAY_ROUTES } from "../../../platform/play-routes";

interface PlayViewRegistration {
  readonly component: Component;
  readonly props: Readonly<Record<string, string>>;
}

const PLAY_VIEW_BY_GAME_ID: Readonly<Record<string, PlayViewRegistration>> =
  Object.freeze({
    "capsule-virus": Object.freeze({
      component: CapsuleVirusPlayView,
      props: Object.freeze({})
    }),
    "disk-flipping": Object.freeze({
      component: DiskFlippingPlayView,
      props: Object.freeze({ gameId: "disk-flipping" })
    }),
    "falling-blocks": Object.freeze({
      component: FallingBlocksPlayView,
      props: Object.freeze({})
    }),
    "match-three": Object.freeze({
      component: MatchThreePlayView,
      props: Object.freeze({})
    }),
    "micro-tactics": Object.freeze({
      component: MicroTacticsPlayView,
      props: Object.freeze({})
    })
  });

const route = useRoute();
const gameId = computed(() => {
  const value = (
    route.params as Record<string, string | readonly string[] | undefined>
  ).gameId;
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
});
const registration = computed(() =>
  Object.hasOwn(PLAY_VIEW_BY_GAME_ID, gameId.value)
    ? PLAY_VIEW_BY_GAME_ID[gameId.value]
    : undefined
);
</script>

<template>
  <component
    :is="registration.component"
    v-if="registration"
    :key="gameId"
    v-bind="registration.props"
  />
  <q-page v-else padding>
    <section aria-labelledby="unsupported-game-title">
      <h1 id="unsupported-game-title" class="text-h4">Unsupported game</h1>
      <p>
        “{{ gameId }}” is not available. Choose one of the supported games.
      </p>
      <div class="row q-gutter-sm">
        <q-btn
          color="primary"
          :to="FIRST_PARTY_PLAY_ROUTES['disk-flipping']"
          label="Open Disk Flipping"
        />
        <q-btn
          color="secondary"
          :to="FIRST_PARTY_PLAY_ROUTES['falling-blocks']"
          label="Open Falling Blocks"
        />
        <q-btn
          outline
          color="secondary"
          :to="FIRST_PARTY_PLAY_ROUTES['match-three']"
          label="Open Match Three"
        />
        <q-btn
          outline
          color="primary"
          :to="FIRST_PARTY_PLAY_ROUTES['micro-tactics']"
          label="Open Micro Tactics"
        />
        <q-btn
          outline
          color="accent"
          :to="FIRST_PARTY_PLAY_ROUTES['capsule-virus']"
          label="Open Capsule Virus"
        />
        <q-btn flat to="/" label="Return home" />
      </div>
    </section>
  </q-page>
</template>
