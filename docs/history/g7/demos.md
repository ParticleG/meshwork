# Demo Validation Strategy

## Status and purpose

G0–G7 are complete, and product implementation stops at G7 by decision. The repository supplies five approval-bound probes through one offline product path. G6 completed Capsule/Virus linked-half falling, seeded bag, lock delay, simultaneous color-run clearing, reciprocal severing, deterministic gravity waves, event-driven convergence presentation, and the additive 18-coordinate catalog without adding or changing a core primitive. G7 then proved the out-of-tree seam candidate-first and extracted only supported `@meshwork/package-format@0.1.0`; packages remain declarative, and the five rulesets and Pixi remain app-local/internal. G8/G9 appear only in the unfinished roadmap as optional, uncommitted planning; neither is accepted, scheduled, implemented, or required.

The demos are framework probes, not product scope. Each one exists to stress a different combination of deterministic simulation, topology, package loading, persistence, input translation, and presentation. A demo passes only when it supplies evidence for its gate and remains free of demo-specific branches in shared framework code.

Related documents:

- [Architecture](./architecture.md) defines ownership, dependency direction, and authoritative boundaries.
- [Package system](./package-system.md) defines artifact formats, trust, activation, locks, and resource identity.
- [Completed Roadmap](./roadmap.md) records the G0–G7 gate order and accepted evidence.
- [Unfinished Roadmap](./roadmap-future.md) contains optional, uncommitted G8/G9 planning only.

## Validation principles

1. **The deterministic simulation is authoritative.** `packages/core` owns runtime-neutral state machinery, logical ticks, seeded RNG, and atomic transition contracts; the approval-bound reviewed rules implementation decides game-specific legality and outcomes through those contracts. Together they emit the authoritative state transitions and domain events. Neither the platform nor presentation may bypass this boundary.
2. **Presentation is observational.** PixiJS, Vue, Quasar, animation clocks, interpolation, pointer coordinates, keyboard repeat, gamepad polling, and animation completion may produce or visualize commands. They never choose authoritative ordering or advance rules implicitly.
3. **Replay is the portable proof.** Given the same initial state, approved exact rules implementation identity, `coreSemanticsVersion` with passing core conformance evidence, seed, command stream, and logical tick stream, a headless run and every supported presentation must produce the same canonical state hashes and domain-event ordering. Reproducibility does not assume retention of an exact historical core binary.
4. **Topology is logical.** `square | hex | graph` determines cells, adjacency, distance, paths, and neighborhoods. Orthographic/isometric is a projection choice and cannot alter logical state.
5. **Packages are content, not authority escalation.** Declarative game and resource packages are validated data. MVP archives contain no executable package UI or user JS/TS/Wasm.
6. **Lifecycle behavior is testable.** Load, mount, switch, suspend, restore, unload, failed activation, and renderer teardown are part of acceptance, not cleanup details.
7. **Failures must be diagnostic.** Every mismatch records the demo fixture, package lock, resource `packageDigest` and `archiveDigest`, approved rules implementation identity, `coreSemanticsVersion`, seed, command or tick index, expected hash, actual hash, and differing canonical state path.

## Gate and stress matrix

| Order                          | Probe                                               | Primary mechanics                                                                                   | Core capability stressed                                                                                                                                         | Platform/package stress                                                                                                                            | Presentation/input stress                                                                           | Main assumption it may falsify                                                                                     |
| ------------------------------ | --------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| G1                             | Disk Flipping                                       | Eight-direction capture, legal moves, pass, terminal scoring                                        | Square neighborhoods, command validation, turn transitions, derived move sets                                                                                    | Reviewed static first-party rules and bundled first-party resources; no package installation                                                       | Pointer-to-cell commands; minimal PixiJS board; launch, suspend, restart, unload                    | A small general command/state/event core can express a complete board game without embedding game identity         |
| G2                             | Falling Blocks                                      | Fixed-step falling, rotation, wall kicks, locking, row clears, seeded bag                           | Logical ticks, multi-cell transforms, collision, deterministic RNG, replay                                                                                       | A second reviewed static rules module and bundled first-party resources sharing the same internal contracts                                        | Keyboard/gamepad translation; variable render cadence; launch, suspend, restart, unload             | Tick-driven real-time-feeling play can remain deterministic and renderer-independent                               |
| G3 complete retrofit for G1/G2 | Two-resource-pack and package-lifecycle equivalence | Identical play under two declarative resource selections                                            | No rule behavior depends on resource data                                                                                                                        | Strict install, exact activation, switch, rollback, exact locks/digests, persistence, offline restart                                              | Renderer remount without state mutation                                                             | Resource selection is presentation-only and package lifecycle cannot contaminate simulation                        |
| G4 complete                    | Micro Tactics                                       | Terrain, occupancy, effects, movement/path/range, phased turns                                      | Bounded square/hex/graph adjacency; deterministic paths, ranges, rays, layered state                                                                             | Additive Micro game/rules plus resource-theme v2 through the exact G3 package path                                                                 | Semantic pointer/keyboard intents; revision-bound overlays; projection remount                      | Topology and projection are separate and non-square play needs no game-specific core branch                        |
| G5 complete                    | Match-3                                             | Fixed 8x8 board; atomic swap; canonical matches/cascades; seeded refill and bounded shuffle         | `@meshwork/rules-match-three/v1`; `meshwork.rules.match-three.g5`; transactional simultaneous-union resolution and ordered events                                | Current `src/rulesets/match-three/`, host/renderer paths below; the first 14 coordinates; exact Match lock and seed-8/seed-2 hashes recorded below | Semantic pointer/keyboard swaps; presentation-only full/accelerated/skipped animation               | Animation follows a complete multi-stage resolution without controlling its order                                  |
| G6 complete, fifth demo        | Capsule/Virus                                       | Falling linked halves, rotation, lock delay, simultaneous color runs, gravity waves, win/loss       | `@meshwork/rules-capsule-virus/v1`; `meshwork.rules.capsule-virus.g6`; reuse of tick, transform, matching, cascade, and RNG semantics with no new core primitive | Current rules/host/renderer/test paths below; 18 coordinates; exact Capsule lock and golden hashes recorded below                                  | Keyboard/gamepad/labeled controls; non-color glyphs; full/accelerated/skipped/immediate convergence | Prior primitives compose without a new core primitive, confirming the boundary before G7 extraction                |
| G7 complete                    | Out-of-tree declarative fixture                     | Author/validate/pack through declared root API and CLI; install and play through unchanged platform | Runtime-neutral manifest/archive/digest/strict-JSON contracts in `@meshwork/package-format@0.1.0`                                                                | Two fresh tarball-only roots; negative subpath/workspace/core/platform/file-dependency probes; exact fixture identities                            | Bundled approved Disk rules; legal revision 0→1; one canvas; exact offline reload                   | Candidate-first evidence can justify one narrow supported extraction without moving product policy or native rules |

Capsule/Virus was deliberately last. It completed the convergence test by combining capabilities already forced by Falling Blocks and Match-3 without introducing a new core primitive. The frozen 19-file core tree remained unchanged.

## Current G0–G7 layout convention

The workspace remains intentionally small. All five rules/host/renderer slices plus platform package policy, persistence, UI, service-worker, topology/projection, and fixtures are current; supported runtime-neutral format mechanics live in `packages/package-format`:

```text
apps/
  platform-web/
    src/
      features/play/
        game-host.ts                    # current G1 Disk Flipping host
        falling-blocks-game-host.ts     # current lifecycle-safe G2 host
        micro-tactics-game-host.ts      # current lifecycle-safe G4 host
        match-three-game-host.ts        # current lifecycle-safe G5 host
        capsule-virus-game-host.ts      # current lifecycle-safe G6 host
        logical-tick-driver.ts          # shared platform tick driver
      input/                            # current semantic device-to-intent mapping, including capsule-virus.ts
      pages/index/play/[gameId].vue     # current five-game route wrapper; Capsule route /#/play/capsule-virus
      rulesets/
        disk-flipping/                  # current reviewed G1 browser-free rules
        falling-blocks/                 # current reviewed G2 browser-free rules
        micro-tactics/                  # current reviewed G4 browser-free rules
        match-three/                    # current reviewed G5 browser-free rules
        capsule-virus/                  # current reviewed G6 browser-free rules
      renderer/pixi/
        micro-tactics-renderer.ts       # current G4 revision-bound overlays/projections
        match-three-renderer.ts         # current G5 event-driven renderer
        match-three-presentation.ts     # current G5 presentation-only animation scheduler
        capsule-virus-renderer.ts       # current G6 event-driven renderer
        capsule-virus-presentation.ts   # current G6 convergence scheduler
    test/
      falling-blocks-cadence.test.ts
      falling-blocks-game-host.test.ts
      falling-blocks-input.test.ts
      falling-blocks-presentation.test.ts
      falling-blocks-renderer.test.ts
      match-three-game-host.test.ts
      match-three-input.test.ts
      match-three-play-ui.test.ts
      match-three-presentation.test.ts
      match-three-renderer.test.ts
      capsule-virus-game-host.test.ts
      capsule-virus-input.test.ts
      capsule-virus-play-ui.test.ts
      capsule-virus-presentation.test.ts
      capsule-virus-renderer.test.ts
      platform/packages/                # current package validation and resolver tests
      package-*.test.ts                 # current package repository, install, launch, and UI tests
      rulesets/falling-blocks/           # current G2 rules and validation tests
      rulesets/match-three/              # current G5 rules and validation tests
      rulesets/capsule-virus/            # current G6 rules, fixtures, evidence, and validation tests
packages/
  core/
    src/                                # runtime-neutral deterministic contracts and simulation
    test/fixtures/                      # game-neutral conformance fixtures
  package-format/
    src/                                # supported browser-safe 0.1.0 root API and private internals
    test/                               # format, hostile archive, packing, and CLI conformance
```

The five gameplay paths and G3–G7 package/record/platform fixtures are current. Reviewed first-party rules and all game-specific headless tests, replays, and fixtures stay under `apps/platform-web`; `packages/core` retains only game-neutral topology, RNG, scheduler, grid, and contract fixtures. Rules modules are statically imported by the app, browser-free, and ambient-authority-free.

Manifest/archive validation, deterministic packing, logical digesting, strict JSON, and public format limits are supported through `@meshwork/package-format@0.1.0`. Discovery, installation, semantic preflight, exact-lock/approval resolution, persistence, save/replay validation, offline lifecycle, UX, and Pixi hosts remain internal to `apps/platform-web`. G8 registry/restricted-runtime and G9 cloud/multiplayer are optional and uncommitted.

Fixture archives use schema-valid scoped IDs such as `@meshwork/demo-disk-flipping`, `@meshwork/rules-disk-flipping`, and `@meshwork/resource-plain`, not third-party product names. Resource packs are separate from rules and game composition. Each fixture lock pins the logical `packageDigest`, exact-byte `archiveDigest`, dependencies, and the approved rules tuple required by the [package system](./package-system.md).

### G3 cumulative retrofit evidence

- Six bundled packages provide two games, two declarative rules packages, and two bounded resource packages. Strict fixtures cover quota, corruption, truncation, traversal, normalized/case collisions, size/decompression/image/type limits, missing/incompatible/unapproved dependencies, abort/stale/interrupted confirmation, invalid upgrade rollback, pins, hostile records, and repository repair.
- A clean browser install populated the versioned build-generated CacheStorage set, including boot chunks. After explicit HTTP-cache clearing, offline reload succeeded.
- Stored Disk replay reopened strictly to its deterministic result; a Disk save resumed and accepted the next legal command. Resource swapping preserved authority.
- Falling Blocks launched, a hard drop reached paused score 2/tick 21, and both save and replay persisted. A corrupt archive was rejected while the prior activation survived; uninstall review showed the exact save/replay pins.
- Production response headers enforced `worker-src 'self'`, `connect-src 'self'`, `require-trusted-types-for 'script'`, and `trusted-types vue meshwork-offline-worker`; `/sw.js` was no-cache, `meshwork-offline-worker` could create only `/sw.js`, and direct `innerHTML` plus a `default` Trusted Types policy were blocked.
- Axe reported zero WCAG A/AA violations on library, records, and play. Manual contrast review measured 6.56 for the active badge and 4.61 for the installed badge; the shell header was visually high contrast. Browser console/errors were empty.

## Current usability corrections

These are corrections and first-party demo enhancements within the existing offline product, not implementation of G8/G9. The historical gate hashes, catalog counts, and measurements below remain evidence for their original releases.

- **Records:** every replay is verified completely before presentation, then plays recorded commands and logical ticks from the initial state. Play/pause, restart, and progress are available; input remains disabled after pause or completion. Saves instead resume the verified final state and remain interactive.
- **Match Three:** a separate moving-piece layer interpolates both swapped pieces, surviving falling pieces, and ordered refill stacks across cell boundaries. Full, accelerated, skipped, and reduced-motion presentation preserve the same authoritative result. On the default seed-8 board, swap row 1, column 5 with row 1, column 6 to observe a cascade ending at score 160 with 19 moves remaining.
- **Falling Blocks v2:** `src/rulesets/falling-blocks-v2/` implements an authoritative next-five queue, Hold once per locked piece, and [Guideline SRS](https://tetris.wiki/Super_Rotation_System) with separate ordered JLSTZ/I kick tables and unchanged O occupancy. C or Shift holds; the Hold button and colored piece previews expose the same state. Rules remain app-local under `meshwork.rules.falling-blocks.v2`, with source-closure digest `sha256:552120ca194905fb0a4d7a410ea62298c6e5c4a40c71b40100e0c7f008e17e15`.
- **Compatibility:** the catalog adds Falling game/rules 0.2.0 and Plain/Contrast resources 0.5.0 without replacing any of the original 18 coordinates. Library activation and launch honor the selected package/archive pair. Existing v1 sessions offer an explicit **Use updated demo** action; v1 records retain their exact native implementation and resource locks.
- **Offline shell:** the build precaches icons and root favicon files as well as generated chunks. The unsupported meta `frame-ancestors` directive is omitted while the production HTTP framing restriction and Trusted Types allowlist remain enforced.

Manual package artifacts generated for local testing are in ignored `dist/manual-packages/`: import `falling-blocks-hold-srs-0.2.0.nmesh`, confirm installation, then choose **Verify and launch** in Library. It is a distinct declarative `@local/falling-blocks-hold-srs@0.2.0` game using the supported v2 native rules. The updated app already installs its dependencies; their exact rules, Plain, and Contrast archives are also provided in that directory. The archive contains configuration, not executable rules.

Browser smoke verified timed v1/v2 Falling replay, pause/restart and read-only behavior, v1 Save continuation after explicit upgrade, real local package installation and launch, Hold reset after lock, wall rotation, and Match swap/refill motion captured from the actual Pixi canvas. Network-disabled reload returned HTTP 200 for all five referenced favicon/icon requests without application console errors.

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

This completed probe stresses command validation, square coordinates, eight-way neighborhoods, simultaneous multi-line mutation, legal-action derivation, pass semantics, and terminal-state derivation. Its reviewed browser-free rules and immutable approval binding live at `apps/platform-web/src/rulesets/disk-flipping/`; presentation lives at `apps/platform-web/src/renderer/pixi/` and `/#/play/disk-flipping`. G3 composes these app-local seams through internal packages without implying a public SDK.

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

G1 originally used only bundled first-party presentation and proved launch, suspend, restore, restart, and unload. G3 now supplies the cumulative resource-pack switch, exact-lock reload, record persistence, offline restart, and failed-activation rollback checks without changing the G1 authority hashes. Repeated mount/unmount must not duplicate a placement command or leak Pixi, ticker, observer, pointer, texture, or Vue/Quasar ownership.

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

This completed probe stresses fixed logical ticks, seeded xorshift32 shuffle with documented zero-seed normalization and invalid restored-zero-state rejection, multi-cell occupancy and transforms through generic `grid.ts` collision helpers, ordered fallback candidates, lock/clear transitions, and replay independent of wall clock. Its strict approval-bound browser-free rules live at `apps/platform-web/src/rulesets/falling-blocks/`; tests live at `apps/platform-web/test/falling-blocks-*.test.ts` and `apps/platform-web/test/rulesets/falling-blocks/`; keyboard/gamepad mapping lives at `apps/platform-web/src/input/falling-blocks.ts`; the platform tick driver and lifecycle host live at `apps/platform-web/src/features/play/logical-tick-driver.ts` and `apps/platform-web/src/features/play/falling-blocks-game-host.ts`; Pixi presentation lives under `apps/platform-web/src/renderer/pixi/`. The rules approval pins `implementationId=meshwork.rules.falling-blocks.g2` and `implementationDigest=sha256:209813aa81a76a43904eba81fd4615f16e637d257f9f2c5a2b491e16f24d10c6`.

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

#### Behavioral acceptance and evidence

- Cross-cadence replay proved identical authoritative output, with decision hash `aaf2d70a798dea497919de77025dd387bb0df6c3e0eba32ff04b1ec63d6d1ee3`, revision-sequence hash `49adaf78f4a9a7d28f2bfd913a48735a5b034484237964416b926ec4f9e9ceb7`, event hash `1680629e950d66d507ec09675aa455d932b586b42846847294e46a3862cbeb15`, final-snapshot hash `3f49e83af66699ff0052fc7dd50236c5cf17d4c260d90f90bd274b65ed482a29`, and transcript hash `08bf2f2fe7a98ede2d08706740ed71e36946b48360e634d70053dde0ffee92ec`.
- Wall kicks are attempted in declared order; lock and clear are authoritative transitions, and animation completion is irrelevant to next-piece availability.
- Browser proof reached a nonblank terminal game at tick 131; button hard drop scored 36, keyboard move/rotate/hard-drop scored 34 at tick 2, and pause held tick 79 for 1.2 seconds before resume reached tick 80.
- Route switching left canvas counts at Disk/unsupported/Falling `1/0/1`, with no console errors. Host tests cover pause/visibility suspension, restore, restart, unload, and cross-cadence replay without duplicate owned lifecycle resources.

#### Renderer and package lifecycle checks

G2 originally used bundled static first-party presentation and proved launch, host-policy pause/visibility suspension, restore, restart, and unload. G3 now supplies package-aware launch, exact-lock persistence, resource switching, offline record reopen, and rollback while retaining the G2 authority hashes. A host pause stops local ticks; it is not compared to an unpaused run. In the separate renderer-only suspension test, the test-controlled tick source continues and state advances exactly as in the same recorded stream while no renderer is mounted.

#### Falsification target

This demo falsifies the architecture if deterministic progress depends on requestAnimationFrame, keyboard repeat, animation completion, or a renderer ticker; if wall kicks need hard-coded piece or demo branches in core; or if seeded generation cannot be serialized and resumed exactly.

### 3. Micro Tactics — G4 complete

#### Implemented mechanics

- The primary board is a bounded radius-2 axial hex map. Generic core contracts also cover square and explicit graph topology with caps of 4,096 locations and 16,384 graph edges.
- Terrain, occupancy, units, effects, turn/phase state, canonical paths, ranges, and rays are authoritative deterministic data and queries.
- Select, move, strike, and end-turn legality is decided by the reviewed app-local rules implementation `meshwork.rules.micro-tactics.g4`, digest `sha256:0f60cf747f55534c91a35bdf7e499f83cd7eb59a7463b5de399643e50b1621ff`.
- Equal-cost traversal, target ordering, effect resolution, neighbors, distances, paths, ranges, and rays use canonical tie-breaking rather than container order.

#### Input, presentation, and lifecycle

Pointer picking and keyboard focus/navigation normalize to semantic logical intents. Terrain, occupancy, effect, path, reachable-range, and target overlays are queried from the same immutable snapshot revision the renderer displays; previews cannot commit movement or choose a tie-break. Square orthographic and isometric adapters are presentation-only. Mid-session projection or resource remount creates no command, preserves the authoritative revision and bytes, and maintains one canvas. Candidate activation/resource failure preserves the prior exact session and presentation generation.

The static first-party catalog has ten coordinates: the exact six G3 0.1.0 artifacts plus Micro game/rules 0.1.0 and Plain/Contrast resources 0.2.0. Micro requires strict resource theme v2; Disk Flipping and Falling Blocks retain strict v1. Semantic preflight validates the complete game/rules/resource meaning before atomic activation. Save/replay reopen, pins, quarantine, and repository repair recover exact archive/package/lock/approval identities without compatible-version substitution.

#### Golden and verification evidence

Golden label `g4-micro-tactics-v1`:

- state hash `8a7f2ac08f4e11f2c1be8a9e15e68e82d313e6f0d23b71e0a01203ea8702378e`;
- revision hash `6f4fc937d738079544885b8ceea2e2233e86f361a0ad458b2e6200c139dd7a70`;
- transcript hash `04370d8024bebff5003bdbf935ae274a807d7099707025843bfce96e4013ca89`.

Completed verification:

- `bun run clean-check` passed boundary 22/51, digest 5/6, core 92/3689, and web 441/4055; the production build passed.
- Full keyboard select → move → strike → end reached revision 4, `beta/select`. A resource swap preserved revision 4 and one canvas.
- Save and replay were stored; strict replay reopened revision 4. Disk Flipping and Falling Blocks each relaunched with one canvas and no alerts.
- A fresh offline reload had one canvas, no alerts, a controller, and accepted an offline save at revision 1. Console errors were empty.
- Axe reported zero violations; one contrast node was manually reviewed. Screenshot review after fixes found no clipping, overlap, or contrast defect.
- Exact toolchain evidence: Bun `1.3.14-canary.1+0d9b296af`, base Git `3822982ba1df059171e255deae498dbf4b151e22`, `bun.lock` SHA `e345af6780b15475563da2055ecf9acea979442e1bc6e92fd60bf983bafbeff1`, and the 209-file implementation-tree SHA `21a943ca7ed7a245e657a976a6039e6ecc6acef935c437a5760dec9550627b71` under the existing exclusion/hash process.

#### Falsification target

G4 would have failed if hex/graph masqueraded as square coordinates, projection altered adjacency/query/state, overlays used a different revision, paths depended on container iteration, or remount duplicated authority or canvas ownership. The completed evidence falsified none of these boundaries.

### 4. Match-3 — G5 complete

#### Mechanics

- The fixed 8 by 8 square board uses six colors, 20 moves, and a target score of 1000.
- An adjacent-cell swap commits only when it creates a match; rejected swaps leave revision, board, score, moves, and RNG unchanged.
- All matches are discovered from the resulting authoritative board and their simultaneous union clears exactly once.
- Score gained at each cascade depth is `10 * cleared * depth`; canonical gravity and seeded row-major refill repeat until stable.
- Stabilization is bounded at 64 cascades. A dead board uses at most 64 seeded deterministic shuffle attempts.
- A win is recognized before a loss when the target is reached on the last move.

#### Capability and layout

This completed probe stresses atomic commands, simultaneous set resolution, deterministic event sequences, repeated stabilization, seeded refill/shuffle, and separation of authoritative cascade order from visual choreography. Its exact rules contract is `@meshwork/rules-match-three/v1`, with `implementationId=meshwork.rules.match-three.g5` and `implementationDigest=sha256:96e47734a532953000078063254f1489800c2f83895ac7014c5911b4dcc1f30f`. Reviewed rules live at `apps/platform-web/src/rulesets/match-three/`; the lifecycle host is `apps/platform-web/src/features/play/match-three-game-host.ts`; input mapping is `apps/platform-web/src/input/match-three.ts`; presentation lives at `apps/platform-web/src/renderer/pixi/match-three-renderer.ts` and `apps/platform-web/src/renderer/pixi/match-three-presentation.ts`; tests live in `apps/platform-web/test/rulesets/match-three/` and the `apps/platform-web/test/match-three-*.test.ts` files. Catalog and package coverage lives in `apps/platform-web/test/platform/packages/` and the `apps/platform-web/test/package-*.test.ts` files.

#### Input and presentation

Pointer drag, click-click, touch, and keyboard selection normalize to the same swap command. The complete domain-event stream covers committed swaps, cascades, clears, falls, refills, score changes, shuffles, stabilization, and game completion. Rejected swaps are atomic and do not emit a domain event. Presentation may run the animation in full, accelerate it, or skip it, but cannot discover matches, choose refill order, submit hidden continuation commands, or delay authoritative cascade resolution until an animation callback. Platform input gating prevents conflicting user commands based on authoritative phase/state rather than animation state.

#### Deterministic fixtures

- **Invalid-swap:** an adjacent swap that creates no match stays at revision 0 with canonical board and RNG unchanged.
- **Cross-match:** overlapping horizontal and vertical matches clear their simultaneous union exactly once.
- **Multi-cascade seed 8:** canonical clear sets, falls, seeded row-major refill, event order, state/revision/transcript hashes, and final RNG state are fixed.
- **Ordering-adversary:** equivalent boards with different construction orders produce identical results.
- **Dead-board shuffle seed 2:** the fixed result, hashes, five attempts, 318 RNG draws, and legal-move proof are fixed.
- **Animation schedules:** full, accelerated, skipped, interrupted, and headless consumers observe the same authoritative transition and event stream.

#### Behavioral acceptance

- The complete swap-to-stable transition and its event sequence are fixed before presentation animation completes.
- Match sets, clear sets, fall destinations, refill order, RNG state, and stable-board hash match fixtures.
- All input forms produce the same normalized command.
- Renderer destruction mid-animation followed by remount from authoritative state cannot duplicate events or change state.

#### Renderer and package lifecycle checks

Pack switches during a stable state preserve the simulation hash. If switching is requested during animation, the platform may finish, cancel, or rebuild visuals, but must remount from the already authoritative state/event cursor. Unload removes gesture handlers, animation tasks, Pixi containers, texture references, and subscriptions. No pending visual callback may submit or reorder rule work after unload.

#### Golden and verification evidence

The seed-8 multi-cascade fixture records:

- state hash `89738df8203f6b2c40b3ef0b1e9609e7e5f661acb6203cc420dffd0eda6d3008`;
- revision hash `b6a01edc902dec3a3a67212bd9a37dc04cfe4ef3443758a5b0a3f56eb23c821a`;
- transcript hash `0c3b510de5e0bf6eaba6ddc0beafcaf7b95ae202a67ad74393b4517404270daa`;
- RNG value `502002592` after 11 draws.

The seed-2 shuffle fixture records:

- state hash `feb650b77844847de5f2c54c77c2827675defc334fba397610ae27f6bb95e4c2`;
- revision hash `eedda6e3edcde40c03c68a93f19f25c6d26236816bd3bc8d540f997c825a5ee8`;
- transcript hash `205b0c35de3f702826bc219fe3b1a62a6a8ed91632f8aaaf9c28da848440e983`;
- five shuffle attempts and 318 RNG draws.

Catalog and activation evidence preserves the prior ten coordinates and adds `@meshwork/game-match-three` and `@meshwork/rules-match-three` at `0.1.0` plus `@meshwork/resources-plain` and `@meshwork/resources-contrast` at `0.3.0`, for 14 coordinates total. Theme schema v3 adds the Match palette while v1 and v2 remain strict. The Match lock is `sha256:9f199c4cde06efdd63574c72233fd3b18088a5778eadf55f4cc2686e279e14c0`.

Completed verification:

- The final clean check passed boundary 22/51, digest 5/6, core 92/3689, and web 503/4794; the production build passed.
- A rejected swap stayed at revision 0. The known keyboard swap reached revision 1, score 160, and 19 moves; Tab reached the canvas.
- Animation skip and a resource-v3 switch preserved revision 1, score, moves, and one canvas. Save and replay each strictly reopened revision 1; query-only new-game, replay, invalid-record, and save navigation disposed and revalidated authority, and replay exposed a noninteractive read-only canvas.
- Canonical-root offline reload retained a controller, one canvas, and no alerts. A save created during animation reopened at revision 1, score 160, and 19 moves.
- Disk Flipping, Falling Blocks, and Micro Tactics each launched offline with one canvas and no alerts. Console output and page errors were empty.
- Axe reported zero violations; the one incomplete shell Import contrast check was manually confirmed high-contrast. Final screenshot review found no defects.
- Exact toolchain evidence: Bun `1.3.14-canary.1+0d9b296af`, `bun.lock` SHA `e345af6780b15475563da2055ecf9acea979442e1bc6e92fd60bf983bafbeff1`, and the 230-file implementation-tree SHA `dded7131e225fcde028316f73775f7b56a4d8e532377447add867bd279da0c80` under the existing exclusion/hash process.

#### Falsification target

This demo falsifies the architecture if cascade correctness depends on animation callbacks, array/object incidental ordering, or mutable renderer objects; if atomic swap resolution cannot be represented without Match-3-specific core code; or if the package lifecycle can replay a consumed event as a rule transition.

### 5. Capsule/Virus — G6 complete convergence test

#### Mechanics

- A seeded generator spawns a linked two-half capsule with data-defined colors and orientation.
- Logical ticks and player commands move or rotate the linked pair using deterministic transform/collision rules.
- Locking transfers both halves to settled occupancy while preserving or severing link metadata according to rules.
- Horizontal or vertical color runs clear capsules and viruses simultaneously.
- Unsupported capsule halves fall under deterministic gravity; linked pairs remain coupled only when both destinations permit the linked movement.
- Clear and gravity repeat to stability. Clearing all viruses wins; spawn failure or the declared blocked region loses.

#### Capability and layout

This completed fifth probe composes tick/RNG/transform/collision behavior from Falling Blocks with atomic match/cascade/stabilization behavior from Match-3. It additionally proves linked-entity invariants, partial-link severing, and terminal conditions without a new core primitive. Reviewed rules live at `apps/platform-web/src/rulesets/capsule-virus/`; the lifecycle host is `apps/platform-web/src/features/play/capsule-virus-game-host.ts`; input mapping is `apps/platform-web/src/input/capsule-virus.ts`; presentation lives at `apps/platform-web/src/renderer/pixi/capsule-virus-renderer.ts` and `capsule-virus-presentation.ts`; host/input/play/presentation/renderer tests are `apps/platform-web/test/capsule-virus-*.test.ts`; headless rules fixtures and tests are under `apps/platform-web/test/rulesets/capsule-virus/`; bundled package definitions and their tests are `apps/platform-web/src/platform/packages/bundled.ts` and `apps/platform-web/test/platform/packages/bundled.test.ts`.

#### Input and presentation

Keyboard and gamepad controls plus labeled touch controls normalize to move, rotate, soft-drop, and hard-drop commands. PixiJS supplies non-color glyphs and an accessible board description while visualizing links, lock, clears, severing, gravity, chains, and win/loss events. Full, accelerated, skipped, and immediate convergence are presentation-only. Presentation never decides which halves remain linked, which cells fall first, match ordering, gravity iteration, or when the next authoritative phase begins.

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

All lifecycle regressions from Falling Blocks and Match-3 passed together: installation and activation, cancellation-safe FIFO activation, aggregate grounded-lock/scheduler payload validation, atomic host takeover, cross-tab record ownership, complete activation rollback equality, post-commit abort compensation, recovery, exact save/replay reopen, cadence and convergence-mode variation, resource v4 switching, suspend/restore, exact-lock reload, one-canvas ownership, offline launch/save, and unload during active visual work. Teardown disposes continuous input/tick and cascade-animation wiring without altering the authoritative session.

#### Golden, package, and verification evidence

The exact approval contract is `@meshwork/rules-capsule-virus/v1`, with `implementationId=meshwork.rules.capsule-virus.g6` and `implementationDigest=sha256:ef03df639cf7bf3a1382e347126967c10c89e5800caa5924c6538c438607432b`. The exact Capsule lock is `sha256:3cdf663473296e8992335b91cedf7011dae5dcca0b270dd9ac6918087a552b03`. The deterministic reviewed corpus pins:

- snapshot `2f30a3fd5c03bb61f9ed6e80a440355a68f12c4e2e6c7020967dc23928d978e7`;
- transcript `fee1984d5dc9eb6efe7fed7841336094905dd1ed08787826d47b4653d27c707f`;
- revision hash `667940e12949c463452c08de59632541f5356d498d4560dec5ab814ef9df715d`;
- authoritative-facts hash `cae08629b9c40a64889db544dd92bf2c6e138025e1112ab05ee8ba6a3406a64b`.

The additive static catalog now contains 18 coordinates. Its four G6 logical package digest/archive digest/byte identities are:

| Coordinate                            | Logical package digest                                             | Exact archive digest                                               | Bytes |
| ------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ | ----: |
| `@meshwork/game-capsule-virus@0.1.0`  | `39e205c0ec21d8eea62677279a5b898bce30c37b1e83b2ca4d920842a59b04cc` | `8dadbe265443dd22a051ee02574a46bf499749af3e27cf02227ee384c940ee2f` |   759 |
| `@meshwork/rules-capsule-virus@0.1.0` | `5c1ad853d79320a414ea981ae95553aa26a8ddf8fa9603b86fb91cd1717e8b29` | `131cdfe5e101de66fccfc62c506e7e1235b343e6692f14a11b9330acace843c4` |   766 |
| `@meshwork/resources-plain@0.4.0`     | `271bbdefbad49dd406d005435465f538e72383289945ca72e823e6639ceb8ba9` | `9076e0cee2f66f5236a2cc566b502f41f85763325a3623b6e686a5074639128e` |  1187 |
| `@meshwork/resources-contrast@0.4.0`  | `69df930f7112349397a8f848d14b42f3ef51398e2d10645f3d4345bcb8f29ab9` | `8dff2412c3d400e7cb599f7cdf1c23a4efdd23e417c21a6cf39eeed26717b740` |  1089 |

G6 reused the established core semantics without adding or changing a primitive; the frozen 19-file core tree hashes to `cac2118112a6c30a18f94637828f7e5ed03d90f4610286159dd1787cce9ce204`. The clean check passed boundary 22/51, digest 6/7, core 92/3689, and web 617/5936; the production build passed. Browser proof exercised all five routes with one canvas and no errors, Capsule controls, Plain/Contrast switching, replay, save, and offline launch/save. Axe 4.12.1 reported zero WCAG A/AA violations, with one indeterminate overlap contrast check; responsive game grids rendered 5/3/2/1 columns.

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

G3 retrofitted Disk Flipping and Falling Blocks with two original declarative resource packages. The packs differ only in bounded presentation data and share no rule data; the authority hashes remain the canonical G1-v2/G2 hashes because G3 does not change rules semantics.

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

The current G0–G7 generic content coordinates are fixed implementation identities, not registry-published npm packages:

```text
@meshwork/game-disk-flipping@0.1.0
@meshwork/rules-disk-flipping@0.1.0
@meshwork/game-falling-blocks@0.1.0
@meshwork/rules-falling-blocks@0.1.0
@meshwork/game-micro-tactics@0.1.0
@meshwork/rules-micro-tactics@0.1.0
@meshwork/game-match-three@0.1.0
@meshwork/rules-match-three@0.1.0
@meshwork/resources-plain@0.1.0
@meshwork/resources-contrast@0.1.0
@meshwork/resources-plain@0.2.0
@meshwork/resources-contrast@0.2.0
@meshwork/resources-plain@0.3.0
@meshwork/resources-contrast@0.3.0
@meshwork/game-capsule-virus@0.1.0
@meshwork/rules-capsule-virus@0.1.0
@meshwork/resources-plain@0.4.0
@meshwork/resources-contrast@0.4.0
```

These five app-local demos and 18 static catalog coordinates remain internal. G7 supports only format mechanics; it does not expose executable rules, a ruleset SDK, or a Pixi adapter.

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

G7 records additionally include the bootstrap candidate tarball (24,984 bytes, `sha256:4f43721c7d839aae7e4632a80b02c6e67ad0050dfb196cc9867ae8131ebc658c`), candidate fixture (903 bytes, logical digest `sha256:ec3723e18897e73ca4ab623a4e725e9bcd163e4f56cc28ad2222eb58d0a17ea9`, archive digest `sha256:def9aed2c7efb5199f3814bbb01b2ed72a721290ad5f82f66b87f2e8c3a68d9f`), final six-file tarball (33,315 bytes, `sha256:9c1a000452fe609c8003ed5ccff81498f5b3d3457e4526f5e19fb07a9616185d`), and final fixture (658 bytes, the same logical digest, archive digest `sha256:8d852695c3c63ced131df504fbae1c2f6ab395d0a3aea8d770bb9c218bb23b4b`, payload digest `sha256:074b219621b6a9ff20f885b935d47a29b1907c926f24966b9c093f8c0edcee46`). The unchanged platform selected exact `@fixture/rules-only-game@0.2.0`, generated lock digest `sha256:4a53e2b90e17f1849778500ca288d6af69f7b0819a25f7a9f063059138c81d75`, accepted revision 0→1, and retained exact identity/one canvas offline while an uncached fetch failed. Counts were boundary 25/66, rules digest 6/7, package-format 74/251, core 92/3,689, and web 566/5,748.

A green screenshot or playable loop is not gate evidence without the deterministic record.

## Final framework criterion

Before public APIs move beyond 0.x, Disk Flipping, Falling Blocks, Micro-tactics, and Match-3 must pass their headless, presentation, topology, projection, resource-equivalence, replay, persistence, and lifecycle gates. Capsule/Virus must then pass last as the convergence test without requiring a new core primitive.

The decisive architecture criterion is repository-wide and explicit:

> Shared framework, platform loading, package lifecycle, persistence, replay, topology, input, and renderer code contain no branch on a game ID (nor an equivalent branch on manifest ID, route, asset name, or package filename). All demo variation enters through validated contracts, reviewed rules/data, commands, topology, and declarative resources.

The completed G7 out-of-tree fixture confirms the authoring/loading seam and supports package-format 0.1.0 without justifying `ruleset-sdk`, `adapter-pixi`, or `test-kit`. Any game-ID branch still fails the gate even if all demos appear playable.
