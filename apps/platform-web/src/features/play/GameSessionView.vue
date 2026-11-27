<script setup lang="ts">
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import ReplayControls from "../records/ReplayControls.vue";
import SceneBoard from "./SceneBoard.vue";
import { useGameSession, type SessionTarget } from "./useGameSession";

const props = defineProps<{ target: SessionTarget }>();
const { t } = useI18n();
const origins = ref<string[]>([]);
const userData = ref(false);
const {
  replay,
  title,
  coordinate,
  seed,
  permissions,
  needsConsent,
  session,
  scene,
  loading,
  ready,
  opening,
  blocked,
  operating,
  animating,
  error,
  notice,
  position,
  length,
  playing,
  canStep,
  load,
  launch,
  sendInput,
  save,
  togglePlayback,
  step,
  restartReplay,
  resolveAsset
} = useGameSession(props.target);
</script>

<template>
  <q-page padding>
    <main class="meshwork-page" aria-labelledby="session-title">
      <nav aria-label="Session navigation">
        <q-btn
          flat
          color="primary"
          no-caps
          icon="arrow_back"
          :to="target.kind === 'application' ? '/' : '/records'"
          :label="t(target.kind === 'application' ? 'nav.apps' : 'nav.records')"
        />
      </nav>
      <header>
        <p v-if="replay" class="q-mb-xs meshwork-muted">{{
          t("replay.title")
        }}</p>
        <h1 id="session-title" class="text-h3 q-my-none meshwork-wrap">{{
          title
        }}</h1>
        <p v-if="coordinate" class="meshwork-muted q-mb-none">
          <code>{{ coordinate.id }}</code> · {{ coordinate.version }}
          <span v-if="seed !== undefined">
            · {{ t("game.seed", { seed }) }}</span
          >
        </p>
      </header>

      <p v-if="loading || opening" class="meshwork-loading" role="status">{{
        t("game.loading")
      }}</p>
      <p
        v-if="error !== null"
        class="meshwork-status meshwork-status--error"
        role="alert"
        >{{ error }}</p
      >
      <p v-if="notice !== null" class="meshwork-status" role="status">{{
        notice
      }}</p>

      <template v-if="scene && session">
        <SceneBoard
          :scene="scene"
          :interactive="!replay"
          :blocked="blocked"
          :resolve-asset="resolveAsset"
          @input="sendInput"
          @animating="animating = $event"
        />
        <ReplayControls
          v-if="replay"
          :position="position"
          :length="length"
          :playing="playing"
          :can-step="canStep"
          :busy="operating"
          @toggle="togglePlayback"
          @step="step"
          @restart="restartReplay"
        />
        <div
          v-else
          class="row q-gutter-sm"
          :aria-label="t('game.recordActions')"
        >
          <q-btn
            outline
            color="primary"
            no-caps
            :label="t('game.save')"
            :disable="blocked"
            @click="save('save')"
          />
          <q-btn
            outline
            color="primary"
            no-caps
            :label="t('game.saveReplay')"
            :disable="blocked"
            @click="save('replay')"
          />
        </div>
      </template>
      <q-card
        v-else-if="!loading && !opening && ready && permissions && needsConsent"
        flat
        bordered
        class="meshwork-panel"
      >
        <q-card-section>
          <fieldset class="q-pa-md">
            <legend class="text-subtitle1">{{
              t("catalog.permissions")
            }}</legend>
            <p>{{ t("game.permissionHint") }}</p>
            <div v-for="origin in permissions.network" :key="origin">
              <q-checkbox
                v-model="origins"
                :val="origin"
                :label="t('game.networkAccess', { origin })"
              />
            </div>
            <q-checkbox
              v-if="permissions.userData"
              v-model="userData"
              :label="t('game.userDataAccess')"
            />
          </fieldset>
        </q-card-section>
        <q-card-actions class="q-px-md q-pb-md">
          <q-btn
            color="primary"
            no-caps
            :label="
              t(target.kind === 'save' ? 'records.resume' : 'common.play')
            "
            @click="launch(origins, userData)"
          />
        </q-card-actions>
      </q-card>
      <div v-else-if="!loading && !opening && error !== null">
        <q-btn
          outline
          color="primary"
          no-caps
          :label="t('common.retry')"
          @click="ready ? launch() : load()"
        />
      </div>
    </main>
  </q-page>
</template>
