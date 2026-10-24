# Meshwork

Meshwork is a Bun workspace containing the Quasar web platform and the browser-free deterministic core established in G0.

## Workspace layout

- `apps/platform-web`: the Quasar composition root
- `packages/core`: the browser-free `@meshwork/core` package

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

The aggregate check runs the workspace-boundary tests and checker, then the core and web workspace checks in deterministic order.

## Reproduce a frozen install and check

```bash
bun run clean-check
```

This installs from `bun.lock` with `--frozen-lockfile` before running the aggregate check.
