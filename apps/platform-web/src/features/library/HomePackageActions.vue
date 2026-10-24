<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import OperationStatus from "./components/OperationStatus.vue";
import { createPackageLibraryController } from "./usePackageLibrary";

const router = useRouter();
const library = createPackageLibraryController();

const diskFlippingInstalled = computed(() =>
  library.packages.value.some(
    item => item.id === "@meshwork/game-disk-flipping" && item.kind === "game"
  )
);
const fallingBlocksInstalled = computed(() =>
  library.packages.value.some(
    item => item.id === "@meshwork/game-falling-blocks" && item.kind === "game"
  )
);
const microTacticsInstalled = computed(() =>
  library.packages.value.some(
    item => item.id === "@meshwork/game-micro-tactics" && item.kind === "game"
  )
);
const matchThreeInstalled = computed(() =>
  library.packages.value.some(
    item => item.id === "@meshwork/game-match-three" && item.kind === "game"
  )
);
const capsuleVirusInstalled = computed(() =>
  library.packages.value.some(
    item => item.id === "@meshwork/game-capsule-virus" && item.kind === "game"
  )
);

type HomeGameId =
  | "disk-flipping"
  | "falling-blocks"
  | "micro-tactics"
  | "match-three"
  | "capsule-virus";

const launchingGameId = ref<HomeGameId | null>(null);

async function launch(gameId: HomeGameId): Promise<void> {
  if (launchingGameId.value !== null) return;
  launchingGameId.value = gameId;
  try {
    const route = await library.launchGame(gameId);
    if (route) await router.push(route);
  } finally {
    if (launchingGameId.value === gameId) launchingGameId.value = null;
  }
}

onMounted(() => {
  void library.start();
});

onBeforeUnmount(() => {
  library.stop();
});
</script>

<template>
  <section aria-labelledby="local-demos-title" class="meshwork-stack">
    <div>
      <p class="meshwork-eyebrow q-mb-xs">Installed demos</p>
      <h2 id="local-demos-title" class="text-h4 q-my-none">
        Launch from verified local packages
      </h2>
      <p class="meshwork-lede q-mb-none">
        Each launch asks the package service to validate the installed exact
        lock first. A play route opens only after that local check succeeds.
      </p>
    </div>

    <OperationStatus :status="library.operationStatus.value" />

    <div class="meshwork-game-grid">
      <div>
        <q-card flat bordered class="meshwork-panel full-height">
          <q-card-section>
            <p class="meshwork-eyebrow q-mb-xs">Disk Flipping</p>
            <h3 class="text-h5 q-my-none">Positional strategy</h3>
            <p>
              {{
                diskFlippingInstalled
                  ? "The game package is present in this local profile."
                  : "The game package is not currently listed in this local profile."
              }}
            </p>
            <q-btn
              color="primary"
              no-caps
              label="Verify and launch Disk Flipping"
              :loading="launchingGameId === 'disk-flipping'"
              :disable="
                library.loading.value ||
                launchingGameId !== null ||
                !diskFlippingInstalled
              "
              @click="launch('disk-flipping')"
            />
          </q-card-section>
        </q-card>
      </div>

      <div>
        <q-card flat bordered class="meshwork-panel full-height">
          <q-card-section>
            <p class="meshwork-eyebrow q-mb-xs">Falling Blocks</p>
            <h3 class="text-h5 q-my-none">Deterministic action</h3>
            <p>
              {{
                fallingBlocksInstalled
                  ? "The game package is present in this local profile."
                  : "The game package is not currently listed in this local profile."
              }}
            </p>
            <q-btn
              color="primary"
              no-caps
              label="Verify and launch Falling Blocks"
              :loading="launchingGameId === 'falling-blocks'"
              :disable="
                library.loading.value ||
                launchingGameId !== null ||
                !fallingBlocksInstalled
              "
              @click="launch('falling-blocks')"
            />
          </q-card-section>
        </q-card>
      </div>

      <div>
        <q-card flat bordered class="meshwork-panel full-height">
          <q-card-section>
            <p class="meshwork-eyebrow q-mb-xs">Micro Tactics</p>
            <h3 class="text-h5 q-my-none">Turn-based skirmish</h3>
            <p>
              {{
                microTacticsInstalled
                  ? "The game package is present in this local profile."
                  : "The game package is not currently listed in this local profile."
              }}
            </p>
            <q-btn
              color="primary"
              no-caps
              label="Verify and launch Micro Tactics"
              :loading="launchingGameId === 'micro-tactics'"
              :disable="
                library.loading.value ||
                launchingGameId !== null ||
                !microTacticsInstalled
              "
              @click="launch('micro-tactics')"
            />
          </q-card-section>
        </q-card>
      </div>

      <div>
        <q-card flat bordered class="meshwork-panel full-height">
          <q-card-section>
            <p class="meshwork-eyebrow q-mb-xs">Match Three</p>
            <h3 class="text-h5 q-my-none">Cascade puzzle</h3>
            <p>
              {{
                matchThreeInstalled
                  ? "The game package is present in this local profile."
                  : "The game package is not currently listed in this local profile."
              }}
            </p>
            <q-btn
              color="primary"
              no-caps
              label="Verify and launch Match Three"
              :loading="launchingGameId === 'match-three'"
              :disable="
                library.loading.value ||
                launchingGameId !== null ||
                !matchThreeInstalled
              "
              @click="launch('match-three')"
            />
          </q-card-section>
        </q-card>
      </div>

      <div>
        <q-card flat bordered class="meshwork-panel full-height">
          <q-card-section>
            <p class="meshwork-eyebrow q-mb-xs">Capsule Virus</p>
            <h3 class="text-h5 q-my-none">Chain-reaction puzzle</h3>
            <p>
              {{
                capsuleVirusInstalled
                  ? "The game package is present in this local profile."
                  : "The game package is not currently listed in this local profile."
              }}
            </p>
            <q-btn
              color="primary"
              no-caps
              label="Verify and launch Capsule Virus"
              :loading="launchingGameId === 'capsule-virus'"
              :disable="
                library.loading.value ||
                launchingGameId !== null ||
                !capsuleVirusInstalled
              "
              @click="launch('capsule-virus')"
            />
          </q-card-section>
        </q-card>
      </div>
    </div>

    <div class="meshwork-actionbar">
      <q-btn
        outline
        color="primary"
        no-caps
        label="Review package library"
        to="/library"
      />
      <q-btn
        flat
        color="primary"
        no-caps
        label="Import local .nmesh"
        to="/install"
      />
    </div>
  </section>
</template>

<style scoped>
.meshwork-game-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: var(--meshwork-space-4);
}

.meshwork-game-grid :deep(.q-card__section) {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.meshwork-game-grid :deep(.q-btn) {
  align-self: flex-start;
  margin-top: auto;
}

@media (width < 75rem) {
  .meshwork-game-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (width < 50rem) {
  .meshwork-game-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (width < 32rem) {
  .meshwork-game-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
