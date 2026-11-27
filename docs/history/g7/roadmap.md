# Meshwork Completed Roadmap (G0–G7)

## Status and scope

Meshwork has the closed G0–G7 baseline: the Bun workspace and browser-free deterministic `@meshwork/core`; five approval-bound app-local rulesets; deterministic square/hex/graph topology; internal PixiJS presentation; strict `.nmesh` packages and exact activation; offline library, recovery, saves, replays, and resource switching; and the supported runtime-neutral `@meshwork/package-format@0.1.0` root API plus Node CLI. G7 proved the seam candidate-first, migrated format mechanics without changing platform policy or behavior, and preserved every G0–G6 identity.

This roadmap is the completed implementation record for G0–G7. Each gate closed only after all of its exit criteria had objective evidence. The record preserves the original objectives, ordered work, deliverables, tests, evidence, version policy, and completed-gate risk history. Optional, uncommitted remote work is isolated in [Future Roadmap](roadmap-future.md); it is not scheduled, accepted, required, or a prerequisite for offline releases. In particular:

- G0–G3 form the shortest path to a complete offline product.
- **G3 is the minimum complete offline Meshwork product.**
- G4–G6 broadened and falsified the framework against different game mechanics.
- G7 proved the external authoring seam with an explicitly experimental 0.x candidate tarball before extracting the supported `@meshwork/package-format@0.1.0` seam.
- There is no mandatory gate after G7. Optional G8/G9 capability plans live only in [Future Roadmap](roadmap-future.md).
- Elysia is absent from the completed baseline and may be introduced only after a named remote capability is separately accepted.
- Third-party native rule modules remain forbidden: packages never supply JS, TS, Wasm, dynamic imports, package-owned Workers, or executable UI. The only contemplated exception is a separately accepted, platform-owned restricted interpreter described in the [optional G8 plan](roadmap-future.md#g8--optional-registry-and-restricted-runtime).

See [Architecture](architecture.md) for ownership and dependency rules, [Package System](package-system.md) for archive and trust contracts, [Platform](platform.md) for application and renderer composition, and [Demos](demos.md) for demo-specific acceptance scenarios.

## Gate discipline

Every gate uses the same evidence model:

1. Complete its ordered work without relying on code assigned to a later gate.
2. Produce the named deliverables.
3. Run the named tests or proof scenarios from a clean checkout.
4. Record versions, fixtures, hashes, or reports needed to reproduce the result.
5. Close the gate only when every exit criterion is true.

A gate failure sends work back to the gate that owns the violated contract. For example, a replay divergence found at G5 is a core determinism defect and blocks G5; it is not patched in animation code. Unless a gate explicitly changes a boundary, the invariants in [Architecture](architecture.md) continue to apply.

## Completed dependency map

```mermaid
graph LR
  G0[G0 Workspace and core] --> G1[G1 Disk Flipping]
  G1 --> G2[G2 Falling Blocks]
  G2 --> G3[G3 Minimum offline platform]
  G3 --> G4[G4 Micro-tactics]
  G4 --> G5[G5 Match-3]
  G5 --> G6[G6 Capsule/Virus]
  G6 --> G7[G7 Out-of-tree seam proof]
  G7 -. optional, uncommitted .-> F[Future roadmap: G8/G9]
```

The completed baseline ends at G7. [G8](roadmap-future.md#g8--optional-registry-and-restricted-runtime) and [G9](roadmap-future.md#g9--optional-cloud-and-authoritative-multiplayer) may be skipped indefinitely. Offline builds and the current public API remain usable when none of those capabilities exists or when every remote service is unavailable.

## G0 — Bun workspace and browser-free deterministic core

**Status:** Complete<br>
**Depends on:** Pre-migration Quasar scaffold<br>
**Gate links:** [next: G1](#g1--disk-flipping-first-end-to-end-slice) · [Architecture](architecture.md) · [Platform](platform.md)

### Objective

Convert the scaffold into the smallest valid Bun workspace and establish a browser-free `@meshwork/core` whose deterministic contracts can be tested without Vue, Quasar, PixiJS, DOM APIs, or a server.

### Ordered work

1. Capture the existing scaffold behavior and commands so migration regressions can be distinguished from planned redesign work.
2. Create the Bun workspace root and move the Quasar composition root to `apps/platform-web` without changing its visible scaffold behavior.
3. Create only `packages/core`; do not pre-create package-format, SDK, renderer, server, shared UI, or test-kit packages.
4. Replace package-manager ambiguity with Bun-owned installation, lockfile, scripts, and tests. Remove obsolete workspace configuration only after the Bun workspace resolves cleanly.
5. Give each workspace a local `check` script and make root `check` invoke all workspace checks in a deterministic order.
6. Add a root workspace-boundary check that:
   - reads the root workspace declarations and every workspace manifest;
   - rejects undeclared or duplicate workspace paths and duplicate package names;
   - rejects any package dependency on an app;
   - rejects imports from `packages/core` to Vue, Quasar, PixiJS, DOM, Elysia, database, or app modules;
   - rejects cross-workspace relative source imports that bypass package exports;
   - verifies every declared workspace exposes its local `check` command;
   - fails with the offending workspace, dependency/import, and rule.
7. Define core contracts for validated commands, logical ticks, seeded RNG state, authoritative state transitions, domain events, snapshots, replay input, and deterministic serialization/hashing.
8. Define logical topology as `square | hex | graph`, with explicit neighborhood data. Keep orthographic/isometric projection out of core topology.
9. Implement an initial square-topology conformance fixture and deterministic reference simulation sufficient to test command/tick/RNG/snapshot behavior without a game UI.
10. Make CI or the equivalent clean-check procedure run lockfile-frozen installation, the root boundary check, package-local checks, and the root aggregate check.

### Deliverables

- Bun workspace with `apps/platform-web` and `packages/core`.
- Deployable Quasar composition root at `apps/platform-web`.
- Browser-free `@meshwork/core` with documented 0.x exports.
- Root workspace-boundary checker and aggregate `check` command.
- Seeded RNG, deterministic serialization/hash, command/tick transition contracts, and square conformance fixtures.
- A recorded clean-check command sequence.

### Tests and proof

- A clean frozen Bun install resolves only the declared workspace graph.
- The migrated web app boots and renders the same baseline scaffold route observed before migration.
- Core tests run in Bun with browser globals absent.
- Replaying the same command/tick sequence from the same seed at least twice yields byte-identical snapshots, domain events, RNG state, and final hash.
- Snapshot round-trip preserves the canonical hash.
- Negative boundary fixtures prove the root check rejects a package-to-app dependency, a forbidden core import, and a cross-workspace relative import.
- The root `check` fails if any workspace-local `check` fails and succeeds when all pass.

### Exit criteria

- The only initial workspaces are the root, `apps/platform-web`, and `packages/core`.
- The Quasar scaffold still boots from its new composition root.
- The core determinism proof passes without DOM or renderer dependencies.
- The root checker enforces the target dependency direction rather than merely documenting it.
- No result depends on a game package loader, PixiJS, resource pack, backend, or later demo.

### Recorded evidence

- **Workspace and web baseline:** root Bun workspace paths are exactly `apps/platform-web` and `packages/core`. The migrated Quasar routes `http://localhost:9000/#/` and `http://localhost:9000/#/second` semantically and visually matched the pre-migration scaffold.
- **Core and boundaries:** `@meshwork/core` is browser-free. The boundary checker passed 12/12 tests; the core suite passed 26/26 tests with 155 assertions.
- **Reproduction commands:** `bun run clean-check` passed; `bun run build` passed.
- **Toolchain:** Bun reports `1.3.14`; the exact revision is `1.3.14-canary.1+0d9b296af`.
- **Source identities:** base Git revision `3822982ba1df059171e255deae498dbf4b151e22`; final `bun.lock` SHA-256 `9503e3c2a3bc13fadec979ed236e70854e95a028d3f6ce4ee8f78e8bd0fb3ac2`.
- **Implementation tree:** SHA-256 `3037464ae8963131075ced7a8858725551197fe7c3000568809003f90eb5a1b1`, computed over sorted length-prefixed relative paths and bytes while excluding `.git`, `.idea`, `node_modules`, `.quasar`, `dist`, `coverage`, and `docs`.
- **Golden fixture corpus:** label `g0-core-v1`; snapshot SHA-256 `68d9d33f2216883b4c498075c59ddb1255e186fe5b8d7507e2a16663ed46f701`; revision SHA-256 `e3d158b1ffdec27c55af297971f3939d6f4cc36c950636f9899e4b96bb271104`; transcript SHA-256 `bddb2cdeffd7634d5a6d3ce839b5fae2822f43c67b36820b787b99fd1b35457a`.

### Explicit deferrals

- Game/package archive installation and trust tiers are deferred to G3.
- At G0, supported extraction of `package-format`, `ruleset-sdk`, `adapter-pixi`, and `test-kit` was deferred through G6 pending the G7 out-of-tree proof; G7 later extracted only package-format 0.1.0.
- Hex and graph conformance completion is deferred to G4.
- Elysia, databases, object storage, registry, cloud, and multiplayer are optional, uncommitted G8/G9 possibilities.
- Third-party native rule modules and executable package UI are forbidden throughout this roadmap; a separately accepted G8 restricted interpreter is the only possible path for untrusted declarative rule instructions.

## G1 — Disk Flipping first end-to-end slice

**Status:** Complete<br>
**Depends on:** [G0](#g0--bun-workspace-and-browser-free-deterministic-core)<br>
**Gate links:** [previous: G0](#g0--bun-workspace-and-browser-free-deterministic-core) · [next: G2](#g2--falling-blocks-and-time-determinism) · [Demos](demos.md) · [Platform](platform.md)

### Objective

Prove the first complete headless-to-PixiJS slice with a generic Disk Flipping demo, while keeping application-local rules browser-free, ambient-authority-free, approval-bound, and independent of disposable presentation.

### Ordered work

1. Define the demo's square board, eight-direction capture rules, validated pointer-derived commands, turn order, pass rule, terminal condition, and scoring.
2. Implement the reviewed first-party ruleset as statically imported application-local code without extracting a public SDK. Keep it pure and browser-free: no DOM, Vue, Quasar, PixiJS, network, storage, clock, process, environment, dynamic import, or other ambient authority.
3. Bind the application-local implementation through a G1-owned immutable approval record containing its `implementationId`, exact `implementationDigest`, and command/state/event schemas; reject any unapproved or mismatched identity before rules execution. This approval proof uses only G0/G1 contracts and does not depend on the later package loader or `rulesPackageDigest`.
4. Extend the root boundary/import checker with negative fixtures that reject rules imports of browser/platform modules, ambient-authority APIs, undeclared exports, dynamic modules, and package-to-app dependency edges. Application-local ownership does not permit browser coupling.
5. Add headless legal-move, capture, pass, end-state, replay, and determinism fixtures.
6. Add an internal PixiJS 8.19 host inside `apps/platform-web`; keep it behind a narrow application-owned adapter seam rather than creating `packages/adapter-pixi`.
7. Translate pointer intent into logical commands. Keep hit testing, scene objects, interpolation, and animation completion outside authoritative state.
8. Mount and destroy the Pixi application through the Vue/Quasar lifecycle, including route change and reload behavior.
9. Render domain events and authoritative snapshots without allowing presentation callbacks to advance rules.
10. Add an end-to-end route that can start, complete, restart, and unload the demo.

### Deliverables

- Headless Disk Flipping rules and deterministic fixtures.
- Immutable first-party application-local rules approval record including `implementationId`, `implementationDigest`, and schemas.
- Minimal PixiJS board renderer within `apps/platform-web`.
- Pointer-to-command translation and lifecycle-safe route.
- Replay fixture with known final snapshot, event sequence, and hash.

### Tests and proof

- Directional fixtures cover capture in all eight directions, no-capture rejection, multiple-line capture, forced pass, double-pass end, and score calculation.
- Browser-free fixtures reproduce the exact `implementationDigest`; rules execute only when the G1 approval record resolves to the pinned `implementationId`, exact `implementationDigest`, and matching schemas. Changing the implementation byte or schema fails closed.
- Negative import fixtures prove application-local rules cannot import browser/platform modules, ambient-authority APIs, dynamic modules, or undeclared exports.
- The same recorded pointer-derived logical commands produce the same replay hash headlessly and through the web route.
- Altering render frame cadence or disabling animations does not alter event order or final state.
- Repeated mount/unmount leaves no live canvas, ticker, listener, or Pixi resource owned by the prior session.
- A complete game can be played using only the presented pointer controls.

### Exit criteria

- Disk Flipping is complete both headlessly and as a minimal Pixi slice.
- Rules remain application-local, pure, browser-free, ambient-authority-free, approval-bound through their exact implementation identity, and contain no game-ID branch in shared core code.
- The renderer consumes state/events and never decides captures, passes, or game end.
- The route can unload cleanly without relying on G2 or the package system, and rules execution relies only on G0 contracts plus the G1 approval record.

### Recorded evidence

- **Current implementation:** reviewed browser-free rules at `apps/platform-web/src/rulesets/disk-flipping`, internal PixiJS 8.19 renderer at `apps/platform-web/src/renderer/pixi`, and route `/#/play/disk-flipping`.
- **Exact approval:** `implementationId=meshwork.rules.disk-flipping.g1`; `implementationDigest=sha256:565ae803db22790d47c2219830f2bc699643046b8a48c18ef0c944e33998cd72`; command/state/event schema v1 IDs. Rules execute only through this immutable exact approval.
- **Digest closure:** the verifier recursively discovers the binding closure rooted at `index.ts` and excludes only the generated digest constant.
- **Automated gates:** `bun run clean-check` passed: boundary 22/22 (51 assertions), digest verifier 5/5 (6 assertions), core 26/26 (155 assertions), and web 35/35 (123 assertions). `bun run build` passed.
- **Browser proof:** a full game used 60 actual canvas pointer moves and reached revision 60 with light winning 45–19. Restart/unload/remount retained exactly one/zero/one canvas; an unsupported route created no canvas; the final reload console had no errors.
- **Toolchain and source identities:** Bun `1.3.14`, exact `1.3.14-canary.1+0d9b296af`; base Git `3822982ba1df059171e255deae498dbf4b151e22`; `bun.lock` SHA-256 `13682113ddd23efbe79e896659be807acb70bdb4b4ec35a65f00d0b144e5302d`.
- **Implementation tree:** SHA-256 `c7885b3c434724e6cec5b2d78b082223628ece6c7614d2b07b020547aee97f29`, computed over 79 sorted length-prefixed relative paths and bytes while excluding `.git`, `.idea`, `node_modules`, `.quasar`, `dist`, `coverage`, and `docs`.
- **Golden fixture corpus:** label `g1-disk-flipping-v1`; full-game snapshot SHA-256 `d70b5a65fbf1ac96f820831b63a68af4406956d5b9a0f75ac644766e99493f49`; revision SHA-256 `39d96dfd551c08afeb1d6930cb1415e74f400ad09aea68e6e4539ecb866931fc`; transcript SHA-256 `ec80bfeed56347aa2379bf9a52e0ab4c3bb642be0d81d0cada1e3c1be2855788`.

### Explicit deferrals

- Keyboard/gamepad input and fixed-rate falling simulation are deferred to G2.
- Installation, multiple resource packs, saves, and the offline library are deferred to G3.
- At G1, adapter extraction and public authoring APIs were deferred to G7; G7 later supported package-format 0.1.0 only.
- Third-party branding and assets are excluded; only generic names and original assets are used.

## G2 — Falling Blocks and time determinism

**Status:** Complete<br>
**Depends on:** [G1](#g1--disk-flipping-first-end-to-end-slice)<br>
**Gate links:** [previous: G1](#g1--disk-flipping-first-end-to-end-slice) · [next: G3](#g3--minimum-complete-offline-platform) · [Demos](demos.md) · [Architecture](architecture.md)

### Objective

Falsify the first slice's assumptions with a generic Falling Blocks demo that requires fixed logical ticks, multi-cell transforms, collision, seeded randomization, and cadence-independent replay.

### Ordered work

1. Specify board coordinates, piece cells, spawn state, rotations, collision, bounded wall-kick candidates, soft/hard drop, locking, line clearing, scoring, and terminal state.
2. Add logical tick scheduling to the simulation contract; wall-clock time may request ticks but never enter authoritative state.
3. Implement a seeded bag/randomizer whose complete state is snapshot and replay data.
4. Model multi-cell transforms and collision using general core contracts rather than a Falling Blocks special case.
5. Add keyboard and gamepad mappings in the platform input layer, translating device events to validated commands.
6. Render interpolation and effects from snapshots/events while preserving tick and command order when frames are skipped or delayed.
7. Record replay fixtures at multiple presentation cadences, including a headless no-render run.
8. Verify that the G1 demo still passes unchanged except for compatible shared-contract evolution.

### Deliverables

- Complete headless Falling Blocks ruleset and fixtures.
- Fixed logical tick and seeded bag contracts.
- Keyboard/gamepad command mappings.
- Minimal PixiJS presentation using the internal platform adapter.
- Cross-cadence replay corpus with canonical hashes.

### Tests and proof

- Fixtures cover spawn collision, legal/illegal translation, rotation and wall kicks, lock timing, single/multiple clears, hard drop, seeded bag exhaustion/refill, and game over.
- One replay executed headlessly and at at least three render cadences yields the same authoritative events, RNG state, and final hash.
- Pausing rendering while logical ticks continue, then resuming, does not change simulation results.
- Keyboard and gamepad mappings produce the same logical command fixtures.
- All G0 and G1 conformance and lifecycle proofs continue to pass.

### Exit criteria

- Falling Blocks can be completed through the web route and reproduced headlessly.
- No wall-clock timestamps, animation completion, input device objects, or Pixi objects enter snapshots or rules.
- Fixed ticks and seeded randomness are reusable contracts, not game-ID conditions.
- G2 uses statically imported first-party code and does not depend on package installation from G3.

### Recorded evidence

- **Implemented G2 contracts:** `CORE_SEMANTICS_VERSION=2`; a reusable future-only logical scheduler and platform tick driver; xorshift32 shuffle with deterministic seed-zero mapping and restored all-zero-state rejection; generic `grid.ts` multi-cell transforms and collision; strict approval-bound browser-free Falling Blocks rules; keyboard/gamepad semantic mapping; internal Pixi presentation; a lifecycle-safe host; and cross-cadence replay.
- **Exact approval:** `implementationId=meshwork.rules.falling-blocks.g2`; `implementationDigest=sha256:209813aa81a76a43904eba81fd4615f16e637d257f9f2c5a2b491e16f24d10c6`.
- **Automated evidence:** boundary 22/22 tests with 51 assertions; digest 5/5 tests with 6 assertions; core 72/72 tests with 438 assertions; web 101/101 tests with 511 assertions. Root `bun run clean-check` and the production build passed.
- **Cross-cadence golden hashes:** decisions `aaf2d70a798dea497919de77025dd387bb0df6c3e0eba32ff04b1ec63d6d1ee3`; revision sequence `49adaf78f4a9a7d28f2bfd913a48735a5b034484237964416b926ec4f9e9ceb7`; events `1680629e950d66d507ec09675aa455d932b586b42846847294e46a3862cbeb15`; final snapshot `3f49e83af66699ff0052fc7dd50236c5cf17d4c260d90f90bd274b65ed482a29`; transcript `08bf2f2fe7a98ede2d08706740ed71e36946b48360e634d70053dde0ffee92ec`.
- **G1-v2 regression hashes:** snapshot `1b9f7bf83968f099012a6503d7d663262dea1c1ae29a908979dd18d23d821579`; revision `190bad3e376ff2c93ccdc68a316dbb43d4a452921bb4816a792e4172337df333`; transcript `b88353ed361b543d039a53ca803c8fa6863e40f5ec40140fe77116641c106d6a`.
- **Recorded source identities:** lock SHA `13682113ddd23efbe79e896659be807acb70bdb4b4ec35a65f00d0b144e5302d`; implementation tree 106 files with SHA `c409095c71e8a3bec8c735511bf96cf6d4ac6248e43b360bee77642c4490ff3f` under the existing exclusion/hash process.
- **Browser proof:** a nonblank game reached terminal state at tick 131; button hard drop scored 36; keyboard move/rotate/hard-drop scored 34 at tick 2; pause held tick 79 for 1.2 seconds and resume reached tick 80. Canvas counts for Disk Flipping, unsupported, and Falling Blocks routes were respectively 1, 0, and 1; the console had no errors. G2-specific axe findings were cleared; two pre-existing shell violations remain.

### Explicit deferrals

- General package discovery, archive validation, atomic activation, skins, saves, and library UX are deferred to G3.
- Hex/graph topology and projection comparison are deferred to G4.
- At G2, public SDK and renderer packages were deferred to G7; the G7 evidence did not justify either extraction.
- Network tick synchronization and authoritative multiplayer are optional, uncommitted G9 possibilities.

## G3 — Minimum complete offline platform

**Status:** Complete; **minimum complete offline product gate**<br>
**Depends on:** [G2](#g2--falling-blocks-and-time-determinism)<br>
**Gate links:** [previous: G2](#g2--falling-blocks-and-time-determinism) · [next: G4](#g4--micro-tactics-topology-and-projection-conformance) · [Package System](package-system.md) · [Platform](platform.md) · [Demos](demos.md)

### Objective

Deliver the smallest complete local-first Meshwork product: an offline Quasar application that safely installs, loads, unloads, saves, and replays both completed demos with interchangeable declarative resources.

### Ordered work

1. At G3, finalize the then-internal `.nmesh` manifest, archive, exact lock graph, compatibility fields, and two distinct identities described in [Package System](package-system.md): `archiveDigest` hashes the exact transported archive bytes, while `packageDigest` hashes the canonical logical package contents and metadata. The G3 gate deliberately kept those contracts internal; G7 later extracted only the proven runtime-neutral format mechanics as `@meshwork/package-format@0.1.0`, while locks, approvals, installation, and policy remained app-owned.
2. Implement bounded archive intake with one root `manifest.json`, normalized paths, duplicate/case-collision rejection, per-file SHA-256 verification, independent `archiveDigest` and `packageDigest` calculation, file/count/size/dimension quotas, and nested-archive rejection.
3. Permit only validated JSON plus bounded PNG/WebP resources. Reject JS, TS, Wasm, module URLs, npm/Bun dependencies, lifecycle hooks, HTML, SVG, CSS, shaders, fonts, video, external asset URLs, and executable UI.
4. Implement stage-verify-resolve-activate as an atomic pipeline. Preserve the previously active version and lock graph on any failure.
5. Build the offline library UX in `apps/platform-web`: local import, installed versions, trust/source display, dependency and compatibility errors, activate/deactivate, load/unload, and deletion rules.
6. Package the two reviewed first-party rulesets and at least two declarative resource packs. Keep executable rules statically imported and allow execution only when the immutable approval tuple `{rulesPackageDigest, rulesContract, apiVersion, coreSemanticsVersion}` resolves to the pinned `implementationId`, exact `implementationDigest`, and matching command/state/event schemas.
7. Bind game packages to exact rule implementation and resource identities and verify two skins alter presentation only. Reproducibility pins `coreSemanticsVersion` and requires its conformance suite; it does not depend on retaining or inventing a core binary digest.
8. Add local save slots and replay storage containing the exact lock graph, `archiveDigest`, logical `packageDigest`, rules approval tuple, `implementationId`, `implementationDigest`, schemas, format/API/`coreSemanticsVersion`, trusted initial definition, initial RNG state, the complete ordered validated command/logical-tick transcript, and optional claimed checkpoints.
9. On every save/replay open, stage and strictly validate the hostile record, recheck its approval and package identities, then replay the complete transcript from the trusted initial definition. State, RNG, scheduler, event, and checkpoint hashes must converge before any claimed snapshot may be used as a resume optimization.
10. Enforce a production web security profile with a restrictive CSP delivered as an HTTP response header, Trusted Types where supported, no executable package content, and no policy that permits package-controlled script, worker, frame, or network sources.
11. Add compatibility checks and actionable recovery UX for missing, corrupt, incompatible, or untrusted dependencies.
12. Exercise browser reload, offline restart, quota failure, corrupted archive, interrupted install, invalid upgrade, uninstall protection, and production-header deployment.

### Deliverables

- G3-at-the-time internal `.nmesh` package loader, distinct archive/logical identities, and exact lock graph; G7 later promoted only runtime-neutral format mechanics to the supported package-format seam.
- Offline package library and trust/error UX.
- Disk Flipping and Falling Blocks game packages backed by approval-bound reviewed first-party rulesets with exact implementation identities.
- At least two original resource packs applicable without simulation changes.
- Revalidated local save and deterministic replay management governed by `coreSemanticsVersion` conformance.
- Failure fixtures proving atomic activation and rollback.

### Tests and proof

- From a clean offline browser profile, a user can import, install, activate, launch, unload, and relaunch both demos without a server.
- Fixtures prove repacking unchanged canonical contents may change `archiveDigest` while preserving `packageDigest`, and changing logical content changes `packageDigest`; exact-byte corruption and logical-content mismatch are independently rejected.
- The same command/replay fixture produces the same simulation hash under at least two resource packs.
- Save/reload resumes with the exact snapshot, RNG state, package lock, pinned rule implementation identity, `coreSemanticsVersion`, and subsequent final hash.
- Replay succeeds after application restart with networking unavailable.
- Hostile save/replay fixtures covering schema confusion, unknown fields where forbidden, oversized histories, invalid canonical values, forged hashes, altered locks/digests, unapproved rule tuples, wrong `implementationDigest`, incompatible semantics, and illegal commands are rejected before simulation; accepted replays converge to the recorded checkpoints and final hash.
- Corrupt hash, path traversal, duplicate normalized path, oversized file/archive/image, nested archive, forbidden file type, missing dependency, cycle, incompatible version, unknown rules digest, and approval-tuple mismatch are rejected before activation.
- Production deployment checks inspect actual response headers and prove restrictive CSP and Trusted Types enforcement; package bytes cannot expand script, worker, frame, or connection policy.
- An invalid install or upgrade leaves the prior active package and saves usable.
- A package version pinned by a save/replay cannot be silently removed or substituted.
- Loading and unloading each demo repeatedly releases renderer/input resources and does not leak state between sessions.

### Exit criteria

- **Meshwork is a complete minimum offline product at G3.** Both demos and two resource packs are installable and usable through the offline library.
- Saves and replays pin exact package and rule implementation identity, revalidate hostile persisted input, converge under the pinned `coreSemanticsVersion` conformance contract, and remain usable offline.
- Invalid package activation is atomic and demonstrably rolls back.
- Resource changes do not change authoritative simulation hashes.
- No Elysia server, registry, cloud service, multiplayer component, later gate, or retained core binary is required.
- No user-supplied or third-party executable content is accepted.

### Recorded evidence

- **Implemented G3 contracts at that gate:** then-internal strict `.nmesh` ZIP validation with distinct `archiveDigest` and `packageDigest`; exact lock graph and approval tuple; declarative JSON plus bounded PNG/WebP only; six bundled packages (two games, two rules, two resources); atomic stage/verify/resolve/activate rollback; IndexedDB/memory exact identities and pin-protected deletion; hostile save/replay revalidation and deterministic replay under `coreSemanticsVersion=2`; offline library/import/detail/recovery UX; and a fixed platform-owned service worker with a versioned build-generated bounded precache. G7 later extracted only the runtime-neutral format validation, packing, digest, strict-JSON, and quota mechanics to the supported `@meshwork/package-format@0.1.0` root API/CLI; app-owned policy and historical identities remained unchanged.
- **Security boundary:** package content cannot expand script, worker, frame, or network authority. Production CSP permits Trusted Types policies only through `trusted-types vue meshwork-offline-worker`, with `require-trusted-types-for 'script'`, `worker-src 'self'`, and `connect-src 'self'`; `meshwork-offline-worker` can create only `/sw.js`.
- **Automated evidence:** `bun run check` passed: boundary 22 tests/51 expectations, digest verifier 5/6, core 73/3535, and web 336/2112. Fixtures cover quota, archive corruption/truncation/traversal/collisions/size/decompression/image/type limits, missing/incompatible/unapproved dependencies, abort/stale/interrupted confirmation, invalid upgrade rollback, pins, hostile records, and repository repair. `bun run build` passed.
- **Offline and record browser proof:** a clean install populated versioned CacheStorage with every generated asset including boot chunks. After explicit HTTP-cache clearing, offline reload succeeded. A stored Disk replay strictly reopened to its deterministic result; a Disk save resumed and accepted the next legal command; resource swapping preserved authority. Falling Blocks launched, hard-drop reached paused score 2/tick 21, and its save and replay persisted. A corrupt archive was rejected while activation survived, and uninstall review showed exact save/replay pins.
- **Production-header proof:** the exact restrictive response CSP included `worker-src 'self'`, `connect-src 'self'`, `require-trusted-types-for 'script'`, and `trusted-types vue meshwork-offline-worker`; `/sw.js` was no-cache. Direct `innerHTML` and creation of a `default` Trusted Types policy were blocked. Browser console/errors were empty.
- **Accessibility proof:** axe reported zero WCAG A/AA violations on library, records, and play. Remaining contrast nodes were manually reviewed: active badge ratio 6.56, installed badge ratio 4.61, and shell header visually high contrast.
- **Toolchain and source identities:** Bun `1.3.14-canary.1+0d9b296af`; base Git `3822982ba1df059171e255deae498dbf4b151e22`; `bun.lock` SHA-256 `e345af6780b15475563da2055ecf9acea979442e1bc6e92fd60bf983bafbeff1`.
- **Implementation tree:** 188 files, SHA-256 `11404cf0a31ab0995a38340a62c6506d2ea5def36f4ba5f6dd38098a33c105e2`, computed with the documented sorted length-prefixed path/bytes exclusion and hash process.
- **Authority hashes:** G3 does not change deterministic rules semantics; the recorded G1-v2 and G2 canonical hashes remain the authority hashes.

### Explicit deferrals

- Hex/graph topology and orthographic/isometric equivalence are deferred to G4.
- Match/cascade and cross-game composition pressure were subsequently completed at G5 and G6.
- G3 forbade supported package-seam extraction before the G7 out-of-tree proof; G7 later completed that proof and extracted only package-format 0.1.0.
- Registry and a restricted interpreted runtime are optional, uncommitted G8 possibilities.
- Elysia, accounts, cloud saves, replay sharing, and multiplayer are optional, uncommitted G8/G9 possibilities that require an accepted remote capability.
- Third-party native rule modules, arbitrary package-supplied Worker JavaScript, and executable package UI are forbidden throughout this roadmap. G8 may introduce only bounded declarative instructions for the platform-owned interpreter.

## G4 — Micro-tactics, topology, and projection conformance

**Status:** Complete<br>
**Depends on:** [G3](#g3--minimum-complete-offline-platform)<br>
**Gate links:** [previous: G3](#g3--minimum-complete-offline-platform) · [next: G5](#g5--match-3-and-event-driven-animation) · [Architecture](architecture.md) · [Demos](demos.md)

### Objective

Prove that topology is a logical concern and projection is a presentation concern using a generic Micro-tactics demo, complete square/hex/graph conformance, and render-equivalent projections.

### Ordered work

1. Complete topology fixtures for square, hex, and graph neighborhoods, including explicit adjacency, distance/path semantics where defined, and malformed topology rejection.
2. Specify Micro-tactics terrain, occupancy, units, effects, movement cost, path/range queries, turn phases, command legality, and end conditions.
3. Implement a hex or graph scenario as the primary demo map without adding projection concepts to core.
4. Implement terrain, occupancy, effect, path, and range overlays as presentation derived from authoritative state or query results.
5. Define orthographic and isometric projection transforms in the internal Pixi host.
6. Render the same square-topology scenario in both projections from one unchanged state/replay fixture.
7. Add package/resource fixtures for the demo using the G3 installation and trust pipeline.
8. Re-run both earlier demos and package rollback proofs.

### Deliverables

- Square/hex/graph topology conformance suite.
- Complete headless and PixiJS Micro-tactics demo.
- Terrain, occupancy, effects, path/range, and phase fixtures.
- Orthographic and isometric adapters for one square scenario.
- Projection-equivalence replay evidence.

### Tests and proof

- Conformance fixtures cover valid and invalid square, hex, and arbitrary graph neighborhood definitions.
- Path/range outputs, phase transitions, occupancy conflicts, terrain costs, effects, and victory conditions match fixed expected fixtures.
- The same square scenario rendered orthographically and isometrically has byte-identical command stream, authoritative snapshots, domain events, and final hash.
- Switching projection during a session does not mutate core state.
- Overlays cannot submit hidden state transitions and disappear cleanly on unload.
- G3 offline installation, save/replay, resource equivalence, and rollback proofs remain green for all three demos.

### Exit criteria

- `square | hex | graph` are proven logical topologies with explicit neighborhoods.
- Orthographic/isometric are proven presentation projections and never appear as core topology variants.
- Micro-tactics introduces no game-ID branch into framework code.
- The gate relies only on G0–G3 capabilities.

### Recorded evidence

- **Implemented G4 contracts:** square, hex, and graph are deterministic logical topologies with 4,096-location and 16,384-edge caps and deterministic paths, ranges, and rays. The approved app-local Micro-tactics rules are `implementationId=meshwork.rules.micro-tactics.g4` and `implementationDigest=sha256:0f60cf747f55534c91a35bdf7e499f83cd7eb59a7463b5de399643e50b1621ff`; no package code or public SDK was added.
- **Demo and presentation:** the primary demo is an axial radius-2 hex scenario. Terrain, occupancy, effect, path, and range overlays derive from one snapshot revision; pointer and keyboard adapters emit semantic intents. Square orthographic/isometric adapters are presentation-only, and projection remounts are byte-neutral.
- **Catalog and activation:** the static first-party registry contains ten coordinates: the exact G3 `0.1.0` artifacts `@meshwork/game-disk-flipping`, `@meshwork/rules-disk-flipping`, `@meshwork/game-falling-blocks`, `@meshwork/rules-falling-blocks`, `@meshwork/resources-plain`, and `@meshwork/resources-contrast`; Micro game/rules `@meshwork/game-micro-tactics` and `@meshwork/rules-micro-tactics` at `0.1.0`; and Plain/Contrast resources at `0.2.0`. Micro strictly requires resource theme schema v2 while older games retain v1. Semantic activation preflight is atomic; save, replay, pins, and quarantine recovery preserve exact identities.
- **Automated evidence:** `bun run clean-check` passed: boundary 22 tests/51 expectations, digest verifier 5/6, core 92/3689, and web 441/4055. The production build passed.
- **Golden evidence:** label `g4-micro-tactics-v1`; state hash `8a7f2ac08f4e11f2c1be8a9e15e68e82d313e6f0d23b71e0a01203ea8702378e`; revision hash `6f4fc937d738079544885b8ceea2e2233e86f361a0ad458b2e6200c139dd7a70`; transcript hash `04370d8024bebff5003bdbf935ae274a807d7099707025843bfce96e4013ca89`.
- **Browser proof:** the full keyboard select → move → strike → end flow reached revision 4, phase `beta`, mode `select`. A resource swap preserved revision 4 and one canvas. Save and replay were stored, and strict replay reopened revision 4. Disk Flipping and Falling Blocks each relaunched with one canvas and no alerts. A fresh offline reload had one canvas, no alerts, a controller, and an offline save at revision 1. Console errors were empty.
- **Accessibility and visual proof:** axe reported zero violations, with one contrast node manually reviewed. Screenshot review after fixes found no clipping, overlap, or contrast defect.
- **Toolchain and source identities:** Bun `1.3.14-canary.1+0d9b296af`; base Git `3822982ba1df059171e255deae498dbf4b151e22`; `bun.lock` SHA-256 `e345af6780b15475563da2055ecf9acea979442e1bc6e92fd60bf983bafbeff1`; implementation tree 209 files, SHA-256 `21a943ca7ed7a245e657a976a6039e6ecc6acef935c437a5760dec9550627b71`, computed with the existing exclusion and hash process.

### Explicit deferrals

- Match resolution/cascades are deferred to G5.
- Falling-plus-matching convergence was subsequently completed at G6.
- G4 deferred package/API extraction to G7; G7 later supported package-format 0.1.0 while leaving the SDK and Pixi adapter internal.
- Online pathfinding, remote opponents, and synchronization are optional, uncommitted G9 possibilities.

## G5 — Match-3 and event-driven animation

**Status:** Complete<br>
**Depends on:** [G4](#g4--micro-tactics-topology-and-projection-conformance)<br>
**Gate links:** [previous: G4](#g4--micro-tactics-topology-and-projection-conformance) · [next: G6](#g6--capsulevirus-convergence-gate) · [Demos](demos.md) · [Architecture](architecture.md)

### Objective

Prove atomic swap/match/cascade semantics and show that animations consume ordered domain events without controlling rule order.

### Ordered work

1. Specify legal swap, atomic rejection/commit, match detection, simultaneous removal, cascade ordering, seeded refill, dead-board detection, bounded shuffle, scoring, and terminal conditions.
2. Implement the generic Match-3 ruleset with canonical ordering wherever multiple matches or falls are possible.
3. Emit domain events sufficient for swap, removal, fall, refill, cascade, and shuffle presentation without exposing mutable rule control.
4. Build animations that may run, skip, accelerate, or be disabled while the authoritative simulation advances by commands/ticks only.
5. Add seeds and fixtures for overlapping matches, simultaneous matches, multiple cascades, dead boards, and shuffle.
6. Install/save/replay the demo through the G3 platform and verify existing resource/trust rules.
7. Re-run topology/projection and prior demo conformance.

### Deliverables

- Complete headless and PixiJS Match-3 demo.
- Canonically ordered match/cascade domain events.
- Seeded refill/shuffle fixtures and known hashes.
- Animation-independence proof across presentation modes.

### Tests and proof

- Invalid swaps are atomic and leave state/RNG unchanged.
- Overlap, simultaneous match, cascade, refill, dead-board, bounded shuffle, scoring, and terminal fixtures match expected snapshots/events.
- Full animation, accelerated animation, skipped animation, and headless execution yield identical event ordering, RNG state, and final hash.
- Reloading a save during an animation reconstructs authoritative state without persisting presentation objects or animation completion.
- G0–G4 proofs remain green.

### Exit criteria

- Rules determine every match and cascade before or independently of animation completion.
- Refill/shuffle uses the core seeded RNG contract and snapshots its state.
- No game-ID condition is added to core or the loader.
- The demo is usable through the complete offline G3 product.

### Recorded evidence

- **Implemented G5 rules contract:** the exact contract is `@meshwork/rules-match-three/v1`, with `implementationId=meshwork.rules.match-three.g5` and `implementationDigest=sha256:96e47734a532953000078063254f1489800c2f83895ac7014c5911b4dcc1f30f`. The fixed game is an 8 by 8 board with six colors, 20 moves, and a target score of 1000; scoring is `10 * cleared * depth`. Resolution uses the canonical simultaneous union, gravity, and seeded row-major refill, with at most 64 cascades and 64 shuffle attempts. A win is recognized before a loss on the last move.
- **Events and presentation:** the complete domain-event stream covers committed swaps, cascades, clears, falls, refills, score changes, shuffles, stabilization, and game completion. Rejected swaps are atomic and do not emit a domain event. Full, accelerated, and skipped animation modes are presentation-only and cannot alter authoritative state, events, RNG, score, moves, or revision.
- **Catalog and activation:** the static first-party registry contains 14 coordinates, preserving the prior ten and adding `@meshwork/game-match-three` and `@meshwork/rules-match-three` at `0.1.0` plus `@meshwork/resources-plain` and `@meshwork/resources-contrast` at `0.3.0`. Theme schema v3 adds the Match palette while v1 and v2 remain strict. The Match lock is `sha256:9f199c4cde06efdd63574c72233fd3b18088a5778eadf55f4cc2686e279e14c0`.
- **Golden evidence:** the seed-8 multi-cascade fixture has state hash `89738df8203f6b2c40b3ef0b1e9609e7e5f661acb6203cc420dffd0eda6d3008`, revision hash `b6a01edc902dec3a3a67212bd9a37dc04cfe4ef3443758a5b0a3f56eb23c821a`, transcript hash `0c3b510de5e0bf6eaba6ddc0beafcaf7b95ae202a67ad74393b4517404270daa`, and RNG state value `502002592` after 11 draws. The seed-2 shuffle fixture has state hash `feb650b77844847de5f2c54c77c2827675defc334fba397610ae27f6bb95e4c2`, revision hash `eedda6e3edcde40c03c68a93f19f25c6d26236816bd3bc8d540f997c825a5ee8`, transcript hash `205b0c35de3f702826bc219fe3b1a62a6a8ed91632f8aaaf9c28da848440e983`, and completes in 5 shuffle attempts and 318 RNG draws.
- **Automated evidence:** the final clean check passed: boundary 22 tests/51 expectations, digest verifier 5/6, core 92/3689, and web 503/4794. The production build passed.
- **Browser proof:** a rejected swap stayed at revision 0; the known keyboard swap reached revision 1, score 160, and 19 moves, and Tab reached the canvas. Animation skip and a resource-v3 switch preserved revision 1, score, moves, and one canvas. Save and replay each strictly reopened revision 1. Query-only navigation from new game to replay, replay to new game, invalid record to save, and between exact record identities disposed and revalidated authority; replay changed the canvas to a noninteractive read-only image. Canonical-root offline reload retained a controller, one canvas, and no alerts. A save created during animation reopened at revision 1, score 160, and 19 moves. Disk Flipping, Falling Blocks, and Micro Tactics each launched offline with one canvas and no alerts. Console output and page errors were empty.
- **Accessibility, visual, toolchain, and source identities:** axe reported zero violations; the one incomplete shell Import contrast check was manually confirmed high-contrast. Final screenshot review found no defects. Bun `1.3.14-canary.1+0d9b296af`; `bun.lock` SHA-256 `e345af6780b15475563da2055ecf9acea979442e1bc6e92fd60bf983bafbeff1`; implementation tree 230 files, SHA-256 `dded7131e225fcde028316f73775f7b56a4d8e532377447add867bd279da0c80`, computed with the existing exclusion and hash process.

### Explicit deferrals

- Linked falling halves and falling/matching composition were completed and audited at G6 without changing the frozen core primitive inventory.
- G5 deferred supported API extraction pending the G7 external proof; the G7 bootstrap candidate remained experimental, and only the later package-format 0.1.0 result became supported.
- Remote leaderboards, sharing, and accounts are optional, uncommitted G8/G9 possibilities.

## G6 — Capsule/Virus convergence gate

**Status:** Complete<br>
**Depends on:** [G5](#g5--match-3-and-event-driven-animation)<br>
**Gate links:** [previous: G5](#g5--match-3-and-event-driven-animation) · [next: G7](#g7--out-of-tree-authoring-and-loading-seam-proof) · [Demos](demos.md) · [Architecture](architecture.md)

### Objective

Confirmed framework convergence by composing previously proven falling and matching behavior in the generic Capsule/Virus demo without adding a new core primitive.

### Ordered work

1. Froze the pre-G6 core primitive inventory and recorded the 19-file tree hash before evaluating convergence.
2. Specified linked halves, orientation/rotation, collision, tick gravity and lock delay, simultaneous color-run union clearing, reciprocal severing, deterministic gravity waves, a seeded nine-pair bag, synchronous caps, and win/loss precedence.
3. Implemented the ruleset by composing the validated commands, logical ticks, topology, transforms, seeded RNG, atomic transitions, and ordered events established in G0–G5.
4. Confirmed that no new primitive was necessary and that no Capsule/Virus identity or terminology entered core.
5. Completed Pixi presentation with event-driven full, accelerated, skipped, and immediate convergence modes.
6. Installed, skinned, saved, replayed, unloaded, recovered, and relaunched the demo offline through the existing G3 platform path.
7. Ran the complete five-demo matrix and recorded the unchanged-core convergence result.

### Deliverables

- Complete headless and PixiJS Capsule/Virus demo at `/#/play/capsule-virus`.
- Convergence evidence identifying the reused primitives and the unchanged frozen core tree.
- Linked-half, gravity, chain, win/loss, replay, and independently pinned hash fixtures.
- Passing five-demo conformance, package-lifecycle, presentation, accessibility, and browser matrix.

### Tests and proof

- Fixtures cover rotation/collision, linked and split halves, unsupported-half gravity, simultaneous color-run unions, reciprocal severing, deterministic gravity waves, chain ordering, virus count, the seeded nine-pair bag, synchronous bounds, blocked spawn, win, and loss.
- Headless and full/accelerated/skipped/immediate presentation convergence preserve the same authoritative state, events, RNG, and hashes.
- Plain v4 and Contrast v4 resource swaps leave authority unchanged.
- The frozen 19-file core tree is unchanged and no new core primitive or game-ID branch was added.
- All five demos traverse the same install, activation, launch, save/replay, unload, recovery, one-canvas, and offline platform lifecycle.

### Exit criteria

- Capsule/Virus completed without a game-specific core primitive; the frozen core tree is unchanged.
- The five-demo matrix contains no core or loader branch on game ID.
- Core public APIs remain 0.x and are not declared stable.
- G6 required no external SDK, registry, or server.

### Recorded evidence

- **Rules identity and deterministic semantics:** the approval contract is `@meshwork/rules-capsule-virus/v1`, `implementationId=meshwork.rules.capsule-virus.g6`, and `implementationDigest=sha256:ef03df639cf7bf3a1382e347126967c10c89e5800caa5924c6538c438607432b`. Rules cover reciprocal linked halves, the seeded nine-pair bag, tick gravity and lock delay, rotation/collision, simultaneous color-run union clearing, reciprocal severing, deterministic gravity waves, synchronous caps, win/loss, and aggregate grounded-lock/scheduler payload validation.
- **Convergence proof:** G6 reused existing core semantics without adding or changing a primitive. The frozen core tree contains 19 files and hashes to `cac2118112a6c30a18f94637828f7e5ed03d90f4610286159dd1787cce9ce204`.
- **Golden evidence:** snapshot `2f30a3fd5c03bb61f9ed6e80a440355a68f12c4e2e6c7020967dc23928d978e7`; transcript `fee1984d5dc9eb6efe7fed7841336094905dd1ed08787826d47b4653d27c707f`; revision hash `667940e12949c463452c08de59632541f5356d498d4560dec5ab814ef9df715d`; authoritative-facts hash `cae08629b9c40a64889db544dd92bf2c6e138025e1112ab05ee8ba6a3406a64b`.
- **Catalog and activation:** the additive catalog has 18 coordinates. The exact Capsule lock is `sha256:3cdf663473296e8992335b91cedf7011dae5dcca0b270dd9ac6918087a552b03`. Logical package digest/archive digest/bytes are: game `39e205c0ec21d8eea62677279a5b898bce30c37b1e83b2ca4d920842a59b04cc` / `8dadbe265443dd22a051ee02574a46bf499749af3e27cf02227ee384c940ee2f` / 759; rules `5c1ad853d79320a414ea981ae95553aa26a8ddf8fa9603b86fb91cd1717e8b29` / `131cdfe5e101de66fccfc62c506e7e1235b343e6692f14a11b9330acace843c4` / 766; Plain v4 `271bbdefbad49dd406d005435465f538e72383289945ca72e823e6639ceb8ba9` / `9076e0cee2f66f5236a2cc566b502f41f85763325a3623b6e686a5074639128e` / 1187; Contrast v4 `69df930f7112349397a8f848d14b42f3ef51398e2d10645f3d4345bcb8f29ab9` / `8dff2412c3d400e7cb599f7cdf1c23a4efdd23e417c21a6cf39eeed26717b740` / 1089.
- **Lifecycle, presentation, and browser proof:** the complete install/activation, exact save/replay reopen, cancellation-safe FIFO activation, atomic host takeover, cross-tab record ownership, complete activation rollback equality, post-commit abort compensation, recovery, one-canvas ownership, and offline launch/save lifecycle passed. Pixi presentation provides keyboard, gamepad, and labeled controls; non-color glyphs; an accessible board description; all four convergence modes; and resource v4 switching without authority changes. All five routes held one canvas with no errors. Capsule controls, Plain/Contrast switching, replay, save, and offline launch/save were exercised. Axe 4.12.1 reported zero WCAG A/AA violations, with one indeterminate overlap contrast check; the responsive game grid rendered 5/3/2/1 columns.
- **Automated evidence:** the clean check passed boundary 22/51, digest 6/7, core 92/3689, and web 617/5936; the production build passed.

### Explicit deferrals

- G6 deliberately left external authoring and API decisions to G7; G7 subsequently closed both with evidence.
- Registry/restricted runtime and all cloud/multiplayer capabilities remain optional and uncommitted G8/G9 possibilities.

## G7 — Out-of-tree authoring and loading seam proof

**Status:** Complete<br>
**Depends on:** [G6](#g6--capsulevirus-convergence-gate)<br>
**Gate links:** [previous: G6](#g6--capsulevirus-convergence-gate) · [optional future: G8](roadmap-future.md#g8--optional-registry-and-restricted-runtime) · [Package System](package-system.md) · [Demos](demos.md)

### Objective

Prove that a package can be authored, validated, packed, installed, and run outside the Meshwork repository by first distributing only an explicitly experimental 0.x package-format/authoring CLI candidate tarball, then using the evidence to decide extraction and stabilization. Candidate distribution was not a stability promise.

### Ordered work

1. Pack and publish an explicitly experimental 0.x package-format/authoring CLI candidate tarball with declared exports, a CLI entry point, complete runtime dependencies, candidate contracts, and an explicit no-stability promise. Do not extract other speculative SDK, adapter, or test-kit packages.
2. Create a separate fixture repository or temporary out-of-tree project that has no source-relative access to the Meshwork monorepo.
3. Install only that candidate tarball into the clean external project; prohibit workspace links, monorepo paths, unpublished sibling packages, source aliases, and undeclared exports.
4. Author a small generic declarative game/resource package through only the candidate's documented exports and CLI, then validate and pack it.
5. Install the resulting `.nmesh` through the unchanged G3 platform path; the external fixture may consume neither platform source nor any artifact other than the candidate tarball.
6. Record every accidental monorepo dependency, undocumented assumption, unstable error, missing author check, or packaging defect found by the exercise.
7. Revise the experimental candidate and repeat pack/publish plus the tarball-only out-of-tree exercise from a clean environment until it passes.
8. Only after proof passes, decide independently which candidate surfaces should be extracted as supported `@meshwork/package-format` and/or authoring CLI packages and whether demonstrated consumers justify `@meshwork/ruleset-sdk`, `@meshwork/adapter-pixi`, or `@meshwork/test-kit`.
9. Extract only justified packages, migrate every internal caller in one clean cutover, enforce packages-never-depend-on-apps, and keep every public API at 0.x.
10. Define explicit exports, API/version compatibility tables, conformance suites, and migration notes for each extracted 0.x package; stabilization remains a separate later decision.
11. Repeat all built-in demo and package-security proofs against the resulting seams.

### Deliverables

- Reproducible tarball-only out-of-tree authoring project and packed `.nmesh` fixture.
- Explicitly experimental 0.x package-format/authoring CLI candidate tarball with declared exports and no stability promise.
- Evidence that the installed fixture uses no monorepo-relative source access or undeclared artifact.
- Seam findings and resolved failure cases.
- Only consumer-justified supported `@meshwork/*` extractions, if any.
- Packed-artifact smoke proof and compatibility matrix.

### Tests and proof

- A clean external project can install only the experimental candidate tarball, use only declared exports and its CLI, author/validate/pack a fixture, and produce deterministic logical package identity plus the recorded exact archive identity.
- The offline platform installs and runs that archive via the unchanged G3 validation, lock, trust, approval, and activation path used by built-in packages.
- Deliberately using an undeclared export, unpublished sibling artifact, workspace link, or monorepo-relative import fails in the external project.
- The candidate tarball and any later extracted packages contain only intended runtime/types/metadata files, declare all runtime dependencies, and contain no app source dependency.
- Each extracted package has a consumer-backed conformance suite; candidates without proof remain experimental or internal.
- All G0–G6 checks and demo hashes remain unchanged or have an explicit compatible 0.x migration.

### Exit criteria

- The authoring and loading seam is proven outside the repository using only the experimental candidate tarball before extraction or stability claims.
- Extraction and stabilization decisions occur after the proof, are evidence-based and independent, and do not create empty speculative packages.
- Every extracted public package uses the `@meshwork/*` namespace, explicit exports, and a 0.x version.
- The platform remains the owner of discovery, installation, trust, cache, saves/replays, routes, Quasar state, error UX, and renderer composition.

### Implementation and evidence record

- **Candidate-first chronology:** before extraction, `0.0.0-experimental.g7.1` was packed as a 24,984-byte tarball (`sha256:4f43721c7d839aae7e4632a80b02c6e67ad0050dfb196cc9867ae8131ebc658c`) and installed tarball-only into two fresh roots. Its CLI/root API passed, while undeclared-subpath, core/platform-source, workspace, and file-dependency probes failed as required. The 903-byte candidate fixture had logical `packageDigest=sha256:ec3723e18897e73ca4ab623a4e725e9bcd163e4f56cc28ad2222eb58d0a17ea9` and exact `archiveDigest=sha256:def9aed2c7efb5199f3814bbb01b2ed72a721290ad5f82f66b87f2e8c3a68d9f`.
- **Resolved seam defects:** the `.bin` symlink broke CLI main-module detection until entry paths were compared by realpath; the first root used Node-only crypto and was not browser-consumable; production required guards, logical digesting, quotas, and strict JSON exports missing from the candidate; the initial corpus omitted hostile cases including exact raw-DEFLATE suffix consumption, reserved dynamic-Huffman `HLIT`, ill-formed UTF-16, and forbidden semantic keys; the writer restored historical deterministic fflate level-9/fixed-time output so normal built-in bytes and pins remain unchanged, while adding a deterministic per-entry level-0 fallback only when ratio policy requires it; native async hashing exposed an author-manifest mutation race, fixed by synchronous manifest/file snapshotting before the first await; the public logical-digest entry point now revalidates caller manifests before hashing while archive validation uses the already-validated fast path; CLI reads were bounded before allocation and restricted to checked regular files with source/descriptor/payload symlink rejection; tsup distribution cleaning was serialized; and CLI/metadata boundaries were hardened against undeclared core dependencies.
- **Evidence-based extraction decision:** only `@meshwork/package-format@0.1.0` was justified. Its browser-safe root exports are `validateNmeshManifest`, the three manifest guards, `validateNmeshArchive`, `packNmesh`, `computePackageDigest`, `parseStrictJson`, format/quota constants, and format types; Node exposes the `meshwork-nmesh` CLI. Generic SHA/canonical helpers and ZIP/image/parser internals remain private. No second consumer justified `ruleset-sdk`, `adapter-pixi`, or `test-kit`; Pixi and all five rulesets remain app-local/internal.
- **Compatibility and migration:** all app callers moved in one clean cutover. Format mechanics are supported at 0.1.0, but 0.x minor releases may require explicit migration notes and no 1.0 stability is claimed. The app still owns discovery, installation, trust, approvals, exact locks, activation, cache, records, routes, UX, and renderer composition. Historical fflate output preserves every G0–G6 package, rules, and core identity pin.
- **Final package proof:** `meshwork-package-format-0.1.0.tgz` contains six intended files, is 33,315 bytes, and has `sha256:9c1a000452fe609c8003ed5ccff81498f5b3d3457e4526f5e19fb07a9616185d`. Two fresh tarball-only roots passed. The final 658-byte fixture retained logical `packageDigest=sha256:ec3723e18897e73ca4ab623a4e725e9bcd163e4f56cc28ad2222eb58d0a17ea9`, with exact `archiveDigest=sha256:8d852695c3c63ced131df504fbae1c2f6ab395d0a3aea8d770bb9c218bb23b4b` and payload digest `sha256:074b219621b6a9ff20f885b935d47a29b1907c926f24966b9c093f8c0edcee46`.
- **Unchanged-platform proof:** the unchanged platform installed exact `@fixture/rules-only-game@0.2.0`, composed the bundled approved Disk implementation, produced lock digest `sha256:4a53e2b90e17f1849778500ca288d6af69f7b0819a25f7a9f063059138c81d75`, rendered one canvas with no browser errors, and accepted a legal move from revision 0 to 1. Offline reload retained the exact identity and one canvas; an uncached fetch failed.
- **Verification counts:** boundary 25 tests/66 expectations, rules digest 6/7, package-format 74/251, core 92/3,689, and web 566/5,748 passed; all five built-in routes rendered exactly one canvas with no browser errors, and the production build passed.

### Explicit deferrals

- A 1.0 API promise is not made; the bootstrap candidate and supported public API remain 0.x.
- Registry publication/distribution, a restricted interpreted runtime, Elysia, cloud, and multiplayer are optional, uncommitted G8/G9 possibilities.
- Third-party native rule modules, including JS/TS/Wasm, npm/Bun-installed rules, and executable package UI, remain forbidden. G7 did not authorize native rules or any G8 instruction-package design.
- `ruleset-sdk`, `adapter-pixi`, and `test-kit` remain unextracted because the proof demonstrated no second consumer.

## Release and API stability policy

### Gate and release labels

- Before G3, builds are development previews and are not described as a complete product.
- G3 may produce the first offline preview release because it has complete install/load/unload, two demos, resource variation, saves/replays, and rollback.
- G4–G7 may produce successive offline 0.x releases. A later demo gate must not retroactively weaken the G3 offline contract.
- Any capability selected from [Future Roadmap](roadmap-future.md) must use its own preview label until its capability-specific security, recovery, and offline-degradation exit criteria pass.
- Gate completion is recorded by the exact source revision, Bun version, lockfile digest, test command, fixture corpus version, and expected canonical hashes.

### Version dimensions

Meshwork versions four different contracts explicitly:

1. Package SemVer communicates package release compatibility.
2. Package format version controls archive/manifest decoding.
3. API version controls authoring/host interfaces.
4. Core-semantics version controls deterministic interpretation and replay meaning.

Changing one dimension does not silently imply compatibility in another. Saves, replays, locks, registry records, and multiplayer sessions pin exact package identities and approved rule `implementationDigest` values plus the relevant integer versions; core reproducibility is governed by pinned `coreSemanticsVersion` and its conformance suite, not a retained core binary digest.

### 0.x policy

- All public `@meshwork/*` APIs remain 0.x through G7 and until Disk Flipping, Falling Blocks, Micro-tactics, Match-3, and Capsule/Virus pass without game-ID branches.
- Capsule/Virus convergence must require no new core primitive, or any addition must satisfy the G6 game-neutral falsification rule, before 1.0 consideration.
- Breaking 0.x changes require an explicit migration note, updated conformance fixtures, and clean migration of every in-repository caller; no compatibility shim is left by default.
- Internal modules are not public merely because source files are reachable. Only declared package exports are supported.
- Experimental candidate publication did not equal extraction or stability. G7 published the explicitly experimental 0.x package-format/authoring CLI candidate only for the out-of-tree proof, then extracted the supported `@meshwork/package-format@0.1.0` root API and CLI after real-consumer and compatibility evidence; the supported seam remains 0.x under this policy.

### 1.0 readiness

A 1.0 proposal is eligible only when all of the following are true:

- G0–G7 are closed with reproducible evidence.
- The five-demo matrix and topology conformance contain no game-ID core/loader branches.
- At least one clean out-of-tree consumer has passed authoring, packing, installation, and execution.
- Public exports have explicit ownership, semantics, error behavior, compatibility tables, and conformance coverage.
- Save/replay migration and exact-digest retention policy are demonstrated across at least one released 0.x compatibility transition.
- Package security restrictions and atomic rollback have remained invariant across that transition.

[G8](roadmap-future.md#g8--optional-registry-and-restricted-runtime) and [G9](roadmap-future.md#g9--optional-cloud-and-authoritative-multiplayer) are not prerequisites for framework 1.0 because remote capabilities are optional. Any accepted remote API follows its own stability track and cannot inherit core stability by association.

## Risk register

| Risk                                                           | Earliest gate | Falsification signal                                        | Mitigation and owner gate                                                                                                                                   |
| -------------------------------------------------------------- | ------------: | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace migration breaks the existing Quasar app             |            G0 | Baseline route no longer boots after move                   | Capture baseline first; move composition root before feature work; prove boot at G0                                                                         |
| Root checks document but do not enforce boundaries             |            G0 | Negative dependency/import fixture passes                   | Executable manifest/import boundary checker with failing fixtures at G0                                                                                     |
| Determinism leaks through clock, renderer, or device input     |         G1–G2 | Hash changes with cadence, animation, or input device       | Logical ticks and commands only; cross-cadence/headless replay proofs at G2                                                                                 |
| Core becomes a collection of game-ID branches                  |         G1–G6 | Shared code switches on demo identity                       | Game-neutral contracts and full cross-demo matrix; block each demo gate                                                                                     |
| Projection is mistaken for topology                            |            G4 | Isometric mode changes state/path result                    | One square fixture rendered both ways with identical commands/state/hash                                                                                    |
| Supported package extraction happens before a real seam exists |         G0–G6 | Empty or single-use supported packages appear               | Keep candidates internal through G6; at G7 distribute only the experimental bootstrap tarball, then permit supported extraction after the out-of-tree proof |
| Archive handling permits traversal or resource exhaustion      |            G3 | Malicious archive reaches activation or exhausts quota      | Normalization, duplicate rejection, quotas, staged verification, atomic activation                                                                          |
| A valid hash/signature is mistaken for safe content            |            G3 | Locally installed content bypasses forbidden-content checks | Treat integrity and safety separately; revalidate all bytes before activation                                                                               |
| Save/replay silently substitutes dependencies                  |            G3 | Missing digest resolves to a newer compatible range         | Exact lock graph and digest pinning; explicit missing-version recovery                                                                                      |
| Animation controls rule ordering                               |            G5 | Skipping animation changes cascade hash                     | Events are outputs; headless/full/skipped animation equivalence proof                                                                                       |
| Capsule/Virus causes premature generic abstractions            |            G6 | New primitive carries demo terminology or only one use      | Freeze primitive inventory; require game-neutral failing fixture and cross-demo reuse                                                                       |
| Out-of-tree packages rely on monorepo internals                |            G7 | Fixture needs relative source import or undeclared export   | Clean external project and packed-artifact smoke proof before stabilization                                                                                 |
| Third-party names or assets create provenance risk             |         G1–G6 | Demo includes borrowed branding/assets                      | Generic demo names, original assets, and provenance review at each demo gate                                                                                |

A completed-gate risk is closed only by its recorded evidence; prose acceptance alone does not reduce it. Risks and activation conditions for uncommitted remote capabilities live in [Future Roadmap](roadmap-future.md).

## Conclusion

G0–G7 are complete. There is no next mandatory gate. The offline product and supported `@meshwork/package-format@0.1.0` seam do not depend on remote services. Any later implementer must begin with a separate user-approved capability brief in [Future Roadmap](roadmap-future.md), selecting [G8](roadmap-future.md#g8--optional-registry-and-restricted-runtime), [G9](roadmap-future.md#g9--optional-cloud-and-authoritative-multiplayer), or an explicitly permitted independent path without implying acceptance of any other capability.
