<script setup lang="ts">
import { computed } from "vue";
import type { PackageInstallReview } from "../../platform/packages/installer";
import DigestText from "../library/components/DigestText.vue";

const props = defineProps<{
  review: PackageInstallReview;
}>();

const files = computed(() =>
  Object.entries(props.review.files).sort(([left], [right]) =>
    left.localeCompare(right)
  )
);
</script>

<template>
  <section aria-labelledby="install-review-title" class="meshwork-stack">
    <div>
      <p class="meshwork-eyebrow q-mb-xs">Validated review</p>
      <h2 id="install-review-title" class="text-h4 q-my-none">
        Confirm this exact local package
      </h2>
      <p class="meshwork-help q-mb-none">
        Nothing is committed until you choose Confirm installation.
      </p>
    </div>

    <q-card flat bordered class="meshwork-panel">
      <q-card-section>
        <dl class="meshwork-meta-grid">
          <dt>Source file</dt>
          <dd>{{ review.sourceLabel }}</dd>
          <dt>Exact coordinate</dt>
          <dd
            ><code>{{ review.id }}@{{ review.version }}</code></dd
          >
          <dt>Kind</dt>
          <dd>{{ review.kind }}</dd>
          <dt>Trust</dt>
          <dd>{{ review.trust }}</dd>
          <dt>Package digest</dt>
          <dd>
            <DigestText
              :digest="review.packageDigest"
              label="Full reviewed package digest"
              full
            />
          </dd>
          <dt>Archive digest</dt>
          <dd>
            <DigestText
              :digest="review.archiveDigest"
              label="Full reviewed archive digest"
              full
            />
          </dd>
          <dt>Compatibility</dt>
          <dd>
            Platform API {{ review.compatibility.platformApi }} · Core semantics
            {{ review.compatibility.coreSemantics.join(", ") }}
          </dd>
        </dl>
      </q-card-section>
    </q-card>

    <q-card flat bordered class="meshwork-panel">
      <q-card-section>
        <h3 class="text-h5 q-mt-none">Declared dependencies</h3>
        <ul v-if="review.dependencies.length > 0" class="meshwork-plain-list">
          <li
            v-for="dependency in review.dependencies"
            :key="`${dependency.role}:${dependency.id}`"
          >
            <code>{{ dependency.id }}</code>
            <span>{{ dependency.range }} · {{ dependency.role }}</span>
          </li>
        </ul>
        <p v-else class="q-mb-none">No declared dependencies.</p>
      </q-card-section>
    </q-card>

    <q-card flat bordered class="meshwork-panel">
      <q-card-section>
        <h3 class="text-h5 q-mt-none">Declared files</h3>
        <ul class="meshwork-fact-list">
          <li v-for="[path, file] in files" :key="path">
            <strong
              ><code>{{ path }}</code></strong
            >
            <span
              >{{ file.mediaType }} ·
              {{ file.bytes.toLocaleString() }} bytes</span
            >
            <DigestText
              :digest="file.sha256"
              label="Full reviewed file digest"
              full
            />
          </li>
        </ul>
      </q-card-section>
    </q-card>
  </section>
</template>
