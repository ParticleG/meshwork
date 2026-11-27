<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from "vue";
import { useI18n } from "vue-i18n";
import { recordPlayTarget } from "../../router/platform-paths";
import {
  listRecords,
  removeRecord,
  type StoredRecord
} from "../../runtime/platform";

const { t } = useI18n();
const records = shallowRef<StoredRecord[]>([]);
const loading = ref(true);
const removing = ref(false);
const confirming = ref<string | null>(null);
const error = ref<string | null>(null);
const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short"
});
const groups = computed(
  () =>
    [
      {
        kind: "save",
        items: records.value.filter(record => record.kind === "save")
      },
      {
        kind: "replay",
        items: records.value.filter(record => record.kind === "replay")
      }
    ] as const
);

async function load(): Promise<void> {
  loading.value = true;
  error.value = null;
  try {
    records.value = (await listRecords()).sort(
      (a, b) => b.createdAt - a.createdAt
    );
  } catch (cause) {
    error.value =
      cause instanceof Error ? cause.message : t("records.loadError");
  } finally {
    loading.value = false;
  }
}

async function remove(id: string): Promise<void> {
  if (confirming.value !== id || removing.value) return;
  removing.value = true;
  error.value = null;
  try {
    await removeRecord(id);
    records.value = records.value.filter(item => item.id !== id);
  } catch (cause) {
    error.value =
      cause instanceof Error ? cause.message : t("records.removeError");
  } finally {
    removing.value = false;
    confirming.value = null;
  }
}

onMounted(load);
</script>

<template>
  <q-page padding>
    <main class="meshwork-page" aria-labelledby="records-title">
      <header class="meshwork-page-heading">
        <div>
          <h1 id="records-title" class="text-h3 q-my-none">{{
            t("records.title")
          }}</h1>
          <p class="meshwork-lede q-mb-none">{{ t("records.description") }}</p>
        </div>
      </header>
      <p v-if="loading" class="meshwork-loading" role="status">{{
        t("records.loading")
      }}</p>
      <div
        v-if="error !== null"
        class="meshwork-status meshwork-status--error"
        role="alert"
      >
        <p class="q-mb-sm">{{ error }}</p>
        <q-btn outline no-caps :label="t('common.refresh')" @click="load" />
      </div>
      <template v-if="!loading">
        <section
          v-for="group in groups"
          :key="group.kind"
          class="meshwork-stack"
          :aria-labelledby="`${group.kind}-heading`"
        >
          <h2 :id="`${group.kind}-heading`" class="text-h5 q-my-none">
            {{ t(group.kind === "save" ? "records.saves" : "records.replays") }}
          </h2>
          <p v-if="group.items.length === 0" class="meshwork-muted q-mb-none">
            {{
              t(group.kind === "save" ? "records.noSaves" : "records.noReplays")
            }}
          </p>
          <article v-for="record in group.items" :key="record.id">
            <q-card flat bordered class="meshwork-panel">
              <q-card-section>
                <h3 class="text-h6 q-my-none meshwork-wrap">{{
                  record.title
                }}</h3>
                <p class="meshwork-muted q-mb-none">
                  <code>{{ record.packageId }}</code> · {{ record.version }} ·
                  {{ dateFormat.format(record.createdAt) }}
                </p>
              </q-card-section>
              <q-card-actions class="q-px-md q-pb-md">
                <q-btn
                  color="primary"
                  no-caps
                  :label="
                    t(
                      record.kind === 'save'
                        ? 'records.resume'
                        : 'records.watch'
                    )
                  "
                  :to="recordPlayTarget(record)"
                />
                <q-btn
                  outline
                  color="negative"
                  no-caps
                  :label="t('common.remove')"
                  :disable="removing"
                  @click="confirming = record.id"
                />
              </q-card-actions>
              <q-card-section
                v-if="confirming === record.id"
                class="meshwork-status"
              >
                <p class="q-mb-sm">{{ t("records.removeHint") }}</p>
                <div class="q-gutter-sm">
                  <q-btn
                    color="negative"
                    no-caps
                    :label="t('records.removeConfirm')"
                    :loading="removing"
                    @click="remove(record.id)"
                  />
                  <q-btn
                    flat
                    no-caps
                    :label="t('common.cancel')"
                    :disable="removing"
                    @click="confirming = null"
                  />
                </div>
              </q-card-section>
            </q-card>
          </article>
        </section>
      </template>
    </main>
  </q-page>
</template>
