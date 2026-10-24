<script setup lang="ts">
import { onBeforeUnmount, onMounted } from "vue";
import { useRouter } from "vue-router";
import type { InstalledPackageDetails } from "../../platform/packages/service";
import DeletePackagePanel from "./components/DeletePackagePanel.vue";
import OperationStatus from "./components/OperationStatus.vue";
import PackageActions from "./components/PackageActions.vue";
import PackageFacts from "./components/PackageFacts.vue";
import { createPackageLibraryController } from "./usePackageLibrary";

const router = useRouter();
const library = createPackageLibraryController();

const kindOptions = Object.freeze([
  { label: "All kinds", value: "all" },
  { label: "Games", value: "game" },
  { label: "Rules", value: "rules" },
  { label: "Resources", value: "resource" }
]);
const sourceOptions = Object.freeze([
  { label: "All sources", value: "all" },
  { label: "Bundled", value: "bundled" },
  { label: "Local imports", value: "local" }
]);
const activeOptions = Object.freeze([
  { label: "Any activation state", value: "all" },
  { label: "Active exact lock", value: "active" },
  { label: "Not active", value: "inactive" }
]);

async function launch(item: InstalledPackageDetails): Promise<void> {
  const route = await library.launchPackage(item);
  if (route) await router.push(route);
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
    <main class="meshwork-page" aria-labelledby="library-title">
      <header class="meshwork-page-heading">
        <div>
          <p class="meshwork-eyebrow q-mb-xs">Local package workspace</p>
          <h1 id="library-title" class="text-h3 q-my-none">Library</h1>
          <p class="meshwork-lede q-mb-none">
            Review installed G3 packages, exact digests, trust, compatibility,
            dependencies, and the active lock without a network connection.
          </p>
        </div>
        <q-btn
          color="primary"
          no-caps
          icon="upload_file"
          label="Import local package"
          to="/install"
        />
      </header>

      <OperationStatus :status="library.operationStatus.value" />

      <q-card flat bordered class="meshwork-panel">
        <q-card-section>
          <div class="row q-col-gutter-md">
            <div class="col-12 col-md-5">
              <q-input
                v-model="library.filterQuery.value"
                outlined
                dense
                clearable
                label="Filter installed packages"
                aria-label="Filter installed packages by title, coordinate, or digest"
              >
                <template #prepend><q-icon name="search" /></template>
              </q-input>
            </div>
            <div class="col-12 col-sm-4 col-md">
              <q-select
                v-model="library.kindFilter.value"
                :options="kindOptions"
                emit-value
                map-options
                outlined
                dense
                label="Package kind"
              />
            </div>
            <div class="col-12 col-sm-4 col-md">
              <q-select
                v-model="library.sourceFilter.value"
                :options="sourceOptions"
                emit-value
                map-options
                outlined
                dense
                label="Package source"
              />
            </div>
            <div class="col-12 col-sm-4 col-md">
              <q-select
                v-model="library.activeFilter.value"
                :options="activeOptions"
                emit-value
                map-options
                outlined
                dense
                label="Activation state"
              />
            </div>
          </div>
        </q-card-section>
      </q-card>

      <div
        v-if="library.loading.value && library.packages.value.length === 0"
        class="meshwork-loading"
        role="status"
        aria-live="polite"
      >
        <q-spinner color="primary" size="lg" />
        <span>Opening the local catalog…</span>
      </div>

      <q-card
        v-else-if="
          library.operationStatus.value?.tone === 'error' &&
          library.packages.value.length === 0
        "
        flat
        bordered
        class="meshwork-panel"
      >
        <q-card-section>
          <h2 class="text-h5 q-mt-none">The local catalog did not open</h2>
          <p>
            Retry local initialization. Existing activation data is not cleared
            by this recovery action.
          </p>
          <q-btn
            color="primary"
            no-caps
            label="Retry local catalog"
            @click="library.start"
          />
        </q-card-section>
      </q-card>

      <q-card
        v-else-if="library.filteredPackages.value.length === 0"
        flat
        bordered
        class="meshwork-panel"
      >
        <q-card-section>
          <h2 class="text-h5 q-mt-none">
            {{
              library.packages.value.length === 0
                ? "No installed packages"
                : "No packages match these filters"
            }}
          </h2>
          <p>
            {{
              library.packages.value.length === 0
                ? "Import a local .nmesh archive or retry initialization to restore the bundled offline catalog."
                : "Clear or change the filters to return to the installed catalog."
            }}
          </p>
          <q-btn
            v-if="library.packages.value.length === 0"
            color="primary"
            no-caps
            label="Import a local package"
            to="/install"
          />
          <q-btn
            v-else
            outline
            color="primary"
            no-caps
            label="Clear filters"
            @click="
              library.filterQuery.value = '';
              library.kindFilter.value = 'all';
              library.sourceFilter.value = 'all';
              library.activeFilter.value = 'all';
            "
          />
        </q-card-section>
      </q-card>

      <section
        v-else
        aria-label="Installed packages"
        class="meshwork-card-list"
      >
        <q-card
          v-for="item in library.filteredPackages.value"
          :key="`${item.packageDigest}:${item.archiveDigest}`"
          flat
          bordered
          class="meshwork-panel"
        >
          <q-card-section>
            <div class="meshwork-card-heading">
              <div>
                <p class="meshwork-eyebrow q-mb-xs">
                  {{ item.kind }} · {{ item.source }}
                </p>
                <h2 class="text-h5 q-my-none">
                  {{ item.title ?? item.id }}
                </h2>
              </div>
              <q-badge
                :color="item.active ? 'positive' : 'grey-7'"
                :text-color="item.active ? 'dark' : 'white'"
                :label="item.active ? 'Active' : 'Installed'"
              />
            </div>

            <PackageFacts :package="item" compact />
          </q-card-section>

          <q-separator />

          <q-card-actions class="q-pa-md meshwork-card-actions">
            <q-btn
              outline
              color="primary"
              no-caps
              label="View exact details"
              :to="{
                name: '//library/[packageDigest]',
                params: { packageDigest: item.packageDigest },
                query: { archiveDigest: item.archiveDigest }
              }"
            />
            <PackageActions
              :package="item"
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
          </q-card-actions>

          <q-card-section
            v-if="
              library.pendingDelete.value?.package.packageDigest ===
                item.packageDigest &&
              library.pendingDelete.value.package.archiveDigest ===
                item.archiveDigest
            "
            class="q-pt-none"
          >
            <DeletePackagePanel
              :candidate="library.pendingDelete.value"
              :busy="library.busyAction.value === 'deletion'"
              @cancel="library.cancelDelete"
              @confirm="library.confirmDelete"
            />
          </q-card-section>
        </q-card>
      </section>
    </main>
  </q-page>
</template>
