# Meshwork Documentation

> Historical snapshot of the pre-v2 platform. “Current” and “target” below refer to the G7 baseline, not today's runtime. See [the current package host](../../README.md).

## Status

**Current:** G0–G7 are complete; no G8/G9 capability is implemented. Meshwork remains the minimum offline platform in the three-path Bun workspace (`apps/platform-web`, `packages/core`, and `packages/package-format`): browser-free deterministic core semantics version 2; five first-party games with exact app-local rules approvals; square/hex/graph topology; semantic input; internal PixiJS presentation; strict declarative `.nmesh` installation and atomic activation; exact package/approval locks; offline records and recovery; and the supported `@meshwork/package-format@0.1.0` root API and Node CLI.

Post-G7 usability corrections add timed read-only replay, cross-cell Match Three animation, complete offline shell/icon caching, and Falling Blocks v2 with next-five preview, Hold, and Guideline SRS. The additive catalog has 22 coordinates and retains the original 18 exactly; v1 Falling records still resolve their original rules. See [current demo behavior](./demos.md#current-usability-corrections).

**Target:** The companion documents define the durable direction for Meshwork: a local-first platform built around runtime-neutral deterministic TypeScript packages, a Quasar/Vue web application, and an internal PixiJS presentation adapter.

**Optional possibilities:** The [Unfinished Roadmap](./roadmap-future.md) is planning only for explicitly optional, uncommitted G8 and G9 possibilities. No server, registry, restricted interpreter, cloud, multiplayer, native third-party rules, additional SDK/adapter/test-kit extraction, or 1.0 stability promise is accepted, scheduled, implemented, or required. A documented possibility becomes current behavior only after its own gate is separately accepted, implemented, and verified.

## Intended audience

These documents are for contributors designing, implementing, reviewing, or maintaining Meshwork. They establish shared boundaries for framework code, the web platform, package handling, rendering, optional server work, and demo-driven verification.

## Recommended reading order

1. Start with [Architecture](./architecture.md) for the current baseline, target system boundaries, and invariants.
2. Read [Package System](./package-system.md) for artifact, resolution, persistence, and trust rules.
3. Read [Platform](./platform.md) for the current G0–G7 offline product, persistence, package and record workflows, input/tick lifecycle, internal PixiJS presentation and projections, production browser policy, and optional backend boundary.
4. Read [Demos](./demos.md) to understand the behavior and conformance proofs that drive framework design.
5. Use the [Completed Roadmap](./roadmap.md) for the G0–G7 dependency order and accepted evidence.
6. Consult the [Unfinished Roadmap](./roadmap-future.md) only for optional, uncommitted G8/G9 planning.

## Companion documents

| Document                                  | Status                  | Purpose                                                                                                                                                      |
| ----------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Architecture](./architecture.md)         | **Current + Target**    | Records the closed G0–G7 baseline and defines ownership, dependency, runtime, topology, presentation, persistence, extraction, and verification boundaries.  |
| [Package System](./package-system.md)     | **Current + Target**    | Records the supported package-format mechanics and app-owned installation, trust, activation, persistence, and catalog policy.                               |
| [Platform](./platform.md)                 | **Current + Target**    | Records the G0–G7 offline library, package/record persistence and recovery, play lifecycle, internal PixiJS renderers/projections, and browser policy.       |
| [Completed Roadmap](./roadmap.md)         | **G0–G7 Complete**      | Records the completed gate history and accepted evidence through the decision to stop product implementation at G7.                                          |
| [Unfinished Roadmap](./roadmap-future.md) | **G8/G9 Planning Only** | Records optional, uncommitted G8/G9 possibilities; none is accepted, scheduled, implemented, or required.                                                    |
| [Demos](./demos.md)                       | **G0–G7 Current**       | Records five app-local gameplay slices plus topology/projection, package/resource, persistence, offline, and completed out-of-tree authoring/loading proofs. |

## Living documentation rules

- Keep **current**, **target**, and **planned** statements explicit; never describe planned behavior as implemented.
- Update the relevant companion document when architecture, ownership, interfaces, security boundaries, gates, or acceptance criteria change.
- Keep links relative and preserve the canonical terminology and workspace paths used across the documentation.
- Treat these files as the durable source of truth. When a temporary plan is completed, fold its lasting decisions and verified outcome into the appropriate living document instead of accumulating completed plan files.
- Remove superseded guidance during the same update so contributors encounter one active contract.
- Promote a target or planned item to current status only after implementation and verification provide evidence for that claim.
