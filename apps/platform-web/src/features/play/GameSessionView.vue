<script setup lang="ts">
import { computed, ref, useTemplateRef } from "vue";
import { useI18n } from "vue-i18n";
import { settingsPath } from "../../router/platform-paths";
import ReplayControls from "../records/ReplayControls.vue";
import SessionSettingsDialog from "../settings/SessionSettingsDialog.vue";
import SceneBoard from "./SceneBoard.vue";
import TouchOverlay from "./TouchOverlay.vue";
import { useGameSession, type SessionTarget } from "./useGameSession";

const props = defineProps<{ target: SessionTarget }>();
const { t } = useI18n();
const origins = ref<string[]>([]);
const userData = ref(false);
const settingsOpen = ref(false);
const boardView = useTemplateRef<InstanceType<typeof SceneBoard>>("board");
const overlayView =
  useTemplateRef<InstanceType<typeof TouchOverlay>>("overlay");
const {
  replay,
  title,
  coordinate,
  seed,
  permissions,
  needsConsent,
  session,
  scene,
  settings,
  graph,
  lockedSettings,
  loading,
  ready,
  opening,
  blocked,
  operating,
  saving,
  failed,
  error,
  notice,
  position,
  length,
  playing,
  speed,
  canStep,
  profile,
  hints,
  touchPressed,
  touchVisible,
  touchSurface,
  motion,
  motionNeeded,
  consume,
  load,
  launch,
  save,
  sendCell,
  applySettings,
  setAnimating,
  pressAction,
  releaseAction,
  activateAction,
  activateTouch,
  enableMotion,
  togglePlayback,
  step,
  restartReplay,
  resolveAsset
} = useGameSession(props.target, {
  root: computed(() => boardView.value?.root ?? null),
  board: computed(() => boardView.value?.grid ?? null),
  overlay: computed(() => overlayView.value?.container ?? null)
});
const settingsLink = computed(() =>
  replay || !coordinate.value
    ? undefined
    : settingsPath(coordinate.value.id, coordinate.value.version)
);
const motionStatus = computed(() => {
  switch (motion.value) {
    case "granted":
      return t("game.motionGranted");
    case "denied":
      return t("game.motionDenied");
    case "unsupported":
      return t("game.motionUnsupported");
    default:
      return null;
  }
});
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
          ref="board"
          :scene="scene"
          :interactive="!replay"
          :blocked="blocked"
          :resolve-asset="resolveAsset"
          :hints="hints"
          :is-bound="consume"
          :touch-surface="touchSurface"
          :compact="touchVisible"
          @cell="sendCell"
          @press="pressAction"
          @release="releaseAction"
          @activate="activateAction"
          @animating="setAnimating"
        >
          <TouchOverlay
            v-if="touchVisible && profile"
            ref="overlay"
            :controls="profile.touch"
            :pressed="touchPressed"
            @activate="activateTouch"
          />
        </SceneBoard>
        <ReplayControls
          v-if="replay"
          v-model:speed="speed"
          :position="position"
          :length="length"
          :playing="playing"
          :can-step="canStep"
          :busy="operating"
          @toggle="togglePlayback"
          @step="step"
          @restart="restartReplay"
        />
        <template v-else>
          <div
            class="row q-gutter-sm"
            role="group"
            :aria-label="t('game.recordActions')"
          >
            <q-btn
              outline
              color="primary"
              no-caps
              :label="t('game.save')"
              :disable="saving || failed"
              @click="save('save')"
            />
            <q-btn
              outline
              color="primary"
              no-caps
              :label="t('game.saveReplay')"
              :disable="saving || failed"
              @click="save('replay')"
            />
          </div>
          <div
            class="row items-center q-gutter-sm"
            role="group"
            :aria-label="t('game.settingsActions')"
          >
            <q-btn
              outline
              color="primary"
              no-caps
              icon="tune"
              :label="t('game.settings')"
              :disable="!graph || !settings || failed"
              @click="settingsOpen = true"
            />
            <q-btn
              v-if="settingsLink"
              flat
              color="primary"
              no-caps
              :label="t('game.allSettings')"
              :to="settingsLink"
            />
            <q-btn
              v-if="motionNeeded && motion !== 'granted'"
              outline
              color="primary"
              no-caps
              icon="screen_rotation"
              :label="t('game.enableMotion')"
              :loading="motion === 'pending'"
              @click="enableMotion"
            />
          </div>
          <p
            v-if="motionNeeded && motionStatus !== null"
            class="meshwork-status"
            role="status"
            >{{ motionStatus }}</p
          >
          <SessionSettingsDialog
            v-if="graph && settings"
            v-model="settingsOpen"
            :graph="graph"
            :snapshot="settings"
            :locked="lockedSettings"
            @apply="applySettings"
          />
        </template>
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
