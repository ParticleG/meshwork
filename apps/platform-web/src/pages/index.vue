<script setup lang="ts">
import { ref } from "vue";

const navigation = Object.freeze([
  { label: "Home", icon: "home", to: "/" },
  { label: "Library", icon: "inventory_2", to: "/library" },
  { label: "Records", icon: "save", to: "/records" },
  { label: "Import", icon: "upload_file", to: "/install" }
]);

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
            :label="item.label"
            no-caps
          />
        </q-tabs>

        <q-btn
          class="q-ml-md gt-xs"
          outline
          no-caps
          icon="add"
          label="Import"
          to="/install"
        />
      </q-toolbar>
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
          @click="drawerOpen = false"
        >
          <q-item-section avatar>
            <q-icon :name="item.icon" />
          </q-item-section>
          <q-item-section>{{ item.label }}</q-item-section>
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
  --meshwork-success-soft: #e1efe6;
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
  --meshwork-transition: 180ms cubic-bezier(0.22, 1, 0.36, 1);
  --meshwork-content-max: 74rem;
  --meshwork-copy-max: 46rem;
  --meshwork-meta-column-min: 16rem;
  --meshwork-border-thin: 0.0625rem;
  --meshwork-border-thick: 0.125rem;
  --meshwork-font-brand: 1rem;
  --meshwork-font-xs: 0.7rem;
  --meshwork-font-sm: 0.75rem;
  --meshwork-font-code: 0.78rem;
  --meshwork-font-lede: 1.05rem;
  --meshwork-leading-tight: 1.1;
  --meshwork-leading-body: 1.55;
  --meshwork-leading-relaxed: 1.65;
  --meshwork-tracking-heading: -0.015em;
  --meshwork-tracking-caps: 0.08em;
  --meshwork-tracking-label: 0.04em;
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

.meshwork-eyebrow {
  color: var(--meshwork-accent);
  font-family: ui-monospace, "Cascadia Code", monospace;
  font-size: var(--meshwork-font-sm);
  font-weight: 700;
  letter-spacing: var(--meshwork-tracking-caps);
  text-transform: uppercase;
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

.meshwork-stack,
.meshwork-card-list {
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

.meshwork-card-heading,
.meshwork-card-actions,
.meshwork-actionbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--meshwork-space-3);
}

.meshwork-card-heading {
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: var(--meshwork-space-4);
}

.meshwork-card-actions {
  justify-content: space-between;
}

.meshwork-actionbar {
  align-items: center;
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

.meshwork-digest,
.meshwork-panel code {
  color: var(--meshwork-ink);
  font-family: ui-monospace, "Cascadia Code", monospace;
  overflow-wrap: anywhere;
  white-space: normal;
}

.meshwork-plain-list,
.meshwork-fact-list,
.meshwork-inline-list {
  margin-block: var(--meshwork-space-2) 0;
  padding: 0;
  list-style: none;
}

.meshwork-plain-list,
.meshwork-fact-list {
  display: grid;
  gap: var(--meshwork-space-2);
}

.meshwork-plain-list > li,
.meshwork-fact-list > li {
  display: grid;
  gap: var(--meshwork-space-1);
  min-width: 0;
  padding: var(--meshwork-space-3);
  border-left: var(--meshwork-space-1) solid var(--meshwork-line);
  background: var(--meshwork-surface-strong);
  overflow-wrap: anywhere;
}

.meshwork-inline-list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--meshwork-space-2);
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

.meshwork-status > span {
  font-family: ui-monospace, "Cascadia Code", monospace;
  font-size: var(--meshwork-font-code);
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

.meshwork-dropzone {
  display: grid;
  gap: var(--meshwork-space-4);
  padding: var(--meshwork-space-8);
  border: var(--meshwork-border-thick) dashed var(--meshwork-line);
  border-radius: var(--meshwork-radius-md);
  background: var(--meshwork-surface);
  transition:
    border-color var(--meshwork-transition),
    background-color var(--meshwork-transition);
}

.meshwork-dropzone--active {
  border-color: var(--meshwork-accent);
  background: var(--meshwork-accent-soft);
}

.meshwork-delete-review {
  border-color: var(--meshwork-error);
  box-shadow: none;
}

.meshwork-success-panel {
  background: var(--meshwork-success-soft);
}
</style>
