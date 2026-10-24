<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import type { QFileProps } from "quasar";
import OperationStatus from "../library/components/OperationStatus.vue";
import PackageInstallReview from "./PackageInstallReview.vue";
import {
  MAX_LOCAL_ARCHIVE_FILE_BYTES,
  createPackageInstallerController
} from "./usePackageInstaller";

const installer = createPackageInstallerController();
const selectedFile = ref<File | null>(null);
const dragging = ref(false);

const busy = computed(
  () =>
    installer.initializing.value ||
    installer.readingFile.value ||
    ["staging", "validating", "activating"].includes(
      installer.installerSummary.value.state
    )
);
const canChooseFile = computed(
  () => !busy.value && installer.installerSummary.value.state !== "succeeded"
);

async function stageSelectedFile(file: File | null): Promise<void> {
  if (!file || !canChooseFile.value) return;
  await installer.stageFile(file);
  selectedFile.value = null;
}

function onFileChanged(value: QFileProps["modelValue"]): void {
  const file =
    value instanceof File
      ? value
      : value instanceof FileList
        ? value.item(0)
        : Array.isArray(value) && value[0] instanceof File
          ? value[0]
          : null;
  void stageSelectedFile(file);
}

function onDrop(event: DragEvent): void {
  dragging.value = false;
  const file = event.dataTransfer?.files.item(0) ?? null;
  void stageSelectedFile(file);
}

function cancel(): void {
  selectedFile.value = null;
  installer.cancel();
}

function remove(): void {
  selectedFile.value = null;
  installer.remove();
}

onMounted(() => {
  void installer.start();
});

onBeforeUnmount(() => {
  installer.stop();
});
</script>

<template>
  <q-page padding>
    <main class="meshwork-page" aria-labelledby="install-title">
      <header class="meshwork-page-heading">
        <div>
          <p class="meshwork-eyebrow q-mb-xs">Local archive intake</p>
          <h1 id="install-title" class="text-h3 q-my-none">Import package</h1>
          <p class="meshwork-lede q-mb-none">
            Read and validate one local .nmesh archive, review its exact facts,
            then explicitly confirm or cancel. No registry or account is used.
          </p>
        </div>
        <q-btn
          outline
          color="primary"
          no-caps
          label="Open library"
          to="/library"
        />
      </header>

      <OperationStatus :status="installer.operationStatus.value" />

      <q-card
        v-if="
          installer.operationStatus.value?.tone === 'error' &&
          !installer.installerSummary.value.failure &&
          !installer.selectedFileName.value
        "
        flat
        bordered
        class="meshwork-panel"
      >
        <q-card-section>
          <h2 class="text-h5 q-mt-none">Local installer needs attention</h2>
          <p>
            Retry initialization after a storage failure. This does not clear a
            prior game activation.
          </p>
          <q-btn
            color="primary"
            no-caps
            label="Retry local installer"
            :loading="installer.initializing.value"
            @click="installer.start"
          />
        </q-card-section>
      </q-card>

      <section
        v-if="canChooseFile"
        class="meshwork-dropzone"
        :class="{ 'meshwork-dropzone--active': dragging }"
        aria-labelledby="archive-picker-title"
        @dragenter.prevent="dragging = true"
        @dragover.prevent="dragging = true"
        @dragleave.prevent="dragging = false"
        @drop.prevent="onDrop"
      >
        <div>
          <p class="meshwork-eyebrow q-mb-xs">Choose one archive</p>
          <h2 id="archive-picker-title" class="text-h5 q-my-none">
            Local .nmesh file
          </h2>
          <p class="meshwork-help q-mb-none">
            Drag and drop here or use the file control. Maximum local read:
            {{ MAX_LOCAL_ARCHIVE_FILE_BYTES.toLocaleString() }} bytes.
          </p>
        </div>
        <q-file
          v-model="selectedFile"
          outlined
          clearable
          accept=".nmesh,application/octet-stream"
          label="Choose local .nmesh archive"
          aria-label="Choose local .nmesh archive"
          :disable="busy"
          @update:model-value="onFileChanged"
        >
          <template #prepend><q-icon name="folder_open" /></template>
        </q-file>
      </section>

      <div
        v-if="busy"
        class="meshwork-loading"
        role="status"
        aria-live="polite"
      >
        <q-spinner color="primary" size="lg" />
        <span>
          {{
            installer.readingFile.value
              ? "Reading the bounded local file…"
              : installer.installerSummary.value.state === "activating"
                ? "Committing the reviewed package…"
                : "Validating the local archive…"
          }}
        </span>
        <q-btn
          flat
          no-caps
          label="Cancel"
          :disable="installer.installerSummary.value.state === 'activating'"
          @click="cancel"
        />
      </div>

      <template v-if="installer.installerSummary.value.review">
        <PackageInstallReview
          :review="installer.installerSummary.value.review"
        />

        <q-card
          v-if="installer.installerSummary.value.state === 'review'"
          flat
          bordered
          class="meshwork-panel"
        >
          <q-card-section>
            <h2 class="text-h5 q-mt-none">Commit decision</h2>
            <p>
              Confirm installs exactly the reviewed digests. Cancel removes the
              staged bytes without changing the local library.
            </p>
            <div class="meshwork-actionbar">
              <q-btn
                color="primary"
                no-caps
                label="Confirm installation"
                :loading="busy"
                @click="installer.confirm"
              />
              <q-btn
                outline
                color="primary"
                no-caps
                label="Cancel and remove staged package"
                :disable="busy"
                @click="cancel"
              />
            </div>
          </q-card-section>
        </q-card>
      </template>

      <q-card
        v-if="installer.installerSummary.value.state === 'failed'"
        flat
        bordered
        class="meshwork-panel"
      >
        <q-card-section>
          <h2 class="text-h5 q-mt-none">Import did not complete</h2>
          <p>
            The staged package has not been committed. Use only the recovery
            actions allowed by the structured installer failure.
          </p>
          <div class="meshwork-actionbar">
            <q-btn
              v-if="installer.installerSummary.value.failure?.recovery.canRetry"
              color="primary"
              no-caps
              label="Retry staged validation"
              @click="installer.retry"
            />
            <q-btn
              v-if="
                installer.installerSummary.value.failure?.recovery.canRemove
              "
              outline
              color="negative"
              no-caps
              label="Remove staged package"
              @click="remove"
            />
          </div>
        </q-card-section>
      </q-card>

      <q-card
        v-if="installer.installerSummary.value.state === 'succeeded'"
        flat
        bordered
        class="meshwork-panel meshwork-success-panel"
      >
        <q-card-section>
          <p class="meshwork-eyebrow q-mb-xs">Import complete</p>
          <h2 class="text-h4 q-my-none">Package installed locally</h2>
          <p>
            Review the installed exact identities, activation state, and
            dependencies in the library.
          </p>
          <div class="meshwork-actionbar">
            <q-btn
              color="primary"
              no-caps
              label="Open installed library"
              to="/library"
            />
            <q-btn
              outline
              color="primary"
              no-caps
              label="Import another package"
              @click="remove"
            />
          </div>
        </q-card-section>
      </q-card>
    </main>
  </q-page>
</template>
