# Meshwork Documentation

## Status

**Current:** This repository is a fresh Quasar scaffold. It does not yet implement the architecture, package system, platform capabilities, demos, or delivery gates described in these documents.

**Target:** The companion documents define the approved direction for Meshwork: a local-first platform built around a runtime-neutral deterministic TypeScript framework, a Quasar/Vue web application, and a PixiJS-first presentation adapter.

**Planned:** Implementation is staged through explicit roadmap gates. A documented target becomes current behavior only after its gate is implemented and verified.

## Intended audience

These documents are for contributors designing, implementing, reviewing, or maintaining Meshwork. They establish shared boundaries for framework code, the web platform, package handling, rendering, optional server work, and demo-driven verification.

## Recommended reading order

1. Start with [Architecture](./architecture.md) for the current baseline, target system boundaries, and invariants.
2. Read [Package System](./package-system.md) for artifact, resolution, persistence, and trust rules.
3. Read [Platform](./platform.md) for the planned Quasar application, PixiJS lifecycle, local-first storage, and optional backend boundary.
4. Read [Demos](./demos.md) to understand the behavior and conformance proofs that drive framework design.
5. Use [Roadmap](./roadmap.md) for dependency order, staged delivery, and exit criteria.

## Companion documents

| Document                              | Status                   | Purpose                                                                                                                                                              |
| ------------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Architecture](./architecture.md)     | **Current + Target**     | Separates the fresh-scaffold baseline from the approved workspace, ownership, dependency, runtime, presentation, and verification model.                             |
| [Package System](./package-system.md) | **Target**               | Defines the intended game, rules, and resource package model, including manifests, locking, trust, loading, compatibility, and failures.                             |
| [Platform](./platform.md)             | **Target + Planned**     | Defines the intended `apps/platform-web` responsibilities and the conditions for a future optional `apps/platform-server`.                                           |
| [Roadmap](./roadmap.md)               | **Planned**              | Orders implementation gates, tasks, deliverables, dependencies, and exit criteria.                                                                                   |
| [Demos](./demos.md)                   | **Planned verification** | Defines generic demo scenarios and cross-demo proofs for square, hex, and graph topologies, orthographic/isometric projection, determinism, packages, and rendering. |

## Living documentation rules

- Keep **current**, **target**, and **planned** statements explicit; never describe planned behavior as implemented.
- Update the relevant companion document when architecture, ownership, interfaces, security boundaries, gates, or acceptance criteria change.
- Keep links relative and preserve the canonical terminology and workspace paths used across the documentation.
- Treat these files as the durable source of truth. When a temporary plan is completed, fold its lasting decisions and verified outcome into the appropriate living document instead of accumulating completed plan files.
- Remove superseded guidance during the same update so contributors encounter one active contract rather than parallel conventions.
- Promote a target or planned item to current status only after implementation and verification provide evidence for that claim.
