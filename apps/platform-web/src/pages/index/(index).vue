<script setup lang="ts">
import HomePackageActions from "../../features/library/HomePackageActions.vue";
</script>

<template>
  <q-page padding>
    <main class="meshwork-page" aria-labelledby="home-title">
      <header class="meshwork-page-heading">
        <div>
          <p class="meshwork-eyebrow q-mb-xs">G4 package platform</p>
          <h1 id="home-title" class="text-h2 q-my-none">
            Games assembled from exact local packages
          </h1>
          <p class="meshwork-lede q-mb-none">
            Meshwork installs, reviews, activates, and launches packages from
            this browser profile. The library remains usable offline; no
            account, registry, or network lookup is part of the package flow.
          </p>
        </div>
      </header>

      <q-card flat bordered class="meshwork-panel">
        <q-card-section>
          <div class="row q-col-gutter-xl">
            <section
              class="col-12 col-md-7"
              aria-labelledby="local-model-title"
            >
              <p class="meshwork-eyebrow q-mb-xs">Local-first model</p>
              <h2 id="local-model-title" class="text-h4 q-my-none">
                Review before commit. Verify before play.
              </h2>
              <p class="meshwork-lede">
                Imported .nmesh archives are bounded, validated, and held in a
                review stage. Installation requires an explicit confirmation.
                Launching resolves an exact lock from installed game, rules, and
                resource packages.
              </p>
            </section>
            <section class="col-12 col-md-5" aria-labelledby="identity-title">
              <h2 id="identity-title" class="text-h6 q-mt-none">
                What the library records
              </h2>
              <ul class="meshwork-plain-list">
                <li>Exact package and archive digests</li>
                <li>Source, trust, compatibility, and dependencies</li>
                <li>Active lock, selected resource, and projection identity</li>
                <li>Save and replay pins before forced deletion</li>
              </ul>
            </section>
          </div>
        </q-card-section>
      </q-card>

      <HomePackageActions />
    </main>
  </q-page>
</template>
