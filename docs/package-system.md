# Meshwork Package System

> **Status: target design, not current behavior.** The repository is currently a fresh Quasar scaffold. No `.nmesh` loader, schemas, registry, restricted interpreter, or package APIs described here are implemented yet. All schemas, field names, limits, and numeric quotas in this document are **provisional until implemented and tested**.

Meshwork is planned as a local-first platform that installs strict content archives without turning package bytes into host application code. Content package IDs deliberately resemble scoped npm names for familiar naming and ownership, but `.nmesh` content is **never npm/Bun-installed** and is never resolved through an npm registry. This document defines the intended artifact model, archive format, dependency lock, trust boundary, lifecycle, and compatibility rules.

See [Architecture](./architecture.md) for system ownership and deterministic-core boundaries, [Platform](./platform.md) for library/storage/UI behavior, [Demos](./demos.md) for package conformance scenarios, [Roadmap](./roadmap.md) for implementation gates, and the [documentation index](./README.md) for status and reading order.

## 1. Design goals and non-goals

The package system is intended to provide:

- deterministic, reproducible installation from exact archive bytes and logical package content;
- explicit, depth-one composition of games, rules, and resources;
- offline install, inspection, validation, activation, and play;
- content-addressed storage and an exact dependency lock;
- bounded parsing and resource consumption;
- provenance information without confusing provenance with safety;
- save and replay compatibility tied to the code and semantics that produced them;
- a future path to restricted, deterministic instructions without exposing the JavaScript host.

The MVP is not an npm-compatible ecosystem, a plugin API for arbitrary code, a web-content container, or a general-purpose mod sandbox. Native `import()`—including dynamic module URLs—and JavaScript `Worker`s are execution mechanisms, **not security sandboxes**. Moving attacker-controlled JavaScript into a Worker does not make it safe.

## 2. Artifact model

Meshwork recognizes three conceptual package kinds. All use the same `.nmesh` envelope and common manifest header.

### 2.1 Game package

A game package is the composition root for one playable definition. It:

- selects one rules package dependency;
- selects zero or more resource package dependencies;
- supplies validated declarative configuration allowed by the selected rules contract;
- declares topology (`square | hex | graph`) and presentation support separately;
- defines generic metadata, entry scenes, player modes, and default resource bindings;
- does not contain or duplicate rules behavior;
- does not copy resources already supplied by resource packages.

A game package composes packages by identity, version range, and declared role. The resolver records both exact archive and logical package digests in the lock. Changing only a resource package must not change authoritative simulation behavior or hashes.

### 2.2 Rules package

A rules package supplies deterministic rule behavior and rule-owned declarative data. In the MVP, behavior is reviewed first-party TypeScript statically imported by the application build; it is identified by an immutable approval record and is **not loaded as code from an `.nmesh` archive**. The package may expose:

- a stable rules contract identifier;
- deterministic defaults and bounded declarative tables;
- topology and core-capability requirements;

The platform approval table maps the immutable tuple `{rulesPackageDigest, rulesContract, apiVersion, coreSemanticsVersion}` to exactly one record containing `implementationId`, `implementationDigest`, and the accepted command, configuration, state, and event schemas. `rulesPackageDigest` is the logical package digest defined in section 7. `implementationDigest` is produced by a versioned canonical review process over the app-local rules module and its rules-owned transitive static import closure; the approval/build registry must match that exact digest. Together with `coreSemanticsVersion` and conformance, this pins behavior rather than trusting an identifier alone. An untrusted `.nmesh` file may only select a complete tuple present in this allowlist; it may not choose or override the resulting implementation or schemas.

MVP rules implementations are app-local static modules. Import-graph checks must prove that they are browser-free and have no ambient DOM, network, storage, filesystem, process, environment, clock, or unseeded-random authority. All permitted operations arrive through explicit narrow capability injection. Rules packages may contain only approved declarative payloads and may not provide JS, TS, Wasm, bytecode, lifecycle hooks, or executable UI.
If authoritative multiplayer later creates a second execution host, every server-supported implementation moves in one clean cutover from app-local ownership to a runtime-neutral first-party rules workspace consumed by both web and server. The approval tuple and `implementationDigest` remain unchanged only if the canonical implementation closure is byte-identical under the versioned digest process; otherwise a new approval record is required. Duplicate browser/server implementations and server imports from `apps/platform-web` are forbidden. Registry, cloud-save, and replay-sharing features alone do not justify this migration.

### 2.3 Resource package

A resource package supplies presentation-only artifacts such as bounded raster images and localization data. It:

- maps stable logical resource keys to files and metadata;
- may declare compatible game/rules contracts without affecting simulation;
- may provide multiple skins, scales, or locales;
- must not define commands, transitions, RNG behavior, collision, topology, or scoring;
- must not influence authoritative state or replay hashes.

The MVP allowlist is validated JSON plus bounded PNG/WebP. Audio is an ecosystem responsibility but remains disabled until a bounded codec and decoding policy are implemented and tested. HTML, SVG, CSS, shaders, fonts, video, nested archives, external URLs, scripts, and executable UI are prohibited.

## 3. Package identity and version axes

Every package has a human-readable coordinate and two distinct immutable digest identities:

```text
coordinate     = packageId@packageVersion
archiveDigest  = sha256:<SHA-256 of the exact .nmesh byte sequence>
packageDigest  = sha256:<SHA-256 of the canonical validated manifest+payload record>
```

`archiveDigest` identifies one exact download/cache blob. No archive store key may name two different byte sequences. `packageDigest` identifies validated logical content independent of permitted container encoding differences. Neither digest is interchangeable with the other, and a lock records both.

### 3.1 Package IDs

Planned public package names use the `@meshwork/*` namespace. Third-party namespaces are expected to use the same scoped form.

Provisional ID rules:

- lowercase ASCII scope and name;
- form `@scope/name`;
- each component begins with an alphanumeric character;
- remaining characters are alphanumeric, `-`, or `_`;
- maximum 128 UTF-8 bytes;
- IDs are compared byte-for-byte after schema validation; no Unicode normalization is needed because Unicode is rejected;
- IDs are globally unique within a registry namespace, but coordinates are not immutable content identity; `archiveDigest` pins raw bytes and `packageDigest` pins validated logical content.

These ID rules and lengths are **provisional until implemented and tested**.

### 3.2 Independent version axes

| Field                  | Meaning                                                                                       | Compatibility rule                                                                                                                    |
| ---------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `packageVersion`       | Publisher-facing SemVer for the artifact                                                      | A range is used only during resolution; installed locks always select an exact version plus both `archiveDigest` and `packageDigest`. |
| `formatVersion`        | Integer version of `.nmesh` envelope and manifest encoding                                    | Loader must explicitly support the exact integer or a documented compatible range. Unknown versions fail closed.                      |
| `apiVersion`           | Integer version of package-to-platform contracts and schema vocabulary                        | Host/rules implementation must advertise support. No implicit coercion.                                                               |
| `coreSemanticsVersion` | Integer version of deterministic transition, tick, RNG, ordering, and serialization semantics | Saves/replays require exact compatibility or an explicit reviewed migration.                                                          |

A SemVer-compatible package version does not override an incompatible format, API, or core-semantics version. These axes are deliberately separate so editorial package releases do not masquerade as deterministic compatibility.

## 4. Common manifest

Each archive contains exactly one `manifest.json` at its root. JSON is decoded as UTF-8, duplicate object keys are rejected, unknown fields are rejected unless a schema version explicitly permits them, numbers must satisfy field-specific integer/range rules, and path strings are normalized before use.

The following is a **provisional illustrative schema instance**, not an implemented contract:

```json
{
  "formatVersion": 1,
  "apiVersion": 1,
  "coreSemanticsVersion": 1,
  "package": {
    "id": "@meshwork/disk-flipping-standard",
    "version": "0.1.0",
    "kind": "game",
    "title": "Disk Flipping Standard",
    "description": "A generic deterministic disk-flipping composition"
  },
  "compatibility": {
    "platformApi": ">=1 <2",
    "coreSemantics": [1]
  },
  "dependencies": [
    {
      "id": "@meshwork/rules-disk-flipping",
      "range": "^0.1.0",
      "kind": "rules",
      "role": "rules"
    },
    {
      "id": "@meshwork/resources-geometric",
      "range": "^0.1.0",
      "kind": "resource",
      "role": "default-resources"
    }
  ],
  "files": {
    "game/config.json": {
      "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      "bytes": 512,
      "mediaType": "application/json"
    }
  }
}
```

Common fields have these intended responsibilities:

- `formatVersion`, `apiVersion`, and `coreSemanticsVersion` select independently validated contracts.
- `package.id`, `package.version`, and `package.kind` identify the coordinate.
- Display metadata is non-authoritative and bounded.
- `compatibility` declares host requirements; it cannot weaken host policy.
- `dependencies` is depth-one in the MVP: a game declares exactly one direct rules dependency and zero or more direct resource dependencies; rules and resource manifests must declare `[]`. Self-dependencies, duplicate dependency IDs, transitive dependencies, and kind/role mismatches are invalid. General transitive dependency graphs are deferred.
- `files` is the exhaustive allowlist of payload files, their uncompressed byte sizes, media types, and SHA-256 digests. Every non-envelope file must appear exactly once, and every listed file must exist exactly once.

Manifest canonicalization, precise JSON Schema documents, maximum string lengths, and allowed optional fields are **provisional until implemented and tested**.

## 5. Kind-specific manifests

The common manifest is extended by exactly one object matching `package.kind`. The examples intentionally show composition rather than embedded behavior or duplicated assets.

### 5.1 Game example

```json
{
  "formatVersion": 1,
  "apiVersion": 1,
  "coreSemanticsVersion": 1,
  "package": {
    "id": "@meshwork/disk-flipping-standard",
    "version": "0.1.0",
    "kind": "game",
    "title": "Disk Flipping Standard"
  },
  "compatibility": {
    "platformApi": ">=1 <2",
    "coreSemantics": [1]
  },
  "dependencies": [
    {
      "id": "@meshwork/rules-disk-flipping",
      "range": "^0.1.0",
      "kind": "rules",
      "role": "rules"
    },
    {
      "id": "@meshwork/resources-geometric",
      "range": "^0.1.0",
      "kind": "resource",
      "role": "default-resources"
    }
  ],
  "files": {
    "game/config.json": {
      "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      "bytes": 512,
      "mediaType": "application/json"
    }
  },
  "game": {
    "rules": "@meshwork/rules-disk-flipping",
    "config": "game/config.json",
    "topology": "square",
    "projections": ["orthographic", "isometric"],
    "defaultResources": ["@meshwork/resources-geometric"]
  }
}
```

`topology` is logical and limited to `square | hex | graph`. Orthographic/isometric values are presentation projections, never topology. A game must reference exactly one direct rules dependency and may reference zero or more direct resource dependencies. It may not include a `rules/` or `resources/` payload to bypass composition. The referenced rules and resource packages must have no dependencies.

### 5.2 Rules example

```json
{
  "formatVersion": 1,
  "apiVersion": 1,
  "coreSemanticsVersion": 1,
  "package": {
    "id": "@meshwork/rules-disk-flipping",
    "version": "0.1.0",
    "kind": "rules",
    "title": "Disk Flipping Rules"
  },
  "compatibility": {
    "platformApi": ">=1 <2",
    "coreSemantics": [1]
  },
  "dependencies": [],
  "files": {
    "rules/defaults.json": {
      "sha256": "1123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      "bytes": 384,
      "mediaType": "application/json"
    }
  },
  "rules": {
    "contract": "@meshwork/rules-disk-flipping/v1",
    "topologies": ["square"],
    "defaults": "rules/defaults.json"
  }
}
```

After logical validation computes this artifact's `packageDigest`, the platform looks up `{rulesPackageDigest, rulesContract, apiVersion, coreSemanticsVersion}` in its immutable approval table. The manifest does not name an implementation or schemas. A successful lookup yields the reviewed `implementationId`, exact `implementationDigest`, and schema set; all are pinned in the lock. The implementation is app-local, statically imported, browser-free code receiving only injected capabilities. It is not a module specifier, URL, path, export name, or instruction to dynamically import package bytes. A missing, ambiguous, or mismatched approval entry fails closed.

### 5.3 Resource example

```json
{
  "formatVersion": 1,
  "apiVersion": 1,
  "coreSemanticsVersion": 1,
  "package": {
    "id": "@meshwork/resources-geometric",
    "version": "0.1.0",
    "kind": "resource",
    "title": "Geometric Resources"
  },
  "compatibility": {
    "platformApi": ">=1 <2",
    "coreSemantics": [1]
  },
  "dependencies": [],
  "files": {
    "resources/board.webp": {
      "sha256": "2123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      "bytes": 32768,
      "mediaType": "image/webp"
    },
    "resources/tokens.png": {
      "sha256": "3123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      "bytes": 65536,
      "mediaType": "image/png"
    },
    "resources/en.json": {
      "sha256": "4123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      "bytes": 2048,
      "mediaType": "application/json"
    }
  },
  "resource": {
    "contracts": ["@meshwork/rules-disk-flipping/v1"],
    "assets": {
      "board.background": "resources/board.webp",
      "tokens.main": "resources/tokens.png"
    },
    "locales": {
      "en": "resources/en.json"
    }
  }
}
```

Resource keys, locales, image metadata, and any future audio metadata are declarative and bounded. Resource selection must not be visible to deterministic rules.

## 6. `.nmesh` archive layout

`.nmesh` is planned as a strict ZIP-derived container, not a general ZIP file and not an npm package.

```text
PACKAGE.nmesh
├── manifest.json                 # exactly one root manifest
├── game/                         # game kind only
│   └── config.json
├── rules/                        # rules kind: declarative data only in MVP
│   └── defaults.json
└── resources/                    # resource kind only
    ├── board.webp
    ├── tokens.png
    └── en.json
```

Detached signatures, review attestations, and registry proofs are sidecar records stored and transported **outside** the archive. This keeps the exact archive byte identity stable and prevents circular signing.

Planned structural rules:

- paths use `/`, are relative, UTF-8, and already in normalized form;
- no empty segments, `.` or `..`, leading `/`, drive letters, backslashes, NULs, control characters, or normalization collisions;
- no symlinks, hard links, devices, FIFOs, sparse-file tricks, encrypted entries, data-descriptor ambiguity, or platform-specific extra-field semantics;
- no duplicate normalized paths or case-fold collisions;
- no nested archives;
- the manifest is read under a small independent limit before payload extraction;
- archive entry count, compressed bytes, uncompressed bytes, compression ratio, dimensions, and decode cost are bounded;
- extraction never writes outside an `archiveDigest`-addressed staging directory;
- unknown top-level directories and unlisted files fail validation.

The exact permitted ZIP methods, metadata normalization, canonical ordering, and all numeric limits are **provisional until implemented and tested**.

## 7. Digests and signatures

### 7.1 File digests

Every payload file listed by `manifest.files` has a SHA-256 digest over its exact uncompressed bytes. Validation checks the declared byte length and digest while streaming under limits. File digests protect payload identity independently of ZIP compression and metadata.

### 7.2 Archive and package digests

`archiveDigest` is SHA-256 over the exact `.nmesh` byte sequence as downloaded or imported, before parsing or normalization. Raw archive storage and fetches are keyed only by this value; a cache write must recompute it and atomically reject any existing-key byte mismatch. Thus the same raw-cache key can never name different archive bytes.

`packageDigest` is the logical identity computed only after validation. It is SHA-256 over a domain-separated canonical package record containing:

1. a fixed domain tag and explicit canonicalization version such as `Meshwork-Package-v1`;
2. the canonical validated `manifest.json`;
3. the sorted normalized payload path list;
4. each payload's verified uncompressed byte length and SHA-256 digest.

The logical record includes all semantic manifest and payload identity but not ZIP compression, permitted non-semantic container metadata, signatures, or attestations. Two permitted archives may therefore have different `archiveDigest` values but the same `packageDigest`; they remain distinct raw blobs. The final canonicalization algorithm and domain tag are **provisional until implemented and tested**. The loader must never guess a canonicalization version.

### 7.3 Signature and attestation semantics

Every detached signature or attestation binds a domain-separated tuple containing **both** `archiveDigest` and `packageDigest` plus package ID, exact package version, and kind. Its envelope also identifies its statement type, signature scheme, key ID, signature bytes, and any applicable registry proof. Sidecars are neither archive entries nor inputs to either digest.

A digest proves that bytes or canonical content match an expected identity. A valid signature proves that a holder of a particular private key authorized the bound statement. Neither proves correctness, safety, quality, review status, or permission to execute code. Trust policy is a separate decision using key ownership, revocation status, review records, registry policy, and local user choice.

Unknown algorithms, unknown keys where policy requires a known key, invalid signatures, revoked keys, either digest mismatch, coordinate/kind mismatch, and inconsistent proof evidence fail closed for the relevant trust tier.

## 8. Dependency resolution and exact lock

Resolution occurs before activation and consumes repository metadata plus already installed candidates. The MVP resolver:

1. starts from one game coordinate;
2. requires exactly one direct rules dependency and zero or more direct resource dependencies;
3. requires every selected rules/resource manifest to have no dependencies;
4. filters candidates by package kind, SemVer range, supported format/API/core-semantics versions, trust policy, and platform capabilities;
5. rejects role conflicts, duplicate dependency IDs, kind mismatches, and unsatisfied constraints;
6. applies a documented deterministic ordering and version-selection rule;
7. fetches candidates by `archiveDigest`, verifies exact bytes and logical `packageDigest`, and re-runs resolution against verified manifests;
8. resolves the rules approval tuple and writes an exact lock only when every package and approval field is valid.

General transitive dependency graphs, cycles arising from them, and multiple versions of one package ID are deferred until an isolation and resolution model demonstrates a need. Online registry metadata is advisory until archive bytes and manifests verify.

Illustrative lock:

```json
{
  "lockVersion": 1,
  "rootPackageDigest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "platformApiVersion": 1,
  "coreSemanticsVersion": 1,
  "nodes": {
    "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa": {
      "id": "@meshwork/disk-flipping-standard",
      "version": "0.1.0",
      "kind": "game",
      "packageDigest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "archiveDigest": "sha256:1111111111111111111111111111111111111111111111111111111111111111",
      "dependencies": {
        "rules": "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        "default-resources": "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
      }
    },
    "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb": {
      "id": "@meshwork/rules-disk-flipping",
      "version": "0.1.0",
      "kind": "rules",
      "packageDigest": "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      "archiveDigest": "sha256:2222222222222222222222222222222222222222222222222222222222222222",
      "dependencies": {}
    },
    "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc": {
      "id": "@meshwork/resources-geometric",
      "version": "0.1.0",
      "kind": "resource",
      "packageDigest": "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      "archiveDigest": "sha256:3333333333333333333333333333333333333333333333333333333333333333",
      "dependencies": {}
    }
  },
  "rulesApproval": {
    "rulesPackageDigest": "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "rulesContract": "@meshwork/rules-disk-flipping/v1",
    "apiVersion": 1,
    "coreSemanticsVersion": 1,
    "implementationId": "rules.disk-flipping.v1",
    "implementationDigest": "sha256:4444444444444444444444444444444444444444444444444444444444444444",
    "schemas": {
      "command": "schema:disk-flipping-command:v1",
      "config": "schema:disk-flipping-config:v1",
      "state": "schema:disk-flipping-state:v1",
      "event": "schema:disk-flipping-event:v1"
    }
  }
}
```

The lock is keyed by logical `packageDigest` and records both digest identities for every node, exact direct edges, and the complete immutable rules approval record—not only coordinates or ranges. It also records lock format and selected platform/core semantics. Core reproducibility is governed by the pinned `coreSemanticsVersion` plus its conformance suite; the design does not assume retention of an imaginary core binary digest. Node ordering and serialization are canonical so equivalent locks have equivalent lock identities. Any archive/package digest substitution, missing node, unrecorded edge, approval tuple or implementation digest mismatch, or manifest/lock disagreement invalidates the lock. Resolution algorithms and lock schema are **provisional until implemented and tested**.

## 9. Install-to-unload pipeline

Ownership belongs to `apps/platform-web`; deterministic simulation remains in `packages/core`. PixiJS is the first presentation adapter and receives only validated, activated resources and authoritative events/state through platform composition.

### 9.1 Install

1. Accept local bytes or registry-fetched bytes into an inert staging area while computing `archiveDigest`.
2. Enforce compressed-byte and streaming input limits before parsing.
3. Parse only the minimal archive directory and root manifest under strict limits.
4. Validate archive structure, normalized paths, manifest schema, package kind, depth-one dependencies, file allowlist, and compatibility axes.
5. Stream each allowed payload through size, media sniffing, decode-budget, and SHA-256 checks; never trust extension or declared media type alone.
6. Compute logical `packageDigest`; verify detached signatures/attestations bind both digests and the coordinate/kind.
7. Resolve and verify the exact dependency set and immutable rules approval record.
8. Atomically commit raw bytes under `archiveDigest` and validated logical indexes under `packageDigest`; keep previous active state untouched on any failure.

### 9.2 Load

1. Read the selected exact lock.
2. Reconfirm every node exists under its recorded `archiveDigest`, recomputes to the recorded `packageDigest`, and remains permitted by trust/revocation policy.
3. Decode JSON and image resources under runtime limits into non-executable data representations.
4. Resolve the complete rules approval tuple through the immutable reviewed table, then require the pinned `implementationId`, `implementationDigest`, and schemas to match.
5. Build an isolated candidate environment without changing the active environment.

### 9.3 Validate

1. Validate game configuration against the reviewed rules contract.
2. Validate resource keys and resource-contract compatibility.
3. Validate topology and capabilities; orthographic/isometric projection remains renderer configuration.
4. Check package-wide format/API/core-semantics compatibility and both exact digest identities.
5. Run package-kind invariants, browser-free/ambient-authority-free rules import checks, and deterministic conformance fixtures.

### 9.4 Cache

- Raw `.nmesh` bytes are keyed only by `archiveDigest`; lookup and insertion always reverify exact bytes.
- Validated logical package records and decoded content may be keyed by `packageDigest` plus the exact validator/schema policy and decoder policy/version. File digest and relevant rendering parameters are included where they affect decoded output.
- Locks are keyed by their canonical digest and retain every node's `archiveDigest` and `packageDigest`, the approval tuple, `implementationDigest`, schemas, and applicable trust-policy revision.
- Cache entries are immutable; indexes may point to them atomically.
- Eviction removes unreachable cache data, never active or save-pinned bytes.
- Cache hits do not bypass current trust, revocation, compatibility, or quota checks.

### 9.5 Full environment activation

A game or rules selection change always creates a new session; it is never applied to a running session.

1. Construct core/rules state from the exact lock and pinned approval record in a candidate slot.
2. Construct presentation bindings, with PixiJS resources owned by the candidate renderer generation.
3. Verify startup succeeds without mutating the previous active environment.
4. Atomically switch the active environment and session pointer.
5. Only then release the prior environment.

Failure rolls back to the previous known-good environment. Partial installation or partial startup never becomes discoverable as active.

### 9.6 Presentation resource replacement

Replacing only compatible resource packages is not full activation. Decode and validate a candidate renderer/resource generation off to the side, then atomically swap the presentation generation. The game/rules session identity, authoritative state, seeded RNG state, scheduler and logical tick, pending command ordering, and replay cursor remain exactly unchanged. On any decode, compatibility, allocation, or renderer startup failure, discard the candidate generation and retain the prior presentation generation.

### 9.7 Unload

1. Stop accepting commands for the environment.
2. persist or explicitly discard pending user state according to platform UX;
3. terminate future restricted-runtime sessions, if present;
4. release PixiJS textures, sprites, audio handles, object URLs, listeners, and caches owned by the environment;
5. release core state and package references;
6. retain immutable archive bytes only according to cache and save/replay pin policy.

Unload must be idempotent and must not invalidate another active environment sharing the same immutable content.

## 10. Resource allowlist and provisional quotas

MVP resources are data, not documents or code. Validation uses an allowlist; absence from the allowlist means rejection.

| Resource                | MVP policy                                       | Provisional bounds                                                     |
| ----------------------- | ------------------------------------------------ | ---------------------------------------------------------------------- |
| `manifest.json`         | Allowed, strict JSON                             | 256 KiB; depth 32; 10,000 aggregate fields/items                       |
| Other JSON              | Allowed when referenced by a kind schema         | 1 MiB per file; depth 32; 50,000 aggregate fields/items                |
| PNG                     | Allowed after signature sniff and bounded decode | 4096 × 4096; 16 megapixels; 8 MiB encoded per file                     |
| WebP                    | Allowed after signature sniff and bounded decode | 4096 × 4096; 16 megapixels; 8 MiB encoded per file; animation disabled |
| Audio                   | Disabled in MVP                                  | No files accepted until codec/decode policy exists                     |
| HTML/SVG/CSS            | Prohibited                                       | Zero                                                                   |
| Shaders/fonts/video     | Prohibited                                       | Zero                                                                   |
| JS/TS/Wasm/source maps  | Prohibited                                       | Zero                                                                   |
| Nested archives         | Prohibited                                       | Zero                                                                   |
| External URLs/data URLs | Prohibited                                       | Zero                                                                   |

Archive-wide provisional limits:

- 256 entries;
- 32 MiB compressed bytes;
- 128 MiB total uncompressed bytes;
- 100:1 maximum per-entry and aggregate expansion ratio;
- 160 MiB decoded image memory per activated environment;
- 32 MiB total parsed JSON representation budget per activated environment;
- bounded install/decode wall time enforced by cancellation and platform-specific watchdogs.

All values in this section are **provisional until implemented, profiled on supported devices, and tested with adversarial fixtures**. Lower host/device policy may override package expectations. A package cannot request higher limits.

## 11. Trust tiers and MVP prohibitions

### 11.1 Trust tiers

1. **Platform/core/loader host.** `apps/platform-web`, `packages/core`, validators, storage, trust policy, and presentation composition are part of the trusted computing base.
2. **Reviewed first-party rulesets.** App-local static modules reviewed and shipped with the application. A package and its contract/version tuple may select only an immutable approval record; package bytes cannot supply or override the resulting implementation or schemas.
3. **Untrusted declarative packages.** Local or registry `.nmesh` game/resource bytes and declarative rules data. They remain untrusted even when signed.
4. **Future restricted instructions.** Interpreted only by a platform-owned deterministic runtime with a narrow protocol; not part of MVP.
5. **Hostile online clients.** If authoritative multiplayer is later added, the optional `apps/platform-server` validates commands and owns authoritative simulation using the exact lock and pinned rules approval record.

### 11.2 Explicit MVP prohibitions

MVP packages must not contain or trigger:

- user-provided JavaScript, TypeScript, Wasm, native code, or generated host code;
- dynamic module URLs, `import()` of package paths, npm/Bun package installation, or package-defined module specifiers;
- package-defined Workers, service workers, lifecycle hooks, constructors, callbacks, eval, or executable UI;
- HTML, SVG, CSS, shaders, fonts, video, nested archives, or external asset URLs;
- arbitrary filesystem, network, clipboard, DOM, storage, process, environment, GPU-shader, timer, or device access.

**Untrusted bytes never become application code in the MVP.** Native dynamic imports are not a security sandbox. Workers are not a security sandbox: they isolate scheduling and some globals, but Worker JavaScript still executes with capabilities exposed by the host and can consume CPU/memory or exploit the runtime. Signatures and hashes do not make code safe.

## 12. Future restricted interpreter boundary

A restricted runtime is deferred until declarative packages and reviewed rulesets prove insufficient. It must be a platform-owned deterministic interpreter or verified bytecode machine, not a JS/TS/Wasm module loader and not arbitrary user JavaScript placed in an isolation primitive.

Its planned boundary includes:

- an instruction set with no ambient authority;
- schema-validated RPC messages using copied/validated logical data, never host object references;
- explicit capability grants scoped to deterministic game operations;
- deterministic instruction gas, memory ceilings, stack depth, collection sizes, message count/size, and logical-tick budgets;
- deterministic numeric, iteration-order, serialization, and error semantics;
- no wall clock, presentation clock, network, filesystem, DOM, randomness outside core-provided seeded RNG, or host imports;
- protocol/API/core-semantics version negotiation;
- reproducible conformance and denial-of-service fixtures.

Each browser invocation runs in a dedicated disposable Worker that can be terminated unconditionally; a server invocation runs in a dedicated killable process or isolate with an equivalent discard boundary. These execution containers provide operational containment, not language authority. Deterministic gas exhaustion is part of replayable semantics. A wall-time watchdog is operational protection only: it kills a stalled container and fails the run, but its timing must never select, commit, or alter an authoritative deterministic outcome. The host schema-validates all interpreter output and invariants, stages resulting changes, and commits them atomically only after successful completion; timeout, crash, malformed output, or partial output is discarded.

Exact limits, isolation mechanisms, and protocol schemas remain **provisional until implemented and tested**.

## 13. Saves and replays

Saves and replays are platform-owned records. They must preserve sufficient identity to reproduce or explicitly reject a session:

```json
{
  "recordFormatVersion": 1,
  "kind": "replay",
  "gamePackageDigest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "lockDigest": "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
  "rulesApproval": {
    "rulesPackageDigest": "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "rulesContract": "@meshwork/rules-disk-flipping/v1",
    "apiVersion": 1,
    "coreSemanticsVersion": 1,
    "implementationId": "rules.disk-flipping.v1",
    "implementationDigest": "sha256:4444444444444444444444444444444444444444444444444444444444444444",
    "schemas": {
      "command": "schema:disk-flipping-command:v1",
      "config": "schema:disk-flipping-config:v1",
      "state": "schema:disk-flipping-state:v1",
      "event": "schema:disk-flipping-event:v1"
    }
  },
  "trustedInitialDefinitionDigest": "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
  "rng": {
    "algorithm": "provisional-seeded-rng-v1",
    "initialState": "BASE64_INITIAL_STATE"
  },
  "commandsAndTicks": [],
  "claimedCheckpoints": []
}
```

Planned rules:

- saves and replays pin the exact lock, both digest identities for its packages, complete approval tuple and result including `implementationDigest` and schemas, `coreSemanticsVersion`, and initial seeded RNG state;
- records contain the complete ordered validated command/logical-tick stream needed to reproduce their claimed current state or checkpoints from a trusted initial game definition;
- resource packages' `archiveDigest` and `packageDigest` values may be recorded for visual fidelity but do not affect authoritative replay outcomes;
- loading first attempts the exact pinned archives from local `archiveDigest` storage, then optionally an allowed registry source by that digest, and recomputes every logical `packageDigest`;
- a SemVer-near replacement is never silently substituted;
- incompatible records remain preserved and produce a clear compatibility error;
- migration requires an explicit, versioned, reviewed deterministic migrator with source/target identities and post-migration validation;
- replay verification compares authoritative state/event hashes independently of render cadence and selected resource skin;
- save/replay retention pins required immutable archive bytes against cache eviction, subject to explicit user deletion.

Every imported save or replay is hostile input and remains in staging. Before use, the importer rejects duplicate JSON keys and enforces strict schema, encoded/decoded byte, nesting depth, aggregate field/item, command/tick count, checkpoint count, and per-value bounds. It then rechecks the exact lock and complete approval record and fully executes every command and logical tick from the trusted initial definition under the pinned implementation and core semantics. Claimed checkpoints, state/event hashes, RNG position, scheduler position, and invariants must all match the recomputed run. A supplied snapshot is only an untrusted acceleration hint and never becomes authoritative unless the full history verifies; failed or incomplete verification commits nothing. An authoritative online server never trusts a client-provided save, replay, snapshot, checkpoint, hash, RNG state, or claimed result and derives authority from its own validated command stream.

Record schemas, RNG encoding, migration APIs, and storage quotas are **provisional until implemented and tested**.

## 14. Registry and supply-chain model

A registry is optional and deferred; local files and offline play must work without `apps/platform-server`. If introduced, registry metadata uses a TUF-like role model:

- a signed `root` defines root/targets/snapshot/timestamp roles, trusted keys, signature thresholds, and expiry; root rotation requires the configured old-root and new-root thresholds so one compromised key cannot silently replace trust;
- signed `targets` metadata maps a scoped package coordinate and exact version to one immutable `{archiveDigest, packageDigest, id, version, kind}` record plus bounded lengths and hashes for its external signatures/attestations;
- signed `snapshot` metadata pins the hash, length, and monotonically increasing version of every targets metadata file;
- short-lived signed `timestamp` metadata pins the current snapshot hash, length, and monotonically increasing version;
- clients enforce role thresholds, expiry, monotonic metadata versions, hash/length links, and consistent-snapshot versioned paths before accepting targets or archives;
- once published, an ID/version mapping is immutable. A later targets version may tombstone it but may not map the coordinate/version to another archive or logical package identity;
- archives are fetched and raw-cached by `archiveDigest`, then validated to the targets record's `packageDigest`; detached signatures and attestations bind both digests plus ID/version/kind;
- publisher identities use scoped authorization and rotatable/revocable keys, while review status, malware scanning, schema validation, and trust tier remain separate attestations rather than implications of a publisher signature;
- mirrors/CDNs are untrusted byte transports because client-side verification is authoritative;
- yanked, revoked, or newly blocked artifacts remain quarantined; policy defines whether an already installed offline artifact may continue, but it is never silently replaced;
- scoped IDs, immutable target mappings, exact locks, and no npm/Bun installation or fallback prevent dependency confusion;
- the optional server never executes uploaded package code and serves only bounded metadata, sidecars, and immutable archives unless a separately accepted remote capability requires more.

Without a mandatory transparency log, a client can claim only **local** rollback and freeze protection relative to its pinned roots, highest-seen versions, trusted time/expiry policy, and cached metadata. It cannot claim global equivocation detection: a registry could present different individually valid metadata histories to different clients. Global equivocation detection requires every accepted publication and metadata update to carry mandatory transparency inclusion and append-only consistency proofs, with clients or independent witnesses comparing signed log checkpoints. Optional transparency evidence is provenance only and cannot support that guarantee.

Registry endpoints, signing algorithms, transparency-log design, trusted-time policy, retention periods, and key-rotation windows are **provisional until implemented and tested**.

## 15. Fail-closed matrix

The default response to uncertainty is rejection or quarantine, while the currently active known-good environment remains unchanged.

| Condition                                                                                             | Install                                               | Load/activate                                         | Existing active environment                               | Save/replay behavior                                            |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------- |
| Unknown `formatVersion`                                                                               | Reject                                                | Reject                                                | Preserve                                                  | Report unsupported format; do not substitute                    |
| Unsupported `apiVersion`                                                                              | Reject                                                | Reject                                                | Preserve                                                  | Report incompatible API                                         |
| Unsupported `coreSemanticsVersion`                                                                    | Reject                                                | Reject                                                | Preserve                                                  | Preserve record; require explicit migrator                      |
| Malformed/duplicate-key manifest                                                                      | Reject and quarantine                                 | Reject                                                | Preserve                                                  | No record mutation                                              |
| Unknown manifest field under strict schema                                                            | Reject                                                | Reject                                                | Preserve                                                  | No implicit downgrade                                           |
| Invalid/non-normalized/duplicate path                                                                 | Reject and quarantine                                 | Reject                                                | Preserve                                                  | No extraction                                                   |
| Unlisted or missing archive entry                                                                     | Reject                                                | Reject                                                | Preserve                                                  | No partial package set                                          |
| Disallowed media or executable content                                                                | Reject and quarantine                                 | Reject                                                | Preserve                                                  | Never decode/execute                                            |
| Quota, expansion-ratio, or decode-budget breach                                                       | Abort and remove staging data                         | Reject cached candidate                               | Preserve                                                  | Report resource-limit error                                     |
| `archiveDigest` mismatch or raw-cache key collision                                                   | Reject and quarantine; never overwrite the keyed blob | Reject                                                | Preserve                                                  | Exact archive bytes remain unresolved                           |
| `packageDigest` or file digest mismatch                                                               | Reject and quarantine                                 | Reject                                                | Preserve                                                  | Never use coordinate-only fallback                              |
| Signature/attestation omits or mismatches either digest or ID/version/kind                            | Reject under policy                                   | Reject or quarantine under current policy             | Preserve pending explicit policy decision                 | Never rewrite pinned identity                                   |
| Valid signature but unreviewed content                                                                | Treat according to declarative trust tier only        | Never elevate to executable/reviewed tier             | Preserve                                                  | Signature does not imply safety                                 |
| Dependency range unsatisfied, non-game dependency present, or game lacks exactly one rules dependency | Reject dependency set                                 | Reject                                                | Preserve                                                  | No partial activation                                           |
| Kind or role conflict                                                                                 | Reject dependency set                                 | Reject                                                | Preserve                                                  | No resolver guess                                               |
| Lock digest, direct edge, or manifest identity disagreement                                           | Reject lock                                           | Reject                                                | Preserve                                                  | Require exact lock                                              |
| Required exact archive/package digest unavailable                                                     | Installation incomplete                               | Reject                                                | Preserve                                                  | Preserve record and report missing artifact                     |
| Approval tuple absent/ambiguous or `implementationId`, `implementationDigest`, or schemas differ      | Reject                                                | Reject                                                | Preserve                                                  | No identifier-only or dynamic-import fallback                   |
| Rules implementation import graph has browser or ambient authority                                    | Reject build/approval                                 | Reject                                                | Preserve                                                  | Never execute it                                                |
| Game embeds duplicated rules/resources                                                                | Reject kind invariant                                 | Reject                                                | Preserve                                                  | Require composed packages                                       |
| Resource contract mismatch or replacement startup failure                                             | Reject selection                                      | Discard candidate presentation generation             | Preserve session and prior presentation generation        | Authoritative record remains unchanged                          |
| Registry threshold/version/expiry/link/proof failure or metadata/archive disagreement                 | Quarantine response                                   | Reject                                                | Preserve                                                  | Retry only from a source satisfying the same pinned identities  |
| Cache corruption                                                                                      | Evict bad entry and reverify source                   | Reject if exact bytes cannot be restored              | Preserve                                                  | Keep pin and report unavailable bytes                           |
| Candidate full-environment startup failure                                                            | Keep installed bytes inactive                         | Roll back candidate                                   | Preserve and continue known-good environment              | Do not mutate save                                              |
| Hostile record exceeds schema/size/depth/count bounds or full replay disagrees                        | Not applicable                                        | Never activate imported state                         | Preserve                                                  | Quarantine record; no snapshot/checkpoint becomes authoritative |
| Unload cleanup error                                                                                  | Not applicable                                        | Mark environment unhealthy; block reuse until cleanup | Do not activate another environment over leaked ownership | Persisted record remains immutable                              |
| Future interpreter exceeds deterministic gas/memory/message limits or operational watchdog            | Not applicable                                        | Terminate and discard isolated runtime output         | Preserve platform process and other environments          | Mark run failed; never accept partial authoritative result      |

Error UX belongs to `apps/platform-web`: it should identify the failing package ID, phase, and relevant `archiveDigest`, `packageDigest`, lock digest, or `implementationDigest`; provide safe removal or retry actions; and avoid exposing raw archive content as HTML. Diagnostics must not include secrets, private keys, or unrestricted payload dumps.

## 16. Verification requirements before stabilization

The package system should remain 0.x and provisional until tests demonstrate at least:

- adversarial archive parsing: traversal, duplicates, case collisions, symlinks, bombs, malformed ZIP metadata, truncated streams, and oversized decodes;
- schema rejection of unknown fields, duplicate JSON keys, invalid IDs, unsafe numbers, kind-specific invariant violations, and non-depth-one dependencies;
- separate `archiveDigest` and canonical `packageDigest` vectors, same-logical-content/different-archive fixtures, raw-cache collision rejection, detached signature binding, and key revocation;
- deterministic depth-one resolver fixtures and exact lock serialization with both digests;
- approval-tuple rejection tests and proof that the activated static rules module matches the pinned `implementationDigest`, schemas, browser-free import policy, and deterministic conformance fixtures;
- atomic full-environment activation rollback and presentation-generation replacement that preserves session/state/RNG/scheduler/replay cursor;
- cache corruption detection and save/replay pin retention;
- resource skins producing identical authoritative simulation hashes;
- hostile save/replay bounds and complete-history verification from trusted initial definitions, including rejection of false snapshots, checkpoints, hashes, RNG state, and invariants;
- TUF-like threshold, root-rotation, monotonic-version, expiry, consistent-snapshot, immutable-target, and optional/mandatory-transparency fixtures;
- load/unload lifecycle checks with released PixiJS resources and no stale input/listener ownership;
- proof that no `.nmesh` byte can reach `import()`, Worker source, eval, DOM executable content, npm/Bun installation, native code, or executable package UI;
- future-interpreter fixtures proving deterministic gas semantics, watchdog discard behavior, disposable-container termination, host output validation, and atomic commit;
- out-of-tree package conformance before extracting public `@meshwork/*` SDK/package-format APIs.

The staged evidence and demo gates are tracked in [Roadmap](./roadmap.md) and [Demos](./demos.md). Until those gates pass, this document describes intended design rather than implemented guarantees.
