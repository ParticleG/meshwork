# Meshwork Architecture

## Status and reading guide

This document records the **current closed G0–G7 baseline** and defines Meshwork's **durable architectural boundaries**. Product implementation stops at G7 by decision. Optional future possibilities are planning only and remain separate from current implementation so reviews can distinguish facts from uncommitted intent.

Related documents:

- [Documentation index](README.md)
- [Package system and trust model](package-system.md)
- [Platform architecture](platform.md)
- [Completed G0–G7 roadmap and gate evidence](roadmap.md)
- [Optional, uncommitted G8/G9 planning](roadmap-future.md)
- [Demo and conformance matrix](demos.md)

## Vision

Meshwork is a local-first platform for loading different grid-compatible games from game definitions, trusted rulesets, and declarative resource packs. Its center is a deterministic, runtime-neutral TypeScript framework. A Quasar/Vue application composes that framework into the user-facing platform, and PixiJS is the first presentation adapter.

The architecture has four goals:

1. **Deterministic simulation.** Given the same initial state, approved exact rules implementation, `coreSemanticsVersion`, command sequence, logical tick sequence, and RNG state, every conforming runtime produces the same authoritative state and events.
2. **Game-independent primitives.** Square, hex, and explicit graph games share topology, state, transition, scheduling, and replay contracts without branches on a game identifier.
3. **Replaceable presentation.** Rendering, projection, animation, and input mapping observe or command the simulation; they never decide its rules.
4. **Local-first operation.** Installed packages, offline play, saves, and replay do not require a server. Remote services are optional capabilities, not a prerequisite for the core loop.

Public package names use the `@meshwork/*` scope. Public framework APIs remain 0.x; the completed evidence is recorded in the [G0–G7 roadmap](roadmap.md), while any G8/G9 possibility remains planning only in the [unfinished roadmap](roadmap-future.md).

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

G0 established the root Bun workspace with exactly two workspace paths: `apps/platform-web` and `packages/core`. The Quasar composition root lives at `apps/platform-web`, and the root owns Bun installation, the lockfile, aggregate scripts, and the executable workspace-boundary checker. Its two initial verified play routes were `/#/play/disk-flipping` and `/#/play/falling-blocks`.

G1 established the first complete application-local slice without changing that workspace topology. The reviewed browser-free rules implementation lives at `apps/platform-web/src/rulesets/disk-flipping` and executes only through the immutable exact approval `implementationId=meshwork.rules.disk-flipping.g1`, `implementationDigest=sha256:565ae803db22790d47c2219830f2bc699643046b8a48c18ef0c944e33998cd72`, and its command/state/event schema v1 identities. Its internal PixiJS 8.19 presentation and lifecycle-safe host support the verified Disk Flipping route.

G2 closed the second application-local slice. The strict browser-free rules implementation lives at `apps/platform-web/src/rulesets/falling-blocks` and is bound to `implementationId=meshwork.rules.falling-blocks.g2`, `implementationDigest=sha256:209813aa81a76a43904eba81fd4615f16e637d257f9f2c5a2b491e16f24d10c6`. `CORE_SEMANTICS_VERSION=2` adds the reusable future-only logical scheduler, xorshift32 deterministic shuffle with seed zero mapped to the documented nonzero state and invalid restored all-zero state rejected, and generic `grid.ts` multi-cell transforms and collision. Platform-owned keyboard/gamepad semantic mapping and the logical tick driver feed the rules without becoming authoritative; the internal Falling Blocks Pixi presentation and lifecycle-safe host render the resulting snapshots and events. Cross-cadence replay verifies identical decisions, revision sequence, events, final snapshot, and transcript.

G3 historically closed the minimum offline platform without changing workspace ownership. At that gate, app-owned internal package-format mechanics and record services strictly validated declarative `.nmesh` ZIPs, kept `archiveDigest` distinct from canonical `packageDigest`, resolved an exact lock graph and immutable approval tuple, and atomically staged, verified, resolved, and activated with rollback; G7 later moved only those runtime-neutral format mechanics to the supported `@meshwork/package-format@0.1.0` seam. Six bundled packages covered two games, two rules packages, and two bounded JSON/PNG/WebP resource packages. IndexedDB and memory repositories preserve exact identities, protect save/replay pins from deletion, and revalidate every hostile record before deterministic replay under `coreSemanticsVersion=2`. The offline library, import, package detail, recovery, records, and play workflows remain app-owned behind a fixed platform boundary.

G4 is complete. Core now implements validated `square | hex | graph` logical topology with caps of 4,096 locations and 16,384 graph edges plus canonical deterministic neighbors, distances, paths, ranges, and rays. The primary radius-2 axial-hex Micro Tactics slice uses reviewed app-local rules bound to `implementationId=meshwork.rules.micro-tactics.g4` and `implementationDigest=sha256:0f60cf747f55534c91a35bdf7e499f83cd7eb59a7463b5de399643e50b1621ff`. Its host and Pixi renderer derive terrain, occupancy, effect, path, and range overlays from one authoritative snapshot revision; pointer and keyboard produce semantic intents. Square orthographic/isometric adapters are presentation-only, and projection remounts are byte-neutral.

G5 is complete. The fourth app-local slice is fixed 8×8 Match Three under `@meshwork/rules-match-three/v1`, approved only as `implementationId=meshwork.rules.match-three.g5` with `implementationDigest=sha256:96e47734a532953000078063254f1489800c2f83895ac7014c5911b4dcc1f30f`. Its authority fixes six colors, 20 moves, target 1,000, `10 × cleared × depth` scoring, canonical simultaneous-union clearing, gravity, seeded row-major refill, bounded 64 cascades and 64 shuffle attempts, and win-before-last-move-loss ordering. Accepted swaps emit the complete ordered domain-event sequence; full, accelerated, or skipped animation is presentation-only and cannot change revisions, score, moves, RNG, transcript, save, or replay. The package-aware `/#/play/match-three` route and Pixi renderer are current, with additive Match game/rules and Plain/Contrast resource packages, strict theme-v3 interpretation, and exact offline save/replay reopening.

G6 is complete. The fifth app-local slice is Capsule/Virus at `/#/play/capsule-virus`, under approval contract `@meshwork/rules-capsule-virus/v1`, approved only as `implementationId=meshwork.rules.capsule-virus.g6` with `implementationDigest=sha256:ef03df639cf7bf3a1382e347126967c10c89e5800caa5924c6538c438607432b` and exact lock `sha256:3cdf663473296e8992335b91cedf7011dae5dcca0b270dd9ac6918087a552b03`. Its browser-free rules cover linked capsule halves, a seeded nine-pair bag, tick gravity and lock delay, rotation/collision, simultaneous color-run union clearing, reciprocal severing, deterministic gravity waves, synchronous caps, win/loss, and aggregate grounded-lock/scheduler payload validation. G6 converged by reusing existing scheduler, seeded-RNG, multi-cell, collision, event, and replay semantics: it added or changed no core primitive, and the frozen 19-file core tree hashes to `cac2118112a6c30a18f94637828f7e5ed03d90f4610286159dd1787cce9ce204`. The app-owned package, rules, host, renderer, resources, and offline lifecycle extend the static catalog to 18 coordinates. Keyboard, gamepad, and labeled controls; non-color glyphs and an accessible board description; full, accelerated, skipped, and immediate convergence; Plain/Contrast v4 switching; exact replay/save reopening; cancellation-safe activation/recovery with atomic host takeover, cross-tab record ownership, complete rollback equality, and post-commit abort compensation; one-canvas ownership; and offline launch/save are verified without transferring authority to presentation.

G7 is complete. A candidate-first tarball-only proof established the external seam before extraction, then justified exactly one new supported workspace: `packages/package-format` as `@meshwork/package-format@0.1.0`. Its browser-safe root API owns runtime-neutral manifest guards, strict JSON parsing, archive validation, deterministic packing, logical package digesting, and format/quota contracts; its Node-only `meshwork-nmesh` CLI exposes the same authoring mechanics. The app migrated to that package without moving discovery, installation, trust, approvals, locks, activation, cache, records, routes, UX, or renderer ownership. No second consumer justified `ruleset-sdk`, `adapter-pixi`, or `test-kit`, so those remain uncreated candidates or internal seams.

## Target workspace

The closed G0–G7 implementation keeps the composition root, five app-local rulesets, platform persistence/offline UX, semantic input/tick integration, topology/projection contracts, and internal Pixi renderers in `apps/platform-web`; deterministic framework semantics in `packages/core`; and the supported runtime-neutral format seam in `packages/package-format`. Entries marked **candidate** or **optional** below are not existing or scheduled directories.

```text
meshwork/
├── package.json                  # private Bun workspace and aggregate scripts
├── bun.lock
├── tsconfig.json                 # shared compiler baseline
├── apps/
│   ├── platform-web/             # current: Quasar/Vue product composition root
│   └── platform-server/          # optional: only after an accepted remote feature
└── packages/
    ├── core/                     # current: browser-free deterministic framework
    ├── package-format/           # current: supported runtime-neutral 0.1.0 format API/CLI
    ├── ruleset-sdk/              # candidate only: no second consumer justified extraction
    ├── first-party-rules/         # optional: only if an authoritative server becomes a second consumer
    ├── adapter-pixi/             # candidate only: Pixi remains internal to platform-web
    └── test-kit/                 # candidate only: no repeated cross-package use justified extraction
```

Bun owns workspace installation, the lockfile, scripts, and tests. Each app or package owns its narrow checks, and the root provides aggregate `check` and clean-check procedures. Deployable composition roots live under `apps/`; reusable runtime-neutral units live under `packages/`. A package must never import an app.

### Ownership and allowed dependencies

| Unit                                                              | Status                                | Owns                                                                                                                                                                                                                                                                  | May depend on                                                                                                                               | Must not depend on                                                                                                                                                          |
| ----------------------------------------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core` (`@meshwork/core`)                                | Current closed G0–G7 baseline         | `CORE_SEMANTICS_VERSION=2`; deterministic state; bounded square/hex/graph topology with canonical path/range/ray queries; commands, transitions, events, scheduler, seeded RNG/shuffle, multi-cell transforms/collision, replay, serialization, and canonical hashing | Type-only or small runtime-neutral libraries that preserve deterministic/browser-free execution; preferably no runtime dependency initially | Apps, Vue, Quasar, Pinia, PixiJS, DOM/browser APIs, Elysia, databases, storage, network, wall clock                                                                         |
| `apps/platform-web`                                               | Current G0–G7 composition root        | Quasar offline shell; discovery, installation, trust, approvals, locks, activation, cache, records, routes, UX; five play routes and app-local rulesets; internal Pixi renderers; fixed offline/security policy                                                       | `@meshwork/core`; `@meshwork/package-format`; Quasar/Vue/Pinia; internal PixiJS                                                             | Server internals; authoritative UI/render state; package-controlled executable code, worker, frame, or network authority                                                    |
| App-local authoritative rules in `apps/platform-web/src/rulesets` | Current closed-baseline internal seam | Reviewed first-party static rule implementations and immutable approval records for `disk-flipping`, `falling-blocks`, `micro-tactics`, `match-three`, and `capsule-virus`                                                                                            | Narrow deterministic core contracts and explicitly injected scheduler/seeded-RNG capabilities                                               | Vue, Quasar, Pinia, PixiJS, DOM/browser APIs, app UI/platform modules, network, storage, filesystem/process/environment, wall clock, timers, or ambient/unseeded randomness |
| `packages/first-party-rules` (name provisional)                   | Optional conditional seam             | Reviewed browser-free rule implementations shared by web and authoritative server only if multiplayer creates a second runtime consumer                                                                                                                               | `@meshwork/core`; approved runtime-neutral rules contracts                                                                                  | Apps, Vue/Quasar/PixiJS, Elysia/HTTP, storage, network, wall clock, timers, or ambient randomness                                                                           |
| Pixi host in `apps/platform-web/src/renderer/pixi`                | Current closed-baseline internal seam | Pixi application/canvas lifecycle; five snapshot/event presentations; Match event-animation and Capsule convergence modes; presentation-only orthographic/isometric projection and inverse picking; revision-bound overlays and visual resources                      | Core read models/contracts through the web runtime; PixiJS; platform resources                                                              | Rule decisions, seeded RNG, logical scheduling, package installation or persistence policy                                                                                  |
| Package policy inside `apps/platform-web`                         | Current G7 app-owned seam             | Discovery, installation, trust, approvals, exact locks, activation/preflight/rollback, cache, records, recovery, routes, UX, and renderer composition                                                                                                                 | `@meshwork/package-format`; platform storage; core compatibility contracts                                                                  | Reimplementing supported format mechanics; arbitrary package code execution                                                                                                 |
| `packages/package-format` (`@meshwork/package-format`)            | Current supported 0.1.0 seam          | Runtime-neutral manifest guards, strict JSON, archive validation, deterministic packing, logical package digesting, format/quota constants and types; Node CLI                                                                                                        | `fflate`; browser/Node standard byte and crypto capabilities                                                                                | Apps, UI, discovery, storage/trust/activation policy, dynamic code execution, private generic canonical/SHA or ZIP/image/parser internals                                   |
| `packages/ruleset-sdk` (`@meshwork/ruleset-sdk`)                  | Candidate, not extracted              | Possible ruleset authoring surface only after demonstrated independent consumers                                                                                                                                                                                      | `@meshwork/core`; possibly package-format contracts                                                                                         | Platform state, PixiJS, Vue/Quasar, server internals                                                                                                                        |
| `packages/adapter-pixi` (`@meshwork/adapter-pixi`)                | Candidate, not extracted              | Possible reusable Pixi adapter only after a second host demonstrates a stable seam                                                                                                                                                                                    | `@meshwork/core`, PixiJS, presentation-only contracts                                                                                       | Quasar routes/stores, package trust policy, persistence, game rules                                                                                                         |
| `packages/test-kit` (`@meshwork/test-kit`)                        | Candidate, not extracted              | Possible shared conformance helpers only after repeated cross-package use                                                                                                                                                                                             | Supported package public APIs                                                                                                               | Product-specific test setup or hidden app internals                                                                                                                         |
| `apps/platform-server`                                            | Optional and uncommitted              | A separately accepted remote capability                                                                                                                                                                                                                               | Approved public package APIs; server stack chosen for accepted requirements                                                                 | Vue/Quasar/PixiJS; client-side platform stores; unapproved rules identities                                                                                                 |

Allowed dependency direction is therefore:

```text
platform-web composition ─────────► core
     │                               ▲
     ├─► app-local rulesets ─────────┘
     ├─► internal Pixi host ─────────┘
     └─► package-format

package-format ─X─► apps
candidate adapter-pixi ───────────► core
candidate ruleset-sdk ────────────► core
candidate test-kit ───────────────► supported public package APIs
optional platform-web ───────────► first-party-rules ◄──────────── optional platform-server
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
- Package manifests and archives use the supported runtime-neutral `@meshwork/package-format` contracts, while package discovery, installation, trust, approvals, locks, storage, activation, records, routes, UX, and renderer composition remain platform responsibilities.

### App-local authoritative-rules seam

MVP rule behavior is reviewed first-party TypeScript statically imported from `apps/platform-web/src/rulesets/`, or from the equivalent demo-local rules directory. Its app-local location is an ownership choice, not permission to use browser authority, and it does not move game-specific mechanics into core. A workspace boundary checker must reject imports from Vue, Quasar, Pinia, PixiJS, DOM/browser APIs, network or storage clients, filesystem/process/environment APIs, app UI/platform modules, and other effectful app areas. It must also reject direct use of `Date`, timers, `Math.random`, cryptographic randomness, and other ambient clock or randomness sources.

The runtime crosses this seam only with copied, validated, and frozen state and command data, logical ticks, and narrow explicitly injected scheduler and seeded-RNG capabilities. Rule code receives no service locator, browser global, mutable platform store, renderer object, persistence handle, network client, or other authority. The composition root may import both rulesets and core, and rulesets may depend only on allowed deterministic core contracts; core never imports a ruleset. This direction keeps the ownership graph acyclic.

## Deterministic core model

### Topology and neighborhood

A board's **topology** describes logical connectivity. The implemented topology kinds are exactly `square | hex | graph`, capped at 4,096 locations and 16,384 graph edges:

- `square` defines integer coordinates and explicit orthogonal, diagonal, or eight-way adjacency.
- `hex` defines canonical axial coordinates, fixed six-direction adjacency, distance, ranges, and rays.
- `graph` defines stable node identifiers and explicit edges for irregular maps.

Neighbors, distances, paths, ranges, and rays use canonical deterministic iteration and tie-breaking. They are validated logical queries, never inferred from rendering.

A **projection** maps logical locations to presentation coordinates. Implemented orthographic and isometric square adapters own forward projection, inverse picking, and presentation depth only. Switching or remounting a projection submits no command, consumes no RNG, changes no topology query, and leaves authoritative state bytes and revision unchanged.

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

The active session owns a specific validated game/rules/resource lock graph, deterministic state, scheduler, and RNG. Platform code owns session creation and disposal, persistence checkpoints, user-visible errors, and presentation selection. A renderer receives an initial complete snapshot followed by revisions/events or explicit resynchronization snapshots. It must tolerate visual cancellation, resource/projection remount, and full rebuild without affecting the session.

Legality-bearing terrain, occupancy, effect, path, range, target, and preview overlays come from deterministic core/rules queries against the same immutable authoritative snapshot revision displayed by the renderer. Pointer hit testing and keyboard navigation produce semantic logical intents; neither chooses a path tie-break or creates alternate authority.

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

The canonical `apps/platform-web/src` layout is shared with the detailed [platform design](platform.md#web-application-organization). It keeps Quasar filename-based routing while leaving workflow ownership inside features:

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
    │   ├── play/                # current package-aware composition
    │   ├── saves/               # current app-owned save records
    │   ├── replays/             # current app-owned replay records
    │   ├── settings/            # input, accessibility, storage, diagnostics policy
    │   ├── developer-tools/     # opt-in inspection and deterministic diagnostics
    │   ├── registry/            # optional, uncommitted G8 remote UI
    │   ├── account/             # optional, uncommitted G9 cloud UI
    │   └── multiplayer/         # optional, uncommitted G9 session UI
    ├── stores/                  # thin cross-feature Pinia coordination stores
    ├── rulesets/                # current five browser-free authoritative rules implementations
    ├── input/                   # current semantic pointer/keyboard/gamepad mapping
    ├── platform/                # current local persistence, package repository, policy services
    └── renderer/
        └── pixi/                # current internal G1–G7 renderers/projections
```

This is the feature shape inside the existing `apps/platform-web`. The library, installer, play, record persistence, five rulesets, semantic input, platform services, and `renderer/pixi` areas carry the current G7 app responsibilities; `packages/package-format` owns only supported runtime-neutral format mechanics. Registry, account, multiplayer, public SDK, and extracted-adapter areas remain optional and uncommitted. Files under `pages/` preserve filename-based route discovery but only delegate to feature-owned views; they do not become a second home for workflow logic. Each feature owns its views, components, composables, route metadata, and feature-local services. Vue components use Composition API and `<script setup lang="ts">`; top-level `stores/` coordinate only genuinely cross-feature platform state and do not own simulation.

## Lifecycle and ownership

Lifecycle responsibility must be explicit so that route changes, hot reload, package switches, and failed imports cannot leak GPU, timer, storage, or subscription resources.

### Platform startup

1. Initialize Quasar services and platform persistence.
2. Recover the package index and last known atomic activation state through the cancellation-safe FIFO activation coordinator.
3. Validate compatibility metadata before exposing launch actions.
4. Create no game session or Pixi application until a play surface requests one.

### Session load

1. Resolve an exact installed lock graph and trust tier.
2. Validate definitions/resources and core semantics compatibility.
3. Construct the deterministic rules/session state with scheduler and RNG.
4. Mount the selected presentation adapter.
5. Load bounded presentation resources and synchronize a complete snapshot.
6. Enable input only after both authoritative session and renderer are ready.

Failure before activation leaves the previous package/session intact and yields structured platform errors. Activation requests are FIFO and cancellation-safe: cancellation, replacement, or recovery cannot publish a stale candidate, corrupt the last known good activation, or leak a session/canvas owner. Package loading details are specified in [the package system](package-system.md).

### Active operation

The platform serializes command submission per session, advances logical ticks through one controlled runtime path, records replay/checkpoint data, and publishes revisions/events to the renderer. Background visibility or frame throttling may change presentation cadence but cannot change logical results. Save operations snapshot a consistent revision with scheduler and RNG state.

### Suspend, unload, and replacement

Suspend stops platform tick requests and presentation work without inventing core time. Unload disables input, flushes or explicitly abandons pending persistence work, disconnects subscriptions, disposes the Pixi adapter/resources, disposes the session handle, and releases package references. Replacement completes unload before exposing the new active session. Every lifecycle operation should be idempotent or reject invalid transitions deterministically.

## Optional remote and restricted-runtime boundaries

No server application or restricted rules runtime exists, is scheduled, or is required. The architectural facts that remain current are the local-first boundary, the prohibition on package-supplied executable code, and the rule that clients cannot become authoritative. Detailed registry and restricted-runtime planning lives only in the [optional G8 plan](roadmap-future.md#g8--optional-registry-and-restricted-runtime); detailed cloud and authoritative-multiplayer planning lives only in the [optional G9 plan](roadmap-future.md#g9--optional-cloud-and-authoritative-multiplayer).

## Completed extraction chronology and future threshold

Directories and package names do not establish reusable architecture; demonstrated consumers do. G7 applied that rule in this completed sequence:

1. G0 began with only `apps/platform-web` and `packages/core`; package-format handling, app composition, authoritative rules, and Pixi presentation remained internal while their responsibilities changed.
2. G7 packed the explicitly experimental `0.0.0-experimental.g7.1` candidate and proved it through two fresh tarball-only roots before making any supported extraction claim.
3. The proof exposed and resolved CLI realpath detection, browser crypto, missing production exports, hostile-corpus coverage, historical ZIP identity, and async input-snapshot defects.
4. Only then was `@meshwork/package-format@0.1.0` extracted. Every app caller moved in one clean cutover, obsolete internal format paths were removed, and packages-never-depend-on-apps remained enforced.
5. The same evidence rejected extraction of `@meshwork/ruleset-sdk`, `@meshwork/adapter-pixi`, and `@meshwork/test-kit`: no second consumer or repeated supported use justified them. The five rulesets and Pixi host remain app-local/internal.

Any later extraction still requires a real independent consumer, a runtime-neutral contract, complete migration, and removal of obsolete paths. No later extraction is accepted or scheduled; optional G8/G9 extraction planning belongs only in the [unfinished roadmap](roadmap-future.md).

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
17. `@meshwork/package-format@0.1.0` exposes only its documented root API and Node CLI; unextracted candidates remain internal unless new independent evidence justifies them.
18. Game-specific mechanics compose general contracts and may not branch on a game ID inside core.

## Current and optional verification

Closed G0–G7 verification is recorded in the [roadmap](roadmap.md). G3 established strict archive/manifest and exact-lock fixtures, record identity and repair, deterministic replay, atomic activation and rollback, production security, and offline browser proof. G4 added complete square/hex/graph conformance, the approved Micro Tactics slice, authoritative query overlays, orthographic/isometric equivalence, additive exact package/resource identities, and offline save/replay proof. G5 added the exact Match Three authority and event contract, deterministic cascades and bounded shuffles, and animation equivalence. G6 added the exact Capsule/Virus approval and lock, unchanged-core convergence, aggregate grounded-lock/scheduler payload validation, an 18-coordinate catalog with strict resource v4 switching, cancellation-safe activation/recovery, host/renderer accessibility and convergence modes, and offline launch/save/replay proof. G7 added the candidate-first external authoring/loading proof, supported package-format 0.1.0 clean cutover, unchanged-platform browser/offline proof, and explicit non-extraction decisions. Remote capabilities remain optional and uncommitted.

### Core conformance

- Browser-free Bun tests run the same fixtures repeatedly and compare canonical state/event/RNG hashes.
- Topology fixtures cover complete square, hex, and graph neighborhoods, canonical iteration, distance, path, range, ray, malformed-input, and deterministic tie-breaking behavior.
- Orthographic/isometric equivalence is a closed G4 presentation proof: projection switches preserve commands, events, snapshots, transcripts, and hashes and never add a core topology variant.
- Transition tests cover acceptance, rejection without partial mutation, event ordering, and previous-state immutability.
- Scheduler tests cover equal-tick ordering, cancellation, restore, large tick advancement, and independence from wall clock.
- RNG golden vectors cover seed initialization, bounded draws, shuffle, serialization/restore, and exact draw counts.
- Replay tests run under different simulated render cadences and require identical checkpoints and final hashes.
- Match Three seed-8 multi-cascade goldens are state `89738df8203f6b2c40b3ef0b1e9609e7e5f661acb6203cc420dffd0eda6d3008`, revision `b6a01edc902dec3a3a67212bd9a37dc04cfe4ef3443758a5b0a3f56eb23c821a`, transcript `0c3b510de5e0bf6eaba6ddc0beafcaf7b95ae202a67ad74393b4517404270daa`, and RNG value `502002592` after 11 draws; seed-2 shuffle goldens are state `feb650b77844847de5f2c54c77c2827675defc334fba397610ae27f6bb95e4c2`, revision `eedda6e3edcde40c03c68a93f19f25c6d26236816bd3bc8d540f997c825a5ee8`, transcript `205b0c35de3f702826bc219fe3b1a62a6a8ed91632f8aaaf9c28da848440e983`, five attempts, and 318 draws.
- Capsule/Virus goldens are snapshot `2f30a3fd5c03bb61f9ed6e80a440355a68f12c4e2e6c7020967dc23928d978e7`, transcript `fee1984d5dc9eb6efe7fed7841336094905dd1ed08787826d47b4653d27c707f`, revision `667940e12949c463452c08de59632541f5356d498d4560dec5ab814ef9df715d`, and authoritative facts `cae08629b9c40a64889db544dd92bf2c6e138025e1112ab05ee8ba6a3406a64b`; they prove deterministic convergence without adding or changing a core primitive.

### Platform and adapter verification

- Lifecycle coverage proves cancellation-safe FIFO activation, recovery, mount, ready, suspend, resume, unload, replacement, atomic host takeover, failed-load rollback with complete equality, post-commit abort compensation, repeated disposal, and one active canvas owner.
- Pixi smoke scenarios render complete snapshots, consume events, resize, exercise full/accelerated/skipped/immediate Capsule convergence, switch Plain/Contrast v4 resources, resynchronize, and dispose without changing authoritative hashes.
- Input and accessibility coverage proves keyboard/gamepad/labeled controls create commands rather than direct state mutations, non-color glyphs and an accessible board description remain available, and axe-core 4.12.1 reports zero WCAG A/AA violations, with one indeterminate overlap-contrast check.
- Persistence coverage proves exact package locks, scheduler/RNG state, aggregate grounded-lock/scheduler payload validation, hostile save/replay revalidation, deterministic convergence, exact Capsule replay/save reopening, cross-tab record ownership, repository repair, missing/corrupt dependency recovery, and offline launch plus save.
- Package coverage rejects corruption, truncation, traversal, normalized/case collisions, quota and decompression excess, image/type violations, missing/incompatible/unapproved dependencies, stale/interrupted confirmation, and invalid upgrades while preserving the prior activation. Browser proof covers all five routes with one canvas and no errors; the library game grid responds at 5/3/2/1 columns.

### Architectural fitness checks

- Static dependency checks reject app imports from packages, forbidden framework imports in `packages/core`, and package-format imports of platform/core source.
- Package-local checks are aggregated by the root workspace.
- The [demo suite](demos.md) acts as falsification rather than showcase: Disk Flipping proves captures/turns, Falling Blocks proves tick/RNG/replay behavior, Micro Tactics proves topology/projection separation, Match Three proves cascades/shuffles plus event-driven animation independence, Capsule/Virus proves convergence through the same core primitives, and the G7 fixture proves the supported format seam out of tree.
- G7 verification passed boundary 25/66, rules digest 6/7, package-format 74/251, core 92/3,689, and web 566/5,748; all five built-in routes rendered one canvas with no browser errors and the production build passed.

## `wedeep-farm` pattern decisions

Meshwork uses `wedeep-farm` as a source of proven repository organization patterns, not as a product template.

### Adopted

- A private Bun root workspace with `apps/*` deployable composition roots and `packages/*` reusable units.
- Bun-owned installation, lockfile, scripts, tests, and package-local commands with one root aggregate `check`.
- The rule that packages never depend on apps.
- Feature-local Quasar frontend organization, with global/shared areas kept narrow.
- No server-side repository pattern is adopted at G7; any optional G8/G9 architecture remains planning only in the [unfinished roadmap](roadmap-future.md).

### Optional only after demonstrated need

- Any server application and Elysia/Eden integration.
- Shared UI packages.
- Additional reusable packages beyond `@meshwork/core` and `@meshwork/package-format`.
- Database, object-storage, background-job, and deployment topology decisions.
- Restricted rules-runtime infrastructure.

### Rejected for Meshwork's present direction

- Copying `wedeep-farm`'s databases or persistence choices before Meshwork has matching requirements.
- Copying its multi-app product topology merely to mirror repository shape.
- Copying deployment-time frontend artifact copying or server bundling conventions without a selected deployment need.
- Creating shared UI for a single frontend consumer.
- Treating its server-oriented boundaries as dependencies of local deterministic play.

These choices keep the useful structural discipline while preserving Meshwork's defining boundary: deterministic framework first, local-first platform second, optional remote services only when a concrete capability demands them.
