# Meshwork Package System

> **Status: G0–G7 complete; no G8/G9 implementation.** The supported runtime-neutral format seam is `@meshwork/package-format@0.1.0`. Post-G7 first-party enhancements expand the static catalog to 22 coordinates while retaining the original 18 exactly: Falling Blocks game/rules 0.2.0 and Plain/Contrast resources 0.5.0 are additive. Declarative packages still cannot supply executable rules or UI. G8/G9 remain optional, uncommitted planning.

Meshwork is a local-first platform that installs strict content archives without turning package bytes into host application code. Content package IDs deliberately resemble scoped npm names for familiar naming and ownership, but `.nmesh` content is **never npm/Bun-installed** and is never resolved through an npm registry. This document distinguishes the supported G7 format API/CLI from app-owned discovery, installation, trust, approval, locking, activation, storage, recovery, routing, UX, and renderer policy.

See [Architecture](./architecture.md) for system ownership and deterministic-core boundaries, [Platform](./platform.md) for library/storage/UI behavior, [Demos](./demos.md) for package conformance scenarios, the [Completed Roadmap](./roadmap.md) for G0–G7 gate history and evidence, the [Unfinished Roadmap](./roadmap-future.md) for optional and uncommitted G8/G9 planning, and the [documentation index](./README.md) for status and reading order.

## 1. Design goals and non-goals

The package system provides:

- deterministic, reproducible installation from exact archive bytes and logical package content;
- explicit, depth-one composition of games, rules, and resources;
- offline install, inspection, validation, activation, and play;
- content-addressed IndexedDB/memory storage and an exact dependency lock;
- bounded parsing and resource consumption;
- provenance information without confusing provenance with safety;
- save and replay compatibility tied to the code and semantics that produced them.

A restricted interpreter does not exist. It appears only in the [optional G8 plan](./roadmap-future.md#g8--optional-registry-and-restricted-runtime), exposes no current execution surface, and is not accepted, scheduled, implemented, or required.

The MVP is not an npm-compatible ecosystem, a plugin API for arbitrary code, a web-content container, or a general-purpose mod sandbox. Native `import()`—including dynamic module URLs—and JavaScript `Worker`s are execution mechanisms, **not security sandboxes**. Moving attacker-controlled JavaScript into a Worker does not make it safe.

### 1.1 Supported format seam and app policy

`packages/package-format` publishes `@meshwork/package-format@0.1.0`. Its browser-safe root export is the only supported programmatic entry point: `validateNmeshManifest`; `isNmeshGameManifest`, `isNmeshRulesManifest`, and `isNmeshResourceManifest`; `validateNmeshArchive`; `packNmesh`; `computePackageDigest`; `parseStrictJson`; format/quota constants; and format types. Node authoring additionally exposes the `meshwork-nmesh` CLI. Consumers must not import undeclared subpaths.

These APIs own runtime-neutral format mechanics only: strict JSON, manifest shape and kind guards, bounded archive parsing, deterministic authoring, file and logical package identity, and format limits. Generic SHA/canonical helpers and ZIP/image/parser internals are private. `apps/platform-web` continues to own discovery, installation transactions, trust and approvals, exact-lock resolution, activation/preflight/rollback, cache and repositories, saves/replays, recovery, routes, UI/error policy, and renderer composition.

The public surface remains 0.x. Patch releases preserve the documented 0.1 contract; any incompatible 0.x change requires an explicit compatibility table, migration note, and clean caller cutover. No 1.0 stability or registry publication is claimed.

## 2. Artifact model

Meshwork implements three package kinds. All use the same supported `.nmesh` envelope and common manifest header.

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

A rules package supplies deterministic rule-owned declarative data and selects only a reviewed app-local static implementation through the immutable approval tuple. G6 bundles rules packages for Disk Flipping, Falling Blocks, Micro Tactics, Match Three, and Capsule/Virus; executable rules remain at `apps/platform-web/src/rulesets/` and are never loaded from `.nmesh`. Micro Tactics and Match Three retain their exact prior approvals. Capsule uses exact contract `@meshwork/rules-capsule-virus/v1` and is approved only as `implementationId=meshwork.rules.capsule-virus.g6` with `implementationDigest=sha256:ef03df639cf7bf3a1382e347126967c10c89e5800caa5924c6538c438607432b`. It declares:

- a stable rules contract identifier;
- deterministic defaults and bounded declarative tables;
- topology and core-capability requirements;
- for Match Three, fixed 8×8 dimensions, six colors, 20 moves, target 1,000, `10 × cleared × depth` scoring, canonical simultaneous-union clearing, gravity, seeded row-major refill, bounds of 64 cascades and 64 shuffle attempts, and win-before-last-move-loss outcome ordering;
- complete ordered Match domain events sufficient for presentation, diagnostics, save verification, and replay without granting animation any authority.
- for Capsule/Virus, linked halves, a seeded nine-pair bag, explicit logical-tick gravity and lock delay, rotation/collision, simultaneous color-run union clearing, reciprocal severing, deterministic gravity waves, synchronous caps, and win/loss ordering;
- complete ordered Capsule domain events and authoritative facts sufficient for presentation convergence, diagnostics, save verification, and replay without granting animation any authority.

The platform approval table maps the immutable tuple `{rulesPackageDigest, rulesContract, apiVersion, coreSemanticsVersion}` to exactly one record containing `implementationId`, `implementationDigest`, and the accepted command, configuration, state, and event schemas. `rulesPackageDigest` is the logical package digest defined in section 7. `implementationDigest` is produced by a versioned canonical review process over the app-local rules module and its rules-owned transitive static import closure; the approval/build registry must match that exact digest. Together with `coreSemanticsVersion` and conformance, this pins behavior rather than trusting an identifier alone. An untrusted `.nmesh` file may only select a complete tuple present in this allowlist; it may not choose or override the resulting implementation or schemas.

G1–G6 rules implementations are app-local static modules selected from a first-party static registry. Import-graph checks prove that they are browser-free and have no ambient DOM, network, storage, filesystem, process, environment, clock, or unseeded-random authority. G6 reused existing core semantics without adding or changing a primitive; the frozen 19-file core tree is `cac2118112a6c30a18f94637828f7e5ed03d90f4610286159dd1787cce9ce204`. All permitted operations arrive through explicit narrow capability injection. Rules packages contain only approved declarative payloads and may not provide JS, TS, Wasm, bytecode, lifecycle hooks, or executable UI.
No second execution host exists. The possible extraction of shared first-party rules belongs only to the [optional G9 plan](./roadmap-future.md#g9--optional-cloud-and-authoritative-multiplayer); it is not accepted, scheduled, implemented, or required.

### 2.3 Resource package

A resource package supplies presentation-only artifacts such as bounded raster images and localization data. It:

- maps stable logical resource keys to files and metadata;
- may declare compatible game/rules contracts without affecting simulation;
- may provide multiple skins, scales, or locales;
- must not define commands, transitions, RNG behavior, collision, topology, or scoring;
- must not influence authoritative state or replay hashes.

The MVP allowlist is validated JSON plus bounded PNG/WebP. Audio is an ecosystem responsibility but remains disabled until a bounded codec and decoding policy are implemented and tested. HTML, SVG, CSS, shaders, fonts, video, nested archives, external URLs, scripts, and executable UI are prohibited.
The resource-theme migration is additive and strict. Disk Flipping and legacy Falling retain exact Plain/Contrast 0.1.0 resources. Micro Tactics pins 0.2.0 and requires schema v2; Match Three pins 0.3.0 and requires v3; Capsule/Virus pins 0.4.0 and requires v4. Enhanced Falling pins 0.5.0 resources, which declare its v2 rules contract and reuse v4 palette data. Palette and preview colors are non-authoritative. Later releases never substitute into an existing exact lock or reinterpret an earlier theme.

### 2.4 First-party catalog migration

At G6/G7, the static registry contained 18 coordinates: the prior 14 were preserved byte-for-byte and by both digest identities, with four additive G6 coordinates. `@meshwork/game-capsule-virus` 0.1.0 has `packageDigest=sha256:39e205c0ec21d8eea62677279a5b898bce30c37b1e83b2ca4d920842a59b04cc`, `archiveDigest=sha256:8dadbe265443dd22a051ee02574a46bf499749af3e27cf02227ee384c940ee2f`, and 759 archive bytes. `@meshwork/rules-capsule-virus` 0.1.0 has `packageDigest=sha256:5c1ad853d79320a414ea981ae95553aa26a8ddf8fa9603b86fb91cd1717e8b29`, `archiveDigest=sha256:131cdfe5e101de66fccfc62c506e7e1235b343e6692f14a11b9330acace843c4`, and 766 bytes. `@meshwork/resources-plain` 0.4.0 has `packageDigest=sha256:271bbdefbad49dd406d005435465f538e72383289945ca72e823e6639ceb8ba9`, `archiveDigest=sha256:9076e0cee2f66f5236a2cc566b502f41f85763325a3623b6e686a5074639128e`, and 1,187 bytes. `@meshwork/resources-contrast` 0.4.0 has `packageDigest=sha256:69df930f7112349397a8f848d14b42f3ef51398e2d10645f3d4345bcb8f29ab9`, `archiveDigest=sha256:8dff2412c3d400e7cb599f7cdf1c23a4efdd23e417c21a6cf39eeed26717b740`, and 1,089 bytes. The exact Capsule lock digest is `sha256:3cdf663473296e8992335b91cedf7011dae5dcca0b270dd9ac6918087a552b03`. Coordinate lookup never substitutes a newer resource version into an old lock, and package bytes cannot register an implementation.

The current catalog adds four coordinates for Falling Blocks v2, for 22 total, without changing those historical archives. `@meshwork/rules-falling-blocks/v2` selects `meshwork.rules.falling-blocks.v2`; the original v1 contract still resolves `meshwork.rules.falling-blocks.g2`. Library **Activate** and **Verify and launch** pass the selected logical package and exact archive identity, rather than choosing another release with the same `gameId`. Missing exact bytes fail without replacing the active graph. Existing sessions upgrade only through an explicit action, and existing records remain pinned.

## 3. Package identity and version axes

Every package has a human-readable coordinate and two distinct immutable digest identities:

```text
coordinate     = packageId@packageVersion
archiveDigest  = sha256:<SHA-256 of the exact .nmesh byte sequence>
packageDigest  = sha256:<SHA-256 of the canonical validated manifest+payload record>
```

`archiveDigest` identifies one exact download/cache blob. No archive store key may name two different byte sequences. `packageDigest` identifies validated logical content independent of permitted container encoding differences. Neither digest is interchangeable with the other, and a lock records both.

### 3.1 Package IDs

Package IDs use schema-validated scoped names. The supported 0.1 format API validates these names; this does not make content coordinates registry-published packages or promise 1.0 API stability.

Implemented ID rules:

- lowercase ASCII scope and name;
- form `@scope/name`;
- each component begins with an alphanumeric character;
- remaining characters are alphanumeric, `-`, or `_`;
- maximum 128 UTF-8 bytes;
- IDs are compared byte-for-byte after schema validation; no Unicode normalization is needed because Unicode is rejected;
- coordinates are not immutable content identity; `archiveDigest` pins raw bytes and `packageDigest` pins validated logical content.

### 3.2 Independent version axes

| Field                  | Meaning                                                                                       | Compatibility rule                                                                                                                    |
| ---------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `packageVersion`       | Publisher-facing SemVer for the artifact                                                      | A range is used only during resolution; installed locks always select an exact version plus both `archiveDigest` and `packageDigest`. |
| `formatVersion`        | Integer version of `.nmesh` envelope and manifest encoding                                    | Loader must explicitly support the exact integer or a documented compatible range. Unknown versions fail closed.                      |
| `apiVersion`           | Integer version of package-to-platform contracts and schema vocabulary                        | Host/rules implementation must advertise support. No implicit coercion.                                                               |
| `coreSemanticsVersion` | Integer version of deterministic transition, tick, RNG, ordering, and serialization semantics | Saves/replays require exact compatibility or an explicit reviewed migration.                                                          |

A SemVer-compatible package version does not override an incompatible format, API, or core-semantics version. These axes are deliberately separate so editorial package releases do not masquerade as deterministic compatibility.

## 4. Common manifest

Each archive contains exactly one `manifest.json` at its root. JSON is decoded as UTF-8, duplicate object keys are rejected, unknown fields are rejected, numbers satisfy strict field-specific integer/range rules, and path strings are normalized before use.

The following is an illustrative shape; the supported `@meshwork/package-format` runtime schema is authoritative for format structure, while app schemas remain authoritative for game/rules/resource semantics and policy:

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

Manifest canonicalization, strict runtime schemas, maximum string lengths, and allowed optional fields are enforced by the supported `@meshwork/package-format` validators. App-owned semantic validation may impose additional game, rules, resource, approval, compatibility, and activation requirements.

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

`.nmesh` is implemented as a strict ZIP-derived container, not a general ZIP file and not an npm package.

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

Implemented structural rules:

- paths use `/`, are relative, UTF-8, and already in normalized form;
- no empty segments, `.` or `..`, leading `/`, drive letters, backslashes, NULs, control characters, or normalization collisions;
- no symlinks, hard links, devices, FIFOs, sparse-file tricks, encrypted entries, data-descriptor ambiguity, or platform-specific extra-field semantics;
- no duplicate normalized paths or case-fold collisions;
- no nested archives;
- the manifest is read under a small independent limit before payload extraction;
- archive entry count, compressed bytes, uncompressed bytes, compression ratio, dimensions, and decode cost are bounded;
- extraction never writes outside an `archiveDigest`-addressed staging directory;
- unknown top-level directories and unlisted files fail validation.

The supported format validator fixes permitted ZIP methods, metadata handling, path/collision rules, deterministic authoring, and public numeric bounds. Lower app/device policy may reject earlier; archive parsing, ZIP writing, image inspection, and generic canonical/hash helpers remain private internals.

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

The logical record includes all semantic manifest and payload identity but not permitted non-semantic ZIP encoding differences. Two permitted archives may therefore have different `archiveDigest` values but the same `packageDigest`; they remain distinct raw blobs. The loader uses one fixed canonicalization version and never guesses.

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

General transitive dependency graphs, cycles arising from them, and multiple versions of one package ID are deferred until an isolation and resolution model demonstrates a need. No online registry metadata exists at G7; optional registry planning belongs only to the [unfinished roadmap](./roadmap-future.md#g8--optional-registry-and-restricted-runtime).

The following shows the authoritative G3 `ExactLock` shape. Digest literals are illustrative; installed locks contain the computed exact identities:

```json
{
  "lockVersion": 1,
  "rootPackageDigest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "platformApiVersion": 1,
  "coreSemanticsVersion": 2,
  "nodes": [
    {
      "id": "@meshwork/game-disk-flipping",
      "version": "0.1.0",
      "kind": "game",
      "packageDigest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "archiveDigest": "sha256:1111111111111111111111111111111111111111111111111111111111111111",
      "dependencies": [
        {
          "role": "rules",
          "id": "@meshwork/rules-disk-flipping",
          "packageDigest": "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
        },
        {
          "role": "resource",
          "id": "@meshwork/resources-plain",
          "packageDigest": "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
        }
      ]
    },
    {
      "id": "@meshwork/rules-disk-flipping",
      "version": "0.1.0",
      "kind": "rules",
      "packageDigest": "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      "archiveDigest": "sha256:2222222222222222222222222222222222222222222222222222222222222222",
      "dependencies": []
    },
    {
      "id": "@meshwork/resources-plain",
      "version": "0.1.0",
      "kind": "resource",
      "packageDigest": "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      "archiveDigest": "sha256:3333333333333333333333333333333333333333333333333333333333333333",
      "dependencies": []
    }
  ],
  "rulesApproval": {
    "rulesPackageDigest": "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "rulesContract": "@meshwork/rules-disk-flipping/v1",
    "apiVersion": 1,
    "coreSemanticsVersion": 2,
    "implementationId": "meshwork.rules.disk-flipping.g1",
    "implementationDigest": "sha256:565ae803db22790d47c2219830f2bc699643046b8a48c18ef0c944e33998cd72",
    "schemas": {
      "command": "schema:meshwork.rules.disk-flipping.command:v1",
      "config": "schema:meshwork.rules.disk-flipping.config:v1",
      "state": "schema:meshwork.rules.disk-flipping.state:v1",
      "event": "schema:meshwork.rules.disk-flipping.event:v1"
    }
  }
}
```

The lock is keyed by logical `packageDigest` and records both digest identities for every node, exact direct edges, and the complete immutable rules approval record—not only coordinates or ranges. It also records lock format and selected platform/core semantics. Core reproducibility is governed by the pinned `coreSemanticsVersion` plus its conformance suite; no retained core binary digest is assumed. Node ordering and serialization are canonical so equivalent locks have equivalent lock identities. Any archive/package digest substitution, missing node, unrecorded edge, approval tuple or implementation digest mismatch, or manifest/lock disagreement invalidates the lock. G3 fixes this exact internal lock contract; no supported public lock API is claimed before G7.

## 9. Install-to-unload pipeline

Ownership belongs to `apps/platform-web`; deterministic simulation remains in `packages/core`. PixiJS is the first presentation adapter and receives only validated, activated resources and authoritative events/state through platform composition.

### 9.1 Install

1. Accept local bytes into an inert staging area while computing `archiveDigest`.
2. Enforce compressed-byte and streaming input limits before parsing.
3. Parse only the minimal archive directory and root manifest under strict limits.
4. Validate archive structure, normalized paths, manifest schema, package kind, depth-one dependencies, file allowlist, and compatibility axes.
5. Stream each allowed payload through size, media sniffing, decode-budget, and SHA-256 checks; never trust extension or declared media type alone.
6. Compute logical `packageDigest`; verify detached signatures/attestations bind both digests and the coordinate/kind.
7. Resolve and verify the exact dependency set and immutable rules approval record.
8. Atomically commit raw bytes under `archiveDigest` and validated logical indexes under `packageDigest`; keep previous active state untouched on any failure.

### 9.2 Load

1. Read the selected exact lock and reconfirm every node under its recorded `archiveDigest` and `packageDigest`.
2. Decode JSON/images under runtime limits into non-executable values.
3. Resolve the complete immutable rules approval and require its implementation identity/digest and schemas.

### 9.3 Semantic preflight

1. Validate the game/rules/resource meanings together: dependency roles, game ID, topology, configuration, rules defaults, approval schemas, and resource-theme contract must all agree.
2. Require theme schema v4 for Capsule/Virus, v3 for Match Three, and v2 for Micro Tactics. Preserve Disk/legacy Falling v1 resource locks; enhanced Falling uses its v2 rules contract and exact 0.5.0 resource releases with v4 palette data.
3. Verify Capsule's exact approval resolves `@meshwork/rules-capsule-virus/v1` to `meshwork.rules.capsule-virus.g6` at `sha256:ef03df639cf7bf3a1382e347126967c10c89e5800caa5924c6538c438607432b`.
4. Build an isolated candidate environment only after every semantic check passes; the active environment, records, pins, and presentation generation remain untouched on failure.

This preflight is atomic and applies both to full activation and resource replacement. It prevents individually schema-valid artifacts from forming a semantically inconsistent launch graph.

### 9.4 Cache

- Raw `.nmesh` bytes are keyed only by `archiveDigest`; lookup and insertion always reverify exact bytes.
- Validated logical package records and decoded content may be keyed by `packageDigest` plus the exact validator/schema policy and decoder policy/version. File digest and relevant rendering parameters are included where they affect decoded output.
- Locks are keyed by their canonical digest and retain every node's `archiveDigest` and `packageDigest`, the approval tuple, `implementationDigest`, schemas, and applicable trust-policy revision.
- Cache entries are immutable; indexes may point to them atomically.
- Eviction removes unreachable cache data, never active or save-pinned bytes.
- Cache hits do not bypass current trust, revocation, compatibility, or quota checks.

Activation and presentation-replacement requests enter one cancellation-safe FIFO. Each request owns an `AbortSignal` and generation token. Superseding navigation or selection aborts stale work, and every asynchronous boundary rechecks both ownership values before publishing repository state, switching an activation pointer, attaching input, or mounting a canvas. Aborted or late candidates are discarded, so stale completion cannot overtake a queued activation or mutate the current graph.

### 9.5 Full environment activation

A game or rules selection change always creates a new session; it is never applied to a running session.

1. Construct core/rules state from the exact lock and pinned approval record in a candidate slot.
2. Construct presentation bindings, with Pixi resources owned by the candidate renderer generation.
3. Verify startup succeeds without mutating the previous active environment, record catalog, pins, or quarantine.
4. Atomically switch the active environment and session pointer.
5. Only then release the prior environment.

Failure or cancellation rolls back to the exact previous known-good environment. Interrupted activation, repository repair, save/replay reopen, pinned dependency recovery, and quarantine release all resolve by exact archive/package/lock/approval identities; none uses a coordinate-only or compatible-version fallback. Successful activation persists the exact graph before launch, and exact retained dependencies support a later offline launch and save without registry access.

### 9.6 Presentation resource replacement

Replacing only compatible resource packages is not full activation. Decode, validate, and start a candidate renderer/resource generation off to the side, then atomically swap the presentation generation through the same FIFO and abort ownership checks. The game/rules session identity, authoritative state, seeded RNG state, scheduler and logical tick, pending command ordering, transcript, and replay cursor remain exactly unchanged. Plain/Contrast v4 switches affect only Capsule presentation. On any abort, decode, compatibility, allocation, or renderer startup failure, discard the candidate generation and retain the prior presentation generation and its one-canvas ownership.

### 9.7 Unload

1. Stop accepting commands for the environment.
2. persist or explicitly discard pending user state according to platform UX;
3. terminate future restricted-runtime sessions, if present;
4. release PixiJS textures, sprites, audio handles, object URLs, listeners, and caches owned by the environment;
5. release core state and package references;
6. retain immutable archive bytes only according to cache and save/replay pin policy.

Unload must be idempotent and must not invalidate another active environment sharing the same immutable content.

## 10. Resource allowlist and bounds

MVP resources are data, not documents or code. Validation uses an allowlist; absence from the allowlist means rejection.

| Resource                | G3 policy                                        | Internal bounds                                                        |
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

Archive-wide G3 limits include:

- 256 entries;
- 32 MiB compressed bytes;
- 128 MiB total uncompressed bytes;
- 100:1 maximum per-entry and aggregate expansion ratio;
- 160 MiB decoded image memory per activated environment;
- 32 MiB total parsed JSON representation budget per activated environment;
- bounded install/decode wall time enforced by cancellation and platform-specific watchdogs.

These enforced format bounds are exported by `@meshwork/package-format` and covered by its adversarial corpus. Lower host/device policy may reject earlier; a package cannot request higher limits.

## 11. Trust tiers and MVP prohibitions

### 11.1 Trust tiers

1. **Platform/core/loader host.** `apps/platform-web`, `packages/core`, validators, storage, trust policy, and presentation composition are part of the trusted computing base.
2. **Reviewed first-party rulesets.** App-local static modules reviewed and shipped with the application. A package and its contract/version tuple may select only an immutable approval record; package bytes cannot supply or override the resulting implementation or schemas.
3. **Untrusted declarative packages.** Local `.nmesh` game/resource bytes and declarative rules data. They remain untrusted even when signed.
4. **Unimplemented possibilities.** Restricted instructions and hostile online clients have no current execution surface; their boundaries belong only to the optional future roadmap.

### 11.2 Explicit MVP prohibitions

MVP packages must not contain or trigger:

- user-provided JavaScript, TypeScript, Wasm, native code, or generated host code;
- dynamic module URLs, `import()` of package paths, npm/Bun package installation, or package-defined module specifiers;
- package-defined Workers, service workers, lifecycle hooks, constructors, callbacks, eval, or executable UI;
- HTML, SVG, CSS, shaders, fonts, video, nested archives, or external asset URLs;
- arbitrary filesystem, network, clipboard, DOM, storage, process, environment, GPU-shader, timer, or device access.

**Untrusted bytes never become application code in the MVP.** Native dynamic imports are not a security sandbox. Workers are not a security sandbox: they isolate scheduling and some globals, but Worker JavaScript still executes with capabilities exposed by the host and can consume CPU/memory or exploit the runtime. Signatures and hashes do not make code safe.

## 12. Optional restricted interpreter

A restricted runtime does not exist and is not accepted, scheduled, implemented, or required. Its detailed security and determinism proposal lives only in the [optional G8 plan](./roadmap-future.md#g8--optional-registry-and-restricted-runtime). The current G7 contract remains unchanged: `.nmesh` packages are declarative, and untrusted bytes never become application code.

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

Implemented rules:

- saves and replays pin the exact lock, both digest identities for its packages, complete approval tuple and result including `implementationDigest` and schemas, `coreSemanticsVersion`, and initial seeded RNG state;
- records contain the complete ordered validated command/logical-tick stream needed to reproduce their claimed current state or checkpoints from a trusted initial game definition;
- resource packages' `archiveDigest` and `packageDigest` values may be recorded for visual fidelity but do not affect authoritative replay outcomes;
- loading resolves the exact pinned archives from local `archiveDigest` storage and recomputes every logical `packageDigest`;
- a SemVer-near replacement is never silently substituted;
- incompatible records remain preserved and produce a clear compatibility error;
- migration requires an explicit, versioned, reviewed deterministic migrator with source/target identities and post-migration validation;
- replay verification compares authoritative state/event hashes independently of render cadence and selected resource skin;
- save/replay retention pins required immutable archive bytes against cache eviction, subject to explicit user deletion.
- exact save and replay reopen, activation recovery, resource replacement, repository repair, pin recovery, and quarantine release use the same content-addressed local identities and remain operable offline;
- an in-flight save binds the accepted authoritative revision and transcript, not transient Match animation or Capsule convergence state, and cancellation cannot partially publish a record or pin set.

Every imported save or replay is hostile input and remains in staging. Before use, the importer rejects duplicate JSON keys and enforces strict schema, encoded/decoded byte, nesting depth, aggregate field/item, command/tick count, checkpoint count, and per-value bounds. It then rechecks the exact lock and complete approval record and fully executes every command and logical tick from the trusted initial definition under the pinned implementation and core semantics. Claimed checkpoints, state/event hashes, RNG position, scheduler position, and invariants must all match the recomputed run. A supplied snapshot is only an untrusted acceleration hint and never becomes authoritative unless the full history verifies; failed or incomplete verification commits nothing. An authoritative online server never trusts a client-provided save, replay, snapshot, checkpoint, hash, RNG state, or claimed result and derives authority from its own validated command stream.

G3 fixes and strictly validates its internal record schemas and RNG encoding. Migration APIs and future public storage policy remain later design.

## 14. Optional registry and supply-chain planning

A registry does not exist and is not accepted, scheduled, implemented, or required. Local files and offline play remain the complete current contract. Detailed registry, publication, metadata, signing, transparency, and supply-chain proposals live only in the [optional G8 plan](./roadmap-future.md#g8--optional-registry-and-restricted-runtime).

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
| Cache corruption                                                                                      | Evict bad entry and reverify source                   | Reject if exact bytes cannot be restored              | Preserve                                                  | Keep pin and report unavailable bytes                           |
| Candidate full-environment startup failure                                                            | Keep installed bytes inactive                         | Roll back candidate                                   | Preserve and continue known-good environment              | Do not mutate save                                              |
| Hostile record exceeds schema/size/depth/count bounds or full replay disagrees                        | Not applicable                                        | Never activate imported state                         | Preserve                                                  | Quarantine record; no snapshot/checkpoint becomes authoritative |
| Unload cleanup error                                                                                  | Not applicable                                        | Mark environment unhealthy; block reuse until cleanup | Do not activate another environment over leaked ownership | Persisted record remains immutable                              |

Error UX belongs to `apps/platform-web`: it should identify the failing package ID, phase, and relevant `archiveDigest`, `packageDigest`, lock digest, or `implementationDigest`; provide safe removal or retry actions; and avoid exposing raw archive content as HTML. Diagnostics must not include secrets, private keys, or unrestricted payload dumps.

## 16. Verification requirements

The implemented G7 package system combines the supported 0.1 format seam with app-owned policy. Its cumulative verification preserves all G0–G6 evidence and proves:

- adversarial archive parsing covers corruption, truncation, traversal, normalized/case collisions, bombs, excessive compression/size, malformed images, forbidden types, and oversized decodes;
- strict schema validation rejects unknown or duplicate fields, invalid IDs/numbers, kind-specific violations, non-depth-one dependencies, inconsistent Capsule game/rules/theme-v4 graphs, and invalid aggregate grounded-lock/scheduler payloads;
- separate `archiveDigest` and canonical `packageDigest` vectors prove exact-byte and logical identities independently;
- deterministic depth-one resolver fixtures and exact lock serialization include both digests and the complete approval tuple;
- missing, incompatible, and unapproved dependencies fail before activation;
- atomic stage/verify/resolve/activate fixtures cover `AbortSignal` cancellation, FIFO ordering, stale/interrupted confirmation, atomic host takeover, complete activation rollback equality, post-commit abort compensation, invalid upgrade rollback, and last-known-good recovery;
- IndexedDB and memory repositories preserve exact identities, enforce cross-tab record ownership, repair interrupted state, and protect save/replay pins from deletion;
- resource swaps preserve authoritative simulation identity, command ordering, scheduler/RNG/replay positions, and one-canvas ownership;
- hostile save/replay bounds and complete-history verification reject forged records and converge deterministically under the pinned core semantics;
- load/unload lifecycle checks release PixiJS resources and stale input/listener ownership;
- the catalog has 22 coordinates while all original 18 retain their exact package/archive identities and bytes;
- the four additive G6 identities and byte counts are exactly those recorded in section 2.4; no prior coordinate is replaced;
- Disk/legacy Falling retain their original resources, Micro remains on v2, Match on v3, and Capsule on v4; enhanced Falling adds 0.5.0 resources without substituting them into older locks;
- Match approval remains exactly `meshwork.rules.match-three.g5` at `sha256:96e47734a532953000078063254f1489800c2f83895ac7014c5911b4dcc1f30f`, and its resolved lock remains `sha256:9f199c4cde06efdd63574c72233fd3b18088a5778eadf55f4cc2686e279e14c0`;
- Capsule approval is exactly `meshwork.rules.capsule-virus.g6` at `sha256:ef03df639cf7bf3a1382e347126967c10c89e5800caa5924c6538c438607432b`, and its resolved lock is exactly `sha256:3cdf663473296e8992335b91cedf7011dae5dcca0b270dd9ac6918087a552b03`;
- Capsule rules cover linked halves, the seeded nine-pair bag, tick gravity/lock delay, rotation/collision, simultaneous union clearing, reciprocal severing, deterministic gravity waves, synchronous caps, and win/loss;
- Capsule's golden snapshot is `2f30a3fd5c03bb61f9ed6e80a440355a68f12c4e2e6c7020967dc23928d978e7`, transcript is `fee1984d5dc9eb6efe7fed7841336094905dd1ed08787826d47b4653d27c707f`, revision hash is `667940e12949c463452c08de59632541f5356d498d4560dec5ab814ef9df715d`, and authoritative-facts hash is `cae08629b9c40a64889db544dd92bf2c6e138025e1112ab05ee8ba6a3406a64b`;
- G6 changes no core primitive or semantic; core verification remains 92 tests/3,689 expectations over the frozen 19-file tree `cac2118112a6c30a18f94637828f7e5ed03d90f4610286159dd1787cce9ce204`;
- Capsule full/accelerated/skipped/immediate convergence and Plain/Contrast v4 replacement preserve authoritative snapshot, revision, RNG, scheduler position, transcript, command ordering, and one-canvas ownership;
- exact Capsule save/replay reopen, cancellation-safe activation, atomic host takeover, cross-tab record ownership, complete activation rollback equality, post-commit abort compensation, recovery, offline launch, and offline save preserve the pinned lock, approval, definitions, and complete history;
- all five routes launched with one canvas and no browser errors; Capsule controls, theme switching, replay, save reopen, offline launch/save, and responsive 5/3/2/1 grid composition were exercised;
- axe 4.12.1 reported zero WCAG A/AA violations; one overlap contrast check was indeterminate rather than a reported violation;
- no `.nmesh` byte reaches `import()`, Worker source, eval, DOM executable content, npm/Bun installation, native code, executable package UI, frames, or network expansion;
- boundary 25 tests/66 expectations, rules digest 6/7, package-format 74/251, core 92/3,689, and web 566/5,748 passed, as did the clean check and production build;
- CLI authoring proof bounded descriptor and payload reads before allocation, accepted only checked regular files, rejected symlinked source/descriptor/payload inputs, and preserved exact failure behavior;
- serialized package-format builds prevented concurrent tsup cleaning of shared `dist`, while boundary fixtures rejected package-format CLI or metadata dependencies on undeclared `@meshwork/core`;
- public logical digesting revalidates caller-provided manifests before hashing, while archive validation hashes only the manifest it already validated;
- the candidate-first two-root proof and negative dependency/subpath probes passed before extraction; G8/G9 remain optional and uncommitted.
- the bootstrap candidate tarball was 24,984 bytes at `sha256:4f43721c7d839aae7e4632a80b02c6e67ad0050dfb196cc9867ae8131ebc658c`; its 903-byte fixture had logical digest `sha256:ec3723e18897e73ca4ab623a4e725e9bcd163e4f56cc28ad2222eb58d0a17ea9` and archive digest `sha256:def9aed2c7efb5199f3814bbb01b2ed72a721290ad5f82f66b87f2e8c3a68d9f`;
- final `meshwork-package-format-0.1.0.tgz` contains six intended files, is 33,315 bytes, and hashes to `sha256:9c1a000452fe609c8003ed5ccff81498f5b3d3457e4526f5e19fb07a9616185d`;
- the final 658-byte fixture retains logical digest `sha256:ec3723e18897e73ca4ab623a4e725e9bcd163e4f56cc28ad2222eb58d0a17ea9`, with archive digest `sha256:8d852695c3c63ced131df504fbae1c2f6ab395d0a3aea8d770bb9c218bb23b4b` and payload digest `sha256:074b219621b6a9ff20f885b935d47a29b1907c926f24966b9c093f8c0edcee46`;
- the unchanged platform installed exact `@fixture/rules-only-game@0.2.0`, reused bundled approved Disk rules, produced lock digest `sha256:4a53e2b90e17f1849778500ca288d6af69f7b0819a25f7a9f063059138c81d75`, accepted revision 0→1, retained exact identity and one canvas offline, and rejected an uncached offline fetch;
- no second consumer justified `ruleset-sdk`, `adapter-pixi`, or `test-kit`; all five executable rulesets and Pixi remain app-local/internal.

G7 package evidence is recorded in [Roadmap](./roadmap.md) and [Demos](./demos.md). Supported format mechanics live in `packages/package-format`; the loader policy, current 22-coordinate static catalog, semantic preflight, exact locks and approvals, persistence, recovery, presentation switching, and offline workflows remain app-owned.
