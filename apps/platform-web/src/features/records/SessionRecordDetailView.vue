<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from "vue";
import { useRouter } from "vue-router";
import DeleteRecordPanel from "./components/DeleteRecordPanel.vue";
import RecordOperationStatus from "./components/RecordOperationStatus.vue";
import RecordSummaryFacts from "./components/RecordSummaryFacts.vue";
import {
  createSessionRecordLibraryController,
  sessionRecordIdentity,
  sessionRecordOwner,
  type SessionRecordServiceProvider
} from "./useSessionRecordLibrary";

const props = defineProps<{
  kind: string;
  recordId: string;
  serviceProvider?: SessionRecordServiceProvider;
}>();

const router = useRouter();
const library = createSessionRecordLibraryController(props.serviceProvider);
let visitGeneration = 0;

const requestedIdentity = computed(() =>
  sessionRecordIdentity(props.kind, props.recordId)
);
const playActionLabel = computed(() =>
  library.openedRecord.value?.record.kind === "save"
    ? "Resume save"
    : "Open replay"
);

async function openVisit(): Promise<void> {
  const visitOwner = ++visitGeneration;
  const identity = requestedIdentity.value;
  if (!identity) {
    library.clearSelection();
    return;
  }
  if (!library.ready.value) await library.start();
  if (visitOwner !== visitGeneration || !library.ready.value) return;
  await library.selectRecord(identity);
}

async function openPlayRoute(): Promise<void> {
  const route = await library.activateSelectedForPlay();
  if (route) await router.push(route);
}

async function confirmDelete(): Promise<void> {
  if (await library.confirmDelete()) await router.replace("/records");
}

watch(
  () => [props.kind, props.recordId] as const,
  () => {
    void openVisit();
  },
  { immediate: true }
);

onBeforeUnmount(() => {
  visitGeneration += 1;
  library.stop();
});
</script>

<template>
  <q-page padding>
    <main class="meshwork-page" aria-labelledby="record-detail-title">
      <nav aria-label="Breadcrumb" class="q-mb-md">
        <q-btn
          flat
          dense
          no-caps
          icon="arrow_back"
          label="Back to saves and replays"
          to="/records"
        />
      </nav>

      <div
        class="meshwork-status"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <strong>{{
          library.offline.value ? "Offline mode" : "Local-only verification"
        }}</strong>
        <span
          >Every visit strictly reopens the record and its pinned exact package
          release from local storage.</span
        >
      </div>

      <RecordOperationStatus :status="library.status.value" />

      <q-card v-if="!requestedIdentity" flat bordered class="meshwork-panel">
        <q-card-section>
          <p class="meshwork-eyebrow q-mb-xs">Invalid route identity</p>
          <h1 id="record-detail-title" class="text-h4 q-my-none">
            A save or replay owner is required
          </h1>
          <p>
            This fixed detail route requires both <code>kind</code> and
            <code>id</code>. Kind must be exactly <code>save</code> or
            <code>replay</code>.
          </p>
          <q-btn
            color="primary"
            no-caps
            label="Open record library"
            to="/records"
          />
        </q-card-section>
      </q-card>

      <div
        v-else-if="
          library.loading.value ||
          library.busyAction.value === 'open' ||
          library.busyAction.value === 'retry' ||
          library.busyAction.value === 'play'
        "
        class="meshwork-loading"
        role="status"
        aria-live="polite"
      >
        <q-spinner color="primary" size="lg" />
        <span
          >Strictly verifying {{ sessionRecordOwner(requestedIdentity) }}…</span
        >
      </div>

      <q-card
        v-else-if="!library.openedRecord.value"
        flat
        bordered
        class="meshwork-panel"
      >
        <q-card-section>
          <p class="meshwork-eyebrow q-mb-xs">Verification required</p>
          <h1 id="record-detail-title" class="text-h4 q-my-none">
            This {{ requestedIdentity.kind }} is not ready to open
          </h1>
          <p>
            Strict local verification did not complete. The record remains
            visible and no resume or replay action is enabled. If an exact
            package release is missing, restore it from the offline package
            catalog and retry.
          </p>
          <dl class="meshwork-meta-grid q-mb-md">
            <dt>Requested exact owner</dt>
            <dd
              ><code>{{ sessionRecordOwner(requestedIdentity) }}</code></dd
            >
          </dl>
          <RecordSummaryFacts
            v-if="library.selectedSummary.value"
            :summary="library.selectedSummary.value"
          />
          <div class="meshwork-actionbar q-mt-md">
            <q-btn
              color="primary"
              no-caps
              label="Retry strict verification"
              @click="library.retrySelected()"
            />
            <q-btn
              outline
              color="negative"
              no-caps
              label="Review deletion"
              @click="library.requestDelete(requestedIdentity)"
            />
          </div>
          <DeleteRecordPanel
            v-if="library.pendingDelete.value"
            :candidate="library.pendingDelete.value"
            :busy="library.busyAction.value === 'deletion'"
            @cancel="library.cancelDelete"
            @confirm="confirmDelete"
          />
        </q-card-section>
      </q-card>

      <template v-else>
        <header class="meshwork-page-heading">
          <div>
            <p class="meshwork-eyebrow q-mb-xs">
              {{ library.openedRecord.value.record.kind }} · strictly verified
            </p>
            <h1 id="record-detail-title" class="text-h3 q-my-none">
              {{ library.openedRecord.value.record.title }}
            </h1>
            <p class="meshwork-lede q-mb-none">
              {{ library.openedRecord.value.record.gameId }} ·
              <code>{{
                sessionRecordOwner(library.openedRecord.value.record)
              }}</code>
            </p>
          </div>
          <q-badge color="positive" label="Verified locally" />
        </header>

        <q-card flat bordered class="meshwork-panel">
          <q-card-section>
            <h2 class="text-h5 q-mt-none">Exact record and lock identity</h2>
            <dl class="meshwork-meta-grid">
              <dt>Composite owner</dt>
              <dd
                ><code>{{
                  sessionRecordOwner(library.openedRecord.value.record)
                }}</code></dd
              >
              <dt>Game ID</dt>
              <dd
                ><code>{{ library.openedRecord.value.record.gameId }}</code></dd
              >
              <dt>Record digest</dt>
              <dd
                ><code>{{
                  library.openedRecord.value.record.recordDigest
                }}</code></dd
              >
              <dt>Lock digest</dt>
              <dd
                ><code>{{
                  library.openedRecord.value.record.lockDigest
                }}</code></dd
              >
              <dt>Game package digest</dt>
              <dd
                ><code>{{
                  library.openedRecord.value.record.gamePackageDigest
                }}</code></dd
              >
              <dt>Selected resource package digest</dt>
              <dd>
                <code
                  v-if="
                    library.openedRecord.value.record
                      .selectedResourcePackageDigest
                  "
                >
                  {{
                    library.openedRecord.value.record
                      .selectedResourcePackageDigest
                  }}
                </code>
                <span v-else>None</span>
              </dd>
              <dt>Trusted initial definition digest</dt>
              <dd
                ><code>{{
                  library.openedRecord.value.record
                    .trustedInitialDefinitionDigest
                }}</code></dd
              >
              <dt>Initial seed</dt>
              <dd>{{ library.openedRecord.value.record.initialSeed }}</dd>
            </dl>
          </q-card-section>
        </q-card>

        <q-card flat bordered class="meshwork-panel">
          <q-card-section>
            <h2 class="text-h5 q-mt-none">Exact rules approval</h2>
            <dl class="meshwork-meta-grid">
              <dt>Rules package digest</dt>
              <dd
                ><code>{{
                  library.openedRecord.value.record.rulesApproval
                    .rulesPackageDigest
                }}</code></dd
              >
              <dt>Rules contract</dt>
              <dd
                ><code>{{
                  library.openedRecord.value.record.rulesApproval.rulesContract
                }}</code></dd
              >
              <dt>Implementation ID</dt>
              <dd
                ><code>{{
                  library.openedRecord.value.record.rulesApproval
                    .implementationId
                }}</code></dd
              >
              <dt>Implementation digest</dt>
              <dd
                ><code>{{
                  library.openedRecord.value.record.rulesApproval
                    .implementationDigest
                }}</code></dd
              >
              <dt>API version</dt>
              <dd>{{
                library.openedRecord.value.record.rulesApproval.apiVersion
              }}</dd>
              <dt>Core semantics version</dt>
              <dd>{{
                library.openedRecord.value.record.rulesApproval
                  .coreSemanticsVersion
              }}</dd>
              <dt>Command schema digest</dt>
              <dd
                ><code>{{
                  library.openedRecord.value.record.rulesApproval.schemas
                    .command
                }}</code></dd
              >
              <dt>Configuration schema digest</dt>
              <dd
                ><code>{{
                  library.openedRecord.value.record.rulesApproval.schemas.config
                }}</code></dd
              >
              <dt>State schema digest</dt>
              <dd
                ><code>{{
                  library.openedRecord.value.record.rulesApproval.schemas.state
                }}</code></dd
              >
              <dt>Event schema digest</dt>
              <dd
                ><code>{{
                  library.openedRecord.value.record.rulesApproval.schemas.event
                }}</code></dd
              >
            </dl>
          </q-card-section>
        </q-card>

        <q-card flat bordered class="meshwork-panel">
          <q-card-section>
            <h2 class="text-h5 q-mt-none">Pinned exact package releases</h2>
            <p class="meshwork-help">
              These releases remain pinned while this exact composite record
              exists. Package text is shown as data and is never rendered as
              markup.
            </p>
            <ul class="meshwork-fact-list">
              <li
                v-for="node in library.openedRecord.value.record.lock.nodes"
                :key="`${node.packageDigest}:${node.archiveDigest}`"
              >
                <strong
                  ><code>{{ node.id }}@{{ node.version }}</code></strong
                >
                <span>{{ node.kind }}</span>
                <span
                  >Package digest: <code>{{ node.packageDigest }}</code></span
                >
                <span
                  >Archive digest: <code>{{ node.archiveDigest }}</code></span
                >
              </li>
            </ul>
          </q-card-section>
        </q-card>

        <q-card flat bordered class="meshwork-panel">
          <q-card-section>
            <h2 class="text-h5 q-mt-none">Verified record actions</h2>
            <p>
              The play action performs another strict local revalidation and
              exact activation before navigating to a fixed platform route.
            </p>
            <div class="meshwork-actionbar">
              <q-btn
                v-if="library.selectedCanPlay.value"
                color="primary"
                no-caps
                :label="playActionLabel"
                @click="openPlayRoute"
              />
              <q-btn
                outline
                color="primary"
                no-caps
                label="Revalidate record"
                @click="library.retrySelected()"
              />
              <q-btn
                flat
                color="negative"
                no-caps
                label="Review deletion"
                @click="library.requestDelete(requestedIdentity)"
              />
            </div>
            <DeleteRecordPanel
              v-if="library.pendingDelete.value"
              :candidate="library.pendingDelete.value"
              :busy="library.busyAction.value === 'deletion'"
              @cancel="library.cancelDelete"
              @confirm="confirmDelete"
            />
          </q-card-section>
        </q-card>
      </template>
    </main>
  </q-page>
</template>
