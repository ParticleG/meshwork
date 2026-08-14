# Meshwork Platform

## Status and scope

This document defines the planned Meshwork platform product. The repository currently contains only a fresh Quasar scaffold; the routes, stores, `GameHost`, PixiJS adapter, package library, persistence layer, developer tools, and server described here are target architecture, not implemented behavior.

Read this document with:

- [Architecture](./architecture.md) for workspace boundaries, dependency direction, and deterministic-core invariants.
- [Package system](./package-system.md) for archive format, validation, trust tiers, locking, and activation.
- [Demos](./demos.md) for the product scenarios that prove platform behavior.
- [Roadmap](./roadmap.md) for implementation order and exit gates.
- [Documentation index](./README.md) for status and reading order.

The platform is the user-facing product built on Meshwork's framework. Framework packages define deterministic simulation contracts. `apps/platform-web` owns product policy: discovery, installation, trust decisions, local persistence, routes, Quasar state, error presentation, and renderer composition. The optional `apps/platform-server` owns accepted remote capabilities. Product code may depend on framework packages; framework packages must not depend on either app.

## Product principles

1. **Local first.** Installing local packages, browsing the local library, playing, saving, and replaying must work without an account or reachable server.
2. **Deterministic at the center.** Core receives validated commands and logical ticks, owns state and seeded random number generation, and emits authoritative transitions and domain events.
3. **Presentation is replaceable.** PixiJS is the first adapter, not part of the simulation contract. Canvas timing, interpolation, animation completion, device input, and projection never decide game rules.
4. **Explicit trust.** The platform explains package origin, digest, requested capabilities, validation results, and activation status. It never presents a hash or signature as proof of safety.
5. **Recoverable operations.** Installation and save writes are atomic. Invalid packages do not replace an active version, and failures leave a clear retry, removal, or rollback path.
6. **A server must earn its existence.** Elysia is added only for an accepted remote feature; offline paths remain independent of it.

## Local-first user journeys

### First launch

1. The application opens the local library without performing a blocking network request.
2. It initializes local metadata and checks supported local storage capabilities.
3. If no game is installed, it offers bundled first-party demos and a local `.nmesh` import action.
4. Network-backed discovery appears only when a registry capability has been added and the user chooses it.
5. Storage or migration failures open a recoverable error view rather than leaving an indefinite loading screen.

### Install a local package

1. The user chooses a local `.nmesh` archive or drops it onto the install surface.
2. The platform stages the bytes, validates archive shape and manifest schemas, normalizes paths, enforces quotas, verifies every file digest, and resolves an exact dependency lock graph.
3. The review step shows artifact type, package identity and version, archive digest, source, dependencies, compatibility, resources, and trust tier.
4. The user confirms installation. Validation alone never silently grants trust.
5. The platform atomically activates the complete locked graph. Any failure discards staging and preserves the previously active package set.
6. The library reports the result and offers technical details that can be copied without exposing private content unnecessarily.

Detailed archive and trust requirements belong to the [package-system design](./package-system.md), not to framework APIs.

### Launch and play

1. The user selects a game and, when available, a compatible resource pack.
2. The platform resolves exact installed digests and validates launch compatibility before creating a host.
3. `GameHost` loads the definition and approved rules adapter, creates the deterministic core session, then mounts the Pixi canvas island.
4. Device input is mapped into semantic commands. Only validated commands and logical ticks enter core.
5. Core transitions update the session; domain events feed presentation effects and replay recording.
6. Leaving the route prompts only when local state has uncommitted changes. Teardown always releases renderer, input, resource, and subscription ownership.

Changing a resource pack must not change the simulation hash. Changing between orthographic and isometric projection must not change topology or state. Logical topology is `square | hex | graph`; projection is presentation only.

### Save, resume, and replay

- A platform-created local save pins the exact activation lock, the rules approval tuple and resulting `implementationId`/`implementationDigest`, `coreSemanticsVersion`, trusted initial game/rules definitions, complete seeded RNG state, the full ordered validated command/logical-tick transcript, and optional state checkpoints with integrity metadata. Resource identities may also be recorded for visual fidelity, but never decide simulation results.
- Every save or replay read is treated as untrusted input, including records read from local storage. Import first copies hostile bytes into isolated staging; it performs bounded decoding, rejects duplicate or unknown fields under strict runtime schemas, and enforces byte, nesting, collection, transcript-length, checkpoint-count, and decoded-resource quotas before anything can become visible or launchable.
- Resume and replay re-resolve the exact lock and recheck every logical `packageDigest` and exact-byte `archiveDigest`, current trust policy, and the immutable rules approval tuple `{rulesPackageDigest, rulesContract, apiVersion, coreSemanticsVersion}`. The approved record must still select the pinned `implementationId`, `implementationDigest`, and command/configuration/state/event schemas. A near SemVer, newly trusted artifact, identifier-only implementation match, or different archive is never substituted silently.
- Verification constructs a fresh deterministic session from trusted installed initial definitions and replays the entire validated command/tick transcript under the pinned `coreSemanticsVersion`. Only after schema validation, command acceptance, checkpoint/hash comparisons, and final-state convergence may a checkpoint be accepted as a resume optimization; imported state is never itself authoritative.
- A local snapshot that lacks a verifiable full transcript, exact retained definitions, approval identity, or compatible core semantics remains quarantined/unverified with an explicit inspect, remove, or recover-exact-dependencies action. It does not silently load. `coreSemanticsVersion` plus conformance evidence governs reproducibility; the design does not assume a retained core binary digest.
- Replay playback is independent of wall-clock and render cadence. Playback speed changes presentation scheduling only. Export and import remain explicit local actions, and verification uses installed content-addressed records while offline; an optional registry may retrieve a missing exact digest but is never required for records whose dependencies are retained locally.
- Any future online service treats uploaded saves, replays, checkpoints, hashes, and snapshots as hostile data. An authoritative server accepts only validated client commands for its own session and never accepts client-provided state as authority.

### Offline return

When the device is offline, installed packages, local saves, and local replays remain usable. Registry search, publishing, cloud sync, shared replay links, and multiplayer may show an offline state if those modules exist. Their failure must not block application startup, library browsing, settings, package import, or local play.

## Web application organization

The immediate composition root is `apps/platform-web` in the Bun workspace. Features remain local to the Quasar app until reuse is demonstrated.

A planned feature-oriented shape is:

```text
apps/platform-web/
  src/
    boot/                 # App-scoped adapters and startup wiring
    layouts/              # Shells; no simulation ownership
    pages/                # Filename-defined thin route wrappers
    router/               # Router setup and guards only
    features/
      library/            # Installed games, resources, package details
      installer/          # Import, validation review, activation result
      play/               # GameHost composition and play chrome
      saves/              # Save list, resume, import/export
      replays/            # Replay list, playback, import/export
      settings/           # Input, accessibility, storage, diagnostics policy
      developer-tools/    # Opt-in inspection and deterministic diagnostics
      registry/           # Deferred remote discovery/publishing UI
      account/            # Deferred account/cloud UI
      multiplayer/        # Deferred remote-session UI
    stores/               # Thin cross-feature Pinia coordination stores
    platform/             # Local persistence, package repository, policy services
    renderer/pixi/        # Internal first adapter until extraction is justified
```

This is a target organization, not a statement that these directories exist. The scaffold's filename-based routing remains authoritative: each file under `src/pages` defines a route and is only a thin wrapper that delegates to a feature-owned workflow. Feature modules own workflow components, composables, route-facing metadata, and feature-local services. `src/router` owns router construction, integration, and guards only; it does not duplicate the filename-derived route table or absorb feature workflows. Shared code moves upward only after multiple real consumers prove the seam.

### Planned routes

| Route                     | Feature                                        | Offline | Ownership                           |
| ------------------------- | ---------------------------------------------- | ------: | ----------------------------------- |
| `/`                       | Home/recent activity                           |     Yes | Product navigation only             |
| `/library`                | Installed games and resource packs             |     Yes | Local package repository            |
| `/library/:packageId`     | Package details, versions, trust, dependencies |     Yes | Package policy and metadata         |
| `/install`                | Local import and staged review                 |     Yes | Installer transaction               |
| `/play/:gameId`           | Active game host and Pixi canvas               |     Yes | Route-scoped `GameHost`             |
| `/saves`                  | Local save management                          |     Yes | Local save repository               |
| `/replays`                | Local replay management                        |     Yes | Local replay repository             |
| `/replays/:replayId`      | Deterministic replay player                    |     Yes | Route-scoped replay host            |
| `/settings`               | Input, accessibility, storage, diagnostics     |     Yes | User preference stores/services     |
| `/developer`              | Opt-in developer tools                         |     Yes | Diagnostic projections only         |
| `/registry`               | Deferred remote package discovery              |      No | Registry client, when accepted      |
| `/account`                | Deferred account and cloud status              |  Partly | Account/cloud client, when accepted |
| `/multiplayer/:sessionId` | Deferred authoritative session                 |      No | Multiplayer client, when accepted   |

Route paths are generated from the thin `src/pages` wrappers; the table above describes their intended public shape rather than a second hand-maintained route configuration. Router setup and guards may verify local identifiers, installed digests, compatibility, and unsaved-session navigation. They must not create core sessions or Pixi applications. After navigation succeeds, the feature workflow reached through the page wrapper owns host creation, and route disposal owns teardown.

## Quasar and Pinia ownership

Quasar owns the application shell, routing integration, dialogs, notifications, accessibility affordances, responsive layout, and product-level interaction patterns. Pinia exposes reactive product state that multiple Vue surfaces need. Neither becomes a second simulation engine.

### Appropriate Pinia state

- library filters, sort order, selected package, and installation progress summaries;
- route-level launch status and the serializable identity of the active session;
- save/replay catalog metadata and user-facing operation status;
- settings such as input bindings, volume, reduced motion, projection preference, and diagnostic opt-in;
- account, connectivity, registry, sync, and multiplayer connection summaries only after those features exist;
- normalized, serializable error notices and recovery actions.

### State that Pinia must not own

- authoritative game state, command queues, logical clocks, RNG, or replay execution;
- PixiJS `Application`, containers, textures, sprites, event objects, ticker callbacks, or GPU resources;
- core engine objects, rule implementations, package archive bytes, open storage transactions, sockets, workers, or abort controllers;
- animation progress used to decide whether simulation may advance.

`GameHost` and platform services own these imperative resources. Stores may hold stable IDs, immutable snapshots or summaries, and commands that delegate to services. Vue components render store projections and call host-facing actions; they do not mutate core snapshots.

## `GameHost` lifecycle

`GameHost` is a planned platform composition service, not a new framework API. It binds one resolved package graph, one core session, one renderer adapter, input mapping, replay/save integration, and product diagnostics.

### Lifecycle states

```text
idle -> resolving -> loading -> ready -> running <-> paused
                                      |          |
                                      v          v
                                    failed     stopping -> stopped
```

A generation token or equivalent ownership check prevents a late asynchronous completion from an earlier load from attaching to a newer route session.

### Create and load

1. Accept only a platform-produced launch descriptor containing the exact activation lock (`packageDigest` and `archiveDigest` identities), chosen resources, projection, requested mode, and the complete rules tuple `{rulesPackageDigest, rulesContract, apiVersion, coreSemanticsVersion}`.
2. Resolve installed bytes through the package repository; do not let the renderer or rules implementation fetch arbitrary URLs. Revalidate the lock, content, current trust decision, and compatibility before constructing executable objects.
3. Resolve the tuple through the immutable platform approval table. It must select exactly the pinned `implementationId`, `implementationDigest`, and strict command/configuration/state/event schemas; package data cannot select or override a module, schema, or implementation identity.
4. Load only the corresponding reviewed first-party static rules module. Its import graph must be browser-free and free of ambient DOM, network, storage, filesystem, process, environment, clock, and unseeded-random authority.
5. Create an abort scope and resource ledger for the generation. Pass rules only copied, validated, and frozen deterministic data and narrow frozen capabilities; never pass browser globals, mutable host objects, service handles, renderer objects, or ambient authority.
6. Decode bounded resources and construct the core session only after the approved schemas validate the definition/rules inputs. Exact implementation behavior is pinned by `implementationDigest`; core reproducibility is governed by the approved `coreSemanticsVersion` and conformance evidence, not a presumed retained core binary.
7. Construct the Pixi adapter only after a canvas mount element exists, then attach input and resize services after the adapter is ready.
8. Publish a serializable ready summary to Pinia. A failure transitions once to `failed` and releases every partially acquired resource.

### Run and pause

- `start` begins presentation frames and, for tick-driven games, maps platform scheduling to explicit logical-tick commands according to the session mode.
- `pause` stops local command/tick production and presentation advancement without rewriting authoritative state.
- Browser visibility loss, route overlays, and user pause are distinct reasons. The host resumes only when all active pause reasons clear.
- Multiplayer pause policy is server-defined; hiding a client never pauses an authoritative server session.

### Stop and dispose

Teardown is idempotent and follows ownership in reverse order:

1. reject new input and cancel pending loads;
2. flush or explicitly discard pending local save/replay writes according to the navigation decision;
3. unsubscribe from core events and platform observers;
4. detach pointer, keyboard, gamepad, resize, visibility, and ticker handlers;
5. destroy scene objects and release adapter-owned textures/resources;
6. destroy the Pixi application and remove its canvas;
7. release decoded asset references and the core session;
8. clear only matching session summaries from stores.

Hot reload, navigation, failed loads, and retry must not leave duplicate canvases, tickers, listeners, or sessions.

## PixiJS canvas island

PixiJS 8.19 is the planned first presentation adapter. Vue owns the page and a single mount element; Pixi owns the canvas subtree and scene graph beneath that element. Vue must not reconcile Pixi display objects, and Pixi must not write application navigation or dialog DOM.

### Scene composition

The adapter should separate stable layers such as board/background, entities, effects, overlays, and debug visuals. It consumes immutable core snapshots and ordered domain events. Snapshot rendering establishes truth; event-driven effects provide transient presentation. If an animation is skipped, interrupted, or reduced for accessibility, the next snapshot still renders correctly.

### Input path

```text
device event
  -> platform input binding
  -> canvas/viewport coordinate normalization
  -> projection hit test
  -> semantic intent
  -> command construction
  -> core validation and transition
```

Pointer coordinates are transformed using canvas bounds, device pixel ratio, camera transform, and the selected projection. Keyboard and gamepad bindings produce the same semantic intents where applicable. Repeat rate, gestures, focus, and accessibility controls are product policy. Core receives no DOM/Pixi event and remains the authority that accepts or rejects a command.

### Topology and projection

The renderer asks framework geometry/topology contracts about logical cells and adjacency rather than inferring rules from pixels. `square | hex | graph` describes logical topology. Orthographic/isometric describes how logical positions are projected. Switching projection rebuilds or updates view transforms and hit testing only; it does not rewrite adjacency, commands, saves, or replay data.

### Frame and tick handling

Pixi's ticker supplies presentation time for interpolation and effects. It is not the logical clock. Tick-driven simulations receive explicit logical ticks from a scheduler whose emitted tick sequence is recordable and reproducible. Long frames may change how many presentation frames are shown, never the authoritative ordering of ticks and commands. Replay playback can render zero, one, or many frames between authoritative steps without changing the result.

### Resize and density

A route-scoped resize observer updates renderer dimensions and camera framing. Resolution changes account for device pixel ratio within configured GPU limits. Layout changes do not enter core. The adapter preserves a stable logical viewport policy so that resizing does not alter input meaning unexpectedly.

### Resource handling

- Resources come only from the validated, resolved package graph or bundled first-party assets.
- The platform verifies paths, types, quotas, and digests before the adapter sees resource handles.
- Initial support is bounded PNG/WebP plus validated JSON; executable UI, HTML, SVG, CSS, shaders, fonts, video, nested archives, and external URLs are forbidden by MVP package policy.
- A resource cache keys immutable content by digest, not by mutable package path alone.
- Reference ownership is explicit. A host releases its references; shared cache entries are evicted only when unused and policy allows.
- Decode or GPU-upload failure identifies the affected resource and permits retry, alternate compatible resource selection, or return to the library. It never changes simulation state.
- Context loss should suspend rendering, attempt adapter reconstruction from authoritative snapshots and cached validated resources, and present a recoverable error if restoration fails.

## Production browser policy

Production delivery treats the browser application as a fixed, self-contained build. The build may bundle Quasar, Vue, Pinia, PixiJS, and reviewed first-party rules modules into same-origin JavaScript; no MVP feature requires runtime code generation, inline script, a blob/data script URL, or a package-provided worker.

The deployed Content Security Policy is verified against built SPA and PWA artifacts and includes, at minimum:

- `default-src 'self'` as the fallback for every unspecified resource class;
- `script-src 'self'` with no `'unsafe-eval'`, `'unsafe-inline'`, `blob:`, or `data:` script source;
- `worker-src 'self'` only, scoped to reviewed same-origin application/service workers; package content cannot create workers, and blob workers are forbidden;
- `connect-src 'self'` for the offline/static deployment, widened only to named accepted registry/account/multiplayer origins when those deferred capabilities exist;
- `img-src 'self' blob:` only. A `blob:` URL is created solely from a package image whose bytes, digest, declared type, decoded type, dimensions, and quota were validated, is passed only to the image/texture pipeline, and is revoked when its owning resource is released. `blob:` is not allowed for scripts or workers, and `data:` images are not required;
- `style-src 'self' 'unsafe-inline'` for Quasar's tested runtime style attributes, with the exception limited to styles and no package-controlled value allowed to enter a style sink;
- `font-src 'self'` and `media-src 'none'` for the MVP;
- `object-src 'none'`, `base-uri 'none'`, `frame-src 'none'`, `frame-ancestors 'none'`, and `form-action 'self'`; embedding or framing requires a later explicit threat model and policy change.

Package names, descriptions, localization strings, diagnostics, and other package-controlled text are rendered through Vue text interpolation or explicit text nodes. They are never passed to `v-html`, `innerHTML`, script sinks, CSS injection, or URL construction. Trusted Types are enforced where supported with `require-trusted-types-for 'script'` and a narrowly named application policy; unsupported browsers still rely on the same no-HTML rendering rule and CSP.

Release verification serves the built SPA and installed PWA path through the production-equivalent host, captures effective response headers for the document, scripts, workers, and immutable assets, and fails when the CSP is absent or weakened, a required asset violates it, or a build emits inline/eval/blob/data executable code. Pixi renders through its same-origin bundled module and canvas/WebGL APIs, so this policy does not require relaxing `script-src`.

## Package library and installation UX

The library is a product projection over installed and staged package metadata. It distinguishes games, rules packages, and resource packages, shows exact active versions/digests, and explains dependency relationships without exposing internal storage layout.

### Library capabilities

- filter by artifact type, compatibility, source, trust tier, and installed status;
- show game-to-rules/resource composition and exact locked dependencies;
- select compatible resource packs without modifying game rules;
- inspect manifest facts, archive digest, per-file verification status, provenance/signature information, and storage use;
- retain multiple exact versions when saves or replays pin them;
- prevent removal while referenced, or offer an explicit operation that lists affected local records before confirmation;
- import/export local archives without requiring the optional registry.

### Trust presentation

Trust is a platform decision based on artifact class, provenance, supported capabilities, validation, and user/admin policy. UX must distinguish:

- **Integrity:** the bytes match recorded digests.
- **Provenance:** a valid signature chains to a recognized key, when signatures exist.
- **Review status:** a specific digest was reviewed under a stated policy.
- **Capability safety:** MVP declarative packages cannot execute code, but still face schema and resource limits.

A green digest check must not be labeled “safe.” A changed digest is a different artifact even if name and SemVer are unchanged. User JS/TS/Wasm, dynamic module URLs, npm/Bun installation, and package lifecycle hooks are forbidden for MVP packages.

### Error model

Errors use stable categories and actionable stages, for example: unreadable archive, invalid path, quota exceeded, manifest/schema mismatch, digest mismatch, incompatible format/API/core semantics, dependency conflict, missing exact dependency, disallowed content, storage failure, activation failure, and launch failure.

The primary message states what failed and whether the prior installation remains active. Details include package identity, stage, stable error code, and safe diagnostic context. Actions are bounded to retry, choose another file, inspect details, remove staging, restore/select an installed version, or return to the library. The UI must not recommend bypassing validation.

## Local persistence and offline behavior

Persistence is hidden behind platform-owned repositories so routes and stores do not depend on a particular browser database. IndexedDB is the likely browser implementation for archive blobs, locks, saves, replays, and catalogs; small preferences may use a simpler key/value facility. The choice remains an app concern and must not leak into `packages/core`.

### Data classes

| Data                    | Identity/consistency                                                                                                     | Offline rule                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| Installed archive       | Distinct logical `packageDigest` and exact-byte `archiveDigest`                                                          | Must remain launchable while retained                 |
| Activation graph        | Atomic exact digest lock                                                                                                 | Failed update preserves prior graph                   |
| Save                    | Stable local ID plus exact lock, rules approval/implementation identity, core-semantics version, and verified transcript | Local write/read never requires server                |
| Replay                  | Stable local ID plus the same pinned identities, trusted initial definitions, and command/tick transcript                | Playback never requires server                        |
| Preferences             | Versioned local record                                                                                                   | Defaults recover from corruption                      |
| Derived catalog/cache   | Rebuildable                                                                                                              | May be cleared without losing authoritative user data |
| Cloud/registry metadata | Remote cache with freshness state                                                                                        | Absence must not block local paths                    |

Writes use staged records or transactions and become visible only after all required blobs and metadata commit. Migrations are versioned, resumable where practical, and preserve originals until successful completion. Storage quota handling reports estimated requirements and identifies safe-to-remove derived data before suggesting deletion of user-owned saves or replays.

A service worker or PWA cache, if introduced, caches the application shell and immutable assets. It is not the source of truth for installed package graphs or saves. Updates must not strand an active session: a newly downloaded shell becomes active at a deliberate reload boundary.

### Cloud coexistence

When cloud saves are accepted, local saves remain primary usable records. Synchronization maintains explicit local and remote revisions, detects conflicts, and never overwrites divergent progress solely by timestamp. Users can keep both, choose one, or inspect metadata. Signing out or losing connectivity does not delete local data. Server deletion and local deletion are separately confirmed operations.

## Observability and developer tools

Observability is split between user-safe diagnostics and opt-in developer detail. It must not become an authoritative input.

### Local diagnostic events

The platform may record bounded structured events for:

- package validation and activation stages with duration and stable error code;
- host lifecycle transitions and cleanup counts;
- core command/tick acceptance summaries and simulation hashes;
- replay divergence checkpoints;
- renderer frame timing, dropped presentation frames, resource-cache use, context loss, and restoration;
- persistence migrations, quota estimates, transaction outcomes, and sync status;
- optional server request/session correlation after a backend exists.

Default logs avoid archive contents, save contents, auth tokens, raw user paths, and personal identifiers. Exported diagnostics state exactly what is included and allow review before sharing. Retention is bounded and clearable.

### Planned developer tools

- inspect the resolved exact package graph and trust facts;
- view read-only authoritative snapshots and ordered domain events;
- pause/step local logical ticks through `GameHost` controls;
- display simulation and replay checkpoint hashes;
- overlay logical coordinates, `square | hex | graph` neighbors, hit regions, and projection transforms;
- inspect renderer/resource ownership and detect leaked listeners or canvases across host generations;
- emulate offline mode and storage pressure at platform service boundaries;
- export a deterministic reproduction bundle subject to package and privacy policy.

Tools issue the same validated commands as normal product paths. They do not mutate core internals, RNG, or state objects directly. Debug overlays belong to the adapter and never enter saves or hashes.

## Exact backend trigger

`apps/platform-server` must not be created merely for architectural symmetry, core execution, local package import, the offline library, local saves, or local replays. Add the Elysia app only when at least one of these remote capabilities is accepted into a delivery gate with named requirements and an end-to-end owner:

1. **Package registry or publishing:** remote discovery, immutable archive distribution, publisher identity, moderation, or revocation.
2. **Accounts and cloud saves:** authenticated cross-device persistence and explicit conflict handling.
3. **Replay sharing:** durable uploaded replay objects, access policy, and share links.
4. **Authoritative multiplayer:** server-owned sessions that validate commands and advance approved deterministic rules.

“May need a backend later,” telemetry alone, or a desire to share types is not a trigger. The accepted capability must define data retention, authentication/authorization, abuse controls, availability expectations, deletion/export behavior, and its offline degradation path before implementation starts.

## Planned Elysia server architecture

When triggered, the optional server becomes another Bun workspace app:

```text
apps/platform-server/
  src/
    app.ts                 # Side-effect-free Elysia composition; exports app and type
    index.ts               # Executable process entry; config, listen, shutdown
    runtime/               # Lifecycle-owned DB, object store, clocks, workers, shutdown
    modules/
      health/              # Readiness/liveness only
      registry/            # Deferred package metadata/publishing/download policy
      auth/                # Added only with an account-requiring capability
      cloud-saves/         # Deferred revision and conflict APIs
      replays/             # Deferred upload/share/access policy
      multiplayer/         # Deferred authoritative session transport/runtime
```

This is a planned organization, not an existing app.

### Composition and lifecycle

- `app.ts` constructs the Elysia route tree without listening, opening databases, starting timers, or spawning workers. Tests and type consumers can import it without process side effects.
- `index.ts` validates environment/configuration, creates runtime resources, composes the app, starts listening, and coordinates signal-driven graceful shutdown.
- `runtime/` owns PostgreSQL pools, optional object-storage clients, session supervisors, background jobs, and disposal. Resources are created once per process and injected explicitly.
- `modules/` are feature slices containing routes, request/response schemas, authorization policy, and services. A module does not reach into another module's tables or runtime objects without an explicit service contract.
- PostgreSQL holds metadata and canonical records when required. Object storage holds immutable archives or large replay objects only when requirements justify it. Redis is not added by default.

### Eden contract

The server exports its composed app type from the side-effect-free composition, conventionally `export type App = typeof app`. `apps/platform-web` may use Eden Treaty as a type-safe client through a type-only workspace dependency or generated contract path that cannot execute server startup code in the browser bundle.

The Eden type describes transport endpoints; it is not a shared domain model dumping ground. Durable schemas and deterministic framework contracts remain in appropriately owned `@meshwork/*` packages only after a real second consumer proves extraction. Every server boundary still performs runtime validation and authorization; TypeScript inference is not input validation. Network failures and version skew must map to explicit platform errors, and local features must not require construction of an Eden client.

## Remote module responsibilities

### Registry and publishing

The registry owns searchable metadata, immutable archive-digest records, publisher identity, publication state, review/revocation facts, and authorized upload/download policy. Archive bytes may live in object storage behind digest verification. The web app downloads to staging and runs the same local validation and atomic activation pipeline as a file import. Registry approval does not bypass local policy.

### Accounts and cloud saves

The account module authenticates principals and sessions. Cloud saves store encrypted-transport canonical revisions, exact package locks, rules approval/implementation identities, `coreSemanticsVersion`, ownership, conflict ancestry, quotas, and deletion/export state. The server does not turn cloud availability into a prerequisite for local saving or resuming, and stored client checkpoints never become authoritative multiplayer state.

### Replay sharing

The replay module validates metadata, size, referenced identities, ownership/visibility, and immutable content digest before publishing a share reference. Playback remains a client/core operation for supported exact rules. Public ingestion needs abuse controls and must not execute package-provided code.

### Authoritative multiplayer

The multiplayer module owns matchmaking/session admission if required, immutable approved rules tuple and exact `implementationDigest` selection, authoritative core instances, command sequencing, logical ticks, reconnect windows, server-produced snapshots/deltas, and result records. Clients send intents/commands, never authoritative state. The server rejects commands that fail schema, identity, sequence, permission, timing, or core validation and never imports a client save, checkpoint, replay snapshot, or hash as session state.

The server runs only reviewed, deployed static rules implementations selected by `{rulesPackageDigest, rulesContract, apiVersion, coreSemanticsVersion}` through an immutable approval record containing the exact `implementationDigest` and accepted schemas. It does not download and execute arbitrary registry code. Hostile clients are trust tier five: client simulation may predict presentation, but cannot commit outcomes.
Before the server may execute a ruleset, that reviewed browser-free implementation is moved from app-local ownership into one runtime-neutral first-party rules workspace consumed by both `platform-web` and `platform-server`. The move is a clean cutover: both hosts resolve the same approval tuple, schemas, and `implementationDigest`; neither host keeps a private copy, and the shared rules package imports no Vue, PixiJS, Elysia, transport, storage, clock, or ambient authority. Server-side authoritative multiplayer is blocked until this migration and cross-host replay proof pass.

## Authoritative server boundary

For multiplayer, authority ends at deterministic server state and its signed or authenticated session messages:

- **Server authoritative:** session membership, chosen exact rules/core semantics, initial seed, accepted command order, logical tick order, state transitions, domain outcomes, and final result.
- **Client-owned presentation:** local input capture, prediction, interpolation, animation, audio, camera, orthographic/isometric projection, resource skin, and latency display.
- **Client proposals:** commands tagged with session/player identity and sequence information. They are untrusted until accepted.
- **Reconciliation:** server snapshots or hashes confirm authoritative progress. A client discards or reapplies prediction from the last confirmed point without asking the server to accept client state.
- **Reconnect:** the server supplies a confirmed snapshot and subsequent ordered events/commands under a bounded retention policy. A local replay of the confirmed stream must converge to the same hash.

Wall clocks may enforce server transport/session policy, such as deadlines, but rules advance through explicit accepted commands and logical ticks. Pixi animation completion can never acknowledge or gate an authoritative transition.

## Deployment evolution

### Stage 0: static local-first web app

Deploy `apps/platform-web` as static assets or a PWA-capable shell. All packages, saves, and replays are local. There is no server configuration, account prompt, or required network dependency. This is the default through the minimum offline platform gate.

### Stage 1: one remote HTTP capability

After an exact backend trigger is accepted, deploy `apps/platform-server` as a separate Bun/Elysia process. Keep web and server independently deployable. Configure the remote base URL as an optional capability, use same-origin routing where operationally convenient, and preserve a fully functional offline/local mode when it is absent.

### Stage 2: durable remote storage

Add managed PostgreSQL only for the accepted capability's canonical metadata/records. Add object storage only for immutable archives or large replay payloads that require it. Apply migrations as an explicit deployment step, expose readiness distinct from liveness, back up canonical data, and verify restore procedures. Do not introduce Redis without a measured coordination or performance requirement.

### Stage 3: authoritative sessions

Deploy multiplayer session runtimes with bounded resource ownership, graceful draining, reconnect policy, deterministic build/ruleset pinning, and region/capacity observability. Horizontal scaling requires explicit session routing or placement; stateless HTTP assumptions must not split one authoritative session across workers. Protocol and deployment versions reject incompatible clients clearly.

At every stage, static/offline product paths remain independently operable, remote modules are capability-gated, and a server outage degrades only the remote features that justified the server.

## Platform acceptance invariants

The platform design is satisfied only when implementation evidence demonstrates that:

- framework packages expose deterministic APIs without product policy, Vue, Quasar, Pixi, DOM, Elysia, or storage dependencies;
- `apps/platform-web` owns installation, trust, caching, saves/replays, routes, error UX, and renderer composition;
- Pinia holds serializable product projections, not core or Pixi internals;
- `GameHost` creates and disposes exactly one owned session/canvas generation across success, failure, retry, and navigation;
- the same authoritative scenario hash survives resource-pack changes, render-cadence changes, and orthographic/isometric projection changes;
- installed packages, local saves, and local replay playback work with the server absent or unreachable;
- invalid installation leaves the previous active graph intact and gives a specific recovery action;
- Elysia remains absent until an exact remote trigger is accepted, and documentation labels its app/modules as planned until implemented;
- authoritative multiplayer, if added, accepts client commands rather than client state and runs only the exact static implementation and schemas selected by an approved immutable rules tuple.
