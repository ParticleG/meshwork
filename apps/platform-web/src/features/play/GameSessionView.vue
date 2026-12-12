<script setup lang="ts">
import { computed, inject, ref, useTemplateRef } from "vue";
import { useI18n } from "vue-i18n";
import { offlineUpdateKey } from "../../platform/offline-update";
import { settingsPath } from "../../router/platform-paths";
import ReplayControls from "../records/ReplayControls.vue";
import SessionSettingsDialog from "../settings/SessionSettingsDialog.vue";
import SceneBoard from "./SceneBoard.vue";
import TouchOverlay from "./TouchOverlay.vue";
import { useGameSession, type SessionTarget } from "./useGameSession";
import { PLAY_HEADER_HEIGHT } from "./stage-geometry";
import { useImmersivePlay } from "./useImmersivePlay";

const props = defineProps<{ target: SessionTarget }>();
const { t } = useI18n();
const { state: updateState, apply: applyUpdate } = inject(offlineUpdateKey)!;
const updatePending = computed(() => updateState.value !== "current");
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
  paused,
  setPaused,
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
  coarsePointer,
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
const backLink = props.target.kind === "application" ? "/" : "/records";
const { immersive, toggleImmersive, fullscreen, startPlay, toggleFullscreen } =
  useImmersivePlay(
    () => !replay && ready.value && (!needsConsent.value || !!session.value),
    () => coarsePointer.value || touchVisible.value,
    backLink
  );
const launchLabel =
  props.target.kind === "save" ? "records.resume" : "common.play";

function play(): void {
  // Use the button's activation before opening the asynchronous session.
  startPlay();
  void launch(origins.value, userData.value);
}

const immersiveStyle = {
  "--meshwork-play-header-height": `${PLAY_HEADER_HEIGHT}px`
};
const backLabel =
  props.target.kind === "application" ? "nav.apps" : "nav.records";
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

type SessionAction = {
  label: string;
  icon?: string;
  disabled?: boolean;
  loading?: boolean;
  to?: string;
  run?: () => void;
};

// The page and compact menu expose the same actions in the same order.
const actionGroups = computed<{ label: string; actions: SessionAction[] }[]>(
  () => {
    const settingsActions: SessionAction[] = [
      {
        label: "game.settings",
        icon: "tune",
        disabled:
          !graph.value || !settings.value || failed.value || paused.value,
        run: () => {
          settingsOpen.value = true;
        }
      }
    ];
    if (settingsLink.value)
      settingsActions.push({
        label: "game.allSettings",
        to: settingsLink.value
      });
    if (motionNeeded.value && motion.value !== "granted")
      settingsActions.push({
        label: "game.enableMotion",
        icon: "screen_rotation",
        loading: motion.value === "pending",
        run: enableMotion
      });
    if (document.fullscreenEnabled)
      settingsActions.push({
        label: fullscreen.value
          ? "game.exitFullscreen"
          : "game.enterFullscreen",
        icon: fullscreen.value ? "fullscreen_exit" : "fullscreen",
        run: toggleFullscreen
      });
    settingsActions.push({
      label: immersive.value ? "game.exitImmersive" : "game.enterImmersive",
      icon: immersive.value ? "close_fullscreen" : "open_in_full",
      run: toggleImmersive
    });
    const cannotSave = saving.value || failed.value;
    return [
      {
        label: "game.recordActions",
        actions: [
          { label: "game.save", disabled: cannotSave, run: () => save("save") },
          {
            label: "game.saveReplay",
            disabled: cannotSave,
            run: () => save("replay")
          }
        ]
      },
      { label: "game.settingsActions", actions: settingsActions }
    ];
  }
);
</script>

<template>
  <q-page padding aria-labelledby="session-title">
    <div
      :class="
        immersive
          ? 'meshwork-immersive meshwork-touch-surface'
          : 'meshwork-page'
      "
      :style="immersive ? immersiveStyle : undefined"
    >
      <nav
        class="row items-center no-wrap"
        :class="{ 'meshwork-play-bar': immersive }"
        :aria-label="t('game.sessionNavigation')"
      >
        <q-btn
          flat
          no-caps
          :round="immersive"
          :dense="immersive"
          :color="immersive ? undefined : 'primary'"
          icon="arrow_back"
          :label="immersive ? undefined : t(backLabel)"
          :aria-label="t(backLabel)"
          :to="backLink"
        />
        <h1
          v-if="immersive"
          id="session-title"
          class="col ellipsis text-subtitle1 text-weight-bold q-ma-none"
          :title="title"
          >{{ title }}</h1
        >
        <q-space v-else />
        <q-btn
          v-if="!replay && session && !paused && !failed"
          flat
          no-caps
          :round="immersive"
          :dense="immersive"
          icon="pause"
          :label="immersive ? undefined : t('game.pause')"
          :aria-label="t('game.pause')"
          @click="setPaused(true)"
        />
        <q-btn-dropdown
          v-if="immersive && (session || updatePending)"
          flat
          dense
          auto-close
          no-icon-animation
          dropdown-icon="more_vert"
          :toggle-aria-label="
            t(updatePending ? 'game.sessionMenuWithUpdate' : 'game.sessionMenu')
          "
        >
          <template #label>
            <q-badge
              v-if="updatePending"
              rounded
              color="negative"
              class="absolute-top-right q-mt-xs q-mr-xs"
              aria-hidden="true"
            />
          </template>
          <q-list dense>
            <template v-if="updatePending">
              <q-item
                clickable
                :disable="saving || updateState === 'applying'"
                @click="applyUpdate"
              >
                <q-item-section>
                  <q-item-label>{{ t("update.reload") }}</q-item-label>
                  <q-item-label caption>{{
                    t("update.saveFirst")
                  }}</q-item-label>
                </q-item-section>
              </q-item>
              <q-separator />
            </template>
            <template
              v-for="(group, index) in session ? actionGroups : []"
              :key="group.label"
            >
              <q-separator v-if="index" />
              <q-item
                v-for="action in group.actions"
                :key="action.label"
                clickable
                :disable="action.disabled || action.loading"
                :to="action.to"
                @click="action.run?.()"
              >
                <q-item-section>{{ t(action.label) }}</q-item-section>
              </q-item>
            </template>
          </q-list>
        </q-btn-dropdown>
      </nav>
      <header v-if="!immersive">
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

      <div class="meshwork-session-feedback">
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
        <p
          v-if="immersive && motionNeeded && motionStatus !== null"
          class="meshwork-status"
          role="status"
          >{{ motionStatus }}</p
        >
      </div>

      <template v-if="scene && session">
        <div class="relative-position meshwork-play-area">
          <SceneBoard
            ref="board"
            :scene="scene"
            :interactive="!replay"
            :paused="paused"
            :blocked="blocked"
            :resolve-asset="resolveAsset"
            :hints="hints"
            :is-bound="consume"
            :touch-surface="touchSurface"
            :immersive="immersive"
            :touch-controls="touchVisible"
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
          <div
            v-if="paused"
            class="absolute-full column items-center justify-center meshwork-pause-overlay"
          >
            <strong role="status" class="text-h6 q-mb-md">{{
              t("game.paused")
            }}</strong>
            <q-btn
              autofocus
              unelevated
              no-caps
              rounded
              size="lg"
              color="primary"
              icon="play_arrow"
              :label="t('game.resume')"
              @click="setPaused(false)"
            />
          </div>
        </div>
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
          <template v-if="!immersive">
            <div
              v-for="group in actionGroups"
              :key="group.label"
              class="row items-center q-gutter-sm"
              role="group"
              :aria-label="t(group.label)"
            >
              <q-btn
                v-for="action in group.actions"
                :key="action.label"
                :outline="!action.to"
                :flat="!!action.to"
                color="primary"
                no-caps
                :icon="action.icon"
                :label="t(action.label)"
                :disable="action.disabled"
                :loading="action.loading"
                :to="action.to"
                @click="action.run?.()"
              />
            </div>
          </template>
          <p
            v-if="!immersive && motionNeeded && motionStatus !== null"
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
      <div
        v-else-if="!replay && ready && !needsConsent"
        class="flex flex-center meshwork-play-prompt"
      >
        <q-btn
          unelevated
          no-caps
          rounded
          size="lg"
          color="primary"
          icon="play_arrow"
          :loading="opening"
          :label="t(launchLabel)"
          @click="play"
        />
      </div>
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
            :label="t(launchLabel)"
            @click="play"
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
    </div>
  </q-page>
</template>
