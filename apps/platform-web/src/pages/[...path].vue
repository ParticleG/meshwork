<script setup lang="ts">
import { useI18n } from "vue-i18n";

const { t } = useI18n();
</script>

<template>
  <main class="fullscreen flex flex-center text-center q-pa-md">
    <div>
      <h1 class="text-h4">{{ t("common.notFound") }}</h1>
      <q-btn color="primary" no-caps to="/" :label="t('nav.apps')" />
    </div>
  </main>
</template>
