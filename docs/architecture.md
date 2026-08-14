# Meshwork Architecture

## Status and reading guide

This document defines the **durable target architecture** for Meshwork. It is a design contract, not a description of completed implementation. The repository baseline and planned target are kept separate below so that future code reviews can distinguish facts from intent.

Related documents:

- [Documentation index](README.md)
- [Package system and trust model](package-system.md)
- [Platform architecture](platform.md)
- [Implementation roadmap and gates](roadmap.md)
- [Demo and conformance matrix](demos.md)

## Vision

Meshwork is a local-first platform for loading different grid-compatible games from game definitions, trusted rulesets, and declarative resource packs. Its center is a deterministic, runtime-neutral TypeScript framework. A Quasar/Vue application composes that framework into the user-facing platform, and PixiJS is the first presentation adapter.

The architecture has four goals:

1. **Deterministic simulation.** Given the same initial state, approved exact rules implementation, `coreSemanticsVersion`, command sequence, logical tick sequence, and RNG state, every conforming runtime produces the same authoritative state and events.
2. **Game-independent primitives.** Square, hex, and explicit graph games share topology, state, transition, scheduling, and replay contracts without branches on a game identifier.
3. **Replaceable presentation.** Rendering, projection, animation, and input mapping observe or command the simulation; they never decide its rules.
4. **Local-first operation.** Installed packages, offline play, saves, and replay do not require a server. Remote services are optional capabilities, not a prerequisite for the core loop.

Public package names use the `@meshwork/*` scope. Public framework APIs remain 0.x until the demo gates prove that their abstractions converge; see [the roadmap](roadmap.md).

## Non-goals

Meshwork is not intended to be:

- a general-purpose real-time 3D engine;
- an npm plugin host or an arbitrary JavaScript, TypeScript, or Wasm execution environment;
- a framework coupled to Vue, Quasar, PixiJS, the DOM, Bun server APIs, or Elysia;
- an online-first service that requires authentication or network access for local play;
- a promise to support every game mechanic through a universal entity-component system;
- a place to extract packages merely because a directory boundary looks plausible;
- an authoritative simulation driven by render frames, animation completion, wall-clock time, or device events;
- a copy of the product topology, persistence stack, or deployment strategy of `wedeep-farm`.

## Current baseline

At the time this document was written, the repository is a fresh, single-application Quasar scaffold at its root. It contains the generated `src/` areas, Quasar and TypeScript configuration, frontend dependencies, a `bun.lock`, and the scaffold scripts. It does **not** yet contain the target `apps/` or `packages/` workspace directories, `@meshwork/core`, a PixiJS adapter, a package loader, game implementations, an Elysia server, or the verification suites described here.

The current `package.json` still identifies a generic Quasar project and exposes scaffold-level development, build, formatting/linting, and type-check scripts. A `pnpm-workspace.yaml` is also present, but the target package-management contract is a Bun workspace. Migration to that target is planned work and must happen through the staged gates rather than being treated as complete.

## Target workspace

The first workspace migration should create only the immediate composition root and proven framework package. Entries marked **candidate** or **deferred** below are architectural destinations, not existing or immediately required directories.

```text
meshwork/
├── package.json                  # private Bun workspace and aggregate scripts
├── bun.lock
├── tsconfig.json                 # shared compiler baseline
├── apps/
│   ├── platform-web/             # immediate: Quasar/Vue product composition root
│   └── platform-server/          # deferred: only after an accepted remote feature
└── packages/
    ├── core/                     # immediate: browser-free deterministic framework
    ├── package-format/           # candidate: extract after a proven second consumer/seam
    ├── ruleset-sdk/              # candidate: extract after out-of-tree authoring proof
    ├── first-party-rules/         # deferred: shared web/server rules only if authoritative server play is accepted
    ├── adapter-pixi/             # candidate: initially internal to platform-web
    └── test-kit/                 # candidate: extract only after repeated cross-package use
```

Bun owns workspace installation, the lockfile, scripts, tests, and any optional server execution. Each app or package owns its narrow checks, while the root eventually provides an aggregate `check` command. Deployable composition roots live under `apps/`; reusable runtime-neutral units live under `packages/`. A package must never import an app.

### Ownership and allowed dependencies

| Unit                                                                                           | Status                    | Owns                                                                                                                                                                              | May depend on                                                                                                                               | Must not depend on                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core` (`@meshwork/core`)                                                             | Immediate target          | Deterministic state model, topology and neighborhoods, commands, transitions, events, logical scheduler, seeded RNG, replay contracts and canonical state hashing                 | Type-only or small runtime-neutral libraries that preserve deterministic/browser-free execution; preferably no runtime dependency initially | Apps, Vue, Quasar, Pinia, PixiJS, DOM/browser APIs, Elysia, databases, storage, network, wall clock                                                                         |
| `apps/platform-web`                                                                            | Immediate target          | Quasar routes and shell, package discovery/install/trust/cache, local library, saves/replays, error UX, input mapping, renderer composition, platform state and local persistence | `@meshwork/core`; Quasar/Vue/Pinia; PixiJS; browser storage and validated platform-owned adapters                                           | Server internals; making UI/render state authoritative; bypassing core transitions to mutate game state                                                                     |
| App-local authoritative rules in `apps/platform-web/src/rulesets` (or a demo-local equivalent) | Immediate internal seam   | Reviewed first-party static rule implementations and their immutable approval records                                                                                             | Narrow deterministic core contracts and explicitly injected scheduler/seeded-RNG capabilities                                               | Vue, Quasar, Pinia, PixiJS, DOM/browser APIs, app UI/platform modules, network, storage, filesystem/process/environment, wall clock, timers, or ambient/unseeded randomness |
| `packages/first-party-rules` (name provisional)                                                | Deferred conditional seam | Reviewed browser-free rule implementations shared by web and authoritative server after multiplayer creates a second runtime consumer                                             | `@meshwork/core`; approved runtime-neutral rules contracts                                                                                  | Apps, Vue/Quasar/PixiJS, Elysia/HTTP, storage, network, wall clock, timers, or ambient randomness                                                                           |
| Pixi host inside `apps/platform-web`                                                           | Immediate internal seam   | Pixi application/canvas lifecycle, render projection, scene synchronization, event-to-animation mapping, picking and visual resources                                             | Core read models/contracts through the web runtime; PixiJS; platform resources                                                              | Rule decisions, seeded RNG, logical scheduling, package installation or persistence policy                                                                                  |
| Definition/package handling inside `apps/platform-web`                                         | Immediate internal seam   | Validation and activation orchestration for local packages, exact lock graph, trust decisions and rollback                                                                        | Platform storage, schemas, core compatibility contracts                                                                                     | Core mutation outside public commands/transitions; arbitrary package code execution                                                                                         |
| `packages/package-format` (`@meshwork/package-format`)                                         | Extraction candidate      | Archive manifest/schema/digest contracts and runtime-neutral validation                                                                                                           | Runtime-neutral schema/hash utilities                                                                                                       | Apps, UI, storage policy, dynamic code execution                                                                                                                            |
| `packages/ruleset-sdk` (`@meshwork/ruleset-sdk`)                                               | Extraction candidate      | Stable ruleset authoring surface proven by external consumers                                                                                                                     | `@meshwork/core`; possibly package-format contracts after both exist                                                                        | Platform state, PixiJS, Vue/Quasar, server internals                                                                                                                        |
| `packages/adapter-pixi` (`@meshwork/adapter-pixi`)                                             | Extraction candidate      | Reusable Pixi presentation adapter after a second host or stable adapter seam exists                                                                                              | `@meshwork/core`, PixiJS, presentation-only contracts                                                                                       | Quasar routes/stores, package trust policy, persistence, game rules                                                                                                         |
| `packages/test-kit` (`@meshwork/test-kit`)                                                     | Extraction candidate      | Reused deterministic fixtures, conformance runners, replay assertions                                                                                                             | `@meshwork/core` and explicitly supported package public APIs                                                                               | Product-specific test setup or hidden app internals                                                                                                                         |
| `apps/platform-server`                                                                         | Deferred                  | A named remote capability: registry/publishing, accounts/cloud saves, replay sharing, or authoritative multiplayer                                                                | Approved public package APIs; Elysia/Bun; persistence chosen for accepted requirements                                                      | Vue/Quasar/PixiJS; client-side platform stores; rules without a complete approved tuple and exact implementation digest                                                     |

Allowed dependency direction is therefore:

```text
platform-web composition ─────────► core
     │                               ▲
     ├─► app-local rulesets ─────────┘
     ├─► internal Pixi host ─────────┘
     └─► internal package host

future adapter-pixi ──────────────► core
future ruleset-sdk ───────────────► core
future test-kit ──────────────────► supported public package APIs
future platform-web ─────────────► first-party-rules ◄──────────── future platform-server
future platform-server ───────────► supported public package APIs

packages ─X─► apps
app-local rulesets ─X─► app UI, platform effects, renderer, or package host
core ─X─► rulesets, presentation, platform, server, storage, or network
```

## Framework versus platform boundary

The **framework** is the deterministic simulation surface. It answers questions such as: What cells are adjacent? Is this command valid? Which state transition occurs? Which domain events result? What should happen at logical tick 42? What random value is next in the seeded stream? Can this replay reproduce the same canonical state hash?

The **platform** supplies product policy and effects. It answers: Which package may be installed? Which exact digests are active? Where are saves stored? Which route is visible? How is an error explained? Which keyboard, pointer, or gamepad gesture creates a command? Which renderer and resource pack are selected? How are state and replay data imported or exported?

The boundary is intentionally asymmetric:

- The platform may construct and call the core through public contracts.
- The core returns authoritative state transitions, domain events, and deterministic query results.
- The platform may cache derived read models but may not create an alternate authoritative game state.
- The platform maps device input to validated command data; the core determines whether the command is legal.
- Presentation consumes snapshots/events and may interpolate freely; it may not feed interpolation or animation completion back into rule ordering.
- Package manifests and save envelopes may refer to core compatibility versions, but package discovery, trust, storage, and activation remain platform responsibilities unless a proven reusable package-format seam is later extracted.

### App-local authoritative-rules seam

MVP rule behavior is reviewed first-party TypeScript statically imported from `apps/platform-web/src/rulesets/`, or from the equivalent demo-local rules directory. Its app-local location is an ownership choice, not permission to use browser authority, and it does not move game-specific mechanics into core. A workspace boundary checker must reject imports from Vue, Quasar, Pinia, PixiJS, DOM/browser APIs, network or storage clients, filesystem/process/environment APIs, app UI/platform modules, and other effectful app areas. It must also reject direct use of `Date`, timers, `Math.random`, cryptographic randomness, and other ambient clock or randomness sources.

The runtime crosses this seam only with copied, validated, and frozen state and command data, logical ticks, and narrow explicitly injected scheduler and seeded-RNG capabilities. Rule code receives no service locator, browser global, mutable platform store, renderer object, persistence handle, network client, or other authority. The composition root may import both rulesets and core, and rulesets may depend only on allowed deterministic core contracts; core never imports a ruleset. This direction keeps the ownership graph acyclic.

## Deterministic core model

### Topology and neighborhood

A board's **topology** describes logical connectivity. The supported topology kinds are exactly `square | hex | graph`:

- `square` defines coordinates and explicit neighborhood policy such as orthogonal, diagonal, or eight-way adjacency.
- `hex` defines one canonical coordinate convention and explicit neighborhood/range behavior.
- `graph` defines stable node identifiers and explicit edges for irregular maps.

Neighborhood is never inferred from rendering. It is a first-class, validated rule input or topology configuration. Iteration order must be canonical and documented because neighbor ordering can affect deterministic searches, captures, path tie-breaking, and event order.

A **projection** maps logical locations to presentation coordinates. Orthographic and isometric are projections, not topologies. The same square state and command/replay stream must render through orthographic and isometric projection without changing cell identity, neighbors, legal moves, transition order, RNG consumption, or state hash. A hex topology may likewise have different visual projections without changing its logical adjacency. Projection code belongs in presentation, never in core topology.

### Board layers and entity store

The core should represent board state as deterministic, serializable data rather than renderer objects. A game definition composes only the layers it needs. Expected layer roles include:

- **terrain/static layer:** stable board facts such as blocked cells or terrain kind;
- **occupancy layer:** cell-to-entity relationships with explicit capacity/stacking policy;
- **effect/marker layers:** deterministic temporary or persistent logical markers;
- **entity store:** stable entity IDs mapped to serializable component records;
- **game/session state:** turn, phase, score, counters, terminal outcome, and other rule-owned values.

Layers do not imply a universal ECS. Their schemas and update operations should remain small and explicit. Multi-cell pieces are entities with deterministic transforms and occupied-cell derivation; they are not duplicated renderer sprites masquerading as logical cells. Entity IDs, map/set iteration, serialization order, and collision tie-breaking must be stable across runtimes.

State exposed beyond a transition should be immutable by contract. Implementations may use carefully controlled structural sharing or mutable drafts internally, but callers receive a new authoritative revision and cannot mutate prior revisions. Derived presentation indexes and cached paths are not serialized unless they are genuinely authoritative.

### Commands, transitions, and events

The command pipeline separates intent, authority, and observation:

1. A platform input adapter creates a serializable command with an actor/source identity, command kind, parameters, and deterministic sequencing metadata.
2. The runtime validates the command envelope and submits it to the active ruleset/core transition.
3. The transition evaluates the command against the current state and logical time.
4. Rejection returns a stable reason without partially mutating state or consuming RNG unless the command contract explicitly defines that consumption.
5. Acceptance atomically produces the next authoritative state revision and an ordered list of domain events.

A **command** expresses requested intent (`place`, `move`, `rotate`, `advanceTurn`, and game-specific equivalents). A **transition** is the deterministic state change decided by rules. An **event** is an immutable fact emitted by an accepted transition (`pieceMoved`, `lineCleared`, `turnPassed`, `matchResolved`). Events support presentation, diagnostics, and replay inspection; they are not callbacks that grant presentation control over the transition.

Events must include enough stable logical references to render effects without embedding Pixi objects or screen coordinates. Event order is authoritative where order is meaningful. Animation systems may group, delay, or interpolate events visually, but the next rule transition cannot wait for an animation promise.

### Logical scheduler

The scheduler operates on integer logical ticks and deterministic priorities/sequences. It owns rule-visible delayed or repeated work such as gravity steps, lock deadlines, and phase progression. It does not read `Date.now()`, animation frames, timers, refresh rate, or network latency.

Scheduled items use serializable identifiers and payloads rather than closures. Ordering for equal ticks must have an explicit stable tie-breaker. Cancellation is an authoritative transition. The platform decides how rapidly to request logical ticks in live play, but replay supplies the recorded logical tick progression and therefore remains independent of render cadence.

### Seeded RNG

Randomness is an explicit stateful service owned by the core session:

- the algorithm and semantics version are named;
- the seed and current RNG state/cursor are serializable and saveable;
- draws happen only inside accepted deterministic transitions or specified scheduled work;
- draw order is part of core semantics;
- presentation, package discovery, identifiers, logging, and validation cannot consume the gameplay stream;
- unbiased bounded-integer and deterministic shuffle operations are specified rather than reimplemented per game.

Separate deterministic streams may be introduced only with named derivation rules and a demonstrated need. They must not conceal nondeterministic consumption.

### Replay and state identity

A replay records the exact compatibility identity needed to reproduce a session: the immutable approval tuple `{rulesPackageDigest, rulesContract, apiVersion, coreSemanticsVersion}`, its selected `implementationId` and exact `implementationDigest`, the accepted schemas, exact package locks, initial state or canonical setup inputs, RNG algorithm/state or seed, accepted command envelopes, logical tick advancement, and any authoritative external decisions. Saves pin the same approval record. Neither may silently select a newer identifier, implementation digest, or compatible-looking package.

The approval table maps each immutable tuple to exactly one `implementationId`, `implementationDigest`, and accepted command, configuration, state, and event schemas. `rulesPackageDigest` is the canonical logical-content `packageDigest`; it is distinct from `archiveDigest`, which identifies the exact `.nmesh` byte sequence. Locks retain both where an archive is involved, but the two digests are never interchangeable.

Canonical serialization defines map/key ordering, numeric constraints, IDs, absent-versus-null behavior, and version tags. A canonical state hash is taken at checkpoints and at completion. Replay succeeds only if commands, emitted authoritative events where asserted, RNG position, and state hashes converge. Core reproducibility is governed by the pinned `coreSemanticsVersion` and its conformance suite; it does not require retaining or claiming an exact core binary/build digest.

## Runtime and presentation flow

The web runtime is the composition seam between platform policy and core authority:

```text
pointer / keyboard / gamepad / replay
                  │
                  ▼
       platform input mapping
                  │ serializable command or logical tick
                  ▼
       active deterministic session
       validate → transition → schedule/RNG
                  │
          state revision + ordered events
                  │
         ┌────────┴─────────┐
         ▼                  ▼
 platform save/replay   presentation bridge
 bookkeeping                │
                            ▼
                    Pixi scene/read models
                    + non-authoritative animation
```

The active session owns a specific validated game/rules/resource lock graph, deterministic state, scheduler, and RNG. Platform code owns session creation and disposal, persistence checkpoints, user-visible errors, and selection of presentation adapters. A renderer receives an initial complete snapshot followed by revisions/events or explicit resynchronization snapshots. It must tolerate visual cancellation and full rebuild without affecting the session.

Queries used for input affordances—legal target overlays, paths, ranges, previews—must be deterministic core/rules queries when they reflect legality. Purely visual hit testing maps a screen point through the projection to a logical location, after which the command is still validated authoritatively.

## PixiJS first adapter

PixiJS 8.19 is the first presentation adapter, initially implemented as an internal feature of `apps/platform-web`. That location avoids prematurely claiming an extracted `@meshwork/adapter-pixi` package.

The adapter owns:

- creation and destruction of the Pixi `Application`, canvas, stage, containers, textures, and GPU resources;
- orthographic/isometric projection and inverse picking;
- mapping stable logical cell/entity IDs to display objects;
- snapshot synchronization and event-driven animation queues;
- resize, resolution, visibility, and render-loop concerns;
- resource-pack visual lookup after platform validation;
- presentation-only overlays and accessibility handoff to the surrounding Quasar UI.

It does not own command legality, topology, neighborhood, logical collision, phase progression, RNG, save data, or package trust. A frame may show an interpolated position between two revisions, but picking and commands resolve against an identified authoritative revision. If animation falls behind, the adapter may skip/coalesce visual work and resynchronize to the latest snapshot.

The adapter boundary should be written around a small lifecycle contract—mount, load presentation resources, synchronize snapshot, consume events, resize, suspend/resume, and dispose—rather than exposing Pixi objects throughout the app. Extraction to `packages/adapter-pixi` is allowed only after that contract is stable and a second consumer or equally clear reuse seam exists.

## Quasar feature-local structure

The canonical planned `apps/platform-web/src` layout is shared with the detailed [platform design](platform.md#web-application-organization). It keeps Quasar filename-based routing while leaving workflow ownership inside features:

```text
apps/platform-web/
└── src/
    ├── boot/                    # app-scoped adapters and startup wiring
    ├── layouts/                 # Quasar shells; no simulation ownership
    ├── pages/                   # filename-based route entries; thin feature wrappers only
    ├── router/                  # route guards and navigation policy
    ├── features/
    │   ├── library/             # installed games, resources, package details
    │   ├── installer/           # import, validation review, activation result
    │   ├── play/                # GameHost composition and play chrome
    │   ├── saves/               # save list, resume, import/export
    │   ├── replays/             # replay list, playback, import/export
    │   ├── settings/            # input, accessibility, storage, diagnostics policy
    │   ├── developer-tools/     # opt-in inspection and deterministic diagnostics
    │   ├── registry/            # deferred remote discovery/publishing UI
    │   ├── account/             # deferred account/cloud UI
    │   └── multiplayer/         # deferred remote-session UI
    ├── stores/                  # thin cross-feature Pinia coordination stores
    ├── rulesets/                # reviewed static, browser-free authoritative rules
    ├── platform/                # local persistence, package repository, policy services
    └── renderer/
        └── pixi/                # internal first adapter until extraction is justified
```

This is a target shape, not a claim that these directories exist. Files under `pages/` preserve filename-based route discovery but only delegate to feature-owned views; they do not become a second home for workflow logic. Each feature owns its views, components, composables, route metadata, and feature-local services. Vue components use Composition API and `<script setup lang="ts">`; top-level `stores/` coordinate only genuinely cross-feature platform/UI state, session handles, and derived read models—not a second mutable copy of authoritative simulation state. Cross-feature imports use narrow feature public surfaces, while `renderer/pixi`, `platform`, and `rulesets` retain the dependency restrictions described above.

## Lifecycle and ownership

Lifecycle responsibility must be explicit so that route changes, hot reload, package switches, and failed imports cannot leak GPU, timer, storage, or subscription resources.

### Platform startup

1. Initialize Quasar services and platform persistence.
2. Recover the package index and last known atomic activation state.
3. Validate compatibility metadata before exposing launch actions.
4. Create no game session or Pixi application until a play surface requests one.

### Session load

1. Resolve an exact installed lock graph and trust tier.
2. Validate definitions/resources and core semantics compatibility.
3. Construct the deterministic rules/session state with scheduler and RNG.
4. Mount the selected presentation adapter.
5. Load bounded presentation resources and synchronize a complete snapshot.
6. Enable input only after both authoritative session and renderer are ready.

Failure before activation leaves the previous package/session intact and yields structured platform errors. Package loading details are specified in [the package system](package-system.md).

### Active operation

The platform serializes command submission per session, advances logical ticks through one controlled runtime path, records replay/checkpoint data, and publishes revisions/events to the renderer. Background visibility or frame throttling may change presentation cadence but cannot change logical results. Save operations snapshot a consistent revision with scheduler and RNG state.

### Suspend, unload, and replacement

Suspend stops platform tick requests and presentation work without inventing core time. Unload disables input, flushes or explicitly abandons pending persistence work, disconnects subscriptions, disposes the Pixi adapter/resources, disposes the session handle, and releases package references. Replacement completes unload before exposing the new active session. Every lifecycle operation should be idempotent or reject invalid transitions deterministically.

## Optional Elysia/Eden boundary

`apps/platform-server` is deferred. Elysia is introduced only after one named remote capability is accepted: package registry/publishing, accounts/cloud saves, replay sharing, or authoritative multiplayer. Core play, local package installation, the offline library, local saves, and local replay must continue to function without it.

If a server is added, it follows these boundaries:

```text
apps/platform-server/src/
├── app.ts          # side-effect-free Elysia route/plugin composition
├── index.ts        # executable Bun entrypoint and process signal handling
├── eden.ts         # type-only exported application contract
├── runtime/        # lifecycle-owned jobs, connections, subscriptions
└── modules/        # feature-local registry/cloud/replay/multiplayer modules
```

- Importing `app.ts` must not listen on a port, connect indefinitely, or start background jobs.
- `index.ts` owns process startup, shutdown, signals, and the concrete runtime.
- `runtime/` resources expose explicit start/stop ownership.
- `modules/` own vertical remote features rather than generic controller/service layers.
- Eden may expose a type-only HTTP contract to `platform-web`; the web app must not import server implementations or rely on server internals.
- The server accepts commands, not client-authored authoritative state, for multiplayer.
- It executes only complete approved rules tuples bound to the pinned exact `implementationDigest` and applies the conformance-tested `coreSemanticsVersion`.
- PostgreSQL may hold metadata/canonical records and object storage may hold archives when requirements justify them. Redis is not a default dependency.

A future restricted rules runtime is a separate concern from Elysia. It requires a platform-owned deterministic interpreter or bytecode protocol with schema-validated RPC, capabilities, gas/watchdog/message limits, and termination. `import()` or Worker-hosted JavaScript is not treated as a security sandbox.

## Staged extraction policy

Directories and package names do not establish reusable architecture; demonstrated consumers do. Extraction follows these rules:

1. Start with only `apps/platform-web` and `packages/core` in the Bun workspace.
2. Keep package-format handling, game-definition composition, app-local authoritative rules, and the Pixi host internal to `platform-web` while their responsibilities are still changing.
3. At G7, the external proof may first pack an explicitly experimental 0.x package-tool candidate from the monorepo. Publishing or packing that candidate for the fixture is test apparatus, not evidence that its API is extracted, stable, or approved.
4. Use the completed out-of-tree proof to decide whether package-format/tooling has a justified runtime-neutral contract and second consumer, should be revised and exercised again, or should remain internal. Extract `@meshwork/package-format` only after that evidence supports it.
5. Extract `@meshwork/adapter-pixi` after its lifecycle and data boundary are stable and independent of Quasar/platform policy.
6. Extract `@meshwork/ruleset-sdk` only after the out-of-tree package gate proves what authors actually need.
7. Extract `@meshwork/test-kit` only when deterministic fixtures/conformance behavior is duplicated across supported package consumers.
8. If authoritative multiplayer is accepted, move every server-supported app-local rules implementation and its tests into one runtime-neutral `packages/first-party-rules` workspace (final name decided then). Migrate both `platform-web` and `platform-server` to that single implementation in one clean cutover; duplicate browser/server copies are forbidden. Cloud-only or registry-only features do not justify this package.
9. Add `apps/platform-server` only for an accepted remote capability, not to make the workspace look complete.
10. Add shared UI only after at least two real app consumers exist; a single web app keeps its UI local.

Extraction must preserve dependency direction, migrate all consumers, and remove obsolete internal paths in one cutover. An experimental G7 packing artifact remains a candidate until the proof justifies extraction; no speculative candidate is documented as already extracted or stable.

## Architectural invariants

The following are review-blocking invariants:

1. Logical topology is `square | hex | graph`; neighborhood is explicit and deterministic.
2. Orthographic/isometric is presentation projection and cannot alter logical state, adjacency, commands, RNG use, replay, or state hash.
3. Core imports no Vue, Quasar, Pinia, PixiJS, DOM, Elysia, database, app, storage, network, wall-clock, or device API.
4. No package depends on an app.
5. Only validated commands and logical ticks enter authoritative simulation.
6. Every accepted transition is atomic and emits an ordered authoritative result; rejection leaves no partial mutation.
7. Presentation time, interpolation, input device state, animation completion, and render cadence are non-authoritative.
8. Scheduler ordering, collection iteration, IDs, serialization, numeric behavior, and RNG consumption are deterministic and versioned where compatibility requires it.
9. Saves and replays pin the complete rules approval tuple, exact implementation digest, accepted schemas, exact package locks, and scheduler/RNG state required for continuation; core compatibility is `coreSemanticsVersion` plus conformance, not a retained exact build.
10. Pixi objects and screen coordinates never enter serialized core state or domain commands/events.
11. Package installation and activation are validated and atomic; failed candidates do not replace the last known good activation.
12. MVP packages execute no user JavaScript, TypeScript, Wasm, dynamic module URLs, or npm/Bun installations.
13. Reviewed app-local rule modules have no browser or ambient authority and receive only copied/frozen validated inputs plus explicit logical-tick, scheduler, and seeded-RNG capabilities.
14. Local play, packages, saves, and replay remain functional without a backend.
15. Multiplayer servers accept commands and remain authoritative; clients do not upload trusted state.
16. Authoritative multiplayer uses the same runtime-neutral implementation package and `implementationDigest` as the web client; a server must not copy or reimplement app-local rules.
17. Candidate packages remain internal until their extraction gate is met; an experimental G7 packing candidate does not imply stability.
18. Game-specific mechanics compose general contracts and may not branch on a game ID inside core.

## Planned verification

Verification is introduced with implementation and aligned to [roadmap gates](roadmap.md), not asserted as present today.

### Core conformance

- Browser-free Bun tests run the same fixtures repeatedly and compare canonical state/event/RNG hashes.
- Topology fixtures cover square, hex, and graph neighborhoods, canonical iteration, ranges, paths, and tie-breaking.
- Projection tests prove that orthographic and isometric views map the same square logical state without changing simulation output.
- Transition tests cover acceptance, rejection without partial mutation, event ordering, and previous-state immutability.
- Scheduler tests cover equal-tick ordering, cancellation, restore, large tick advancement, and independence from wall clock.
- RNG golden vectors cover seed initialization, bounded draws, shuffle, serialization/restore, and exact draw counts.
- Replay tests run under different simulated render cadences and require identical checkpoints and final hashes.

### Platform and adapter verification

- Lifecycle tests cover mount, ready, suspend, resume, unload, replacement, failed load rollback, and repeated disposal.
- Pixi smoke scenarios render a complete snapshot, consume events, resize, skip animations, resynchronize, and dispose without changing authoritative hashes.
- Input tests prove pointer/keyboard/gamepad mappings create commands rather than direct state mutations.
- Persistence tests round-trip exact package locks, scheduler/RNG state, saves, and replay, including compatibility failure UX.
- Package tests cover malformed archives, path normalization, digest mismatch, quotas, forbidden content, atomic activation, and recovery; see [package-system.md](package-system.md).

### Architectural fitness checks

- Static dependency checks reject app imports from packages and forbidden framework imports in `packages/core`.
- Package-local format, lint, type, and test commands are aggregated by the root Bun `check` command once the workspace exists.
- The [demo suite](demos.md) acts as falsification rather than showcase: Disk Flipping proves captures/turns, Falling Blocks proves tick/RNG/replay behavior, micro-tactics proves hex/graph/layers and projection separation, Match-3 proves event-driven cascades, and Capsule/Virus tests composition without new core primitives.
- An out-of-tree game package is required before SDK/package-format stabilization.

## `wedeep-farm` pattern decisions

Meshwork uses `wedeep-farm` as a source of proven repository organization patterns, not as a product template.

### Adopted

- A private Bun root workspace with `apps/*` deployable composition roots and `packages/*` reusable units.
- Bun-owned installation, lockfile, scripts, tests, and package-local commands with one root aggregate `check`.
- The rule that packages never depend on apps.
- Feature-local Quasar frontend organization, with global/shared areas kept narrow.
- If a server is justified: side-effect-free `app.ts`, executable `index.ts`, lifecycle-owned `runtime/`, feature-local `modules/`, and an Eden type-only contract.

### Deferred until demonstrated need

- Any server application and Elysia/Eden integration.
- Shared UI packages.
- Additional reusable packages beyond `@meshwork/core`.
- Database, object-storage, background-job, and deployment topology decisions.
- Restricted rules-runtime infrastructure.

### Rejected for Meshwork's present direction

- Copying `wedeep-farm`'s databases or persistence choices before Meshwork has matching requirements.
- Copying its multi-app product topology merely to mirror repository shape.
- Copying deployment-time frontend artifact copying or server bundling conventions without a selected deployment need.
- Creating shared UI for a single frontend consumer.
- Treating its server-oriented boundaries as dependencies of local deterministic play.

These choices keep the useful structural discipline while preserving Meshwork's defining boundary: deterministic framework first, local-first platform second, optional remote services only when a concrete capability demands them.
