# Meshwork Implementation Roadmap

## Status and scope

Meshwork is currently a fresh, single-application Quasar scaffold. The repository has not yet been migrated to the target workspace, and the deterministic core, PixiJS adapter, package loader, demos, server, registry, and multiplayer systems described below are planned rather than implemented.

This roadmap advances the scaffold through ten falsifiable gates, G0–G9. A gate is complete only when all of its exit criteria have objective evidence. Work may be prototyped early, but no later gate may be used to satisfy an earlier gate. In particular:

- G0–G3 form the shortest path to a complete offline product.
- **G3 is the minimum complete offline Meshwork product.**
- G4–G6 broaden and falsify the framework against different game mechanics.
- G7 proves the external authoring seam with an explicitly experimental 0.x candidate tarball before any supported package extraction or API stabilization.
- G8 and G9 are optional remote-capability gates and are not prerequisites for offline releases.
- Elysia is introduced only after a named remote capability is accepted.
- Third-party native rule modules remain forbidden throughout this roadmap: packages never supply JS, TS, Wasm, dynamic imports, package-owned Workers, or executable UI. Optional G8 may instead accept bounded declarative instruction programs executed only by the platform-owned restricted interpreter described in that gate.

See [Architecture](architecture.md) for ownership and dependency rules, [Package System](package-system.md) for archive and trust contracts, [Platform](platform.md) for application and renderer composition, and [Demos](demos.md) for demo-specific acceptance scenarios.

## Gate discipline

Every gate uses the same evidence model:

1. Complete its ordered work without relying on code assigned to a later gate.
2. Produce the named deliverables.
3. Run the named tests or proof scenarios from a clean checkout.
4. Record versions, fixtures, hashes, or reports needed to reproduce the result.
5. Close the gate only when every exit criterion is true.

A gate failure sends work back to the gate that owns the violated contract. For example, a replay divergence found at G5 is a core determinism defect and blocks G5; it is not patched in animation code. Unless a gate explicitly changes a boundary, the invariants in [Architecture](architecture.md) continue to apply.

## Dependency map

```mermaid
graph LR
  G0[G0 Workspace and core] --> G1[G1 Disk Flipping]
  G1 --> G2[G2 Falling Blocks]
  G2 --> G3[G3 Minimum offline platform]
  G3 --> G4[G4 Micro-tactics]
  G4 --> G5[G5 Match-3]
  G5 --> G6[G6 Capsule/Virus]
  G6 --> G7[G7 Out-of-tree seam proof]
  G7 --> G8[G8 Optional registry/restricted runtime]
  G8 --> G9[G9 Optional cloud/multiplayer]
  G7 -. optional direct path .-> G9
```

G8 may be skipped indefinitely. If the accepted G9 capability does not require a package registry or restricted runtime, G9 may depend directly on G7 through the optional edge shown above, but it must independently satisfy every applicable G8 server security prerequisite for its endpoints. Offline builds must remain usable when G8 and G9 do not exist or are unavailable.

## G0 — Bun workspace and browser-free deterministic core

**Status:** Planned<br>
**Depends on:** Current Quasar scaffold only<br>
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

### Explicit deferrals

- Game/package archive installation and trust tiers are deferred to G3.
- Supported extraction of `package-format`, `ruleset-sdk`, `adapter-pixi`, or `test-kit` is deferred through G6 and requires the G7 out-of-tree proof; this does not pre-create the narrowly scoped experimental candidate tarball that G7 itself needs for that proof.
- Hex and graph conformance completion is deferred to G4.
- Elysia, databases, object storage, registry, cloud, and multiplayer are deferred to optional G8/G9.
- Third-party native rule modules and executable package UI are forbidden throughout this roadmap; the separately gated G8 restricted interpreter is the only planned path for untrusted rule instructions.

## G1 — Disk Flipping first end-to-end slice

**Status:** Planned<br>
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

### Explicit deferrals

- Keyboard/gamepad input and fixed-rate falling simulation are deferred to G2.
- Installation, multiple resource packs, saves, and the offline library are deferred to G3.
- Adapter extraction and public authoring APIs remain deferred until G7.
- Third-party branding and assets are excluded; only generic names and original assets are used.

## G2 — Falling Blocks and time determinism

**Status:** Planned<br>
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

### Explicit deferrals

- General package discovery, archive validation, atomic activation, skins, saves, and library UX are deferred to G3.
- Hex/graph topology and projection comparison are deferred to G4.
- Public SDK and renderer packages remain deferred until G7.
- Network tick synchronization and authoritative multiplayer are deferred to G9.

## G3 — Minimum complete offline platform

**Status:** Planned; **minimum complete offline product gate**<br>
**Depends on:** [G2](#g2--falling-blocks-and-time-determinism)<br>
**Gate links:** [previous: G2](#g2--falling-blocks-and-time-determinism) · [next: G4](#g4--micro-tactics-topology-and-projection-conformance) · [Package System](package-system.md) · [Platform](platform.md) · [Demos](demos.md)

### Objective

Deliver the smallest complete local-first Meshwork product: an offline Quasar application that safely installs, loads, unloads, saves, and replays both completed demos with interchangeable declarative resources.

### Ordered work

1. Finalize the internal `.nmesh` manifest, archive, exact lock graph, compatibility fields, and two distinct identities described in [Package System](package-system.md): `archiveDigest` hashes the exact transported archive bytes, while `packageDigest` hashes the canonical logical package contents and metadata. Do not extract these contracts into public packages.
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

- Internal `.nmesh` package loader, distinct archive/logical identities, and exact lock graph.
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

### Explicit deferrals

- Hex/graph topology and orthographic/isometric equivalence are deferred to G4.
- Match/cascade and cross-game composition pressure are deferred to G5/G6.
- Supported public package seam extraction is forbidden until the G7 out-of-tree proof; only G7's explicitly experimental bootstrap candidate is exempt, with no stability promise.
- Registry and restricted interpreted runtime are optional G8 work.
- Elysia, accounts, cloud saves, replay sharing, and multiplayer are optional G8/G9 work triggered only by accepted remote capability.
- Third-party native rule modules, arbitrary package-supplied Worker JavaScript, and executable package UI are forbidden throughout this roadmap. G8 may introduce only bounded declarative instructions for the platform-owned interpreter.

## G4 — Micro-tactics, topology, and projection conformance

**Status:** Planned<br>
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

### Explicit deferrals

- Match resolution/cascades are deferred to G5.
- Falling-plus-matching convergence is deferred to G6.
- Package/API extraction remains deferred to G7.
- Online pathfinding, remote opponents, and synchronization remain deferred to G9.

## G5 — Match-3 and event-driven animation

**Status:** Planned<br>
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

### Explicit deferrals

- Linked falling halves and falling/matching composition are deferred to G6.
- Supported API extraction remains deferred until the G7 external proof; the G7 bootstrap candidate is experimental distribution rather than a supported extraction.
- Remote leaderboards, sharing, and accounts are deferred to a named G8/G9 capability.

## G6 — Capsule/Virus convergence gate

**Status:** Planned<br>
**Depends on:** [G5](#g5--match-3-and-event-driven-animation)<br>
**Gate links:** [previous: G5](#g5--match-3-and-event-driven-animation) · [next: G7](#g7--out-of-tree-authoring-and-loading-seam-proof) · [Demos](demos.md) · [Architecture](architecture.md)

### Objective

Falsify or confirm framework convergence by composing previously proven falling and matching behavior in a generic Capsule/Virus demo, preferably without adding a new core primitive.

### Ordered work

1. Freeze the pre-G6 core primitive inventory and define what evidence would justify changing it.
2. Specify linked halves, orientation/rotation, collision, lock, color matching, virus removal, disconnected-half gravity, chain ordering, seeded piece sequence, and win/lose states.
3. Implement the ruleset by composing validated commands, logical ticks, topology, multi-cell transforms, seeded RNG, atomic transitions, and ordered events already established in G0–G5.
4. If a new primitive appears necessary, first express the requirement as a game-neutral failing conformance fixture and test it against at least two prior demos. Reject changes that encode Capsule/Virus identity or terminology.
5. Build minimal Pixi presentation and event-driven animations.
6. Install, skin, save, replay, unload, and recover the demo through the G3 platform.
7. Run the complete cross-demo matrix and record any core/API changes required by each demo.

### Deliverables

- Complete headless and PixiJS Capsule/Virus demo.
- Convergence report listing reused primitives and any justified general primitive.
- Linked-half, gravity, chain, win/lose, replay, and hash fixtures.
- Full five-demo conformance matrix.

### Tests and proof

- Fixtures cover rotation/collision, linked and split halves, unsupported-half gravity, simultaneous matches, chain ordering, virus count, seeded sequence, blocked spawn, win, and loss.
- Headless, animated, and animation-skipped runs yield identical events, RNG state, and final hash.
- At least one resource-pack swap leaves the simulation hash unchanged.
- Every new core primitive, if any, passes a game-neutral fixture and is exercised by at least one earlier demo without a game-ID branch.
- All five demos install, load, save, replay, unload, and recover invalid-package rollback through one platform path.

### Exit criteria

- Capsule/Virus is complete without a game-specific core primitive, or every new primitive has passed the stated falsification rule.
- The five-demo matrix contains no core/loader branch on game ID.
- Core public APIs remain 0.x and are not yet declared stable.
- G6 requires no external SDK, registry, or server.

### Explicit deferrals

- External authoring ergonomics and seam extraction are deferred to G7.
- API stabilization is deferred until G7 passes.
- Registry/restricted runtime and all cloud/multiplayer capabilities remain optional G8/G9 work.

## G7 — Out-of-tree authoring and loading seam proof

**Status:** Planned<br>
**Depends on:** [G6](#g6--capsulevirus-convergence-gate)<br>
**Gate links:** [previous: G6](#g6--capsulevirus-convergence-gate) · [next: G8](#g8--optional-registry-and-restricted-runtime) · [Package System](package-system.md) · [Demos](demos.md)

### Objective

Prove that a package can be authored, validated, packed, installed, and run outside the Meshwork repository by first distributing only an explicitly experimental 0.x package-format/authoring CLI candidate tarball, then using the evidence to decide extraction and stabilization. Candidate distribution is not a stability promise.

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

### Explicit deferrals

- A 1.0 API promise is deferred until the stability policy below is satisfied; the bootstrap candidate and every extracted public API remain 0.x.
- Registry publishing/distribution and a restricted interpreted runtime are optional G8 work.
- Elysia remains deferred until a named remote capability is accepted.
- Third-party native rule modules, including JS/TS/Wasm, npm/Bun-installed rules, and executable package UI, remain forbidden and are not unlocked by candidate publication or SDK extraction. This does not pre-authorize G8 instruction packages, which require their own capability and security gate.

## G8 — Optional registry and restricted runtime

**Status:** Optional and uncommitted<br>
**Depends on:** [G7](#g7--out-of-tree-authoring-and-loading-seam-proof) plus an accepted remote capability<br>
**Gate links:** [previous: G7](#g7--out-of-tree-authoring-and-loading-seam-proof) · [next: G9](#g9--optional-cloud-and-authoritative-multiplayer) · [Package System](package-system.md) · [Platform](platform.md)

### Objective

Add only an explicitly accepted remote capability—most likely package registry/publishing—and, independently if justified, a platform-owned restricted deterministic instruction runtime. Preserve a fully functional offline product.

### Ordered work

1. Write and accept a capability brief naming the remote user outcome, threat model, data owner, retention, abuse controls, availability target, and reason a local implementation is insufficient.
2. If the capability is registry/publishing, define immutable archive and logical package identities plus TUF-like signed root, targets, snapshot, and timestamp metadata with key roles/thresholds, expiry, rotation/recovery, rollback/freeze protection, consistent snapshots, delegation, publisher provenance, moderation/quarantine, revocation, rate/size quotas, and client downgrade behavior. Claim equivocation detection only for publication paths covered by mandatory append-only transparency and client-verifiable inclusion/consistency proofs; otherwise describe transparency as audit evidence, not guaranteed equivocation detection.
3. Introduce `apps/platform-server` and Elysia only now. Keep side-effect-free `app.ts`, executable `index.ts`, lifecycle-owned `runtime/`, feature `modules/`, and an Eden type-only client contract.
4. Add PostgreSQL only for required metadata/canonical records and object storage only for immutable archives when requirements demand it. Do not add Redis by default.
5. Enforce upload streaming limits, server-side archive revalidation, independent `archiveDigest`/`packageDigest` recomputation, safe extraction behavior, authentication/authorization where needed, auditability, secret separation, and denial-safe errors.
6. Make the web client treat registry bytes as untrusted and run the complete G3 validation/activation pipeline locally; a server signature or hash never bypasses safety checks.
7. If restricted rules are separately approved, design a platform-owned deterministic interpreter/bytecode with schema-validated RPC, explicit capabilities, deterministic instruction/gas accounting, memory/message bounds, versioned semantics, and no host imports. Run each instance in a disposable Worker or disposable server process with no shared mutable authority; a separate operational wall-time watchdog must terminate the container when gas accounting fails to make timely progress, without treating wall time as deterministic state.
8. Execute only approved exact rule implementation identities. Prove gas exhaustion is deterministic, wall-time kill is an operational fail-closed outcome rather than a replay event, and either termination path cannot corrupt active packages, saves, or the host session.
9. Verify the entire offline library and all demos with the server unavailable.

### Deliverables

- Accepted remote-capability and threat-model record.
- Optional Elysia `apps/platform-server` for the named capability only.
- Registry publish/fetch/quarantine/revocation path, if registry is selected.
- TUF-like registry metadata and, where equivocation detection is claimed, mandatory transparency proofs and policy.
- Security test corpus and operational recovery evidence.
- Optional restricted deterministic interpreter and protocol, only if separately justified.

### Tests and proof

- Anonymous, authenticated, publisher, moderator, and revoked-key cases obey the authorization matrix for every endpoint.
- Malformed, oversized, traversal, digest-mismatch, forbidden-content, duplicate-path, decompression-ratio, replayed-publication, and quota-abuse fixtures are rejected without activation or partial publication.
- A fetched archive is exact-byte/`archiveDigest` verified, its TUF-like metadata chain is checked for threshold, expiry, rollback/freeze, delegation, and consistent-snapshot failures, and its logical `packageDigest` is then independently recomputed during offline-client revalidation.
- Revocation/quarantine does not silently delete pinned local data; the client shows provenance and policy state and preserves explicit recovery choices.
- Network loss during publish/fetch is retry-safe and cannot create an ambiguous active version.
- Where transparency is mandatory, split-view/inconsistent-log fixtures fail inclusion/consistency verification; deployments without mandatory transparency make no equivocation-detection claim.
- If the interpreter exists, determinism, capability denial, deterministic gas exhaustion, memory/message bounds, disposable Worker/process isolation, operational wall-time kill, semantic-version mismatch, and hostile-program fixtures all fail closed; repeated normally completed runs converge independently of wall time.
- With the server stopped and network disabled, every G3–G7 offline install-from-file, load, save, and replay proof still passes.

### Exit criteria

- A named remote capability, not architectural preference, justifies every server component.
- Registry and client both validate bytes; trust provenance never substitutes for content restrictions.
- Any restricted runtime executes platform-defined instructions only, under bounded deterministic semantics in a disposable Worker/process; gas is deterministic and wall-time termination is operational containment.
- Offline Meshwork remains complete and usable without Elysia.
- Security failures are observable, recoverable, and do not partially activate content.

### Explicit deferrals

- Accounts/cloud saves/replay sharing are deferred unless they were the accepted G8 capability; otherwise they remain G9 candidates.
- Authoritative multiplayer is deferred to G9.
- Arbitrary third-party executable JS, TS, Wasm, dynamic module URLs, package-supplied Worker JavaScript, npm/Bun installation, lifecycle hooks, and executable package UI are forbidden throughout the roadmap. A platform-owned disposable Worker hosting G8 bytecode does not relax this prohibition.
- Redis, multiple databases, and generalized service decomposition remain deferred until measured requirements exist.

## G9 — Optional cloud and authoritative multiplayer

**Status:** Optional and uncommitted<br>
**Depends on:** [G7](#g7--out-of-tree-authoring-and-loading-seam-proof), the accepted G9 capability brief, and applicable [G8](#g8--optional-registry-and-restricted-runtime) server security prerequisites; a registry itself is not mandatory<br>
**Gate links:** [previous: G8](#g8--optional-registry-and-restricted-runtime) · [Architecture](architecture.md) · [Platform](platform.md) · [Package System](package-system.md)

### Objective

Add one or more accepted cloud capabilities—accounts/cloud saves, replay sharing, or authoritative multiplayer—without weakening exact-version determinism or offline operation.

### Ordered work

1. Accept a separate capability brief and threat model for each selected feature; do not bundle accounts, sharing, and multiplayer by default.
2. Reuse the G8 server composition rules if `apps/platform-server` exists, or introduce it here under the same side-effect/lifecycle/module/type-only contract if G8 was skipped.
3. For cloud saves or replay sharing, define ownership, consent, encryption in transit/at rest, quotas, retention/deletion, conflict semantics, exact digest pinning, content scanning, and recovery when dependencies are unavailable.
4. If authoritative multiplayer is selected, create one runtime-neutral first-party rules workspace for every server-supported ruleset. Move the implementation, approval metadata generation, and headless fixtures from app-local ownership in one clean cutover; migrate both `platform-web` and `platform-server` to that package and delete the old app-local implementation. The shared package may depend on core contracts but not either app, Vue/Quasar/PixiJS, Elysia/HTTP, storage, network, wall clock, timers, or ambient randomness.
5. Make the Elysia server authoritative: clients authenticate, negotiate an exact approved rules tuple and `implementationDigest` plus a supported `coreSemanticsVersion`, and submit commands rather than state.
6. Run only approval-bound exact rule implementation identities from the shared runtime-neutral package; reject unknown implementations, tuple mismatches, unsupported semantics versions, or a web/server implementation-digest mismatch before session creation.
7. Define tick/turn deadlines, command sequence/idempotency, validation, reconnect/resume, snapshot/hash checkpoints, spectator scope if required, and terminal result recording.
8. Treat every online client as hostile. Enforce authorization, rate and message bounds, schema validation, replay protection, isolation, timeout, and audit records.
9. Add desynchronization detection and a deterministic incident artifact containing exact versions, seed/RNG state, accepted commands, logical ticks, hashes, and server result.
10. Prove offline saves/replays and local package play remain independent of account and server availability.

### Deliverables

- Capability-specific API/data/threat contracts.
- Optional cloud save and/or replay-sharing feature.
- Optional authoritative multiplayer session service and deterministic incident artifacts.
- Shared runtime-neutral first-party rules workspace and completed web/server migration, when authoritative multiplayer is selected.
- Client degradation/recovery UX for offline, unavailable, rejected, revoked, and version-mismatch states.
- Operational security and restore evidence for retained server data.

### Tests and proof

- Authorization, tenant/owner isolation, deletion/retention, quota, malformed upload, conflict, replay, and unavailable-dependency cases pass for each cloud feature.
- Multiplayer clients cannot set board state, RNG state, score, tick, outcome, or another player's command.
- Duplicate, reordered, late, unauthorized, malformed, oversized, and rate-exceeding commands are rejected deterministically.
- A server replay of accepted commands reproduces checkpoint and final hashes for every supported multiplayer ruleset digest.
- The same accepted command/tick transcript executed through the web and server hosts uses one `implementationDigest` and reproduces identical ordered events, RNG checkpoints, state checkpoints, and final hash.
- Deliberately modified clients cannot make the server accept an illegal move or unknown rules digest.
- Reconnect resumes from an authoritative checkpoint without accepting client state as truth.
- Server interruption produces either a recoverable committed checkpoint or a clearly aborted session, never two winners or divergent canonical results.
- With accounts and server unavailable, all G3–G7 offline proofs still pass.

### Exit criteria

- Every shipped remote feature has a named owner, threat model, retention policy, compatibility rule, and falsifiable recovery proof.
- Multiplayer, if shipped, is command-driven and server-authoritative over approval-bound exact rule implementation identities and supported `coreSemanticsVersion` values.
- Multiplayer does not ship until web and server consume one shared runtime-neutral rules implementation with no duplicate app-local/server copy.
- Server and client reproduce the same canonical simulation hashes for supported semantics versions.
- Offline play, local packages, saves, and replays do not require login or network access.

### Explicit deferrals

- Peer-authoritative or client-state-authoritative multiplayer is excluded.
- Unapproved ruleset execution is excluded.
- Third-party executable JS/TS/Wasm rules and executable package UI are forbidden throughout and beyond G9.
- Redis, microservices, global matchmaking, spectator systems, monetization, and social features remain deferred unless each receives its own accepted capability and evidence gate.

## Release and API stability policy

### Gate and release labels

- Before G3, builds are development previews and are not described as a complete product.
- G3 may produce the first offline preview release because it has complete install/load/unload, two demos, resource variation, saves/replays, and rollback.
- G4–G7 may produce successive offline 0.x releases. A later demo gate must not retroactively weaken the G3 offline contract.
- G8/G9 features use separate preview labels until their security, recovery, and offline-degradation exit criteria pass.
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
- Experimental candidate publication does not equal extraction or stability. G7 first publishes only the explicitly experimental 0.x package-format/authoring CLI candidate tarball needed for the out-of-tree proof; supported extraction and any stabilization decision follow that proof, require real consumers and compatibility evidence, and remain 0.x under this policy.

### 1.0 readiness

A 1.0 proposal is eligible only when all of the following are true:

- G0–G7 are closed with reproducible evidence.
- The five-demo matrix and topology conformance contain no game-ID core/loader branches.
- At least one clean out-of-tree consumer has passed authoring, packing, installation, and execution.
- Public exports have explicit ownership, semantics, error behavior, compatibility tables, and conformance coverage.
- Save/replay migration and exact-digest retention policy are demonstrated across at least one released 0.x compatibility transition.
- Package security restrictions and atomic rollback have remained invariant across that transition.

G8/G9 are not prerequisites for framework 1.0 because remote capabilities are optional. Any remote API follows its own stability track and cannot inherit core stability by association.

## Risk register

| Risk                                                           | Earliest gate | Falsification signal                                      | Mitigation and owner gate                                                                                                                                   |
| -------------------------------------------------------------- | ------------: | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace migration breaks the existing Quasar app             |            G0 | Baseline route no longer boots after move                 | Capture baseline first; move composition root before feature work; prove boot at G0                                                                         |
| Root checks document but do not enforce boundaries             |            G0 | Negative dependency/import fixture passes                 | Executable manifest/import boundary checker with failing fixtures at G0                                                                                     |
| Determinism leaks through clock, renderer, or device input     |         G1–G2 | Hash changes with cadence, animation, or input device     | Logical ticks and commands only; cross-cadence/headless replay proofs at G2                                                                                 |
| Core becomes a collection of game-ID branches                  |         G1–G6 | Shared code switches on demo identity                     | Game-neutral contracts and full cross-demo matrix; block each demo gate                                                                                     |
| Projection is mistaken for topology                            |            G4 | Isometric mode changes state/path result                  | One square fixture rendered both ways with identical commands/state/hash                                                                                    |
| Supported package extraction happens before a real seam exists |         G0–G6 | Empty or single-use supported packages appear             | Keep candidates internal through G6; at G7 distribute only the experimental bootstrap tarball, then permit supported extraction after the out-of-tree proof |
| Archive handling permits traversal or resource exhaustion      |            G3 | Malicious archive reaches activation or exhausts quota    | Normalization, duplicate rejection, quotas, staged verification, atomic activation                                                                          |
| A valid hash/signature is mistaken for safe content            |         G3/G8 | Signed package bypasses forbidden-content checks          | Treat integrity and provenance separately; revalidate all bytes on client and server                                                                        |
| Save/replay silently substitutes dependencies                  |            G3 | Missing digest resolves to a newer compatible range       | Exact lock graph and digest pinning; explicit missing-version recovery                                                                                      |
| Animation controls rule ordering                               |            G5 | Skipping animation changes cascade hash                   | Events are outputs; headless/full/skipped animation equivalence proof                                                                                       |
| Capsule/Virus causes premature generic abstractions            |            G6 | New primitive carries demo terminology or only one use    | Freeze primitive inventory; require game-neutral failing fixture and cross-demo reuse                                                                       |
| Out-of-tree packages rely on monorepo internals                |            G7 | Fixture needs relative source import or undeclared export | Clean external project and packed-artifact smoke proof before stabilization                                                                                 |
| Registry turns remote content into trusted code                |            G8 | Downloaded package executes host-language content         | Declarative allowlist; local revalidation; no JS/TS/Wasm/executable UI                                                                                      |
| Restricted interpreter escapes limits or diverges              |            G8 | Host access, unbounded execution, or hash divergence      | Capabilities, schema RPC, gas/memory/message bounds, watchdog, versioned semantics                                                                          |
| Backend exists without a user capability                       |         G8/G9 | Server modules have no accepted outcome                   | Capability brief is a hard dependency; Elysia added only after acceptance                                                                                   |
| Multiplayer trusts client state                                |            G9 | Client can set state/RNG/score/outcome                    | Server-authoritative command protocol with exact approved digests and replay proof                                                                          |
| Remote outage degrades offline product                         |         G8/G9 | Local package, save, or replay requires server            | Network-disabled G3–G7 suite is an exit criterion for both optional gates                                                                                   |
| Third-party names or assets create provenance risk             |         G1–G6 | Demo includes borrowed branding/assets                    | Generic demo names, original assets, and provenance review at each demo gate                                                                                |

A risk is closed only by its gate evidence; prose acceptance alone does not reduce it. New risks that change trust, persistence, deterministic semantics, or dependency direction must be assigned to the earliest gate that can falsify them.

## Next concrete actions

These actions begin G0 and are intentionally limited to work that does not depend on later gates:

1. Record the current scaffold boot command, visible baseline route, Bun version, and lockfile digest.
2. Draft the exact root workspace manifest for only `apps/platform-web` and `packages/core`.
3. Move the Quasar composition root to `apps/platform-web` and reproduce the recorded baseline before adding framework features.
4. Create `packages/core` with no browser or application dependencies and define its first 0.x command, logical tick, RNG, transition, event, snapshot, replay, and canonical-hash contracts.
5. Implement workspace-local `check` commands and the root aggregate check.
6. Implement the root workspace-boundary checker and its three required negative fixtures: package-to-app dependency, forbidden core import, and cross-workspace relative import.
7. Add the square-topology deterministic reference fixture and prove identical repeated snapshots/events/RNG/final hash in a browser-free Bun test.
8. Close G0 only after the migrated app boot proof and every G0 negative/positive check passes; then begin the [G1 Disk Flipping slice](#g1--disk-flipping-first-end-to-end-slice).
