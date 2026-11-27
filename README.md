# Meshwork

Meshwork runs independently distributed `.nmesh` applications offline. The web shell understands a package graph and a game-neutral input, scene and effects protocol, not a list of trusted games.

## Workspace layout

- `demos/`: independently authored applications, libraries, templates and assets
- `apps/platform-web`: Quasar browser host, isolated execution engines and local persistence
- `packages/core`: optional deterministic simulation primitives for authors
- `packages/package-format`: the `.nmesh` packer, validator, resolver and CLI

## Requirements

Use Bun 1.3.14. Bun is the only supported package manager for this workspace.

## Install

```bash
bun install
```

## Develop the web platform

```bash
bun run dev
```

## Build the web platform

```bash
bun run build
```

## Check workspace boundaries and packages

```bash
bun run check
```

For package authoring, runtime contracts, permissions and production verification, see [the v2 guide](docs/README.md). Optional future capabilities are listed in [the roadmap](docs/roadmap.md). The [G0–G7 archive](docs/history/g7/README.md) describes the retired declarative format, not the current runtime.

## Reproduce a frozen install and check

```bash
bun run clean-check
```

This installs from `bun.lock` with `--frozen-lockfile` before running the aggregate check.
