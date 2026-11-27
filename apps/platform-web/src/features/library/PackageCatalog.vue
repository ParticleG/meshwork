<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from "vue";
import { useI18n } from "vue-i18n";
import {
  listPackages,
  type ValidatedNmeshPackage
} from "../../runtime/platform";
import {
  packageDetailsPath,
  packagePlayTarget
} from "../../router/platform-paths";

const props = defineProps<{ appsOnly?: boolean }>();
const { t } = useI18n();
const packages = shallowRef<ValidatedNmeshPackage[]>([]);
const loading = ref(true);
const error = ref<string | null>(null);
const search = ref("");
const visible = computed(() => {
  const term = search.value.trim().toLowerCase();
  return packages.value.filter(({ manifest: { package: pkg } }) => {
    if (props.appsOnly && pkg.kind !== "application") return false;
    return (
      !term ||
      `${pkg.title ?? ""} ${pkg.id} ${pkg.version}`.toLowerCase().includes(term)
    );
  });
});

async function load(): Promise<void> {
  loading.value = true;
  error.value = null;
  try {
    packages.value = (await listPackages()).sort((left, right) => {
      const a = left.manifest.package;
      const b = right.manifest.package;
      return (
        (a.title ?? a.id).localeCompare(b.title ?? b.id) ||
        a.id.localeCompare(b.id) ||
        a.version.localeCompare(b.version, undefined, { numeric: true })
      );
    });
  } catch (cause) {
    error.value =
      cause instanceof Error ? cause.message : t("catalog.loadError");
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <q-page padding>
    <main class="meshwork-page" aria-labelledby="catalog-title">
      <header class="meshwork-page-heading">
        <div>
          <h1 id="catalog-title" class="text-h3 q-my-none">
            {{ t(appsOnly ? "catalog.appsTitle" : "catalog.packagesTitle") }}
          </h1>
          <p class="meshwork-lede q-mb-none">
            {{
              t(
                appsOnly
                  ? "catalog.appsDescription"
                  : "catalog.packagesDescription"
              )
            }}
          </p>
        </div>
        <q-btn
          color="primary"
          icon="upload_file"
          no-caps
          to="/install"
          :label="t('nav.import')"
        />
      </header>

      <p v-if="loading" class="meshwork-loading" role="status">
        {{ t("catalog.loading") }}
      </p>
      <div
        v-else-if="error !== null"
        class="meshwork-status meshwork-status--error"
        role="alert"
      >
        <p class="q-mb-sm">{{ error }}</p>
        <q-btn outline no-caps :label="t('common.retry')" @click="load" />
      </div>
      <template v-else>
        <q-input
          v-model="search"
          outlined
          dense
          type="search"
          :label="t('catalog.search')"
        />
        <p v-if="visible.length === 0" role="status">{{
          t("catalog.empty")
        }}</p>
        <article v-for="item in visible" :key="item.packageDigest">
          <q-card flat bordered class="meshwork-panel">
            <q-card-section>
              <h2 class="text-h6 q-my-none meshwork-wrap">
                {{ item.manifest.package.title ?? item.manifest.package.id }}
              </h2>
              <p class="q-mb-none meshwork-muted">
                {{ t(`catalog.kind.${item.manifest.package.kind}`) }} ·
                <code>{{ item.manifest.package.id }}</code> ·
                {{ item.manifest.package.version }}
              </p>
            </q-card-section>
            <q-card-actions class="q-px-md q-pb-md">
              <q-btn
                v-if="item.manifest.package.kind === 'application'"
                color="primary"
                no-caps
                :to="packagePlayTarget(item)"
                :label="t('common.play')"
              />
              <q-btn
                outline
                color="primary"
                no-caps
                :to="packageDetailsPath(item)"
                :label="t('common.details')"
              />
            </q-card-actions>
          </q-card>
        </article>
      </template>
    </main>
  </q-page>
</template>
