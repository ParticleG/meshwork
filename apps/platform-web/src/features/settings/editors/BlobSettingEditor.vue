<script setup lang="ts">
import type {
  NmeshBinarySetting,
  NmeshImageSetting
} from "@meshwork/package-format";
import { computed, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import {
  createBlobValue,
  type BlobSettingValue,
  type StoredSettingValue,
  type ValidatedNmeshPackage
} from "../../../runtime/platform";
import { blobContent } from "../../../runtime/settings";
import { formatBytes } from "../setting-values";

const props = defineProps<{
  pkg: ValidatedNmeshPackage;
  spec: NmeshImageSetting | NmeshBinarySetting;
  value: StoredSettingValue;
  readonly: boolean;
  labelledby: string;
  describedby?: string | undefined;
}>();
const emit = defineEmits<{ update: [value: BlobSettingValue | null] }>();
const { t } = useI18n();
const picker = ref<HTMLInputElement | null>(null);
const reading = ref(false);
const problem = ref<string | null>(null);
/** Resolved values of image and binary settings are blobs, or `null` for none. */
const blob = computed(() =>
  props.value === null ? null : (props.value as BlobSettingValue)
);
const preview = shallowRef<string | undefined>();

function revoke(): void {
  if (preview.value !== undefined) URL.revokeObjectURL(preview.value);
  preview.value = undefined;
}

watch(
  blob,
  value => {
    revoke();
    const bytes =
      props.spec.type === "image" && value !== null
        ? blobContent(props.pkg, value)
        : undefined;
    if (value !== null && bytes !== undefined)
      preview.value = URL.createObjectURL(
        new Blob([bytes.slice()], { type: value.mediaType })
      );
  },
  { immediate: true }
);
onBeforeUnmount(revoke);

async function pick(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  // Choosing the same file again must fire `change` again.
  input.value = "";
  if (file === undefined) return;
  problem.value = null;
  if (file.size > props.spec.maxBytes) {
    problem.value = t("settings.blob.tooLarge", {
      maximum: formatBytes(props.spec.maxBytes)
    });
    return;
  }
  reading.value = true;
  try {
    emit(
      "update",
      await createBlobValue(
        props.spec,
        new Uint8Array(await file.arrayBuffer()),
        file.type
      )
    );
  } catch (cause) {
    problem.value =
      cause instanceof Error ? cause.message : t("settings.blob.readError");
  } finally {
    reading.value = false;
  }
}
</script>

<template>
  <div
    class="column q-gutter-y-sm"
    role="group"
    :aria-labelledby="labelledby"
    :aria-describedby="describedby"
  >
    <template v-if="spec.type === 'image'">
      <img
        v-if="preview !== undefined"
        :src="preview"
        :alt="t('settings.image.preview')"
        class="setting-image"
      />
      <p v-else class="meshwork-muted q-mb-none">{{
        t("settings.image.none")
      }}</p>
    </template>
    <p v-else-if="blob === null" class="meshwork-muted q-mb-none">{{
      t("settings.binary.none")
    }}</p>
    <p v-if="blob !== null" class="meshwork-help q-mb-none meshwork-wrap">
      {{
        t(
          blob.path === undefined
            ? "settings.blob.userFile"
            : "settings.blob.packageFile"
        )
      }}
      ·
      <template v-if="blob.width !== undefined && blob.height !== undefined">
        {{
          t("settings.image.size", { width: blob.width, height: blob.height })
        }}
        ·
      </template>
      {{ formatBytes(blob.bytes) }} · <code>{{ blob.sha256 }}</code>
    </p>
    <p class="meshwork-help q-mb-none">{{
      spec.type === "image"
        ? t("settings.image.limits", {
            width: spec.maxWidth,
            height: spec.maxHeight,
            maximum: formatBytes(spec.maxBytes)
          })
        : t("settings.binary.limits", {
            maximum: formatBytes(spec.maxBytes),
            type: spec.mediaType ?? t("settings.binary.anyType")
          })
    }}</p>
    <div v-if="!readonly" class="row q-gutter-sm">
      <q-btn
        outline
        color="primary"
        no-caps
        :loading="reading"
        :label="
          t(
            spec.type === 'image'
              ? 'settings.image.choose'
              : 'settings.binary.choose'
          )
        "
        @click="picker?.click()"
      />
      <q-btn
        flat
        no-caps
        :disable="blob === null || reading"
        :label="t('settings.blob.clear')"
        @click="emit('update', null)"
      />
      <input
        ref="picker"
        type="file"
        class="hidden"
        :accept="spec.type === 'image' ? 'image/png,image/webp' : undefined"
        @change="pick"
      />
    </div>
    <p
      v-if="problem !== null"
      class="meshwork-status meshwork-status--error q-mb-none"
      role="alert"
      >{{ problem }}</p
    >
  </div>
</template>

<style scoped>
.setting-image {
  max-inline-size: min(100%, 12rem);
  max-block-size: 12rem;
  object-fit: contain;
  align-self: flex-start;
  border: var(--meshwork-border-thin) solid var(--meshwork-line);
  background: var(--meshwork-surface-strong);
}
</style>
