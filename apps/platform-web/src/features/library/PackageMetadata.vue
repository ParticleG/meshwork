<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import {
  packageDetailsPath,
  packagePlayTarget,
  settingsPath
} from "../../router/platform-paths";
import {
  listPackages,
  removePackage,
  type ValidatedNmeshPackage
} from "../../runtime/platform";

const props = defineProps<{ digest: string }>();
const router = useRouter();
const { t } = useI18n();
const packages = shallowRef<ValidatedNmeshPackage[]>([]);
const loading = ref(true);
const removing = ref(false);
const confirming = ref(false);
const error = ref<string | null>(null);
const item = computed(() =>
  packages.value.find(pkg => pkg.packageDigest === props.digest)
);
const manifest = computed(() => item.value?.manifest);
const dependencies = computed(() =>
  Object.entries(manifest.value?.dependencies ?? {}).map(
    ([specifier, coordinate]) => {
      const installed = packages.value.find(
        ({ manifest: { package: pkg } }) =>
          pkg.id === coordinate.id && pkg.version === coordinate.version
      );
      return {
        specifier,
        ...coordinate,
        path: installed ? packageDetailsPath(installed) : undefined
      };
    }
  )
);

async function load(): Promise<void> {
  loading.value = true;
  error.value = null;
  try {
    packages.value = await listPackages();
  } catch (cause) {
    error.value =
      cause instanceof Error ? cause.message : t("catalog.loadError");
  } finally {
    loading.value = false;
  }
}

async function remove(): Promise<void> {
  if (!confirming.value || removing.value || !manifest.value) return;
  const { id, version } = manifest.value.package;
  const origin = router.currentRoute.value;
  removing.value = true;
  error.value = null;
  try {
    await removePackage(id, version);
    if (router.currentRoute.value === origin) await router.replace("/library");
  } catch (cause) {
    error.value =
      cause instanceof Error ? cause.message : t("catalog.removeError");
  } finally {
    removing.value = false;
    confirming.value = false;
  }
}

onMounted(load);
</script>

<template>
  <q-page padding>
    <main class="meshwork-page" aria-labelledby="details-title">
      <nav aria-label="Package navigation">
        <q-btn
          flat
          color="primary"
          no-caps
          to="/library"
          icon="arrow_back"
          :label="t('nav.library')"
        />
      </nav>

      <p v-if="loading" class="meshwork-loading" role="status">{{
        t("catalog.loading")
      }}</p>
      <p
        v-if="error !== null"
        class="meshwork-status meshwork-status--error"
        role="alert"
      >
        {{ error }}
      </p>
      <template v-if="item && manifest">
        <h1 id="details-title" class="text-h3 q-my-none meshwork-wrap">
          {{ manifest.package.title ?? manifest.package.id }}
        </h1>
        <q-card flat bordered class="meshwork-panel">
          <q-card-section>
            <dl class="meshwork-meta-grid">
              <div>
                <dt>{{ t("catalog.id") }}</dt>
                <dd
                  ><code>{{ manifest.package.id }}</code></dd
                >
              </div>
              <div>
                <dt>{{ t("catalog.version") }}</dt>
                <dd>{{ manifest.package.version }}</dd>
              </div>
              <div>
                <dt>{{ t("catalog.packageKind") }}</dt>
                <dd>{{ t(`catalog.kind.${manifest.package.kind}`) }}</dd>
              </div>
              <div>
                <dt>{{ t("catalog.entry") }}</dt>
                <dd
                  ><code>{{ manifest.entry }}</code></dd
                >
              </div>
              <div>
                <dt>{{ t("catalog.formatVersion") }}</dt>
                <dd>{{ manifest.formatVersion }}</dd>
              </div>
              <div>
                <dt>{{ t("catalog.digest") }}</dt>
                <dd
                  ><code>{{ item.packageDigest }}</code></dd
                >
              </div>
              <div>
                <dt>{{ t("catalog.archiveDigest") }}</dt>
                <dd
                  ><code>{{ item.archiveDigest }}</code></dd
                >
              </div>
            </dl>
          </q-card-section>
          <q-card-section>
            <h2 class="text-h6 q-my-none">{{ t("catalog.dependencies") }}</h2>
            <ul v-if="dependencies.length > 0" class="meshwork-fact-list">
              <li
                v-for="dependency in dependencies"
                :key="dependency.specifier"
              >
                <code>{{ dependency.specifier }}</code>
                <span>
                  <router-link v-if="dependency.path" :to="dependency.path">
                    {{ dependency.id }} · {{ dependency.version }}
                  </router-link>
                  <template v-else>
                    {{ dependency.id }} · {{ dependency.version }} ({{
                      t("catalog.notInstalled")
                    }})
                  </template>
                </span>
              </li>
            </ul>
            <p v-else class="q-mb-none">{{ t("common.none") }}</p>
          </q-card-section>
          <q-card-section>
            <h2 class="text-h6 q-my-none">{{ t("catalog.permissions") }}</h2>
            <ul
              v-if="
                manifest.permissions?.network?.length ||
                manifest.permissions?.userData
              "
              class="meshwork-fact-list"
            >
              <li v-for="origin in manifest.permissions.network" :key="origin">
                {{ t("game.networkAccess", { origin }) }}
              </li>
              <li v-if="manifest.permissions.userData">{{
                t("game.userDataAccess")
              }}</li>
            </ul>
            <p v-else class="q-mb-none">{{ t("common.none") }}</p>
          </q-card-section>
          <q-card-actions class="q-px-md q-pb-md">
            <q-btn
              v-if="manifest.package.kind === 'application'"
              color="primary"
              no-caps
              :to="packagePlayTarget(item)"
              :label="t('common.play')"
            />
            <q-btn
              v-if="manifest.package.kind === 'application'"
              outline
              color="primary"
              no-caps
              icon="tune"
              :to="settingsPath(manifest.package.id, manifest.package.version)"
              :label="t('settings.open')"
            />
            <q-btn
              outline
              color="negative"
              no-caps
              :label="t('common.remove')"
              :disable="removing"
              @click="confirming = true"
            />
          </q-card-actions>
        </q-card>

        <section
          v-if="confirming"
          class="meshwork-status"
          aria-labelledby="remove-package-title"
        >
          <h2 id="remove-package-title" class="text-h6 q-my-none">{{
            t("catalog.removeTitle")
          }}</h2>
          <p class="q-mb-sm">{{ t("catalog.removeHint") }}</p>
          <div class="q-gutter-sm">
            <q-btn
              color="negative"
              no-caps
              :label="t('catalog.removeConfirm')"
              :loading="removing"
              @click="remove"
            />
            <q-btn
              flat
              no-caps
              :label="t('common.cancel')"
              :disable="removing"
              @click="confirming = false"
            />
          </div>
        </section>
      </template>
      <h1
        v-else-if="!loading && error === null"
        id="details-title"
        class="text-h4 q-my-none"
      >
        {{ t("catalog.notFound") }}
      </h1>
    </main>
  </q-page>
</template>
