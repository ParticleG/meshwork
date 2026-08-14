# Demo Validation Strategy

## Status and purpose

This document defines planned validation work for Meshwork. The repository baseline is a fresh Quasar scaffold; the demos, packages, fixtures, renderer adapter, and checks described here are target architecture, not implemented behavior.

The demos are framework probes, not product scope. Each one exists to stress a different combination of deterministic simulation, topology, package loading, persistence, input translation, and presentation. A demo passes only when it supplies evidence for its gate and remains free of demo-specific branches in shared framework code.

Related documents:

- [Architecture](./architecture.md) defines ownership, dependency direction, and authoritative boundaries.
- [Package system](./package-system.md) defines artifact formats, trust, activation, locks, and resource identity.
- [Roadmap](./roadmap.md) defines gate order and delivery dependencies.

## Validation principles

1. **The deterministic simulation is authoritative.** `packages/core` owns runtime-neutral state machinery, logical ticks, seeded RNG, and atomic transition contracts; the approval-bound reviewed rules implementation decides game-specific legality and outcomes through those contracts. Together they emit the authoritative state transitions and domain events. Neither the platform nor presentation may bypass this boundary.
2. **Presentation is observational.** PixiJS, Vue, Quasar, animation clocks, interpolation, pointer coordinates, keyboard repeat, gamepad polling, and animation completion may produce or visualize commands. They never choose authoritative ordering or advance rules implicitly.
3. **Replay is the portable proof.** Given the same initial state, approved exact rules implementation identity, `coreSemanticsVersion` with passing core conformance evidence, seed, command stream, and logical tick stream, a headless run and every supported presentation must produce the same canonical state hashes and domain-event ordering. Reproducibility does not assume retention of an exact historical core binary.
4. **Topology is logical.** `square | hex | graph` determines cells, adjacency, distance, paths, and neighborhoods. Orthographic/isometric is a projection choice and cannot alter logical state.
5. **Packages are content, not authority escalation.** Declarative game and resource packages are validated data. MVP archives contain no executable package UI or user JS/TS/Wasm.
6. **Lifecycle behavior is testable.** Load, mount, switch, suspend, restore, unload, failed activation, and renderer teardown are part of acceptance, not cleanup details.
7. **Failures must be diagnostic.** Every mismatch records the demo fixture, package lock, resource `packageDigest` and `archiveDigest`, approved rules implementation identity, `coreSemanticsVersion`, seed, command or tick index, expected hash, actual hash, and differing canonical state path.

## Gate and stress matrix

| Order                            | Probe                                               | Primary mechanics                                                         | Core capability stressed                                                              | Platform/package stress                                                                                     | Presentation/input stress                                                               | Main assumption it may falsify                                                                                                            |
| -------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| G1                               | Disk Flipping                                       | Eight-direction capture, legal moves, pass, terminal scoring              | Square neighborhoods, command validation, turn transitions, derived move sets         | Reviewed static first-party rules and bundled first-party resources; no package installation                | Pointer-to-cell commands; minimal PixiJS board; launch, suspend, restart, unload        | A small general command/state/event core can express a complete board game without embedding game identity                                |
| G2                               | Falling Blocks                                      | Fixed-step falling, rotation, wall kicks, locking, row clears, seeded bag | Logical ticks, multi-cell transforms, collision, deterministic RNG, replay            | A second reviewed static rules module and bundled first-party resources sharing the same internal contracts | Keyboard/gamepad translation; variable render cadence; launch, suspend, restart, unload | Tick-driven real-time-feeling play can remain deterministic and renderer-independent                                                      |
| G3 cumulative retrofit for G1/G2 | Two-resource-pack and package-lifecycle equivalence | Identical play under two visual/audio/localization selections             | No rule behavior may depend on resource data                                          | Install, activate, switch, failed-activation rollback, exact locks/digests, cache, reload, unload           | Hot renderer remount without state mutation                                             | Resource selection is presentation-only and package lifecycle cannot contaminate simulation                                               |
| G4                               | Micro-tactics                                       | Terrain, occupancy, effects, movement/path/range, phased turns            | Hex or graph adjacency, path queries, layered state, effect resolution                | Multiple bounded maps and resources through the completed G3 package path                                   | Selection, path/range overlays, camera projection switch                                | Topology and projection are genuinely separate and core abstractions handle non-square play                                               |
| G5                               | Match-3                                             | Atomic swap, match detection, cascades, seeded refill and shuffle         | Transactional resolution, event sequences, deterministic stabilization                | Fixture boards and theme-independent resources                                                              | Event-driven animation queue and temporary input gating                                 | Animation can follow a multi-stage resolution without controlling its order                                                               |
| G6, last demo                    | Capsule/Virus                                       | Falling linked halves, rotation, lock, color matching, gravity, win/lose  | Composition of tick, transform, matching, cascade, and deterministic RNG capabilities | Final combined definition and resource lifecycle regression                                                 | Falling-piece controls plus event-driven clear/gravity animation                        | Prior primitives compose without a new core primitive; failure identifies an architectural seam rather than a reason for a game-ID branch |

Capsule/Virus is deliberately last. It is the convergence test: it combines capabilities already forced by Falling Blocks and Match-3 and should not introduce a new core primitive. If it does, the proposed primitive must also be demonstrably generic and useful outside that demo, or the architecture has failed the convergence gate.

## Planned layout convention

The initial workspace remains intentionally small:

```text
apps/
  platform-web/
    src/
      features/library/          # install, activate, launch, rollback UX
      features/play/             # input mapping and renderer composition
      demos/                     # reviewed browser-free first-party rules and demo definitions
    test/
      demos/                     # headless demo tests, replays, and game-specific fixtures
    public/                      # platform-owned static files only
packages/
  core/
    src/                         # runtime-neutral deterministic contracts and simulation
    test/fixtures/
      topology/                  # square, hex, graph conformance data
      rng/                       # game-neutral seeded-RNG vectors
      scheduler/                 # game-neutral logical-tick fixtures
      contracts/                 # game-neutral command/state/event fixtures
test/fixtures/packages/
  games/                         # valid and invalid .nmesh fixture archives
  rules/                         # approval records and rule-package identity fixtures
  resources/                     # bounded PNG/WebP/JSON resource archives
  locks/                         # exact resolved graphs and archive digests
```

These are planned ownership locations, not evidence that the directories exist. Reviewed first-party rules and all game-specific headless tests, replays, and fixtures stay under `apps/platform-web`; `packages/core` retains only game-neutral topology, RNG, scheduler, and contract fixtures. Rules modules are statically imported by the app, are browser-free, and pass an import-boundary check that rejects DOM/browser globals, network, filesystem, process environment, clocks, and other ambient authority. They may import the pure core contracts, but core never imports app or game code.

Definition parsing, package loading, and the PixiJS host stay internal to `apps/platform-web` until a second consumer or a clear seam justifies extraction. `packages/core` owns only runtime-neutral deterministic contracts and game-neutral conformance fixtures. If that proof arrives, the intended public candidates are `@meshwork/package-format`, `@meshwork/ruleset-sdk`, `@meshwork/adapter-pixi`, and `@meshwork/test-kit`. No package may depend on an app.

Fixture archives use schema-valid scoped IDs such as `@meshwork/demo-disk-flipping`, `@meshwork/rules-disk-flipping`, and `@meshwork/resource-plain`, not third-party product names. Resource packs are separate from rules and game composition. Each fixture lock pins the logical `packageDigest`, exact-byte `archiveDigest`, dependencies, and the approved rules tuple required by the [package system](./package-system.md).

## Demo specifications

### 1. Disk Flipping

#### Mechanics

- An 8 by 8 square board starts from a fixed four-disk center position.
- A placement is legal only when it brackets at least one contiguous opposing line between the placed disk and a friendly disk.
- Capture scans all eight explicit square directions; one move may flip several independent lines.
- After resolution, the turn passes to the opponent if that player has a legal move.
- If the opponent has no legal move but the acting player does, a deterministic pass transition returns the turn.
- The game ends when neither player can move or the board is full. Final counts and winner/draw are derived from authoritative state.

#### Capability and layout

This probe stresses command validation, square coordinates, eight-way neighborhoods, simultaneous multi-line mutation, legal-action derivation, pass semantics, and terminal-state derivation. Its reviewed browser-free rules definition is planned under `apps/platform-web/src/demos/disk-flipping/`; its canonical headless tests and fixtures belong under `apps/platform-web/test/demos/disk-flipping/`; package archives, approval fixtures, and original resources belong under `test/fixtures/packages/`.

#### Input and presentation

A pointer press is translated by the platform from screen coordinates through the active projection into one logical cell, then into a placement command. Hover, legal-cell highlights, flip animation, sound, and score transitions are presentation only. An invalid or out-of-board pointer mapping emits no command. Input remains disabled only according to authoritative phase or platform lifecycle state, never because an animation has not finished.

#### Deterministic fixtures

- **Opening-eight-directions:** eight small constructed positions, one for each square direction, each with exactly one legal capture line.
- **Multi-line-capture:** one placement flips in at least three directions; the expected post-state and ordered domain events are canonical.
- **Forced-pass:** the next player has no legal move while the current player does.
- **Double-pass-end:** neither player has a legal move on a non-full board.
- **Invalid-placement:** occupied, non-capturing, malformed, stale-turn, and post-terminal commands leave state and RNG unchanged.
- **Full-replay:** a fixed command sequence from initial state to terminal state includes a state hash after every accepted command.

#### Behavioral acceptance

- Headless execution matches every canonical state hash, disk count, active player, legal-action set, pass, and terminal result.
- Direction traversal order cannot change the final board. If events expose individual flips, their canonical order is specified independently of renderer iteration.
- Rejected commands produce a typed rejection and do not partially mutate state.
- Minimal PixiJS play produces the same replay and final hash as headless play.

#### Renderer and package lifecycle checks

For G1, use only the bundled first-party resource, then launch, suspend, restore, restart, and unload. On unload, remove the Pixi application/stage ownership, ticker subscriptions, resize observers, pointer listeners, textures owned by the mount, and Vue/Quasar subscriptions. Repeated mount/unmount must not duplicate a placement command. Resource-pack switching, exact-lock reload, and failed-activation rollback are cumulative G3 retrofit checks, not G1 prerequisites.

#### Falsification target

This demo falsifies the initial architecture if complete turn/pass/end behavior requires a Disk-Flipping identifier in `packages/core`, if eight-direction capture cannot be expressed from explicit square neighborhood data, or if the renderer must mutate state to complete flips.

### 2. Falling Blocks

#### Mechanics

- A seeded bag produces a deterministic sequence of piece definitions.
- Logical ticks advance the active piece according to authoritative timing state.
- Move and rotate commands apply multi-cell transforms only when collision and bounds checks pass.
- Rotation may try an explicitly ordered, data-defined wall-kick sequence.
- A blocked downward step locks the piece according to deterministic lock rules.
- Completed rows clear atomically, settled cells compact, scoring/progression updates, and the next piece spawns.
- Spawn failure produces a terminal loss.

#### Capability and layout

This probe stresses fixed logical ticks, seeded RNG, multi-cell occupancy, transform validation, ordered fallback candidates, collision, lock/clear transitions, and replay independent of wall clock. Planned rules files follow `apps/platform-web/src/demos/falling-blocks/`; headless tests and fixtures follow `apps/platform-web/test/demos/falling-blocks/`; package approval and resource fixtures follow `test/fixtures/packages/`.

#### Input and presentation

Keyboard and gamepad controls map to semantic commands such as move, rotate, soft drop, and hard drop. Device repeat rates, polling cadence, focus, and key-up timing are normalized by `apps/platform-web` into an explicit command/tick record. PixiJS may interpolate between authoritative positions, but render frames never generate logical ticks. Host visibility follows an explicit pause policy: hiding or pausing the play surface stops local command production and local logical-tick scheduling at the platform boundary, and resume performs no wall-time catch-up.

#### Deterministic fixtures

- **Seeded-bag:** fixed seeds verify complete bag permutations and a long prefix across bag boundaries.
- **Wall-kick-order:** positions where only a later kick candidate succeeds and where all candidates fail.
- **Collision-boundaries:** left, right, floor, settled-stack, and spawn collisions.
- **Lock-and-clear:** zero-, one-, and multi-row clears with expected compacted boards and events.
- **Cadence-independence:** replay the same previously recorded command/tick stream while rendering at 30, 60, 120, and deliberately irregular frame schedules.
- **Input-equivalence:** keyboard, gamepad, and direct replay adapters generate the same normalized commands.
- **RNG-non-consumption:** rejected transforms and renderer remounts do not advance RNG.
- **Renderer-only-suspension:** suspend only the renderer while a test-controlled tick source continues the recorded logical-tick stream, then remount from the current authoritative snapshot.

#### Behavioral acceptance

- Every cadence run consumes the identical recorded command/tick stream and yields identical per-tick canonical hashes, RNG state, bag cursor, event ordering, score, and terminal result.
- Wall kicks are attempted in declared order and are not chosen by object/map enumeration.
- Lock and clear are authoritative transitions; animation completion is irrelevant to next-piece availability.
- A saved replay resumes at a pinned tick and reaches the uninterrupted run's final hash.

#### Renderer and package lifecycle checks

At G2, use the bundled first-party resource and verify launch, host-policy pause/visibility suspension, restore, restart, and unload. A host pause stops local ticks; it is not compared to an unpaused run. In the separate renderer-only suspension test, the test-controlled tick source continues and state advances exactly as in the same recorded stream while no renderer is mounted. Unload cancels keyboard/gamepad subscriptions, logical-tick scheduling owned by the play session, Pixi tickers, observers, and resource handles. Resource-pack switching and exact-lock reload are cumulative G3 retrofit checks, not G2 prerequisites.

#### Falsification target

This demo falsifies the architecture if deterministic progress depends on requestAnimationFrame, keyboard repeat, animation completion, or a renderer ticker; if wall kicks need hard-coded piece or demo branches in core; or if seeded generation cannot be serialized and resumed exactly.

### 3. Micro-tactics

#### Mechanics

- A bounded board uses a declared `hex` or `graph` topology, with terrain and explicit adjacency.
- Units occupy logical cells/nodes and have data-defined movement, range, and effect properties.
- Turn phases constrain command legality: select, move, act, and end turn.
- Path and range queries account for terrain cost, blocking occupancy, and deterministic tie-breaking.
- Effects resolve in an explicit authoritative order and emit events suitable for overlays and animation.
- At least one equivalent square scenario is also provided solely for projection proof.

#### Capability and layout

This probe stresses non-square topology, explicit adjacency, pathfinding tie-breaks, terrain and occupancy layers, phased commands, range queries, and ordered effects. Planned rules files follow `apps/platform-web/src/demos/micro-tactics/`; headless tests and fixtures follow `apps/platform-web/test/demos/micro-tactics/`; bounded map/resource fixtures follow `test/fixtures/packages/`.

#### Input and presentation

Pointer selection and commands map through the projection into logical cells/nodes. Selection rings, reachable-area overlays, path previews, target overlays, camera pan/zoom, and orthographic/isometric drawing are non-authoritative. Preview queries must use the same immutable authoritative snapshot as the displayed board and cannot commit movement or choose a tie-break.

#### Deterministic fixtures

- **Hex-radius:** center, edge, and blocked hex cases with canonical neighbors, distance, range, and paths.
- **Graph-route-tie:** two equal-cost graph paths with a declared stable tie-break.
- **Terrain-occupancy:** weighted terrain, an occupied blocker, and an unreachable target.
- **Phase-legality:** valid and invalid commands at every phase, including stale-unit and wrong-player commands.
- **Effect-order:** multiple targets/effects with canonical target and event ordering.
- **Projection-pair:** two independent sessions start from the same square-scenario snapshot, exact lock, approved rules implementation, seed, and recorded command/tick stream; one mounts orthographic and the other isometric presentation.

#### Behavioral acceptance

- Headless results match canonical paths, reachable sets, affected targets, phase changes, events, and hashes.
- Hex and graph behavior comes from topology contracts rather than coordinate assumptions hidden in generic core code.
- The two projection sessions have identical initial state, command/tick stream, query results, domain events, and every canonical state hash.
- A separate mid-session projection remount submits no replay or gameplay commands and leaves the authoritative hash byte-identical immediately before and after remount.

#### Renderer and package lifecycle checks

Repeated projection switches must not recreate or mutate the authoritative session. The mid-session check records the pre-remount hash and command count, unmounts presentation, mounts the other projection, submits no replay or gameplay commands, and requires the same post-remount hash and command count. Orthographic and isometric renderers map a logical cell to screen and back within documented picking tolerance, including edges and overlaps resolved by presentation depth only. Overlay containers, camera handlers, textures, and interaction listeners are disposed on unload. Invalid map or resource activation is atomic and leaves the prior session/package active.

#### Falsification target

This demo falsifies the architecture if `hex` or `graph` must masquerade as square coordinates, if projection changes alter adjacency/path/state, if path results depend on container iteration, or if overlays must write authoritative selections or ordering into core.

### 4. Match-3

#### Mechanics

- The player proposes an adjacent-cell swap on a square board.
- The swap commits only under the declared rule; invalid swaps are rejected or deterministically reverted as one atomic resolution.
- All matches are discovered from the resulting authoritative board before removal.
- Matched cells clear, remaining pieces fall, seeded refill occurs, and cascades repeat until stable.
- If no legal move remains, a seeded deterministic shuffle produces a playable board or a declared terminal/error outcome.

#### Capability and layout

This probe stresses atomic commands, simultaneous set resolution, deterministic event sequences, repeated stabilization, seeded refill/shuffle, and separation of authoritative cascade order from visual choreography. Planned rules files follow `apps/platform-web/src/demos/match-three/`; headless tests and fixtures follow `apps/platform-web/test/demos/match-three/`; package fixtures follow `test/fixtures/packages/`.

#### Input and presentation

Pointer drag, click-click, touch, or keyboard selection normalize to the same swap command. Presentation may animate swap, rejection, clear, fall, refill, and cascade events. It may queue or accelerate those animations, but it cannot discover matches, choose refill order, submit hidden continuation commands, or delay authoritative cascade resolution until an animation callback. Platform input gating prevents conflicting user commands while an authoritative resolution is in progress, based on phase/state rather than animation state.

#### Deterministic fixtures

- **Invalid-swap:** adjacent swap creates no match and leaves the canonical board/RNG unchanged under the chosen contract.
- **Cross-match:** overlapping horizontal and vertical matches clear their union exactly once.
- **Multi-cascade:** at least three seeded cascade stages with canonical clear sets, falls, refill values, and hashes.
- **Ordering-adversary:** the same board stored/iterated in different construction orders produces identical results.
- **Dead-board-shuffle:** fixed seed, expected shuffle attempts/result, and legal-move proof.
- **Animation-schedules:** instant, sequential, parallel, skipped, and interrupted animations consume the same event stream.

#### Behavioral acceptance

- The complete swap-to-stable transition and its event sequence are fixed before presentation animation completes.
- Match sets, clear sets, fall destinations, refill order, RNG state, and stable-board hash match fixtures.
- All input forms produce the same normalized command.
- Renderer destruction mid-animation followed by remount from authoritative state cannot duplicate events or change state.

#### Renderer and package lifecycle checks

Pack switches during a stable state preserve the simulation hash. If switching is requested during animation, the platform may finish, cancel, or rebuild visuals, but must remount from the already authoritative state/event cursor. Unload removes gesture handlers, animation tasks, Pixi containers, texture references, and subscriptions. No pending visual callback may submit or reorder rule work after unload.

#### Falsification target

This demo falsifies the architecture if cascade correctness depends on animation callbacks, array/object incidental ordering, or mutable renderer objects; if atomic swap resolution cannot be represented without Match-3-specific core code; or if the package lifecycle can replay a consumed event as a rule transition.

### 5. Capsule/Virus — final convergence test

#### Mechanics

- A seeded generator spawns a linked two-half capsule with data-defined colors and orientation.
- Logical ticks and player commands move or rotate the linked pair using deterministic transform/collision rules.
- Locking transfers both halves to settled occupancy while preserving or severing link metadata according to rules.
- Horizontal or vertical color runs clear capsules and viruses simultaneously.
- Unsupported capsule halves fall under deterministic gravity; linked pairs remain coupled only when both destinations permit the linked movement.
- Clear and gravity repeat to stability. Clearing all viruses wins; spawn failure or the declared blocked region loses.

#### Capability and layout

This last probe intentionally composes tick/RNG/transform/collision behavior from Falling Blocks with atomic match/cascade/stabilization behavior from Match-3. It additionally stresses linked-entity invariants, partial-link severing, and terminal conditions. Planned rules files follow `apps/platform-web/src/demos/capsule-virus/`; headless tests and fixtures follow `apps/platform-web/test/demos/capsule-virus/`; package fixtures follow `test/fixtures/packages/`.

#### Input and presentation

Keyboard/gamepad/touch controls normalize to move, rotate, soft-drop, and hard-drop commands. PixiJS visualizes links, lock, clears, severing, gravity, chains, and win/lose events. Presentation never decides which halves remain linked, which cells fall first, match ordering, gravity iteration, or when the next authoritative phase begins.

#### Deterministic fixtures

- **Linked-rotation:** rotations against walls, floor, settled cells, and narrow gaps with declared candidate order.
- **Single-half-clear:** one half clears while its partner survives and becomes unlinked.
- **Coupled-gravity:** linked horizontal and vertical pairs test coupled versus independent falling.
- **Chain-resolution:** one lock causes multiple clear/gravity stages with canonical hashes and events.
- **Win:** the last viruses clear during a chain.
- **Lose:** spawn region is blocked after stabilization.
- **Composition-replay:** a long seeded run records ticks, commands, RNG state, links, events, and hashes across spawn, fall, match, gravity, and terminal state.

#### Behavioral acceptance

- Existing generic transform, occupancy, logical-tick, RNG, transaction/event, and stabilization concepts express the rules without a Capsule/Virus branch in core.
- Link invariants hold after every transition: reciprocal valid links, no link to an empty cell, and deterministic severing.
- Headless, variable-cadence PixiJS, interrupted-animation, save/resume, and resource-pack runs produce identical authoritative hashes and event ordering.
- Win/lose is derived only after the specified stabilization boundary.

#### Renderer and package lifecycle checks

All lifecycle regressions from Falling Blocks and Match-3 are repeated together: cadence variation, animation interruption, pack switching, suspend/restore, exact-lock reload, and unload during active visual work. Teardown must dispose both continuous input/tick presentation wiring and cascade animation wiring without altering the authoritative session.

#### Falsification target

This demo falsifies convergence if it requires a new game-specific scheduler, matching engine branch, falling engine branch, renderer callback, or package exception. A newly discovered generic concept is acceptable only if its contract is independent of demo identity and earlier fixtures can adopt it coherently. Otherwise, the decomposition or core boundary must be revised before the SDK/package format is stabilized.

## Cross-demo conformance suites

### Topology conformance: `square | hex | graph`

Every topology adapter runs the same contract suite using tiny, human-auditable fixtures. Results use canonical cell/node IDs and canonical ordering independent of construction order.

| Fixture                       | Shape                                    | Required proof                                                                                                |
| ----------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `square-cardinal-3x3`         | 3 by 3 square, cardinal edges            | Center has four neighbors; corner has two; distances and shortest paths match expected values                 |
| `square-eight-way-3x3`        | 3 by 3 square, explicit diagonal edges   | Center has eight neighbors; diagonal capture rays are stable; cardinal-only behavior does not leak in         |
| `hex-radius-2`                | Axial-coordinate hex region of radius 2  | Center has six neighbors; ring/range counts, distances, boundaries, and canonical path tie-breaks are correct |
| `graph-diamond`               | Nodes `a -> {b,c} -> d` with equal costs | Explicit adjacency is honored and the chosen `a`-to-`d` path follows declared ID/edge tie-breaking            |
| `graph-weighted-disconnected` | Weighted branch plus isolated node       | Lowest-cost path beats fewest-edge path; isolated node is unreachable; no coordinate assumptions are invoked  |

For each fixture, verify membership, neighbor enumeration, distance where defined, bounded range, ray/line behavior where supported, path result, unreachable behavior, malformed topology rejection, serialization round-trip, and identical results after shuffled input construction. Optional operations must be explicit capabilities; generic code cannot silently emulate unsupported graph geometry.

### Orthographic/isometric dual-projection proof

Use one exact square micro-tactics fixture, package lock, approved rules implementation identity, seed, initial canonical snapshot, and recorded command/tick stream:

1. Run headlessly and record canonical state hashes, query results, and events.
2. Create two independent authoritative sessions from that same initial snapshot, lock, rules identity, and seed.
3. Mount orthographic presentation on one session and isometric presentation on the other.
4. Feed the same recorded command and logical-tick entries to both sessions in the same order.
5. Compare every authoritative hash, query result, accepted/rejected command, RNG state, and event sequence from both sessions and the headless record byte-for-byte.
6. Separately create a mid-session remount case: record its authoritative hash and command count, unmount presentation only, mount the other projection on the same session, submit no replay or gameplay commands, and require an unchanged hash and command count.
7. Separately verify projection round trips for representative center, edge, and overlap-prone cells: logical cell to screen anchor to picked logical cell.

Only screen positions, draw order, camera transform, and presentation preferences may differ. Projection identifiers must not appear in authoritative saves, rules state, command ordering, or state hashes.

### Two-resource-pack same-hash proof

At G3, retrofit Disk Flipping and Falling Blocks so each runs under two original, generic resource packs such as `@meshwork/resource-plain` and `@meshwork/resource-contrast`. The packs may differ in PNG/WebP bytes, palette, animation metadata, sound references if later permitted, and localization text within the package policy. They must share no rule data. None of these checks is a G1 or G2 prerequisite.

For each replay:

1. Resolve and lock the same game coordinate, approved exact rules implementation identity, and `coreSemanticsVersion` with resource pack A, then with resource pack B.
2. Verify that the locks differ only in resource selection and its logical `packageDigest`, exact-byte `archiveDigest`, and file digests.
3. Start two independent runs from the same initial snapshot and seed, then feed the same recorded commands and logical ticks.
4. Compare accepted/rejected commands, state hashes after every transition, RNG states, domain-event payloads/order, score, and terminal outcome.
5. Switch A to B during a stable running session and prove that the authoritative hash immediately before and after activation is identical.
6. In a separate session restored from the A-active exact lock, corrupt or invalidate candidate B, attempt activation, and prove atomic rollback retains the last-known-good A pack, its cache references, exact lock, and authoritative session.
7. Unload and reload from each exact lock; prove reproduction of the recorded run and absence of leaked renderer resources/listeners.

A hash match alone is insufficient if commands or events differ and later converge. Evidence is transition-by-transition. Resource archive hashes prove byte identity, not safety; schema validation, quotas, normalized paths, allowed media types, and atomic activation remain mandatory.

### Presentation-order adversary suite

Every demo runs with at least these presentation modes:

- no renderer (headless);
- PixiJS at steady 30, 60, and 120 frames per second;
- irregular frame cadence with long gaps;
- animations completed immediately;
- animations delayed, reordered where visually legal, skipped, or interrupted by unmount;
- renderer remount from current authoritative state;
- input device adapters disabled in favor of direct replay.

The normalized, previously recorded command/tick stream is held constant across cadence modes. Host visibility/pause tests instead stop local ticks according to host policy. Renderer-only suspension is tested separately with a test-controlled tick source continuing that same recorded stream. State transitions and domain events must be identical whenever the consumed stream is identical. Presentation may reorder only purely visual work that has no authoritative meaning. It never controls authoritative ordering.

## Cross-demo reuse rules

Shared code is earned by repeated semantics, not similar vocabulary.

- `packages/core` may own runtime-neutral concepts proven across demos: canonical IDs and serialization, topology contracts, validated command dispatch, logical ticks, seeded RNG, snapshots/replays, deterministic transactions/events, and generic occupancy/transform/query primitives when their contracts remain game-independent.
- Reviewed first-party rules remain demo-local until at least two demos require the same semantics with the same invariants. Similar-looking rules with different ordering or lifecycle stay separate.
- `apps/platform-web` owns package discovery/install/trust/cache, exact-lock activation, saves/replays, Quasar routes/state/error UX, input adaptation, projection selection, and PixiJS composition/lifecycle.
- Render adapters consume snapshots and domain events. They do not import demo rules, infer commands from animation completion, or expose Pixi objects to core.
- Resource-pack schemas may share platform-owned bounded primitives, but cannot carry executable behavior or authoritative ordering.
- A helper moves into a planned `@meshwork/*` package only after a real second consumer or independently testable seam exists. Extraction must preserve dependency direction and must not create a package that imports an app.
- Cross-demo fixture helpers compare observable contracts; they do not weaken tests by normalizing away meaningful ordering differences.
- Reuse must not be achieved through switches on demo ID, manifest ID, route name, asset name, or package filename.

## Naming and intellectual-property note

The labels in this document describe mechanics and validation roles. Public demos, package IDs, code symbols, assets, text, audio, and metadata use generic original names and original content. They do not use third-party trademarks as product names, copy proprietary boards or art, or present compatibility with a named commercial game. Parenthetical genre comparisons may appear only in internal planning when necessary to disambiguate mechanics; they are not package identity or shipped branding.

Suggested generic IDs are illustrative and planned, not fixed API:

```text
@meshwork/demo-disk-flipping
@meshwork/demo-falling-blocks
@meshwork/demo-micro-tactics
@meshwork/demo-match-three
@meshwork/demo-capsule-virus
@meshwork/resource-plain
@meshwork/resource-contrast
```

## Evidence record per gate

A demo gate records:

- fixture and demo definition version;
- exact lock plus each artifact's logical `packageDigest`, exact-byte `archiveDigest`, and file SHA-256 digests;
- immutable approval binding `{rulesPackageDigest, rulesContract, apiVersion, coreSemanticsVersion} -> {implementationId, implementationDigest, schemas}`, pinning the exact reviewed rules implementation and validation schemas;
- `coreSemanticsVersion` and the game-neutral core conformance corpus version/results;
- initial canonical state hash, seed, and RNG state;
- normalized command and logical-tick stream;
- accepted/rejected command results;
- canonical state hash and RNG state after each transition;
- domain-event payloads and ordering;
- presentation mode, projection, cadence schedule, and resource selection as non-authoritative test parameters;
- lifecycle actions and disposal assertions;
- expected and actual terminal outcome;
- any falsified assumption and the architectural decision that follows.

A green screenshot or playable loop is not gate evidence without the deterministic record.

## Final framework criterion

Before public APIs move beyond 0.x, Disk Flipping, Falling Blocks, Micro-tactics, and Match-3 must pass their headless, presentation, topology, projection, resource-equivalence, replay, persistence, and lifecycle gates. Capsule/Virus must then pass last as the convergence test without requiring a new core primitive.

The decisive architecture criterion is repository-wide and explicit:

> Shared framework, platform loading, package lifecycle, persistence, replay, topology, input, and renderer code contain no branch on a game ID (nor an equivalent branch on manifest ID, route, asset name, or package filename). All demo variation enters through validated contracts, reviewed rules/data, commands, topology, and declarative resources.

An out-of-tree generic package must eventually confirm the authoring/loading seam before SDK or package-format stabilization, as sequenced in the [roadmap](./roadmap.md). Any game-ID branch fails the gate even if all demos appear playable.
