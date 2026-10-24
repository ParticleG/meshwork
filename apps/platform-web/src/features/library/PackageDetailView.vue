<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from "vue";
import { useRouter } from "vue-router";
import type { InstalledPackageDetails } from "../../platform/packages/service";
import {
  isNmeshGameManifest,
  isNmeshResourceManifest,
  isNmeshRulesManifest,
  type Sha256Digest
} from "@meshwork/package-format";
import DeletePackagePanel from "./components/DeletePackagePanel.vue";
import DigestText from "./components/DigestText.vue";
import OperationStatus from "./components/OperationStatus.vue";
import PackageActions from "./components/PackageActions.vue";
import PackageFacts from "./components/PackageFacts.vue";
import { createPackageLibraryController } from "./usePackageLibrary";

const props = defineProps<{
  packageDigest: string;
  archiveDigest: string;
}>();
const router = useRouter();
const library = createPackageLibraryController();

const validIdentity = computed(
  () =>
    /^sha256:[0-9a-f]{64}$/.test(props.packageDigest) &&
    /^sha256:[0-9a-f]{64}$/.test(props.archiveDigest)
);
const requestedPackageDigest = computed<Sha256Digest>(
  () => props.packageDigest as Sha256Digest
);
const requestedArchiveDigest = computed<Sha256Digest>(
  () => props.archiveDigest as Sha256Digest
);
const selectedPackage = computed(() =>
  validIdentity.value
    ? library.packageByReference(props.packageDigest, props.archiveDigest)
    : null
);
const gameManifest = computed(() => {
  const manifest = selectedPackage.value?.manifest;
  return manifest && isNmeshGameManifest(manifest) ? manifest : null;
});
const rulesManifest = computed(() => {
  const manifest = selectedPackage.value?.manifest;
  return manifest && isNmeshRulesManifest(manifest) ? manifest : null;
});
const resourceManifest = computed(() => {
  const manifest = selectedPackage.value?.manifest;
  return manifest && isNmeshResourceManifest(manifest) ? manifest : null;
});
const fileEntries = computed(() =>
  selectedPackage.value
    ? Object.entries(selectedPackage.value.manifest.files).sort(
        ([left], [right]) => left.localeCompare(right)
      )
    : []
);

async function launch(item: InstalledPackageDetails): Promise<void> {
  const route = await library.launchPackage(item);
  if (route) await router.push(route);
}

async function confirmDelete(forcedImpactConfirmed: boolean): Promise<void> {
  const result = await library.confirmDelete(forcedImpactConfirmed);
  if (result?.deleted) await router.replace("/library");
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
    <main class="meshwork-page" aria-labelledby="package-detail-title">
      <nav aria-label="Breadcrumb" class="q-mb-md">
        <q-btn
          flat
          dense
          no-caps
          icon="arrow_back"
          label="Back to library"
          to="/library"
        />
      </nav>

      <OperationStatus :status="library.operationStatus.value" />

      <div
        v-if="library.loading.value && library.packages.value.length === 0"
        class="meshwork-loading"
        role="status"
        aria-live="polite"
      >
        <q-spinner color="primary" size="lg" />
        <span>Loading exact package details…</span>
      </div>

      <q-card v-else-if="!validIdentity" flat bordered class="meshwork-panel">
        <q-card-section>
          <p class="meshwork-eyebrow q-mb-xs">Invalid identity</p>
          <h1 id="package-detail-title" class="text-h4 q-my-none">
            Exact package identity is not valid
          </h1>
          <p class="q-mb-none">
            Both the package digest and archive digest must come from an exact
            installed-library link.
          </p>
        </q-card-section>
      </q-card>

      <q-card v-else-if="!selectedPackage" flat bordered class="meshwork-panel">
        <q-card-section>
          <p class="meshwork-eyebrow q-mb-xs">Not installed</p>
          <h1 id="package-detail-title" class="text-h4 q-my-none">
            Exact package was not found
          </h1>
          <p>
            The requested package and archive digest pair is not present in this
            local profile.
          </p>
          <div class="meshwork-stack">
            <DigestText
              :digest="requestedPackageDigest"
              label="Requested package digest"
              full
            />
            <DigestText
              :digest="requestedArchiveDigest"
              label="Requested archive digest"
              full
            />
          </div>
          <div class="meshwork-actionbar q-mt-md">
            <q-btn
              color="primary"
              no-caps
              label="Retry local catalog"
              @click="library.start"
            />
            <q-btn
              outline
              color="primary"
              no-caps
              label="Open library"
              to="/library"
            />
          </div>
        </q-card-section>
      </q-card>

      <template v-else>
        <header class="meshwork-page-heading">
          <div>
            <p class="meshwork-eyebrow q-mb-xs">
              {{ selectedPackage.kind }} package · exact detail
            </p>
            <h1 id="package-detail-title" class="text-h3 q-my-none">
              {{ selectedPackage.title ?? selectedPackage.id }}
            </h1>
            <p
              v-if="selectedPackage.manifest.package.description"
              class="meshwork-lede q-mb-none"
            >
              {{ selectedPackage.manifest.package.description }}
            </p>
          </div>
          <q-badge
            :color="selectedPackage.active ? 'positive' : 'grey-7'"
            :text-color="selectedPackage.active ? 'dark' : 'white'"
            :label="selectedPackage.active ? 'Active exact lock' : 'Installed'"
          />
        </header>

        <q-card flat bordered class="meshwork-panel">
          <q-card-section>
            <h2 class="text-h5 q-mt-none">Exact identity and provenance</h2>
            <PackageFacts :package="selectedPackage" />
          </q-card-section>
        </q-card>

        <q-card flat bordered class="meshwork-panel">
          <q-card-section>
            <h2 class="text-h5 q-mt-none">Manifest facts</h2>
            <dl class="meshwork-meta-grid">
              <dt>Format version</dt>
              <dd>{{ selectedPackage.manifest.formatVersion }}</dd>
              <dt>API version</dt>
              <dd>{{ selectedPackage.manifest.apiVersion }}</dd>
              <dt>Core semantics version</dt>
              <dd>{{ selectedPackage.manifest.coreSemanticsVersion }}</dd>
            </dl>

            <dl v-if="gameManifest" class="meshwork-meta-grid q-mt-md">
              <dt>Game ID</dt>
              <dd>{{ gameManifest.game.gameId }}</dd>
              <dt>Rules contract</dt>
              <dd
                ><code>{{ gameManifest.game.rules }}</code></dd
              >
              <dt>Configuration path</dt>
              <dd
                ><code>{{ gameManifest.game.config }}</code></dd
              >
              <dt>Topology</dt>
              <dd>{{ gameManifest.game.topology }}</dd>
              <dt>Default resources</dt>
              <dd>
                <span v-if="gameManifest.game.defaultResources.length === 0"
                  >None</span
                >
                <ul v-else class="meshwork-inline-list">
                  <li
                    v-for="resource in gameManifest.game.defaultResources"
                    :key="resource"
                  >
                    <code>{{ resource }}</code>
                  </li>
                </ul>
              </dd>
            </dl>

            <dl v-else-if="rulesManifest" class="meshwork-meta-grid q-mt-md">
              <dt>Rules contract</dt>
              <dd
                ><code>{{ rulesManifest.rules.contract }}</code></dd
              >
              <dt>Topologies</dt>
              <dd>{{ rulesManifest.rules.topologies.join(", ") }}</dd>
              <dt>Defaults path</dt>
              <dd
                ><code>{{ rulesManifest.rules.defaults }}</code></dd
              >
            </dl>

            <dl v-else-if="resourceManifest" class="meshwork-meta-grid q-mt-md">
              <dt>Resource contracts</dt>
              <dd>{{
                resourceManifest.resource.contracts.join(", ") || "None"
              }}</dd>
              <dt>Asset mappings</dt>
              <dd>
                <ul
                  v-if="
                    Object.keys(resourceManifest.resource.assets).length > 0
                  "
                  class="meshwork-plain-list"
                >
                  <li
                    v-for="[name, path] in Object.entries(
                      resourceManifest.resource.assets
                    )"
                    :key="name"
                  >
                    <code>{{ name }}</code>
                    <span
                      ><code>{{ path }}</code></span
                    >
                  </li>
                </ul>
                <span v-else>None</span>
              </dd>
              <dt>Locale mappings</dt>
              <dd>
                <ul
                  v-if="
                    Object.keys(resourceManifest.resource.locales).length > 0
                  "
                  class="meshwork-plain-list"
                >
                  <li
                    v-for="[name, path] in Object.entries(
                      resourceManifest.resource.locales
                    )"
                    :key="name"
                  >
                    <code>{{ name }}</code>
                    <span
                      ><code>{{ path }}</code></span
                    >
                  </li>
                </ul>
                <span v-else>None</span>
              </dd>
            </dl>
          </q-card-section>
        </q-card>

        <q-card flat bordered class="meshwork-panel">
          <q-card-section>
            <h2 class="text-h5 q-mt-none">Manifest files</h2>
            <ul class="meshwork-fact-list">
              <li v-for="[path, file] in fileEntries" :key="path">
                <strong
                  ><code>{{ path }}</code></strong
                >
                <span
                  >{{ file.mediaType }} ·
                  {{ file.bytes.toLocaleString() }} bytes</span
                >
                <DigestText
                  :digest="file.sha256"
                  label="Full file digest"
                  full
                />
              </li>
            </ul>

            <div class="row q-col-gutter-lg q-mt-sm">
              <section class="col-12 col-md-6">
                <h3 class="text-subtitle1">Validated payload paths</h3>
                <ul class="meshwork-plain-list">
                  <li v-for="path in selectedPackage.payloadPaths" :key="path">
                    <code>{{ path }}</code>
                  </li>
                  <li v-if="selectedPackage.payloadPaths.length === 0">None</li>
                </ul>
              </section>
              <section class="col-12 col-md-6">
                <h3 class="text-subtitle1">Validated image paths</h3>
                <ul class="meshwork-plain-list">
                  <li v-for="path in selectedPackage.imagePaths" :key="path">
                    <code>{{ path }}</code>
                  </li>
                  <li v-if="selectedPackage.imagePaths.length === 0">None</li>
                </ul>
              </section>
            </div>
          </q-card-section>
        </q-card>

        <q-card
          v-if="selectedPackage.active && library.activeLock.value"
          flat
          bordered
          class="meshwork-panel"
        >
          <q-card-section>
            <h2 class="text-h5 q-mt-none">Active exact lock facts</h2>
            <dl class="meshwork-meta-grid">
              <dt>Game ID</dt>
              <dd>{{ library.activeLock.value.gameId }}</dd>
              <dt>Lock version</dt>
              <dd>{{ library.activeLock.value.lockVersion }}</dd>
              <dt>Lock digest</dt>
              <dd>
                <DigestText
                  :digest="library.activeLock.value.lockDigest"
                  label="Full active lock digest"
                  full
                />
              </dd>
              <dt>Root package digest</dt>
              <dd>
                <DigestText
                  :digest="library.activeLock.value.rootPackageDigest"
                  label="Full root package digest"
                  full
                />
              </dd>
              <dt>Platform API version</dt>
              <dd>{{ library.activeLock.value.platformApiVersion }}</dd>
              <dt>Core semantics version</dt>
              <dd>{{ library.activeLock.value.coreSemanticsVersion }}</dd>
              <dt>Selected resource identity</dt>
              <dd>
                <template v-if="library.activeLock.value.selectedResource">
                  <DigestText
                    :digest="
                      library.activeLock.value.selectedResource.packageDigest
                    "
                    label="Full selected resource package digest"
                    full
                  />
                  <br />
                  <DigestText
                    :digest="
                      library.activeLock.value.selectedResource.archiveDigest
                    "
                    label="Full selected resource archive digest"
                    full
                  />
                </template>
                <span v-else>None</span>
              </dd>
            </dl>

            <h3 class="text-subtitle1 q-mt-lg">Rules approval</h3>
            <dl class="meshwork-meta-grid">
              <dt>Rules package digest</dt>
              <dd>
                <DigestText
                  :digest="
                    library.activeLock.value.rulesApproval.rulesPackageDigest
                  "
                  label="Full approved rules package digest"
                  full
                />
              </dd>
              <dt>Rules contract</dt>
              <dd
                ><code>{{
                  library.activeLock.value.rulesApproval.rulesContract
                }}</code></dd
              >
              <dt>Implementation ID</dt>
              <dd
                ><code>{{
                  library.activeLock.value.rulesApproval.implementationId
                }}</code></dd
              >
              <dt>Implementation digest</dt>
              <dd>
                <DigestText
                  :digest="
                    library.activeLock.value.rulesApproval.implementationDigest
                  "
                  label="Full approved implementation digest"
                  full
                />
              </dd>
              <dt>Approval API</dt>
              <dd>{{ library.activeLock.value.rulesApproval.apiVersion }}</dd>
              <dt>Approval core semantics</dt>
              <dd>{{
                library.activeLock.value.rulesApproval.coreSemanticsVersion
              }}</dd>
              <dt>Command schema</dt>
              <dd
                ><code>{{
                  library.activeLock.value.rulesApproval.schemas.command
                }}</code></dd
              >
              <dt>Config schema</dt>
              <dd
                ><code>{{
                  library.activeLock.value.rulesApproval.schemas.config
                }}</code></dd
              >
              <dt>State schema</dt>
              <dd
                ><code>{{
                  library.activeLock.value.rulesApproval.schemas.state
                }}</code></dd
              >
              <dt>Event schema</dt>
              <dd
                ><code>{{
                  library.activeLock.value.rulesApproval.schemas.event
                }}</code></dd
              >
              <template
                v-if="
                  library.activeLock.value.rulesApproval.schemas
                    .schedulerPayload
                "
              >
                <dt>Scheduler payload schema</dt>
                <dd
                  ><code>{{
                    library.activeLock.value.rulesApproval.schemas
                      .schedulerPayload
                  }}</code></dd
                >
              </template>
            </dl>

            <h3 class="text-subtitle1 q-mt-lg">Locked nodes</h3>
            <ul class="meshwork-fact-list">
              <li
                v-for="node in library.activeLock.value.nodes"
                :key="`${node.packageDigest}:${node.archiveDigest}`"
              >
                <strong
                  ><code>{{ node.id }}@{{ node.version }}</code></strong
                >
                <span>{{ node.kind }}</span>
                <DigestText
                  :digest="node.packageDigest"
                  label="Full locked package digest"
                  full
                />
                <DigestText
                  :digest="node.archiveDigest"
                  label="Full locked archive digest"
                  full
                />
                <ul
                  v-if="node.dependencies.length > 0"
                  class="meshwork-inline-list"
                >
                  <li
                    v-for="dependency in node.dependencies"
                    :key="`${dependency.role}:${dependency.packageDigest}`"
                  >
                    {{ dependency.role }} · <code>{{ dependency.id }}</code> ·
                    <DigestText
                      :digest="dependency.packageDigest"
                      label="Full locked dependency digest"
                    />
                  </li>
                </ul>
              </li>
            </ul>
          </q-card-section>
        </q-card>

        <q-card flat bordered class="meshwork-panel">
          <q-card-section>
            <h2 class="text-h5 q-mt-none">Package actions</h2>
            <PackageActions
              :package="selectedPackage"
              :selected-resource="
                library.activeLock.value?.selectedResource ?? null
              "
              :active-game-available="
                library.serviceSummary.value?.activeGameId !== null &&
                library.serviceSummary.value?.activeGameId !== undefined
              "
              :busy="library.busyAction.value !== null"
              @activate="library.activatePackage"
              @launch="launch"
              @select-resource="library.selectResourcePackage"
              @reinstall="library.reinstallBundledPackage"
              @delete="library.requestDelete"
            />
            <DeletePackagePanel
              v-if="
                library.pendingDelete.value?.package.packageDigest ===
                  selectedPackage.packageDigest &&
                library.pendingDelete.value.package.archiveDigest ===
                  selectedPackage.archiveDigest
              "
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
