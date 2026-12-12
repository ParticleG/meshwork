<script setup lang="ts">
import { provide, ref } from "vue";
import { useI18n } from "vue-i18n";
import { offlineUpdateKey, useOfflineUpdate } from "../platform/offline-update";

const { t } = useI18n();
const offlineUpdate = useOfflineUpdate();
provide(offlineUpdateKey, offlineUpdate);
const { state: updateState, apply: applyUpdate } = offlineUpdate;
const navigation = [
  { label: "nav.apps", icon: "home", to: "/" },
  { label: "nav.library", icon: "inventory_2", to: "/library" },
  { label: "nav.records", icon: "save", to: "/records" },
  { label: "nav.import", icon: "upload_file", to: "/install" }
] as const;

const drawerOpen = ref(false);
</script>

<template>
  <q-layout view="hHh Lpr lFf" class="meshwork-shell">
    <q-header class="meshwork-header">
      <q-toolbar class="meshwork-toolbar">
        <q-btn
          class="lt-md"
          flat
          dense
          round
          icon="menu"
          aria-label="Open product navigation"
          @click="drawerOpen = !drawerOpen"
        />

        <q-toolbar-title class="meshwork-brand">
          <router-link to="/" aria-label="Meshwork home">
            <span class="meshwork-brand-mark" aria-hidden="true">M</span>
            <span>
              <strong>Meshwork</strong>
              <small>Local package platform</small>
            </span>
          </router-link>
        </q-toolbar-title>

        <q-tabs class="gt-sm" dense shrink active-color="secondary">
          <q-route-tab
            v-for="item in navigation"
            :key="item.to"
            :to="item.to"
            :label="t(item.label)"
            :exact="item.to === '/'"
            no-caps
          />
        </q-tabs>
      </q-toolbar>
      <q-banner
        v-if="updateState !== 'current'"
        dense
        inline-actions
        class="bg-primary text-white"
        role="status"
      >
        {{ t("update.available") }}
        {{ t("update.saveFirst") }}
        <template #action>
          <q-btn
            flat
            no-caps
            :label="t('update.reload')"
            :loading="updateState === 'applying'"
            @click="applyUpdate"
          />
        </template>
      </q-banner>
    </q-header>

    <q-drawer
      v-model="drawerOpen"
      bordered
      behavior="mobile"
      class="meshwork-drawer"
    >
      <q-list padding aria-label="Product navigation">
        <q-item-label header>Meshwork</q-item-label>
        <q-item
          v-for="item in navigation"
          :key="item.to"
          v-ripple
          clickable
          :to="item.to"
          :exact="item.to === '/'"
          @click="drawerOpen = false"
        >
          <q-item-section avatar>
            <q-icon :name="item.icon" />
          </q-item-section>
          <q-item-section>{{ t(item.label) }}</q-item-section>
        </q-item>
      </q-list>
    </q-drawer>

    <q-page-container>
      <router-view />
    </q-page-container>
  </q-layout>
</template>

<style>
:root {
  --meshwork-canvas: #f1f3ef;
  --meshwork-surface: #fafbf7;
  --meshwork-surface-strong: #e9ede7;
  --meshwork-ink: #17212b;
  --meshwork-muted: #52616b;
  --meshwork-line: #c9d1cc;
  --meshwork-accent: #1856a3;
  --meshwork-accent-soft: #e3ebf5;
  --meshwork-error: #a12c35;
  --meshwork-error-soft: #f6e5e5;
  --meshwork-space-1: 0.25rem;
  --meshwork-space-2: 0.5rem;
  --meshwork-space-3: 0.75rem;
  --meshwork-space-4: 1rem;
  --meshwork-space-6: 1.5rem;
  --meshwork-space-8: 2rem;
  --meshwork-space-12: 3rem;
  --meshwork-radius-sm: 0.25rem;
  --meshwork-radius-md: 0.5rem;
  --meshwork-shadow: 0 0.5rem 1.5rem rgb(23 33 43 / 8%);
  --meshwork-content-max: 74rem;
  --meshwork-copy-max: 46rem;
  --meshwork-meta-column-min: 16rem;
  --meshwork-border-thin: 0.0625rem;
  --meshwork-font-brand: 1rem;
  --meshwork-font-xs: 0.7rem;
  --meshwork-font-code: 0.78rem;
  --meshwork-font-lede: 1.05rem;
  --meshwork-leading-tight: 1.1;
  --meshwork-leading-body: 1.55;
  --meshwork-leading-relaxed: 1.65;
  --meshwork-tracking-heading: -0.015em;
  --meshwork-tracking-caps: 0.08em;
  --meshwork-tracking-label: 0.04em;
  --meshwork-safe-top: env(safe-area-inset-top, 0px);
  --meshwork-safe-right: env(safe-area-inset-right, 0px);
  --meshwork-safe-bottom: env(safe-area-inset-bottom, 0px);
  --meshwork-safe-left: env(safe-area-inset-left, 0px);
}

body {
  margin: 0;
  background: var(--meshwork-canvas);
  color: var(--meshwork-ink);
  font-family: "Avenir Next", Avenir, "Segoe UI", sans-serif;
}

h1,
h2,
h3,
.meshwork-brand {
  font-family: Charter, "Bitstream Charter", "Iowan Old Style", serif;
  letter-spacing: var(--meshwork-tracking-heading);
}

a:focus-visible,
button:focus-visible,
[tabindex]:focus-visible {
  outline: var(--meshwork-space-1) solid var(--meshwork-accent);
  outline-offset: var(--meshwork-space-1);
}

.meshwork-shell {
  min-height: 100vh;
  background: var(--meshwork-canvas);
  color: var(--meshwork-ink);
}

.meshwork-header {
  background: var(--meshwork-ink);
  color: var(--meshwork-surface);
  border-bottom: var(--meshwork-space-1) solid var(--meshwork-accent);
}

.meshwork-toolbar {
  min-height: var(--meshwork-space-12);
  padding-inline: var(--meshwork-space-4);
}

.meshwork-brand a {
  display: inline-flex;
  align-items: center;
  gap: var(--meshwork-space-3);
  color: inherit;
  text-decoration: none;
}

.meshwork-brand-mark {
  display: inline-grid;
  width: var(--meshwork-space-8);
  height: var(--meshwork-space-8);
  place-items: center;
  border: var(--meshwork-border-thin) solid currentColor;
  border-radius: var(--meshwork-radius-sm);
  font-family: ui-monospace, "Cascadia Code", monospace;
  font-size: var(--meshwork-font-brand);
}

.meshwork-brand strong,
.meshwork-brand small {
  display: block;
  line-height: var(--meshwork-leading-tight);
}

.meshwork-brand small {
  margin-top: var(--meshwork-space-1);
  color: var(--meshwork-line);
  font-family: "Avenir Next", Avenir, "Segoe UI", sans-serif;
  font-size: var(--meshwork-font-xs);
  letter-spacing: var(--meshwork-tracking-caps);
  text-transform: uppercase;
}

.meshwork-drawer {
  background: var(--meshwork-surface);
  color: var(--meshwork-ink);
}

.meshwork-page {
  display: grid;
  gap: var(--meshwork-space-6);
  width: min(100%, var(--meshwork-content-max));
  margin-inline: auto;
}

.meshwork-page-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--meshwork-space-4);
  padding-block: var(--meshwork-space-4);
}

.meshwork-page-heading > :first-child {
  min-width: min(100%, var(--meshwork-copy-max));
}

.meshwork-lede {
  max-width: var(--meshwork-copy-max);
  color: var(--meshwork-muted);
  font-size: var(--meshwork-font-lede);
  line-height: var(--meshwork-leading-relaxed);
}

.meshwork-help,
.meshwork-muted {
  color: var(--meshwork-muted);
  line-height: var(--meshwork-leading-body);
}

.meshwork-stack {
  display: grid;
  gap: var(--meshwork-space-6);
}

.meshwork-panel {
  overflow: hidden;
  border-color: var(--meshwork-line);
  border-radius: var(--meshwork-radius-md);
  background: var(--meshwork-surface);
  box-shadow: var(--meshwork-shadow);
}

.meshwork-meta-grid {
  display: grid;
  grid-template-columns: repeat(
    auto-fit,
    minmax(min(100%, var(--meshwork-meta-column-min)), 1fr)
  );
  gap: var(--meshwork-space-2) var(--meshwork-space-6);
  margin: 0;
}

.meshwork-meta-grid dt {
  color: var(--meshwork-muted);
  font-size: var(--meshwork-font-code);
  font-weight: 700;
  letter-spacing: var(--meshwork-tracking-label);
  text-transform: uppercase;
}

.meshwork-meta-grid dd {
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;
}

.meshwork-wrap,
.meshwork-page code {
  overflow-wrap: anywhere;
}

.meshwork-page code {
  color: var(--meshwork-ink);
  font-family: ui-monospace, "Cascadia Code", monospace;
  white-space: normal;
}

.meshwork-fact-list {
  margin-block: var(--meshwork-space-2) 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: var(--meshwork-space-2);
}

.meshwork-fact-list > li {
  display: grid;
  gap: var(--meshwork-space-1);
  min-width: 0;
  padding: var(--meshwork-space-3);
  border-left: var(--meshwork-space-1) solid var(--meshwork-line);
  background: var(--meshwork-surface-strong);
  overflow-wrap: anywhere;
}

.meshwork-status {
  display: grid;
  gap: var(--meshwork-space-1);
  padding: var(--meshwork-space-3) var(--meshwork-space-4);
  border: var(--meshwork-border-thin) solid var(--meshwork-line);
  border-left: var(--meshwork-space-1) solid var(--meshwork-accent);
  border-radius: var(--meshwork-radius-sm);
  background: var(--meshwork-accent-soft);
  color: var(--meshwork-ink);
}

.meshwork-status--error {
  border-color: var(--meshwork-error);
  background: var(--meshwork-error-soft);
}

.meshwork-loading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: var(--meshwork-space-3);
  min-height: calc(var(--meshwork-space-12) * 2);
  color: var(--meshwork-muted);
}

/* Surfaces that interpret touches themselves: no panning, zooming, selection or callouts. */
.meshwork-touch-surface {
  touch-action: none;
  user-select: none;
  -webkit-touch-callout: none;
}

.meshwork-play-locked,
.meshwork-play-locked body {
  block-size: 100dvh;
  overflow: hidden;
  overscroll-behavior: none;
}

.meshwork-play-locked .meshwork-header {
  visibility: hidden;
}

.meshwork-immersive {
  --meshwork-play-bar-height: 44px;
  position: fixed;
  inset: 0;
  /* Above the Quasar header and drawer, below its menu and dialog portals. */
  z-index: 3001;
  display: flex;
  flex-direction: column;
  block-size: 100dvh;
  box-sizing: border-box;
  padding: var(--meshwork-safe-top) var(--meshwork-safe-right)
    var(--meshwork-safe-bottom) var(--meshwork-safe-left);
  overflow: hidden;
  overscroll-behavior: none;
  background: var(--meshwork-canvas);
}

.meshwork-play-bar {
  flex: none;
  block-size: var(--meshwork-play-bar-height);
  gap: var(--meshwork-space-2);
  padding-inline: var(--meshwork-space-1);
  border-bottom: var(--meshwork-border-thin) solid var(--meshwork-line);
  background: var(--meshwork-surface);
}

.meshwork-play-bar > .q-btn {
  min-inline-size: var(--meshwork-play-bar-height);
  block-size: 100%;
}

.meshwork-play-prompt {
  min-block-size: 40dvh;
  background: var(--meshwork-surface-strong);
}

.meshwork-immersive > .meshwork-play-prompt,
.meshwork-immersive > .meshwork-play-area {
  display: flex;
  flex: 1;
  min-block-size: 0;
}

.meshwork-pause-overlay {
  z-index: 2;
  background: color-mix(in srgb, var(--meshwork-canvas) 86%, transparent);
}

.meshwork-board--immersive {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 0;
  min-block-size: 0;
}

.meshwork-board--immersive > .scene-status {
  flex: 0 0
    calc(var(--meshwork-play-header-height) - var(--meshwork-play-bar-height));
  box-sizing: border-box;
  margin: 0;
  padding: 2px var(--meshwork-space-3);
  overflow: hidden;
  font-size: 0.875rem;
  line-height: 1.25;
}

.meshwork-session-feedback {
  display: contents;
}

/* Announcements stay visible without moving the board or its hit targets. */
.meshwork-immersive > .meshwork-session-feedback {
  position: absolute;
  inset: calc(var(--meshwork-safe-top) + var(--meshwork-play-header-height))
    var(--meshwork-safe-right) auto var(--meshwork-safe-left);
  z-index: 2;
  display: grid;
  justify-items: end;
  pointer-events: none;
}

.meshwork-immersive .meshwork-session-feedback > p {
  flex: none;
  max-block-size: min(4.5rem, 15dvh);
  margin: 0;
  padding: var(--meshwork-space-1) var(--meshwork-space-3);
  overflow: auto;
  font-size: 0.875rem;
  line-height: 1.25;
}

.meshwork-board--immersive > .row {
  position: absolute;
  inset: auto 0 0;
  z-index: 1;
  max-block-size: 24dvh;
  margin: 0;
  overflow: auto;
  pointer-events: none;
}

.meshwork-board--immersive > .row > .q-btn {
  pointer-events: auto;
}

.meshwork-visually-hidden {
  position: absolute;
  inline-size: 1px;
  block-size: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

/* The overlay and board share the same box in live play and the editor. */
.meshwork-stage {
  position: relative;
  min-inline-size: 0;
  min-block-size: 0;
}

.meshwork-stage--fitted {
  display: grid;
  place-items: center;
  container-type: size;
  overflow: hidden;
  background: var(--meshwork-canvas);
  box-shadow: inset 0 0 0 var(--meshwork-border-thin) var(--meshwork-line);
}

.meshwork-board--immersive > .meshwork-stage {
  flex: 1;
}

.meshwork-touch-overlay {
  position: absolute;
  inset: 0;
  z-index: 1;
  container-type: size;
  /* Only controls catch a pointer. Empty space belongs to the board beneath. */
  pointer-events: none;
}

.meshwork-touch-control {
  position: absolute;
  display: grid;
  place-items: center;
  box-sizing: border-box;
  margin: 0;
  padding: var(--meshwork-space-1);
  overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--meshwork-accent) 72%, transparent);
  border-radius: var(--meshwork-radius-md);
  background: color-mix(in srgb, var(--meshwork-surface) 45%, transparent);
  color: var(--meshwork-ink);
  font: inherit;
  font-size: clamp(0.66rem, 4cqmin, 0.94rem);
  font-weight: 650;
  line-height: 1.15;
  text-align: center;
  overflow-wrap: anywhere;
  text-shadow:
    0 0 2px var(--meshwork-surface),
    0 0 3px var(--meshwork-surface);
  cursor: pointer;
  pointer-events: auto;
}

.meshwork-touch-control--active {
  border-color: var(--meshwork-accent);
  background: color-mix(in srgb, var(--meshwork-accent) 80%, transparent);
  color: var(--meshwork-surface);
  text-shadow: 0 1px 2px var(--meshwork-ink);
}
</style>
