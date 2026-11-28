# Meshwork Optional Roadmap

**Status:** Optional, uncommitted, and unscheduled. Nothing in this file is accepted, implemented, required, or promised.

The baseline is the current [v2 package host](README.md): offline `.nmesh` installation, an isolated JavaScript/WebAssembly guest engine, brokered network and user-data effects, and local Saves and Replays. This file replaces the [archived G8/G9 plan](history/g7/roadmap-future.md), which assumed declarative packages and app-local native rules. Each capability below is a separate selection. None starts automatically.

## What changed since the G8/G9 plan

| Archived item                               | v2 status | Reason                                                                                                                                                                                                             |
| ------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| G8A — Registry and publishing               | Candidate | Packages now carry executable JS/Wasm, so a registry becomes a supply-chain boundary rather than a resource catalog.                                                                                               |
| G8B — Platform-owned restricted interpreter | Retired   | The v2 engine already runs JS in QuickJS and Wasm in a worker with heap, time, module, memory, and JSON bounds and no ambient host access. See [Execution and capabilities](README.md#execution-and-capabilities). |
| G9A — Cloud saves                           | Candidate | Depends on a portable record format, which does not exist yet.                                                                                                                                                     |
| G9B — Replay sharing                        | Candidate | Same dependency. Sharing a record file offline may meet the outcome without a server.                                                                                                                              |
| G9C — Authoritative multiplayer             | Candidate | The old rules-extraction step is unnecessary because rules already ship as packages. A server would run the same pinned graph, which requires a headless host and a multiplayer guest ABI.                         |

## Decision rules

1. Every capability requires its own user-approved brief before design starts. The brief names the user outcome, accountable and data owners, threat model, trust boundaries, consent, retention and deletion, abuse controls, numeric SLOs, and why current v2 behavior is insufficient. A remote capability must also explain why a local file workflow and the existing per-application `network` effect are insufficient.
2. Installing from files, local play, Saves, Replays, and the bundled demos never require login, a server, or network access.
3. Remote bytes are hostile. Every archive or record obtained remotely passes the same local validation as a local file: `validateNmeshArchive`, `resolvePackages`, and full record replay verification. Signatures and provenance never bypass validation and never grant permissions. Network and user-data access remain per-session user consent.
4. Exact pins only. No version ranges, "latest" resolution, or substitution of a missing or revoked package. A new version is a new immutable coordinate.
5. Server technology is decided by the accepted capability. Elysia, PostgreSQL, and object storage are conditional choices; Redis, queues, multiple databases, and microservices are not defaults.
6. Public APIs stay 0.x. Remote protocols are versioned independently of the `.nmesh` `formatVersion` and `@meshwork/package-format`.
7. A capability exits only with its own recorded evidence. Partial completion activates nothing else.

## Gaps shared by record-based capabilities

These facts about the current implementation constrain cloud saves, replay sharing, and multiplayer:

- Records, application settings, and input profiles exist only in the `meshwork-runtime-v2` IndexedDB database. Settings documents (values plus input profile) can be exported and imported as JSON; records cannot.
- A record stores the seed, exact pins (`id`, `version`, `digest`), the initial settings snapshot, the initial state hash, and each input with its resulting state hash. The guest ABI is identified only indirectly, through the `abi` of the pinned root application. The engine build (QuickJS release, Wasm limits) is not recorded, so an engine change surfaces only as a hash mismatch during replay, not as an explicit incompatibility.
- Records embed user-provided image and binary setting values that were active during the session.
- Recorded inputs include effect results, so a record can contain network responses and user-data values.
- The guest engine runs only in a browser worker ([`runtime/engine`](../apps/platform-web/src/runtime/engine)). Nothing can execute a pinned graph outside a browser.
- The guest ABI is single-participant: `update(state, input)` has no player identity, and `view(state)` has no per-viewer projection.

## Capability matrix

| Capability                | Brief ID                    | Server | Identity needed      | Depends on                                         |
| ------------------------- | --------------------------- | ------ | -------------------- | -------------------------------------------------- |
| Portable records          | `PORTABLE_RECORDS`          | No     | None                 | —                                                  |
| Registry fetch            | `REGISTRY_FETCH`            | Yes    | None for public data | —                                                  |
| Publishing                | `REGISTRY_PUBLISH`          | Yes    | Publisher            | Registry fetch                                     |
| Cloud saves               | `CLOUD_SAVES`               | Yes    | Record owner         | Portable records                                   |
| Replay sharing            | `REPLAY_SHARING`            | Yes    | Uploader if required | Portable records; headless host if server-verified |
| Authoritative multiplayer | `AUTHORITATIVE_MULTIPLAYER` | Yes    | Player and session   | Headless host; multiplayer ABI                     |
| Settings and profile sync | `INPUT_PROFILE_SYNC`        | Yes    | Settings owner       | Shares identity and storage with cloud saves       |
| Remote settings delivery  | `REMOTE_SETTINGS`           | Yes    | Operator or room     | —                                                  |

"Identity needed" means the minimum for that capability. It does not approve accounts, profiles, or social features.

```mermaid
graph LR
  V2[Current v2 baseline]
  PR[Portable records]
  HH[Headless host]
  RF[Registry fetch]
  RP[Publishing]
  CS[Cloud saves]
  RS[Replay sharing]
  MP[Authoritative multiplayer]
  SY[Settings and profile sync]
  RM[Remote settings delivery]

  V2 --> PR
  V2 --> RF
  RF --> RP
  PR --> CS
  PR --> RS
  V2 --> SY
  CS -. shared identity and storage .- SY
  V2 --> RM
  RM -. per-room settings .-> MP
  HH -. if server verifies .-> RS
  HH --> MP
```

The headless host is a prerequisite, not a capability. It is built only when an accepted capability needs it.

## Portable records

**Brief:** `PORTABLE_RECORDS`. Local only; no server or identity.

Export a Save or Replay to a file and import it in another browser profile offline. Optionally bundle the record with the exact package closure so the receiving profile can resume or watch it without obtaining packages separately.

1. Define a versioned, canonical record file with a magic value, record schema version, guest ABI version, engine identity, seed, pins, initial hash, and steps. The file extension and numeric caps are set in the brief; caps do not exceed the current installation limits.
2. Store the guest ABI version and engine identity in new records. Import rejects unknown or incompatible identities before execution, with no best-effort reinterpretation.
3. Import treats the file as hostile: strict JSON bounds, pins that resolve to installed or bundled packages with matching digests, and verification of every step against its recorded hash before the record appears in Records. Importing a Replay never runs effects.
4. A bundle contains the record and the archives of its exact closure. Packages install through the existing archive installation path; a different archive at an installed coordinate is still an error.
5. Export discloses that recorded effect results (network responses, user-data values) are included. They cannot be redacted without invalidating the record.

**Tests:** export and import round trips between two offline browser profiles; tampered pins, initial hash, steps, or step hashes; unknown ABI or engine identity; missing dependencies reported with exact coordinates; oversized files; and Replay import performing no network or user-data access.

**Exit:** the round trip works in the production build with the origin stopped, hostile fixtures fail closed, and existing local Save and Replay flows are unchanged.

**Non-goals:** sync, hosted links, accounts, and conversion of pre-v2 records.

## Headless host prerequisite

Run a pinned package graph outside the browser with the same engine build and limits, for server-side verification or authority.

1. Move the engine into one runtime-neutral workspace package consumed by both the web app and the server. Duplicate engine copies are forbidden.
2. Keep the QuickJS build, Wasm limits, JSON bounds, interrupt and watchdog budgets, and module-graph limits identical. Isolate each session in its own worker or process.
3. Perform no network or user-data effects unless the selecting capability defines a server-side policy for them.
4. Maintain a conformance corpus: the same record yields byte-identical state hashes in the browser and the headless host.

## Registry and publishing

**Briefs:** `REGISTRY_FETCH`, then optionally `REGISTRY_PUBLISH`. Approval of fetch does not approve uploads.

v2-specific requirements:

1. Packages contain executable code. A registry adds publisher provenance; it does not establish safety. The client keeps archive validation, graph resolution, the sandboxed engine, and per-session permission consent unchanged. Registry metadata never grants or pre-approves permissions.
2. Fetch resolves the exact closure of an application. Identity is the coordinate plus `packageDigest` plus `archiveDigest`; the two digests are never interchangeable. No version ranges or automatic updates.
3. Use TUF-like root, targets, snapshot, and timestamp roles with thresholds, expiry, rotation, and rollback and freeze protection. Claim equivocation detection only if every publication path requires verified inclusion proofs.
4. Publishing binds a scope (for example `@author/`) to a publisher, keeps every version immutable, and separates validation, quarantine, revocation, and takedown states. Revocation never silently deletes an installed package or a record that pins it.
5. Uploads stream with quotas no larger than the format limits, stage privately, recompute both digests, run full `validateNmeshArchive`, and commit atomically. The server never executes package code.
6. With the registry unreachable, install-from-file and every installed package keep working.

**Tests:** authorization for every endpoint and role; malformed, oversized, truncated, and digest-mismatched archives; replayed publication; rollback, freeze, expired metadata, wrong role, and root rotation; revocation during fetch; and network-disabled operation.

**Non-goals:** version ranges, auto-update, server-side execution, ratings, search ranking, and monetization.

## Cloud saves

**Brief:** `CLOUD_SAVES`. Depends on portable records; the uploaded unit is the record file.

1. The brief defines owner identity, upload and restore consent, encryption and key ownership, region, retention, deletion including backups, export, and quotas.
2. Every downloaded record goes through the full portable-record import verification.
3. Revisions are immutable. Updates use compare-and-swap and surface conflicts; never latest-wins or transcript merging.
4. Missing dependencies are reported with exact coordinates. Packages are fetched from a registry only if `REGISTRY_FETCH` is separately accepted, and never substituted.
5. User-data namespaces are not synchronized unless the brief accepts it. Records may contain effect results; classify them as user data.

**Non-goals:** replay publication, collaborative saves, server-side play, and general file sync.

## Replay sharing

**Brief:** `REPLAY_SHARING`. Depends on portable records.

1. A share is an immutable record file, optionally with its package closure or exact registry references.
2. Exchanging the exported file already shares a Replay offline. A hosted share must justify discovery, visibility, or retention needs that the file cannot meet.
3. If the service labels a share as verified, it must have replayed it in the headless host. Otherwise it makes no verification claim, and viewers rely on local verification.
4. The brief defines visibility, unlisted-link entropy, moderation, takedown, deletion, and consent for personal data inside recorded effect results. Display metadata stays untrusted and renders under the existing CSP and Trusted Types policy.

**Non-goals:** live spectating, comments, feeds, leaderboards, and cloud saves.

## Settings and profile sync

**Brief:** `INPUT_PROFILE_SYNC`. The local settings document is the unit: per-application setting values and the input profile, exactly as the settings page exports them.

1. The brief defines owner identity, consent, encryption, retention, deletion including backups, and quotas. Identity and storage are shared with cloud saves when both are accepted; acceptance of one does not approve the other.
2. A downloaded document goes through the same strict import as a local file: schema checks against the installed graph, rebuilt blob values, and `readProfile` for the input profile. Values the current schema rejects fall back to defaults and are reported.
3. Documents are revisioned. Updates use compare-and-swap and surface conflicts per application; never latest-wins across devices.
4. Device-specific data stays local unless the brief says otherwise: tilt calibration, touch layout, and motion thresholds may be excluded from sync.

**Non-goals:** syncing records, user-data namespaces, or packages.

## Remote settings delivery

**Brief:** `REMOTE_SETTINGS`. Fills the reserved platform layer that resolution already applies between package defaults and user values.

1. A source supplies `values` and `locked` keys per package id. The host validates every value against the installed schema exactly like a user value; invalid entries are ignored and reported.
2. The brief defines who may publish values (operator, room host), signing or authentication, scope (all applications, one application, one room), expiry, and audit.
3. Values apply at launch. A change during a session is delivered as a recorded `settings` input for `live` keys only, so Saves and Replays reproduce it; launch-only keys wait for the next session.
4. Without the source, or offline, the platform layer stays empty and every local flow is unchanged.

**Non-goals:** remote code, permission grants, input-profile pushes, and overriding locked keys from the client.

## Authoritative multiplayer

**Brief:** `AUTHORITATIVE_MULTIPLAYER`. Depends on the headless host and a multiplayer guest ABI.

1. Define a multiplayer ABI as a new declared contract: inputs carry a server-assigned participant and sequence, and views are projected per participant so hidden information stays hidden. Single-player packages keep the current ABI. Per-room configuration arrives through remote settings delivery and recorded `settings` inputs, not a separate mechanism.
2. The server runs the exact pinned graph and owns the seed, state, tick schedule, and command order. Clients submit commands only, never state, hashes, results, or another participant's commands.
3. Client and server negotiate the protocol version, exact pins, ABI version, and engine identity before a session starts, and reject any mismatch.
4. Define the policy for effects inside authoritative sessions: disabled, or brokered by the server. Clients never execute effects on behalf of the authority.
5. Specify sequences, idempotency, deadlines, reconnection from server checkpoints, a single terminal result, and desynchronization artifacts that replay headlessly from a record file plus server hashes.
6. An author can already build turn-based request/response play against their own HTTPS server through the `network` effect. Platform multiplayer must justify requirements that this cannot meet, such as fairness, hidden information, or real-time ticks.

**Non-goals:** peer-authoritative modes, matchmaking, chat, voice, rankings, and anti-cheat beyond server authority.

## Activation guardrails

Before activating any selected capability:

- [ ] Record the approved brief ID; unselected capabilities expose no routes, UI, storage, jobs, or credentials.
- [ ] Classify data with owner, consent, readers and writers, retention, deletion, backup lag, export, and incident owner.
- [ ] Set numeric bounds for requests, objects, messages, concurrency, rates, and storage; denial is safe and observable.
- [ ] Define per-endpoint authentication and authorization, revocation, replay protection, and audit events.
- [ ] Version protocols and define exact-identity checks, retries, idempotency, timeouts, and errors before implementation.
- [ ] Prove that the web client validates every remote byte locally.
- [ ] Prove that the production build still installs, plays, saves, and replays with networking disabled.
- [ ] Assign SLOs, alerting, backup and restore tests, key recovery, and rollback ownership.

## Risk register

| Risk                                       | Capability           | Falsification signal                                      | Mitigation                                                                      |
| ------------------------------------------ | -------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Provenance mistaken for safety             | Registry             | A signed package skips validation or receives permissions | Unchanged local validation, sandbox, and per-session consent                    |
| Engine drift breaks records                | Record-based         | Old records fail only at an arbitrary step                | ABI and engine identity in records; reject before execution; conformance corpus |
| Record leaks personal data                 | Records, sharing     | Effect results exposed without disclosure or consent      | Export disclosure, data classification, and visibility policy                   |
| Cloud conflict loses history               | Cloud saves          | Silent overwrite or merged transcripts                    | Immutable revisions with compare-and-swap                                       |
| Server and browser disagree                | Sharing, multiplayer | Different hashes for the same record                      | One shared engine package and a cross-host conformance corpus                   |
| Multiplayer trusts a client                | Multiplayer          | A client sets state, order, or results                    | Server-owned authority, sequences, and checkpoints                              |
| Remote outage degrades the offline product | Any                  | Local install, play, Save, or Replay needs a server       | Network-disabled production proof as an exit criterion                          |

## No automatic next step

Completing v2 creates no obligation to build any capability here. If one is selected, start with portable records: it is local, requires no server, closes the engine-identity gap, and defines the unit that cloud saves and replay sharing would transport.
