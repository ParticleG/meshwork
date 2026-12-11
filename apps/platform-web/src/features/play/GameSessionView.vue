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
const { immersive, toggleImmersive } = useImmersivePlay(
  () => !replay && session.value !== null && scene.value !== null,
  () => coarsePointer.value || touchVisible.value
);
const immersiveStyle = {
  "--meshwork-play-header-height": `${PLAY_HEADER_HEIGHT}px`
};
const backLink = props.target.kind === "application" ? "/" : "/records";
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
        disabled: !graph.value || !settings.value || failed.value,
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
    settingsActions.push({
      label: immersive.value ? "game.exitImmersive" : "game.enterImmersive",
      icon: immersive.value ? "fullscreen_exit" : "fullscreen",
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
        v-if="immersive"
        class="row items-center no-wrap meshwork-play-bar"
        :aria-label="t('game.sessionNavigation')"
      >
        <q-btn
          flat
          round
          dense
          icon="arrow_back"
          :aria-label="t(backLabel)"
          :to="backLink"
        />
        <h1
          id="session-title"
          class="col ellipsis text-subtitle1 text-weight-bold q-ma-none"
          :title="title"
          >{{ title }}</h1
        >
        <q-btn-dropdown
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
            <template v-for="(group, index) in actionGroups" :key="group.label">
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
      <template v-else>
        <nav :aria-label="t('game.sessionNavigation')">
          <q-btn
            flat
            color="primary"
            no-caps
            icon="arrow_back"
            :to="backLink"
            :label="t(backLabel)"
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
      </template>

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
        <SceneBoard
          ref="board"
          :scene="scene"
          :interactive="!replay"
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
    </div>
  </q-page>
</template>
