# Meshwork Optional Future Roadmap

## Status and decision rules

**Status:** Unfinished, optional, and uncommitted. Nothing in this file is accepted, scheduled, implemented, required, or promised.

The completed baseline is [G0–G7](roadmap.md), ending at [G7](roadmap.md#g7--out-of-tree-authoring-and-loading-seam-proof). This file is a set of falsifiable plans from which a later user may select one or more capabilities, each through an independent approval. It is not a sequence that starts automatically.

1. Every capability in this file requires its own user-approved capability brief before design or implementation begins. Approval of one row in the decision matrix does not approve any other row, any capability that row marks as unnecessary, or a generic backend.
2. The brief must name the user outcome, accountable owner, data owner, threat model, trust boundaries, consent model, retention/deletion policy, abuse controls, legal/operational constraints, availability and recovery objectives, measurable SLOs, and why the existing G7 baseline is insufficient for that outcome. Remote capabilities must also explain why local-only behavior is insufficient.
3. Elysia, PostgreSQL, and object storage are conditional implementation choices, introduced only when the accepted capability demonstrates a need. Redis, microservices, multiple databases, generalized service decomposition, and shared infrastructure are not defaults.
4. The complete offline product, install-from-file path, local saves/replays, all five demos, and current public `@meshwork/package-format@0.1.0` API remain independent of this file, login, accounts, and network availability.
5. Current public APIs remain 0.x. A remote API has its own preview and stability track and cannot inherit stability from core or package-format.
6. Exact archive, logical package, rule implementation, API, format, and `coreSemanticsVersion` identities remain distinct. Network provenance never substitutes for local content validation or deterministic conformance.
7. Third-party native JS, TS, Wasm, dynamic imports, package-owned Worker code, npm/Bun-installed rules, lifecycle hooks, and executable package UI remain forbidden. A separately approved platform-owned restricted interpreter may execute only its own bounded declarative instruction format.
8. A capability exits its plan only when all of its capability-specific evidence is recorded. Partial completion does not activate sibling capabilities.

## Capability decision matrix

| Capability                | Separate brief              | Requires registry | Requires restricted interpreter   | Requires account identity           | Conditional persistence                         | Can ship independently   |
| ------------------------- | --------------------------- | ----------------- | --------------------------------- | ----------------------------------- | ----------------------------------------------- | ------------------------ |
| Registry fetch            | `REGISTRY_FETCH`            | Yes, itself       | No                                | No for public fetch                 | Metadata; immutable object storage if justified | Yes                      |
| Publishing                | `REGISTRY_PUBLISH`          | Yes               | No                                | Publisher identity only             | Metadata and immutable archives if justified    | Yes, with registry fetch |
| Restricted interpreter    | `RESTRICTED_INTERPRETER`    | No                | Yes, itself                       | No                                  | None by default                                 | Yes, using local files   |
| Cloud saves               | `CLOUD_SAVES`               | No                | No                                | Usually owner identity              | Canonical metadata/blob storage as justified    | Yes                      |
| Replay sharing            | `REPLAY_SHARING`            | No                | No                                | Publisher identity only if required | Immutable share record/blob storage             | Yes                      |
| Authoritative multiplayer | `AUTHORITATIVE_MULTIPLAYER` | No                | No for approved first-party rules | Player/session identity             | Session/checkpoint/result records               | Yes                      |

“Requires account identity” means only the minimum identity needed by that capability; it does not approve a general account/profile/social system. Publishing may be accepted without the restricted interpreter. The interpreter may be accepted for locally imported packages without a registry. Cloud saves, replay sharing, and multiplayer are three independent G9 selections.

## Conditional dependency graph

```mermaid
graph LR
  G7[Completed G7 baseline]
  RF[Registry fetch]
  RP[Publishing]
  RI[Restricted interpreter]
  CS[Cloud saves]
  RS[Replay sharing]
  MP[Authoritative multiplayer]
  SEC[Applicable server security prerequisites]

  G7 --> RF
  RF --> RP
  G7 --> RI
  G7 --> CS
  G7 --> RS
  G7 --> MP
  SEC --> RF
  SEC --> RP
  SEC --> CS
  SEC --> RS
  SEC --> MP
  RF -. not required .- RI
  CS -. independent .- RS
  RS -. independent .- MP
```

The `SEC` node is a checklist, not approval of G8. When a G9 capability skips G8, it must implement the applicable endpoint, identity, upload, audit, recovery, and client-distrust prerequisites itself.

## Shared activation guardrails

Before activating any selected capability:

- [ ] Record the exact user-approved brief ID and approval decision; rejected or undecided siblings remain disabled.
- [ ] Define flags/routes/storage namespaces so enabling this capability cannot expose sibling endpoints, UI, jobs, tables, buckets, or credentials.
- [ ] Enumerate data classes, owner/controller, consent, allowed readers/writers, retention clock, deletion behavior, backup deletion lag, export, and incident owner.
- [ ] Set numeric request, object, message, concurrency, rate, storage, and recovery bounds; denial must be safe and observable.
- [ ] Define authentication and authorization per endpoint, including anonymous behavior, revocation, replay protection, audit events, and secret/key separation.
- [ ] Define protocol versions, exact identity pins, compatibility rejection, retry/idempotency, timeout, error semantics, and downgrade behavior before implementation.
- [ ] Prove the web client treats every remote byte and claim as untrusted and retains complete local validation.
- [ ] Prove network disabled/server stopped preserves every G3–G7 install-from-file, load, save, replay, recovery, and demo path.
- [ ] Add only the least persistence required by the brief. Prefer one conditional Elysia composition and one PostgreSQL database/object store over speculative services. Do not add Redis without measured requirements.
- [ ] Assign operational SLOs, alert thresholds, backup/restore tests, key/secret recovery, breach/abuse response, and rollback ownership.
- [ ] Label the capability preview separately; do not change the current public API or offline release claim.

## G8 — Optional registry and restricted runtime

**Status:** Optional and uncommitted; neither selection is accepted.<br>
**Depends on:** [completed G7](roadmap.md#g7--out-of-tree-authoring-and-loading-seam-proof), plus a separate accepted brief for each selected capability.<br>
**Independent paths:** registry fetch/publishing and restricted interpreter may be selected separately.

### Objective

Add only an explicitly accepted package registry/publishing outcome and/or, independently, a platform-owned restricted deterministic instruction runtime. Preserve a fully functional offline product and all existing package restrictions.

### G8A — Registry and publishing

#### Capability acceptance

The `REGISTRY_FETCH` brief must identify discoverability/fetch outcomes. `REGISTRY_PUBLISH` is a second decision and must identify publisher workflow, moderation, abuse, takedown, and provenance outcomes. Fetch approval does not approve uploads; publishing approval does not approve executable rules or the interpreter.

For each accepted brief, record:

- accountable service, security, moderation, and data owners;
- actors and assets, tenant boundaries, attacker capabilities, supply-chain and insider threats;
- metadata/archive ownership, consent and license/provenance assertions, retention and deletion or tombstone rules;
- numeric availability, latency, durability, recovery-time and recovery-point objectives, and support/error budgets;
- endpoint inventory, authorization matrix, abuse/rate/quota policy, audit retention, and incident/escalation path.

#### Protocol, identities, and trust roots

1. Version the fetch, metadata, publish, moderation, and revocation protocols independently from `.nmesh` format and package API versions.
2. Address immutable artifacts by exact transported `archiveDigest` and canonical logical `packageDigest`; never treat one as the other. Bind coordinate/version records to both.
3. Define canonical metadata encoding, request/response schemas, pagination, conditional requests, idempotency keys, retry windows, denial-safe errors, and maximum sizes before endpoints exist.
4. Provision offline-verifiable trust roots with explicit environments, key IDs, algorithms, thresholds, custody, separation, expiry, rotation, compromise recovery, and bootstrap/update procedure. No trust-on-first-use fallback may silently replace a pinned root.
5. Use TUF-like root, targets, snapshot, and timestamp roles. Specify delegated target scopes, threshold signatures, consistent-snapshot naming, metadata version monotonicity, expiry behavior, root rotation, emergency recovery, rollback protection, and freeze detection.
6. A client must reject expired, insufficient-threshold, wrong-role, rollback, freeze, inconsistent-snapshot, unauthorized-delegation, unknown-root, or digest-mismatched metadata. Offline local content remains available when refresh cannot complete.
7. Transparency claims are limited: claim equivocation detection only when every applicable publication path is mandatorily append-only and clients verify signed inclusion and consistency proofs against a defined checkpoint policy. Otherwise describe the log as audit evidence only and make no split-view/equivocation-detection guarantee.

#### Publisher, moderation, and revocation lifecycle

1. Define publisher enrollment, identity proof, key registration, scoped authority, key rotation/recovery, automation tokens, least privilege, and publisher offboarding.
2. Bind each publication to publisher provenance, immutable artifact identities, exact metadata version, policy result, and audit event. Replayed publication requests are idempotent or rejected without creating a second identity.
3. Define namespace claims/transfers, version immutability, replacement prohibition, duplicate-content policy, dependency policy, and conflicts between publisher deletion and existing pins.
4. Separate automated validation, moderation quarantine, revocation, and legal/abuse takedown states. Record who may transition each state, required evidence, appeal/review, notifications, and audit trail.
5. Revocation/quarantine must not silently delete a user’s pinned local package, save, replay, or lock. The client shows provenance and current policy state, blocks newly forbidden activation where policy requires, and offers explicit export/delete/recovery choices.
6. Define compromised publisher/root/targets key procedures, blast-radius analysis, metadata re-signing, client refresh urgency, and recovery evidence.

#### Upload and storage path

1. Stream uploads; do not buffer unbounded archives in process memory. Enforce authenticated concurrency, request body, compressed bytes, expanded bytes, entry count, per-entry size, image dimensions, decompression ratio, CPU/time, storage, and daily publisher quotas while reading.
2. Stage to a non-public, non-canonical location. Reject truncation, trailing data, traversal, absolute paths, normalized/case collisions, duplicate entries, nested archives, forbidden types/content, malformed strict JSON, digest mismatch, and quota overrun without partial publication.
3. Independently recompute `archiveDigest` from exact bytes and `packageDigest` from canonical logical content. Run the complete server-side `.nmesh` revalidation even when a publisher supplied hashes or signatures.
4. Commit immutable object bytes and canonical metadata atomically or through a recoverable transaction/outbox state machine with explicit orphan cleanup. Interrupted uploads remain resumable only if the protocol authenticates and bounds chunks; otherwise they are discarded.
5. Revalidate stored artifacts on security-rule changes and before restore/migration. Record validator/version identities and quarantine discrepancies; never mutate an immutable published version in place.
6. Object storage is conditional on accepted archive durability/scale requirements. PostgreSQL is conditional for canonical metadata, authorization, moderation, and transactional records. Document backup, restore, integrity scrub, deletion/tombstone, and regional ownership semantics.

#### Conditional server composition

Only after a registry capability is accepted, `apps/platform-server` may be introduced with:

- side-effect-free `app.ts` composition;
- executable `index.ts` as the process boundary;
- lifecycle-owned `runtime/` resources with deterministic startup/shutdown;
- capability-scoped `modules/` rather than a generic service layer;
- an Eden type-only client contract that does not import server runtime code into the web app;
- explicit dependency direction, authentication middleware ownership, structured audit/error boundaries, health/readiness, graceful drain, and secret separation.

Do not create a server for architectural symmetry. Do not add Redis, queues, multiple databases, or microservices by default. A transactional outbox or background worker is justified only by a named consistency/recovery requirement and remains capability-scoped.

#### Client distrust and offline degradation

1. Treat registry responses, metadata, signatures, transparency proofs, and archives as untrusted input.
2. Verify trust metadata and exact archive bytes, then execute the unchanged local G3 validation, strict content restrictions, logical digest recomputation, dependency resolution, approval, and atomic activation pipeline. A valid signature/hash never bypasses safety checks.
3. Cache with exact identities and explicit provenance. Never replace a lock-pinned version by range compatibility or server preference.
4. On network loss, expiry, quarantine, revocation, unavailable dependencies, or incompatible protocol, preserve local install-from-file, existing usable pins under defined policy, export, and actionable recovery. No remote retry may ambiguously activate content.

#### Registry deliverables

- Accepted `REGISTRY_FETCH` and, if selected, `REGISTRY_PUBLISH` briefs and authorization/threat/data/SLO records.
- Versioned protocols, schemas, exact identity model, TUF-like role/rotation/recovery policy, and trust-root bootstrap fixtures.
- Conditional Elysia composition and only justified persistence/storage.
- Fetch and optional stream-stage-revalidate-publish paths with publisher, moderation, quarantine, revocation, and audit workflows.
- Client provenance and offline-degradation UX with unchanged local activation.
- Operational key-compromise, backup/restore, interrupted-commit, and abuse recovery evidence.

#### Hostile tests

- Authorization matrix covers anonymous, reader, publisher, moderator, operator, revoked key/token, cross-tenant, and expired session cases for every endpoint.
- Reject malformed schemas, unknown fields where forbidden, oversized headers/bodies/metadata, slow streams, traversal, duplicates/collisions, truncation/trailing bytes, nested archives, forbidden content, decompression bombs, image bombs, digest mismatches, replayed publications, quota abuse, and partial commits.
- Verify threshold, wrong-role, expiry, root rotation, rollback, freeze, delegation escape, consistent-snapshot, unknown-root, and key-compromise/recovery fixtures.
- Verify exact-byte archive identity and independently recomputed logical identity; repacking may change `archiveDigest` without changing `packageDigest`.
- Where mandatory transparency is selected, reject missing/forged inclusion, stale checkpoint, inconsistent consistency proof, and split-view fixtures. Without it, verify the product makes no equivocation-detection claim.
- Exercise concurrent namespace/version claims, publish retry, interrupted upload/commit, moderation race, quarantine/revocation during fetch, restore corruption, and orphan cleanup.
- Stop the server and disable networking; all G3–G7 offline behaviors continue unchanged.

#### Registry exit criteria

- Every deployed component traces to one accepted registry capability and numeric requirement.
- Registry and client independently validate bytes; trust provenance never substitutes for content restrictions.
- TUF-like metadata, trust-root lifecycle, rollback/freeze behavior, publisher/moderation/revocation ownership, and recovery are falsified by hostile fixtures.
- Publication is immutable and atomic; failures cannot expose partial content or ambiguously activate a version.
- Transparency wording matches the proofs actually required on every publication path.
- Offline Meshwork remains complete without Elysia or the registry.

#### Registry non-goals

- No interpreter, native rule modules, executable package UI, package-controlled network/worker authority, general accounts, social profiles, cloud saves, replay sharing, multiplayer, global search/recommendation, monetization, Redis, or microservice decomposition unless separately accepted.

### G8B — Platform-owned restricted interpreter

#### Independent capability brief

`RESTRICTED_INTERPRETER` must state the concrete rule-authoring outcome that cannot be met by approved first-party native rules or declarative resources. It must separately accept the expanded attack surface, deterministic-semantics ownership, supported instruction lifecycle, incident response, and long-term compatibility cost. A registry is neither required nor implied.

#### Instruction and semantic contract

1. Define a platform-owned, non-host bytecode/instruction schema with a magic/version, canonical encoding, typed values, instruction set, control flow, functions/frames if any, state layout, imports/capability declarations, and validation rules. Packages contain data in this format, never JS/TS/Wasm or Worker source.
2. Specify every instruction’s deterministic transition, error, event ordering, integer/overflow behavior, collection ordering, canonical serialization, RNG access, topology access, and cost. Exclude floating-point behavior unless a bit-exact portable semantic and conformance corpus is accepted.
3. Version interpreter semantics independently and pin the exact version in packages, approvals, saves, replays, locks, and sessions. Unknown or incompatible versions fail before execution; no best-effort reinterpretation.
4. Provide schema-validated request/response/event RPC. Messages carry bounded canonical values, session identity, revision/sequence, and explicit error variants; reject unknown messages and stale/cross-session replies.
5. Expose only enumerated deterministic capabilities. No DOM, Vue, Quasar, PixiJS, network, filesystem, storage, clock, timers, environment, process, dynamic import, host object, ambient randomness, or shared mutable authority.

#### Bounds, isolation, and approval

1. Assign deterministic gas to every instruction and bounded aggregate operation. Define per-command/tick/session budgets, precharge or incremental charging, exhaustion state, and proof that the same input/version exhausts at the same logical point.
2. Bound bytecode size, validation work, stack/frames, heap/state, collection cardinality, message size/count, event count, transcript growth, RNG draws, and output. Allocation failure and bound violations fail closed without partial authoritative commit.
3. Run each instance in a disposable platform-owned Worker in the browser or disposable process on a server, created from fixed platform code. Never reuse a compromised instance or share mutable authority between sessions.
4. Apply CSP/Worker policy, no ambient imports, structured-clone/schema barriers, termination cleanup, and host-side ownership of authoritative commit. The interpreter proposes a complete transition; the host validates and atomically commits it only on successful bounded completion.
5. Add an operational wall-time watchdog that terminates a container when deterministic gas accounting fails to make timely progress. Wall time is containment only: it never enters snapshots, replay, hashes, or deterministic outcomes and is not represented as a deterministic gas-exhaustion event.
6. Execute only immutable approvals binding exact instruction payload/logical digest, instruction semantics version, capability set, schemas, API/format/`coreSemanticsVersion`, and expected rule identity. Any mismatch fails before instance creation.
7. Define approval review, signing/ownership, revocation/quarantine, compatibility, retention, and incident handling. Interpreter availability does not authorize arbitrary downloaded instruction packages.

#### Interpreter deliverables

- Accepted interpreter brief, semantics specification, canonical encoder/validator, instruction cost table, capability registry, and version policy.
- Platform-owned interpreter plus browser Worker and, only if required by an accepted server capability, disposable server-process host.
- Typed bounded RPC, atomic host commit, isolation lifecycle, deterministic gas/memory/message enforcement, and operational watchdog.
- Immutable approval records and review/revocation workflow for exact programs.
- Cross-host conformance corpus, hostile-program corpus, replay/version migration evidence, and offline local-file demonstration.

#### Interpreter hostile tests

- Reject malformed encoding, unknown opcode/version/capability, invalid control flow/types, stack under/overflow, arithmetic boundary errors, oversized constants/collections/messages/events/state, excessive RNG, and schema confusion before or during bounded execution.
- Prove attempts at host import, network, DOM, storage, clock/timer, environment, process, dynamic code, prototype/object escape, cross-session message, stale response, and shared-memory access fail closed.
- Prove deterministic gas exhaustion occurs at the same instruction and preserves prior authoritative state across repeated browser/server runs and presentation cadences.
- Prove memory/message/output bounds and validation work cannot create partial authoritative commits or corrupt active packages, saves, replays, or another host session.
- Force watchdog termination independently of gas; verify it is an operational aborted attempt, creates no replay event/result, disposes the container, and preserves the last committed state.
- Repeated normal runs under different wall-clock speeds converge on byte-identical snapshots, events, RNG state, transcript, and hashes.
- Reject unapproved payload/digest/capabilities/schemas and revoked approvals before execution.
- With interpreter features disabled or unavailable, every native first-party and local package G3–G7 path remains unchanged.

#### Interpreter exit criteria

- The instruction format and every semantic/cost/bound are explicit, versioned, portable, deterministic, and covered by conformance fixtures.
- No package controls host-language code or gains ambient authority.
- Each instance is disposable and isolated; only a complete successfully validated transition can commit.
- Gas exhaustion is deterministic; wall-time kill is operational containment; neither corrupts host state.
- Exact approval is mandatory and independently revocable.
- The interpreter can be disabled without degrading the completed offline baseline.

#### Interpreter non-goals

- No general-purpose language, JIT, host FFI, arbitrary Wasm/JS/TS, package Worker, network/filesystem/storage API, nondeterministic clock, native plugin, executable UI, registry, publishing, cloud, or multiplayer unless separately accepted.

### G8 selection checklist

- [ ] Select `REGISTRY_FETCH`, `REGISTRY_PUBLISH`, `RESTRICTED_INTERPRETER`, or an explicit combination; leave all others off.
- [ ] For registry-only, confirm instruction packages remain forbidden and no interpreter UI/API is exposed.
- [ ] For interpreter-only, prove local import works without registry routes, publisher identity, or server.
- [ ] For fetch-only, confirm all upload/publisher/moderator endpoints and credentials are absent.
- [ ] For publishing, confirm fetch/trust roots are accepted and moderation/revocation ownership exists.
- [ ] For any server selection, complete shared activation guardrails and conditional persistence decisions.
- [ ] Record independent exit evidence for each checked capability.

## G9 — Optional cloud and authoritative multiplayer

**Status:** Optional and uncommitted; no G9 capability is accepted.<br>
**Depends on:** [completed G7](roadmap.md#g7--out-of-tree-authoring-and-loading-seam-proof), a separate accepted G9 capability brief, and the applicable server-security prerequisites below. Neither a registry nor the restricted interpreter is mandatory.<br>
**Independent paths:** cloud saves, replay sharing, and authoritative multiplayer are independently selectable.

### Objective

Add only accepted cloud-save, replay-sharing, and/or authoritative-multiplayer outcomes without weakening exact-version determinism, content restrictions, ownership boundaries, or offline operation.

### Security prerequisites when G8 is skipped

Each selected G9 capability must implement, test, and own the applicable G8-equivalent controls rather than claiming a dependency on an unimplemented gate:

- technology-neutral, side-effect-free server composition; lifecycle-owned runtime; capability-scoped modules; a type-only client contract; explicit dependency direction; graceful drain; health/readiness; and secret separation. Elysia-specific composition applies only when the accepted capability separately justifies Elysia;
- endpoint inventory and authorization matrix, tenant/owner isolation, credential/key rotation and revocation, replay protection, audit records, denial-safe errors, and abuse response;
- streaming request/message limits, strict schemas, quotas, independent digest recomputation, staged validation, atomic/recoverable commit, idempotency, orphan cleanup, backup/restore, and integrity scrubs where uploads/persistence apply;
- explicit ownership, consent, readers/writers, retention, deletion/tombstone and backup-lag behavior, export, encryption in transit/at rest, incident ownership, and numeric SLO/RTO/RPO;
- hostile-client distrust, exact pins, compatibility rejection, offline degradation, and no signature/hash bypass of local validation.

These prerequisites approve no registry, publishing, transparency system, or interpreter. Elysia/PostgreSQL/object storage remain conditional; Redis and microservices remain out of scope without a separate measured requirement.

### G9A — Cloud saves

#### Capability brief and data contract

`CLOUD_SAVES` must identify the cross-device/backup outcome, account/identity necessity, data owner/controller, explicit upload and restore consent, authorized devices/readers, encryption and key ownership, regions, retention, inactivity expiry, deletion including backups, export, quotas, conflicts, support, abuse, and recovery SLOs.

1. Preserve the strict G3 save record and exact lock graph, `archiveDigest`, `packageDigest`, rules approval tuple, `implementationId`, `implementationDigest`, schemas, format/API/`coreSemanticsVersion`, trusted initial definition, RNG state, complete validated command/tick transcript, and optional claimed checkpoints.
2. Treat every uploaded/downloaded save as hostile. Stream and bound it, strictly validate schema/canonical values and exact pins, and replay from the trusted initial definition before using a claimed snapshot.
3. Define immutable save revisions with server-assigned record identity, owner, generation/version, content digest, creation provenance, and idempotency key. Never overwrite history ambiguously.
4. Specify conflict semantics before UI: for example, compare-and-swap creates a new revision or returns a conflict containing opaque revision metadata. Do not silently choose latest wall-clock timestamp, merge authoritative transcripts, or replace exact dependencies.
5. Define dependency-unavailable recovery: preserve the record, show exact missing identities, permit export/deletion, and never substitute a compatible range.
6. Separate local deletion, cloud deletion, account deletion, retention expiry, legal hold if applicable, and backup purge. Make completion/lag visible and testable.

#### Cloud-save deliverables, tests, and exit

Deliver: capability/data/threat/API contracts; conditional identity and persistence; bounded upload/download; immutable revision/conflict model; consent/retention/deletion/export UX; exact-pin restore; operational restore evidence.

Tests must cover owner/cross-tenant authorization, revoked device/token, consent withdrawal, malformed/oversized records, quota, duplicate/reordered retry, concurrent compare-and-swap conflict, forged hashes/checkpoints, altered locks/digests, unknown implementation/semantics, missing dependencies, encryption/key rotation, retention expiry, account deletion, backup-purge lag, database/object restore, and server outage. A downloaded save must pass the same strict local revalidation/replay as a local hostile record.

Exit only when ownership and deletion are demonstrable end to end, conflicts never lose or silently merge authority, exact pins are preserved, restore converges deterministically, recovery meets the accepted SLOs, and local saves remain fully usable without account/network.

Non-goals: replay publication, multiplayer, collaborative saves, server-side gameplay, general file sync, social profile, registry, interpreter, or cross-title transcript merging.

### G9B — Replay sharing

#### Capability brief and immutable share model

`REPLAY_SHARING` must identify who publishes, who may view, whether unlisted/private/public discovery exists, consent for player identity/content, provenance/license assertions, moderation owner, retention/deletion/tombstone rules, abuse/report/appeal process, quotas, scanning limits, and availability/recovery objectives.

1. A share is an immutable record binding share ID, uploader/owner as required, exact replay content digest, exact package/rule/implementation/version pins, creation provenance, visibility policy, and moderation state. Editing creates a new immutable share/version; a mutable title/description, if allowed, is non-authoritative metadata.
2. Upload is streamed, bounded, strictly schema/content validated, digest recomputed, and deterministically replayed before publication. A share URL or signature never makes the replay safe or its dependencies available.
3. Define visibility authorization, capability-link entropy/rotation if unlisted, indexing policy if public, crawler/cache behavior, expiration, report/takedown/quarantine, appeal, deletion/tombstone, and notification semantics.
4. Preserve exact dependency failures. Viewers receive an actionable missing/revoked/incompatible identity state, never substituted packages.
5. Treat displayed metadata and user text as untrusted; bound and escape it under existing CSP/Trusted Types policy. Content scanning does not approve executable content.
6. If players other than the uploader are identified, require their applicable consent or use a brief-approved pseudonymous/redacted representation.

#### Replay-sharing deliverables, tests, and exit

Deliver: capability/API/data/threat/moderation contracts; immutable share store and exact-pin viewer; bounded validation/replay pipeline; visibility/consent/deletion/report/quarantine UX; audit and restore evidence.

Tests must cover unauthorized/private access, unlisted-token guessing/rotation, owner isolation, malformed/oversized/forged replay, altered pins, unknown semantics, missing/revoked dependencies, duplicate upload idempotency, moderation/upload race, quarantine during view, metadata injection, report abuse, retention/deletion/tombstone/cache behavior, backup restore, and network loss. Server and browser deterministic replay must converge where both execute validation; otherwise the client must still run complete local validation.

Exit only when every published record is immutable and reproducible from exact identities, authorization/consent/abuse/deletion are falsified by hostile cases, unavailable dependencies fail explicitly, and local replay creation/opening remains independent of sharing.

Non-goals: cloud saves, live spectators, comments, feeds, follows, leaderboards, monetization, multiplayer, registry, interpreter, or general social features.

### G9C — Authoritative multiplayer

#### Capability brief and conditional rules extraction

`AUTHORITATIVE_MULTIPLAYER` must name supported rulesets/modes, players and session owners, identity/consent, regions, fairness and abuse model, retained session/chat/spectator data, deletion, latency/availability/recovery targets, match abandonment policy, dispute artifact access, and operational authority.

Only when authoritative multiplayer is accepted, create one runtime-neutral first-party rules workspace for every server-supported ruleset. In one clean cutover:

1. Move that reviewed implementation, approval metadata generation, and headless fixtures from app-local ownership.
2. Migrate both `platform-web` and `platform-server` to the same package and delete the old app-local implementation; duplicate client/server rule copies are forbidden.
3. Permit dependency on core contracts only. Forbid dependency on either app, Vue/Quasar/PixiJS, Elysia/HTTP, persistence, network, DOM, clock, timers, environment, process, dynamic import, or ambient randomness.
4. Keep non-multiplayer rulesets app-local unless a separate consumer justifies extraction. Multiplayer acceptance is not a blanket SDK or public-package extraction decision.

#### Server-authoritative protocol

1. Clients authenticate and negotiate protocol version, exact approved rules tuple, `implementationId`, `implementationDigest`, command/state/event schemas, package pins, API/format versions, and supported `coreSemanticsVersion` before session creation. Reject unknown identities, mismatches, unsupported versions, or web/server digest disagreement.
2. The server creates and owns the trusted initial definition, seed/RNG state, logical tick/turn schedule, participant roles, authoritative state, events, checkpoints, and result. Clients submit commands, acknowledgements, and connection intent—not state, RNG, score, tick, outcome, checkpoint, or another player’s command.
3. Give every client command a session ID, player/role, strictly monotonic sequence, idempotency key or sequence-defined duplicate behavior, schema version, and deadline/turn reference. Define deterministic handling for duplicate, gap, reorder, late, unauthorized, illegal, oversized, and rate-exceeding commands.
4. Define logical tick/turn deadlines separately from transport wall time. The server decides accepted command order and records logical decisions; wall-clock scheduling and timeout observation remain operational inputs represented only through explicit server-owned protocol decisions.
5. Make commit/response retry-safe. Specify acknowledgement, last accepted sequence, reconnect token/expiry, resume authorization, authoritative checkpoint fetch, transcript catch-up, and stale-connection fencing. Reconnect never accepts client state as truth.
6. Persist bounded canonical checkpoints and accepted command/tick transcript with exact identities and hash chain or equivalent integrity evidence. Define checkpoint cadence, atomic commit boundary, interruption behavior, terminal result uniqueness, and retention/deletion.
7. On interruption, recover one committed authoritative session/checkpoint or mark one clearly aborted result. Never produce two winners or divergent canonical results.
8. Negotiate optional spectator scope separately with read-only bounded data and privacy policy; no spectator endpoint exists unless its brief explicitly accepts it.

#### Hostile clients, rate bounds, and isolation

- Treat every client as hostile. Enforce authentication/authorization, participant/session isolation, strict schema/canonical values, maximum message and transcript sizes, per-identity/IP/session command and reconnect rates, concurrent-session limits, replay protection, stale fencing, and auditable denial reasons.
- Isolate sessions so resource exhaustion, invalid rules state, or process failure cannot mutate another session. Define CPU/memory/tick/backlog bounds and graceful overload/abort behavior.
- Execute only exact approval-bound first-party identities. Do not use the G8 interpreter unless separately accepted for multiplayer with its own brief and evidence.
- Ensure observability excludes secrets and minimizes player data while retaining enough canonical facts for deterministic incident reconstruction.

#### Desynchronization artifacts

On any checkpoint, event, or final-hash disagreement, create a bounded deterministic incident artifact containing protocol and semantics versions, exact package/approval/implementation identities, trusted initial definition, seed and initial/current RNG state, accepted commands and logical ticks in server order, checkpoint state/RNG/event/revision hashes, final server result, client-reported hashes as untrusted claims, and integrity metadata. Redact account/network secrets. The artifact must replay headlessly and distinguish simulation divergence from transport/presentation failure.

#### Multiplayer deliverables

- Accepted multiplayer capability, threat/data/fairness/protocol/SLO contracts.
- Conditionally extracted shared runtime-neutral first-party rules packages with old copies removed and web/server digest equality.
- Server-authoritative version/approval negotiation, command protocol, sequencing/idempotency/deadlines, checkpoints, reconnect/resume, terminal record, and interruption recovery.
- Hostile-client bounds, isolation, authorization, rate enforcement, auditability, and operational restore evidence.
- Deterministic desync artifact generator/replayer and client mismatch/reconnect/abort UX.

#### Multiplayer tests

- Clients cannot set state, RNG, score, tick, deadline outcome, checkpoint, terminal result, or another player’s command.
- Reject unknown/mismatched approvals, implementation digests, schemas, package pins, protocol/API/format/core semantics versions before session creation.
- Duplicate, gapped, reordered, late, stale-connection, unauthorized, illegal, malformed, oversized, replayed, and rate-exceeding commands have specified deterministic acceptance/rejection and cannot double-apply.
- Modified clients cannot make the server accept an illegal command, unknown digest, forged checkpoint, alternate seed, or fabricated winner.
- Reconnect resumes from a server checkpoint/transcript with fencing and never trusts client state. Repeated reconnect and response-loss fixtures remain idempotent.
- Server interruption at every commit boundary yields one recoverable checkpoint/session or one aborted result, never divergent canonical outcomes.
- For every supported multiplayer rules digest, server replay reproduces ordered events, RNG/state/revision checkpoints, and final hash. The same transcript through web and server uses one `implementationDigest` and converges byte-for-byte.
- Cross-session, cross-tenant, credential revocation, token replay, concurrency, CPU/memory/backlog, reconnect storm, and rate-abuse fixtures remain bounded and isolated.
- Inject a desync; verify the artifact is bounded, redacted, integrity-checked, headlessly reproducible, and sufficient to identify the first divergent checkpoint.
- Stop accounts/server and disable networking; every G3–G7 offline package, local play, save, replay, and recovery proof remains usable.

#### Multiplayer exit criteria

- The server is command-driven and authoritative over exact approval-bound first-party rule identities and supported `coreSemanticsVersion` values.
- Web and server consume one shared runtime-neutral implementation per supported ruleset; no duplicate app-local/server copy remains.
- Sequence, idempotency, deadlines, reconnect, checkpoint, interruption, and terminal-result semantics are protocol-defined and hostile-tested.
- Server and client conformance reproduce the same canonical simulation hashes; desync incidents produce deterministic actionable artifacts.
- Numeric authorization/rate/message/resource bounds contain hostile clients and session failures.
- Offline play, local packages, saves, and replays require neither login nor network.

#### Multiplayer non-goals

- No peer-authoritative or client-state-authoritative mode, unapproved rules, arbitrary third-party execution, global matchmaking, spectators, chat, voice, tournaments, rankings, anti-cheat beyond server authority, monetization, social graph, cloud saves, replay sharing, registry, interpreter, Redis, or microservices unless separately accepted.

### G9 selection checklist

- [ ] Select exactly the approved combination of `CLOUD_SAVES`, `REPLAY_SHARING`, and `AUTHORITATIVE_MULTIPLAYER`; do not expose sibling routes or UI.
- [ ] Complete the accepted brief, ownership/consent/retention/deletion/SLO records, and applicable G8-equivalent security prerequisites for each selection.
- [ ] Cloud-saves only: no public sharing, session service, multiplayer rules extraction, or social identity surface.
- [ ] Replay-sharing only: immutable share records, not mutable cloud-save slots; no multiplayer/session endpoints.
- [ ] Multiplayer only: extract only server-supported first-party rules, not every ruleset and not a public SDK; no cloud-save/share endpoints.
- [ ] If selections share identity or persistence, document scoped authorization and deletion semantics separately; shared infrastructure does not merge capability acceptance.
- [ ] Confirm Elysia, PostgreSQL, and object storage are each justified; confirm Redis/microservices are absent unless a separate measured decision exists.
- [ ] Record capability-specific hostile tests and exit evidence independently.
- [ ] Re-run network-disabled offline proofs after every selected capability.

## Future risk register

| Risk                                        | Selection            | Falsification signal                                      | Required mitigation                                                                |
| ------------------------------------------- | -------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Backend exists without a user capability    | Any                  | Endpoint/component has no accepted brief outcome          | Brief ID is a hard dependency; remove unowned components                           |
| Remote content is mistaken for trusted code | Registry             | Signed/fetched package bypasses local restrictions        | Server and unchanged client validation; no native executable content               |
| Metadata rollback or freeze                 | Registry             | Client accepts older/expired view                         | TUF role thresholds, monotonic versions, expiry, rotation/recovery fixtures        |
| Transparency overclaim                      | Registry             | Some path lacks mandatory proof                           | Limit claim to audit evidence or require inclusion/consistency everywhere          |
| Upload exhausts or partially publishes      | Registry/cloud/share | Unbounded stream or visible partial object                | Streaming quotas, staging, recomputation, atomic/recoverable commit                |
| Interpreter escapes or diverges             | Interpreter          | Host access, unbounded run, cross-host hash mismatch      | Explicit capabilities, gas/memory/message bounds, isolation, watchdog, conformance |
| Cloud conflict loses authority              | Cloud saves          | Silent latest-write or transcript merge                   | Immutable revisions and compare-and-swap conflict UX                               |
| Shared replay violates consent or pins      | Replay sharing       | Unauthorized identity exposure or dependency substitution | Consent/visibility policy and immutable exact-pin records                          |
| Multiplayer trusts a client                 | Multiplayer          | Client sets state/RNG/result or double-applies command    | Server-owned authority, exact negotiation, sequences/idempotency/checkpoints       |
| Remote outage degrades offline product      | Any                  | Local install/save/replay needs server                    | Network-disabled G3–G7 proof is an exit criterion                                  |
| Shared infrastructure couples selections    | Any combination      | Disabling one capability breaks another                   | Scoped modules/routes/data/credentials and independent activation tests            |

A future risk is not reduced by prose or implementation intent. It closes only for the selected capability when the named hostile evidence and exit criteria are recorded. Unselected rows remain uncommitted, not failed or deferred work.

## No automatic next gate

Completion of [G7](roadmap.md#g7--out-of-tree-authoring-and-loading-seam-proof) is the final accepted product milestone. This file creates no automatic G8 or G9. A later implementer starts by obtaining a user-approved capability brief, marking one decision-matrix row, completing its activation checklist, and leaving every unselected capability absent.
