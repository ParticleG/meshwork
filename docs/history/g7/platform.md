# Meshwork Platform

## Status and scope

G0–G7 are closed; G8/G9 remain optional and uncommitted. The current offline product includes post-G7 usability corrections without adding a server, registry, interpreter, or executable package code. Its 22-coordinate catalog retains the original 18 exactly and adds Falling Blocks game/rules 0.2.0 with Plain/Contrast resources 0.5.0. The enhanced game uses the independent `@meshwork/rules-falling-blocks/v2` approval; old exact locks and records retain v1. Capsule/Virus still uses `meshwork.rules.capsule-virus.g6` at `sha256:ef03df639cf7bf3a1382e347126967c10c89e5800caa5924c6538c438607432b`, with lock `sha256:3cdf663473296e8992335b91cedf7011dae5dcca0b270dd9ac6918087a552b03`. G7 extracted only runtime-neutral format mechanics to `packages/package-format`; all package/record policy remains app-owned.

Read this document with:

- [Architecture](./architecture.md) for workspace boundaries, dependency direction, and deterministic-core invariants.
- [Package system](./package-system.md) for archive format, validation, trust tiers, locking, and activation.
- [Demos](./demos.md) for the product scenarios that prove platform behavior.
- [Completed Roadmap](./roadmap.md) for G0–G7 implementation history and accepted exit-gate evidence.
- [Unfinished Roadmap](./roadmap-future.md) for optional, uncommitted G8/G9 planning only.
- [Documentation index](./README.md) for status and reading order.

The platform is the user-facing product built on Meshwork's framework. Framework packages define deterministic simulation contracts. `apps/platform-web` owns product policy: discovery, installation, trust decisions, local persistence, routes, Quasar state, error presentation, and renderer composition. No server application exists at G7. Product code may depend on framework packages; framework packages must not depend on either app.

## Product principles

1. **Local first.** Installing local packages, browsing the local library, playing, saving, and replaying must work without an account or reachable server.
2. **Deterministic at the center.** Core receives validated commands and logical ticks, owns state and seeded random number generation, and emits authoritative transitions and domain events.
3. **Presentation is replaceable.** PixiJS is the first adapter, not part of the simulation contract. Canvas timing, interpolation, animation completion, device input, and projection never decide game rules.
4. **Explicit trust.** The platform explains package origin, digest, requested capabilities, validation results, and activation status. It never presents a hash or signature as proof of safety.
5. **Recoverable operations.** Installation and save writes are atomic. Invalid packages do not replace an active version, and failures leave a clear retry, removal, or rollback path.
6. **A server must earn its existence.** Elysia is added only for an accepted remote feature; offline paths remain independent of it.

## Local-first user journeys

The journeys below are the current G7 local-first product contract. They use the supported `@meshwork/package-format@0.1.0` mechanics beneath app-owned policy services.

### First launch

1. The application opens the local library without performing a blocking network request.
2. It initializes local metadata and checks supported local storage capabilities.
3. If no game is installed, it offers bundled first-party demos and a local `.nmesh` import action.
4. Network-backed discovery does not exist at G7; its optional planning is confined to the unfinished roadmap.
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

1. The user selects Disk Flipping, Falling Blocks, Micro Tactics, Match Three, or Capsule/Virus and a compatible resource pack.
2. The platform resolves exact installed digests and performs semantic launch preflight before creating a host: game/rules/resource meanings, approval, schemas, topology, config, and resource-theme contract must agree.
3. `GameHost` loads the definition and exact approved static rules adapter, creates the deterministic session, then mounts one Pixi canvas island.
4. Pointer, keyboard, and gamepad input are normalized into semantic intents and commands. Only validated commands and logical ticks enter core.
5. Core transitions and authoritative queries update the session. Micro terrain, occupancy, effect, path, range, and target overlays derive from one immutable snapshot revision. Match swaps and Capsule movement, rotation, locking, clearing, severing, gravity waves, caps, and outcomes are decided entirely by rules; their ordered domain events are presentation facts rather than animation authority.
6. Leaving the route prompts only for uncommitted local changes. Teardown releases renderer, input, resource, animation, and subscription ownership.

Resource swaps atomically preflight and build a candidate presentation generation while preserving the session revision, RNG, scheduler, replay cursor, and command order. Orthographic/isometric remounts, Match full/accelerated/skipped animation, and Capsule full/accelerated/skipped/immediate convergence are presentation-only and preserve authoritative state bytes. A failed or aborted candidate leaves the prior canvas generation and active exact graph intact.

### Save, resume, and replay

- A platform-created local save pins the exact activation lock, the rules approval tuple and resulting `implementationId`/`implementationDigest`, `coreSemanticsVersion`, trusted initial game/rules definitions, complete seeded RNG state, the full ordered validated command/logical-tick transcript, and optional state checkpoints with integrity metadata. Resource identities may also be recorded for visual fidelity, but never decide simulation results.
- Every save or replay read is treated as untrusted input, including records read from local storage. Import first copies hostile bytes into isolated staging; it performs bounded decoding, rejects duplicate or unknown fields under strict runtime schemas, and enforces byte, nesting, collection, transcript-length, checkpoint-count, and decoded-resource quotas before anything can become visible or launchable.
- Resume and replay re-resolve the exact lock and recheck every logical `packageDigest` and exact-byte `archiveDigest`, current trust policy, and the immutable rules approval tuple `{rulesPackageDigest, rulesContract, apiVersion, coreSemanticsVersion}`. The approved record must still select the pinned `implementationId`, `implementationDigest`, and command/configuration/state/event schemas. A near SemVer, newly trusted artifact, identifier-only implementation match, or different archive is never substituted silently.
- Verification constructs a fresh deterministic session from trusted installed initial definitions and replays the entire validated command/tick transcript under the pinned `coreSemanticsVersion`. Only after schema validation, command acceptance, checkpoint/hash comparisons, and final-state convergence may a checkpoint be accepted as a resume optimization; imported state is never itself authoritative.
- A local snapshot that lacks a verifiable full transcript, exact retained definitions, approval identity, or compatible core semantics remains quarantined/unverified with an explicit inspect, remove, or recover-exact-dependencies action. It does not silently load. `coreSemanticsVersion` plus conformance evidence governs reproducibility; the design does not assume a retained core binary digest.
- `Resume save` opens the verified final session and permits further commands. `Open replay` first verifies the complete transcript, then creates a fresh session from the exact trusted initial definitions and automatically presents recorded inputs at a 500 ms cadence. Play/pause, restart, and progress are presentation controls, not video playback or a source of logical ticks. Replay remains read-only while playing, paused, and complete; hidden-page and renderer/resource suspension do not produce catch-up inputs.
- Match records created during event animation capture the accepted authoritative revision rather than transient display state; strict reopen reconstructs revision, score, moves, RNG position, and transcript from the exact pinned Match approval and retained local definitions.
- Capsule records created during convergence capture the accepted authoritative revision rather than transient display state; exact offline reopen reconstructs the session from the pinned Capsule lock, approval, trusted definitions, seeded RNG state, and complete command/logical-tick transcript.
- Any future online service treats uploaded saves, replays, checkpoints, hashes, and snapshots as hostile data. An authoritative server accepts only validated client commands for its own session and never accepts client-provided state as authority.

### Offline return

When the device is offline, installed packages, local saves, and local replays remain usable. Application startup, library browsing, settings, package import, and local play require no registry, account, cloud, replay-sharing, or multiplayer module.

The production worker precaches generated assets, shell-linked icons, and shipped root favicon/manifest files. Minified unquoted HTML attributes are supported; an uncached request still fails instead of receiving fabricated content. Production `frame-ancestors 'none'` is delivered as an HTTP header, not an ignored meta directive. The meta policy retains the other production restrictions, including the exact `vue meshwork-offline-worker` Trusted Types allowlist. Browser-extension policy failures do not justify widening that allowlist.

After rebuilding, allow `/sw.js` to update, then close all tabs for the preview origin and reopen it so the waiting worker can activate. Do not clear site data to update the shell: that would also remove local packages and records.

## Web application organization

The composition root is `apps/platform-web` in the Bun workspace. Reusable format mechanics now live in `packages/package-format`; features and presentation remain local to the Quasar app until reuse is demonstrated.

The current G7 product retains the G6 `src/rulesets/capsule-virus` route/host/play view, controls, accessible presentation, convergence modes, and theme-v4 selection while migrating format mechanics without changing platform behavior. The feature-oriented shape is:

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
      registry/           # Optional/uncommitted remote discovery/publishing UI
      account/            # Optional/uncommitted account/cloud UI
      multiplayer/        # Optional/uncommitted remote-session UI
    stores/               # Thin cross-feature Pinia coordination stores
    platform/             # Local persistence, package repository, policy services
    renderer/pixi/        # Current internal adapter; G7 found no second consumer
```

The library, installer, records, play, five rulesets, semantic input, renderer, and platform policy paths are current and app-owned at G7. `packages/package-format` owns only runtime-neutral format mechanics. Registry, account, multiplayer, public SDK, and extracted Pixi adapter areas remain optional and uncommitted. Filename-based routing remains authoritative: each file under `src/pages` defines a thin route wrapper delegating to a feature workflow; `src/router` owns construction and guards only.

### Current G0–G7 and optional routes

| Route                       | Feature                                                | Offline | Ownership                        |
| --------------------------- | ------------------------------------------------------ | ------: | -------------------------------- |
| `/#/`                       | Home/recent activity                                   |     Yes | Current product navigation       |
| `/#/play/disk-flipping`     | Package-aware Disk Flipping and Pixi canvas            |     Yes | Current G3 play workflow         |
| `/#/play/falling-blocks`    | Package-aware Falling Blocks and Pixi canvas           |     Yes | Current G3 play workflow         |
| `/#/play/micro-tactics`     | Package-aware Micro Tactics and Pixi canvas            |     Yes | Current G4 play workflow         |
| `/#/play/match-three`       | Package-aware Match Three and event-driven Pixi canvas |     Yes | Current G5 play workflow         |
| `/#/play/capsule-virus`     | Package-aware Capsule/Virus and convergent Pixi canvas |     Yes | Current G6 play workflow         |
| `/#/library`                | Installed games, rules, and resource packages          |     Yes | Current G4 package repository    |
| `/#/library/:packageDigest` | Exact package detail, dependencies, trust, and pins    |     Yes | Current G3 package policy        |
| `/#/install`                | Local import and staged review                         |     Yes | Current G3 installer transaction |
| `/#/records`                | Save and replay catalog                                |     Yes | Current G3 record repository     |
| `/#/records/view`           | Resume or deterministic replay                         |     Yes | Current G3 record workflow       |
| `/#/settings`               | Input, accessibility, storage, diagnostics             |     Yes | Planned preference services      |
| `/#/developer`              | Opt-in developer tools                                 |     Yes | Planned diagnostic projections   |
| `/#/registry`               | Optional remote package discovery                      |      No | Uncommitted G8 possibility       |
| `/#/account`                | Optional account and cloud status                      |  Partly | Uncommitted G9 possibility       |
| `/#/multiplayer/:sessionId` | Optional authoritative session                         |      No | Uncommitted G9 possibility       |

Route paths are generated from thin `src/pages` wrappers. The shared `[gameId].vue` wrapper dispatches the five bundled exact game identities—Disk Flipping, Falling Blocks, Micro Tactics, Match Three, and Capsule/Virus—through the package-aware play service; unsupported or unresolved identities render recovery instead of a canvas. Router setup and guards may verify local identifiers, installed digests, compatibility, and unsaved-session navigation, but do not create core sessions or Pixi applications. After navigation succeeds, the feature workflow owns host creation, and route disposal owns teardown.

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

The current package-aware play composition binds one resolved exact package graph, one approved app-local rules implementation, one deterministic core session, one renderer adapter, semantic input, record integration, and product diagnostics. Disk Flipping, Falling Blocks, Micro Tactics, Match Three, and Capsule/Virus hosts remain internal; none is a framework or supported package API.

### Lifecycle states

```text
idle -> resolving -> loading -> ready -> running <-> paused
                                      |          |
                                      v          v
                                    failed     stopping -> stopped
```

Activation requests enter a cancellation-safe FIFO. Each request owns an `AbortSignal` and generation token; a superseding route or activation aborts stale work, and every asynchronous boundary rechecks both before it may publish state, attach input, or mount a canvas. A late completion from an earlier load can therefore neither overtake a queued request nor attach to a newer route session.

### Create and load

1. Accept only a platform-produced launch descriptor containing the exact activation lock (`packageDigest` and `archiveDigest` identities), chosen resources, projection, requested mode, and complete rules tuple.
2. Resolve installed bytes and revalidate the lock, content, trust, and compatibility without renderer/rules URL access.
3. Resolve the tuple through the immutable approval table and require the pinned implementation identity/digest and schemas.
4. Load only the corresponding reviewed first-party static rules module; `.nmesh` supplies no executable package code.
5. Run atomic semantic preflight across game config, topology, rules defaults, approval schemas, and the selected resource theme before constructing executable objects. Capsule/Virus requires theme schema v4, Match Three v3, and Micro Tactics v2. Disk and legacy Falling retain their exact v1 resource locks; enhanced Falling pins the 0.5.0 resource releases declaring the v2 rules contract and reusing v4 palette data.
6. Create abort/resource ownership, then construct the deterministic session from copied, validated, frozen definitions and narrow capabilities.
7. Construct exactly one Pixi adapter after a mount exists, and attach input/resize after it is ready. Resource or projection changes build a candidate generation and atomically remount without recreating the session.
8. Publish a serializable ready summary to Pinia. A failure transitions once to `failed` and releases every partially acquired resource.

### Run and pause

- `start` begins presentation frames and, for tick-driven games, maps platform scheduling to explicit logical-tick commands according to the session mode.
- `pause` stops local command/tick production and presentation advancement without rewriting authoritative state.
- Browser visibility loss, route overlays, and user pause are distinct reasons. The host resumes only when all active pause reasons clear.
- Multiplayer pause policy is server-defined; hiding a client never pauses an authoritative server session.
- Match animation speed and skip controls change only consumption of already-emitted domain events. They neither gate command acceptance nor alter authority, and save/replay operations bind the accepted snapshot revision even while effects remain in flight.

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

PixiJS 8.19 is the current internal G1–G7 presentation adapter at `apps/platform-web/src/renderer/pixi`. The G7 evidence did not justify `@meshwork/adapter-pixi`, so no extraction is scheduled. Vue owns each play view and a single mount element; Pixi owns the canvas subtree and scene graph beneath that element. Vue must not reconcile Pixi display objects, and Pixi must not write application navigation or dialog DOM.

### Scene composition

The adapter separates stable layers such as board/background, entities, effects, overlays, and debug visuals. It consumes immutable core snapshots and ordered domain events. Snapshot rendering establishes truth; event-driven effects provide transient presentation. Match Three consumes its complete cascade/shuffle sequence in full, accelerated, or skipped mode. Capsule/Virus consumes its lock, clear, sever, gravity-wave, cap, and outcome facts in full, accelerated, skipped, or immediate mode. Every mode converges on the same authoritative snapshot, revision, RNG, scheduler position, and transcript.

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

Pixi's ticker supplies presentation time for interpolation and effects. It is not the logical clock. Falling Blocks receives explicit logical ticks through the reusable future-only scheduler and `src/features/play/logical-tick-driver.ts`; the emitted sequence is recordable and reproducible. Long frames may change how many presentation frames are shown, never the authoritative ordering of ticks and commands. The G2 cadence corpus proved invariant decisions, revision sequence, events, final snapshot, and transcript across render cadences; its final-snapshot hash is `3f49e83af66699ff0052fc7dd50236c5cf17d4c260d90f90bd274b65ed482a29`.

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

Production delivery is a fixed, self-contained build. The build bundles Quasar, Vue, Pinia, PixiJS, and reviewed first-party rules modules into same-origin JavaScript; package content cannot supply code, workers, frames, or network authority.

The verified response CSP is restrictive and includes `worker-src 'self'`, `connect-src 'self'`, `require-trusted-types-for 'script'`, and `trusted-types vue meshwork-offline-worker` together with the existing self-only script/default policy and disabled object, base, frame, and media surfaces. `img-src 'self' blob:` is limited to already validated bounded PNG/WebP bytes; `blob:` is never a script or worker source.

The `vue` policy is reserved for the framework. `meshwork-offline-worker` can create only `/sw.js`; package-controlled values cannot enter it. Creating a `default` Trusted Types policy and direct `innerHTML` assignment are blocked. Package text uses Vue interpolation or text nodes, never HTML/script/style/URL sinks.

The fixed platform-owned `/sw.js` is served with no-cache semantics. Its versioned, build-generated precache is bounded to the emitted application shell and assets, including boot chunks; packages cannot add URLs or code to it. Production verification covers the effective headers, Trusted Types enforcement, CacheStorage population, explicit HTTP-cache clearing, and offline reload.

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

Persistence is hidden behind app-owned repositories so routes and stores do not depend on browser storage details and no public package contract is implied. The browser implementation uses IndexedDB for archives, exact activation locks, saves, replays, catalogs, and pin metadata; the memory implementation preserves the same exact identity and transaction semantics for bounded environments and verification. Neither leaks into `packages/core`.

### Data classes

| Data                  | Identity/consistency                                                                                               | Offline rule                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| Installed archive     | Distinct logical `packageDigest` and exact-byte `archiveDigest`                                                    | Remains launchable while retained             |
| Activation graph      | Atomic exact digest lock plus immutable approval tuple                                                             | Failed update preserves prior graph           |
| Save                  | Stable local ID plus exact lock, approval/implementation identity, semantics version, and verified full transcript | Local write/read never requires server        |
| Replay                | Stable local ID plus the same identities, trusted initial definitions, and verified command/tick transcript        | Playback never requires server                |
| Pins                  | Exact save/replay references to every retained package/archive identity                                            | Deletion is blocked until reviewed explicitly |
| Derived catalog/cache | Rebuildable from authoritative repository records                                                                  | May be repaired without losing user records   |

Writes and activation use transactions and become visible only after the complete record commits. Repository startup repairs interrupted or stale derived state. Quota failure, archive corruption, interrupted confirmation, invalid upgrade, and stale operations preserve the last exact active graph. Uninstall review lists the exact save/replay pins and prevents silent removal or substitution.

The fixed service worker caches only the versioned build-generated application shell and immutable assets; CacheStorage is not the source of truth for installed packages, locks, saves, or replays. A clean install populates every generated asset, and an offline reload after explicit HTTP-cache clearing boots from that bounded cache.

### Optional cloud planning

Cloud saves do not exist and are not accepted, scheduled, implemented, or required. Detailed account and cloud behavior belongs only to the [optional G9 plan](./roadmap-future.md#g9--optional-cloud-and-authoritative-multiplayer).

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

## Optional remote platform planning

No backend, registry, account, cloud-save, replay-sharing, or authoritative-multiplayer product surface exists or is scheduled. Detailed G8 registry planning lives only in the [optional G8 roadmap](./roadmap-future.md#g8--optional-registry-and-restricted-runtime); detailed G9 cloud and authoritative-multiplayer planning lives only in the [optional G9 roadmap](./roadmap-future.md#g9--optional-cloud-and-authoritative-multiplayer). The current G7 platform remains local-first and independently operable without a server.

## Platform acceptance invariants

The closed G0–G6 product has direct evidence across the library, records, and five play routes. Prior G3–G5 evidence remains in force. G6 lifecycle proof covers aggregate grounded-lock/scheduler payload validation, atomic host takeover, cross-tab record ownership, complete activation rollback equality, and post-commit abort compensation. G6 browser proof opened all five routes with one canvas and no errors; Capsule keyboard, gamepad, and labeled controls, Plain/Contrast v4 switching, replay, exact save reopen, offline launch, and offline save all worked without changing authority. Capsule full, accelerated, skipped, and immediate presentation converged on the same authoritative result. The responsive game grid rendered at 5/3/2/1 columns, and axe 4.12.1 reported zero WCAG A/AA violations; one overlap contrast check was indeterminate rather than a reported violation.

The final G6 clean-check evidence is boundary 22 tests/51 expectations, digest 6/7, core 92/3,689, web 617/5,936, and a passing production build. Capsule's golden snapshot is `2f30a3fd5c03bb61f9ed6e80a440355a68f12c4e2e6c7020967dc23928d978e7`, transcript is `fee1984d5dc9eb6efe7fed7841336094905dd1ed08787826d47b4653d27c707f`, revision hash is `667940e12949c463452c08de59632541f5356d498d4560dec5ab814ef9df715d`, and authoritative-facts hash is `cae08629b9c40a64889db544dd92bf2c6e138025e1112ab05ee8ba6a3406a64b`. G6 added no primitive or core semantic change; the frozen 19-file core tree is `cac2118112a6c30a18f94637828f7e5ed03d90f4610286159dd1787cce9ce204`.

G7 added the supported `@meshwork/package-format@0.1.0` mechanics without changing platform behavior or ownership. The unchanged platform installed exact `@fixture/rules-only-game@0.2.0`, selected the bundled approved Disk implementation, produced lock digest `sha256:4a53e2b90e17f1849778500ca288d6af69f7b0819a25f7a9f063059138c81d75`, rendered one canvas without browser errors, and accepted revision 0→1. Offline reload retained exact identity and one canvas while an uncached fetch failed. Final G7 counts were boundary 25/66, rules digest 6/7, package-format 74/251, core 92/3,689, and web 566/5,748; all five routes rendered one canvas without browser errors and the production build passed.

The remaining acceptance invariants are:

- `@meshwork/core` and `@meshwork/package-format` expose runtime-neutral APIs without product policy, Vue, Quasar, Pixi, DOM, Elysia, or storage dependencies;
- `apps/platform-web` owns discovery, installation, trust, approvals, locks, activation, caching, saves/replays, routes, error UX, and renderer composition;
- Pinia holds serializable product projections, not core or Pixi internals;
- resource-pack changes preserve the authoritative simulation identity;
- installed packages, local saves, and replay playback work with no server;
- invalid installation preserves the previous exact active graph and supplies a specific recovery action;
- supported format mechanics remain 0.x; ruleset-sdk, adapter-pixi, and test-kit remain unextracted;
- Elysia and all G8/G9 remote capabilities remain optional and uncommitted;
- authoritative multiplayer, if added, accepts client commands rather than client state and runs only the exact static implementation and schemas selected by an approved immutable rules tuple.
