<script setup lang="ts">
import { ref, shallowRef } from "vue";
import type { QFileProps } from "quasar";
import { useI18n } from "vue-i18n";
import { installFiles } from "../../runtime/platform";

const { t } = useI18n();
const selected = shallowRef<File[]>([]);
const installing = ref(false);
const installedCount = ref(0);
const error = ref<string | null>(null);

function select(files: QFileProps["modelValue"]): void {
  selected.value = files instanceof File ? [files] : Array.from(files ?? []);
  installedCount.value = 0;
  error.value = null;
}

function rejectFiles(): void {
  // QFile reports rejected files before it updates the model with any remaining files.
  queueMicrotask(() => {
    installedCount.value = 0;
    error.value = t("import.invalidFiles");
  });
}

async function install(): Promise<void> {
  if (installing.value || selected.value.length === 0) return;
  const files = selected.value;
  if (files.some(file => !file.name.toLowerCase().endsWith(".nmesh"))) {
    rejectFiles();
    return;
  }
  installing.value = true;
  error.value = null;
  try {
    await installFiles(files);
    selected.value = [];
    installedCount.value = files.length;
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t("import.error");
  } finally {
    installing.value = false;
  }
}
</script>

<template>
  <q-page padding>
    <main class="meshwork-page" aria-labelledby="import-title">
      <header class="meshwork-page-heading">
        <div>
          <h1 id="import-title" class="text-h3 q-my-none">{{
            t("import.title")
          }}</h1>
          <p class="meshwork-lede q-mb-none">{{ t("import.description") }}</p>
        </div>
      </header>

      <q-card flat bordered class="meshwork-panel">
        <q-card-section>
          <q-file
            :model-value="selected"
            accept=".nmesh"
            multiple
            append
            clearable
            use-chips
            outlined
            :disable="installing"
            :label="t('import.fileLabel')"
            :aria-label="t('import.fileLabel')"
            @update:model-value="select"
            @rejected="rejectFiles"
          />
          <p class="meshwork-help q-mt-md q-mb-none">{{ t("import.hint") }}</p>
        </q-card-section>
        <q-card-actions class="q-px-md q-pb-md">
          <q-btn
            color="primary"
            no-caps
            :label="t('import.install')"
            :disable="selected.length === 0"
            :loading="installing"
            @click="install"
          />
          <q-btn
            flat
            color="primary"
            no-caps
            to="/library"
            :label="t('nav.library')"
          />
        </q-card-actions>
      </q-card>

      <p
        v-if="error !== null"
        class="meshwork-status meshwork-status--error"
        role="alert"
      >
        {{ error }}
      </p>
      <p v-else-if="installedCount > 0" class="meshwork-status" role="status">
        {{ t("import.done", installedCount) }}
      </p>
    </main>
  </q-page>
</template>
