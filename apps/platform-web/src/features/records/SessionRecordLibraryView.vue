<script setup lang="ts">
import { onBeforeUnmount, onMounted } from "vue";
import type { BrowserSessionRecordSummary } from "../../platform/records/browser-service";
import DeleteRecordPanel from "./components/DeleteRecordPanel.vue";
import RecordOperationStatus from "./components/RecordOperationStatus.vue";
import RecordSummaryFacts from "./components/RecordSummaryFacts.vue";
import {
  createSessionRecordLibraryController,
  sameSessionRecordIdentity,
  sessionRecordDetailRoute,
  type SessionRecordServiceProvider
} from "./useSessionRecordLibrary";

const props = defineProps<{
  serviceProvider?: SessionRecordServiceProvider;
}>();

const library = createSessionRecordLibraryController(props.serviceProvider);

function verify(item: BrowserSessionRecordSummary): void {
  if (item.identity) void library.selectRecord(item.identity);
}

onMounted(() => {
  void library.start();
});

onBeforeUnmount(() => {
  library.stop();
});
</script>

<template>
  <q-page padding>
    <main class="meshwork-page" aria-labelledby="records-title">
      <header class="meshwork-page-heading">
        <div>
          <p class="meshwork-eyebrow q-mb-xs">Offline session archive</p>
          <h1 id="records-title" class="text-h3 q-my-none"
            >Saves and replays</h1
          >
          <p class="meshwork-lede q-mb-none">
            Inspect exact local record identities, pinned locks, verification
            failures, and quarantine state without a network connection.
          </p>
        </div>
        <q-btn
          outline
          color="primary"
          no-caps
          icon="refresh"
          label="Refresh local records"
          :loading="library.loading.value"
          @click="library.refreshRecords()"
        />
      </header>

      <div
        class="meshwork-status"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <strong>{{
          library.offline.value ? "Offline mode" : "Local-only record mode"
        }}</strong>
        <span>
          {{
            library.offline.value
              ? "The network is unavailable. All record actions continue against local storage only."
              : "A network may be available, but this library reads and verifies local storage only."
          }}
        </span>
      </div>

      <RecordOperationStatus :status="library.status.value" />

      <div
        v-if="library.loading.value && library.records.value.length === 0"
        class="meshwork-loading"
        role="status"
        aria-live="polite"
      >
        <q-spinner color="primary" size="lg" />
        <span>Opening local saves and replays…</span>
      </div>

      <q-card
        v-else-if="
          library.status.value?.tone === 'error' &&
          library.records.value.length === 0
        "
        flat
        bordered
        class="meshwork-panel"
      >
        <q-card-section>
          <p class="meshwork-eyebrow q-mb-xs">Local storage error</p>
          <h2 class="text-h5 q-mt-none">The record library needs attention</h2>
          <p>
            Retry local initialization. This does not contact a server, remove
            records, or change pinned package releases.
          </p>
          <q-btn
            color="primary"
            no-caps
            label="Retry local record library"
            @click="library.start()"
          />
        </q-card-section>
      </q-card>

      <q-card
        v-else-if="library.records.value.length === 0"
        flat
        bordered
        class="meshwork-panel"
      >
        <q-card-section>
          <p class="meshwork-eyebrow q-mb-xs">Local archive ready</p>
          <h2 class="text-h5 q-mt-none">No saves or replays yet</h2>
          <p class="q-mb-none">
            Play an installed game to create a local save or replay. New records
            will appear here under their exact save or replay owner.
          </p>
        </q-card-section>
      </q-card>

      <template v-else>
        <section class="meshwork-stack" aria-labelledby="saves-heading">
          <div>
            <p class="meshwork-eyebrow q-mb-xs">Resume points</p>
            <h2 id="saves-heading" class="text-h4 q-my-none">Saves</h2>
          </div>

          <q-card
            v-if="library.saves.value.length === 0"
            flat
            bordered
            class="meshwork-panel"
          >
            <q-card-section>
              <h3 class="text-h6 q-mt-none">No local saves</h3>
              <p class="q-mb-none">
                Replay records remain separate and are listed below.
              </p>
            </q-card-section>
          </q-card>

          <q-card
            v-for="(item, index) in library.saves.value"
            :key="`save:${item.id}`"
            flat
            bordered
            class="meshwork-panel"
          >
            <q-card-section>
              <div class="meshwork-card-heading">
                <div>
                  <p class="meshwork-eyebrow q-mb-xs"
                    >Save · {{ item.gameId ?? "Unknown game" }}</p
                  >
                  <h3 :id="`save-record-${index}`" class="text-h5 q-my-none">
                    {{ item.title ?? item.id }}
                  </h3>
                </div>
                <q-badge
                  :color="
                    item.quarantined || item.error ? 'negative' : 'grey-7'
                  "
                  :label="
                    item.error?.code === 'missing-package'
                      ? 'Missing pinned package'
                      : item.quarantined
                        ? 'Quarantined'
                        : 'Stored locally'
                  "
                />
              </div>
              <RecordSummaryFacts :summary="item" />
            </q-card-section>

            <q-separator />

            <q-card-actions class="q-pa-md meshwork-card-actions">
              <div class="meshwork-actionbar">
                <q-btn
                  v-if="item.identity"
                  outline
                  color="primary"
                  no-caps
                  label="View and strictly verify"
                  :to="sessionRecordDetailRoute(item.identity)"
                />
                <q-btn
                  v-if="item.identity"
                  flat
                  color="primary"
                  no-caps
                  :label="
                    item.quarantined || item.error
                      ? 'Retry verification'
                      : 'Verify now'
                  "
                  :loading="
                    library.busyAction.value === 'open' &&
                    sameSessionRecordIdentity(
                      library.selectedIdentity.value,
                      item.identity
                    )
                  "
                  @click="verify(item)"
                />
              </div>
              <q-btn
                v-if="item.identity"
                flat
                color="negative"
                no-caps
                label="Review deletion"
                @click="library.requestDelete(item.identity)"
              />
            </q-card-actions>

            <q-card-section
              v-if="
                item.identity &&
                library.pendingDelete.value &&
                sameSessionRecordIdentity(
                  library.pendingDelete.value.identity,
                  item.identity
                )
              "
              class="q-pt-none"
            >
              <DeleteRecordPanel
                :candidate="library.pendingDelete.value"
                :busy="library.busyAction.value === 'deletion'"
                @cancel="library.cancelDelete"
                @confirm="library.confirmDelete"
              />
            </q-card-section>
          </q-card>
        </section>

        <section class="meshwork-stack" aria-labelledby="replays-heading">
          <div>
            <p class="meshwork-eyebrow q-mb-xs">Deterministic history</p>
            <h2 id="replays-heading" class="text-h4 q-my-none">Replays</h2>
          </div>

          <q-card
            v-if="library.replays.value.length === 0"
            flat
            bordered
            class="meshwork-panel"
          >
            <q-card-section>
              <h3 class="text-h6 q-mt-none">No local replays</h3>
              <p class="q-mb-none">
                Save records remain separate and are listed above.
              </p>
            </q-card-section>
          </q-card>

          <q-card
            v-for="(item, index) in library.replays.value"
            :key="`replay:${item.id}`"
            flat
            bordered
            class="meshwork-panel"
          >
            <q-card-section>
              <div class="meshwork-card-heading">
                <div>
                  <p class="meshwork-eyebrow q-mb-xs"
                    >Replay · {{ item.gameId ?? "Unknown game" }}</p
                  >
                  <h3 :id="`replay-record-${index}`" class="text-h5 q-my-none">
                    {{ item.title ?? item.id }}
                  </h3>
                </div>
                <q-badge
                  :color="
                    item.quarantined || item.error ? 'negative' : 'grey-7'
                  "
                  :label="
                    item.error?.code === 'missing-package'
                      ? 'Missing pinned package'
                      : item.quarantined
                        ? 'Quarantined'
                        : 'Stored locally'
                  "
                />
              </div>
              <RecordSummaryFacts :summary="item" />
            </q-card-section>

            <q-separator />

            <q-card-actions class="q-pa-md meshwork-card-actions">
              <div class="meshwork-actionbar">
                <q-btn
                  v-if="item.identity"
                  outline
                  color="primary"
                  no-caps
                  label="View and strictly verify"
                  :to="sessionRecordDetailRoute(item.identity)"
                />
                <q-btn
                  v-if="item.identity"
                  flat
                  color="primary"
                  no-caps
                  :label="
                    item.quarantined || item.error
                      ? 'Retry verification'
                      : 'Verify now'
                  "
                  :loading="
                    library.busyAction.value === 'open' &&
                    sameSessionRecordIdentity(
                      library.selectedIdentity.value,
                      item.identity
                    )
                  "
                  @click="verify(item)"
                />
              </div>
              <q-btn
                v-if="item.identity"
                flat
                color="negative"
                no-caps
                label="Review deletion"
                @click="library.requestDelete(item.identity)"
              />
            </q-card-actions>

            <q-card-section
              v-if="
                item.identity &&
                library.pendingDelete.value &&
                sameSessionRecordIdentity(
                  library.pendingDelete.value.identity,
                  item.identity
                )
              "
              class="q-pt-none"
            >
              <DeleteRecordPanel
                :candidate="library.pendingDelete.value"
                :busy="library.busyAction.value === 'deletion'"
                @cancel="library.cancelDelete"
                @confirm="library.confirmDelete"
              />
            </q-card-section>
          </q-card>
        </section>
      </template>
    </main>
  </q-page>
</template>
