# @meshwork/core

`@meshwork/core` is the browser-free deterministic runtime contract for Meshwork. Version 0.0.1 has no runtime dependencies and uses no browser, application, storage, network, database, or wall-clock APIs. Public APIs are experimental 0.x contracts and may change incompatibly before 1.0.

## Public entry points

| Entry point                 | Status | Contract                                                                                                        |
| --------------------------- | ------ | --------------------------------------------------------------------------------------------------------------- |
| `@meshwork/core`            | 0.x    | Explicit aggregate of every public symbol below.                                                                |
| `@meshwork/core/json`       | 0.x    | JSON-safe validation, cloning, freezing, and canonical serialization.                                           |
| `@meshwork/core/hash`       | 0.x    | SHA-256 and canonical JSON hashing.                                                                             |
| `@meshwork/core/rng`        | 0.x    | Explicit `xorshift32` state and deterministic draws.                                                            |
| `@meshwork/core/scheduler`  | 0.x    | Serializable logical scheduler state, canonical due ordering, extraction, and transaction-local staged cursors. |
| `@meshwork/core/simulation` | 0.x    | Commands, logical ticks, atomic transitions, revisions, events, snapshots, transcripts, scheduling, and replay. |
| `@meshwork/core/topology`   | 0.x    | Canonical bounded square, axial-hex, and weighted-graph logical topology conformance.                           |

No source path outside these declared package exports is public.

## Canonical data and hashes

Canonical data is JSON-safe: null, booleans, strings, finite numbers, dense arrays, and plain string-keyed objects. Undefined values, functions, symbols, bigint values, non-finite numbers, sparse arrays, class instances, and cycles are rejected rather than silently changed.

`canonicalSerialize` emits no whitespace. Object keys are sorted by their raw UTF-16 code units. Strings use ECMAScript JSON escaping. Finite numbers use ECMAScript's shortest JSON spelling, and negative zero is written as `0`. `canonicalHash` is lowercase SHA-256 of the canonical UTF-8 bytes. These key and number rules are part of core semantics version 2.

## RNG

RNG is never ambient. `RngState` contains the algorithm, current unsigned 32-bit state, and draw count. Every standalone draw returns both its value and next state. A session gives rules a transaction-local `RngCursor`; draws commit only when the rule accepts the transition. Seed zero is deterministically mapped to `0x6d2b79f5`, because xorshift32's all-zero state cannot advance.

## Logical scheduler

`SchedulerState` is frozen JSON containing a sequence cursor and canonically ordered items. Items order by due tick, priority, insertion sequence, then raw UTF-16 identifier. Identifiers are non-empty and bounded; all counters are safe integers; duplicate identifiers and sequences, malformed state, and sequence overflow are rejected. Payloads are JSON-cloned before storage.

Rules receive a transaction-local `SchedulerCursor`. Commands see an empty `due` list. Before a logical-tick rule runs, every item due at or before that tick is extracted into `scheduler.due`. Scheduling, cancellation, due extraction, and RNG draws commit together only for an accepted decision; rejection or an exception leaves the prior scheduler and RNG byte-identical.

## Simulation

A host submits validated `CommandEnvelope` or `LogicalTickEnvelope` values with a contiguous sequence. Logical ticks must advance by exactly one and never contain wall-clock time. Rules are injected through `DeterministicRules`; core contains no game identifiers or game-specific branches.

An accepted decision atomically commits a new immutable revision, its RNG and scheduler states, and ordered domain events. A rejected decision commits no revision, event, tick, state, RNG, or scheduler change. Input sequencing still records the rejected attempt for deterministic replay. Event order is global within a session and is independent of presentation.

Snapshots include state, RNG, scheduler, logical tick, revision, and sequence/event cursors plus a canonical hash. `validateSnapshot` verifies structure, semantics version, counters, RNG and scheduler state, and hash. `restoreSession` resumes from a validated snapshot. Replay transcripts contain their trusted initial snapshot, every ordered result, and final snapshot; `replay` re-executes rules and fails at the first byte-level canonical divergence.

External states, scheduler payloads, revisions, events, snapshots, and transcripts are cloned and deeply frozen. A later transition never mutates a previously returned revision.

## Core semantics version 2 migration

Version 2 adds `scheduler` to revisions, snapshots, replay state, and revision/snapshot hashes. Version 1 snapshots and transcripts are intentionally rejected rather than upgraded implicitly. Producers must create a version 2 snapshot with an empty scheduler (`{ \"nextSequence\": 0, \"items\": [] }`) when migrating data that has no scheduled work. Rules written for version 1 remain source-compatible: scheduler payload generics default to `JsonValue`, and `createSession` supplies an empty scheduler when the option is omitted.

## Topology

`Topology` is the logical discriminated union `SquareTopology | HexTopology | GraphTopology`. All variants provide frozen, game-neutral queries for canonical location enumeration and membership, weighted neighbors, minimum-cost distance and path, and bounded range. Paths include both endpoints; an origin queried against itself has cost zero; unreachable distance and path are `null`; range includes its origin and follows canonical member order. Equal-cost paths are resolved by lexicographically comparing the complete sequence of canonical member ranks.

Square IDs are `square:<x>,<y>` and enumerate by `y` then `x`. Cardinal neighbors and rays order north, east, south, west; eight-way topology appends northeast, southeast, southwest, northwest. Hex IDs are `hex:<q>,<r>` and enumerate by `q` then `r`; axial directions order E `(1,0)`, NE `(1,-1)`, NW `(0,-1)`, W `(-1,0)`, SW `(-1,1)`, SE `(0,1)`. Square and hex edges cost one. Graph node IDs are bounded caller strings ordered by raw UTF-16 code units; graph edges are positive bounded integer `{ to, cost }` values, and directedness is explicit. Undirected edges must be reciprocal with equal costs.

Constructors canonicalize shuffled inputs and deeply freeze their results. Validators require exact canonical JSON topology data and reject extra or missing fields, accessors, symbols, sparse arrays, duplicate members or edges, noncanonical integers including negative zero, invalid destinations, and resource-limit violations. A topology has at most 4096 locations, a graph at most 16384 edges, and a graph ID at most 128 UTF-16 code units.

Capabilities report path, range, and geometric ray support. Square and hex rays exclude their origin and stop at the first absent location. Graph has zero ray directions and rejects ray queries because it has no geometry. Projection and rendering are absent from `@meshwork/core`; they do not affect logical topology results. This additive contract retains core semantics version 2.

## Local check

```sh
bun run check
```

The local check runs formatting/lint checks, TypeScript checking, then Bun tests.
