# @meshwork/package-format

Strict `.nmesh` v1 validation and deterministic authoring for Meshwork.

The package is versioned `0.1.0`. All `0.x` APIs, diagnostics, CLI behavior, and generated archive bytes are explicitly unstable and may change without a deprecation period.

## API

The only exported module is the package root. It provides:

- `validateNmeshManifest(value)` and the three `isNmesh*Manifest` type guards
- `validateNmeshArchive(bytes, options)`
- `packNmesh({ manifest, files })`
- `computePackageDigest(manifest)`
- `parseStrictJson(bytes, options)`
- format, compatibility, digest-domain, and semantic quota constants
- manifest, authoring, validation, packing, digest, and strict-JSON TypeScript types

ZIP primitives, generic hashing, canonical serialization, image sniffers, and parser machinery are private and are not exported as subpaths. The root API is browser-safe; Node.js APIs are confined to the CLI.

`packNmesh` derives file metadata, probes deterministic level-9 DEFLATE per entry, retains the historical level-9 bytes when they satisfy the archive expansion-ratio limit, and uses a deterministic level-0 entry only when required by that limit. It writes a fixed timestamp, validates the emitted bytes, and returns the immutable manifest, archive bytes, logical package digest, and exact archive digest.

## CLI

```text
meshwork-nmesh pack SOURCE_DIR --output FILE.nmesh --json
meshwork-nmesh validate FILE.nmesh --json
```

`SOURCE_DIR/nmesh.json` is a strict author manifest. Package files are read within the declared manifest, media, file-count, and aggregate byte quotas before materialization. Symbolic-link roots, descriptors, or payloads and unsupported filesystem entries are rejected. `validate` likewise caps the archive before allocation. Successful JSON output includes `coordinate`, `kind`, `byteCount`, `packageDigest`, `archiveDigest`, and `outputPath`. Diagnostics are written to stderr and failures set a nonzero exit code.

## Compatibility

| Package format | Platform API | Core semantics |
| -------------- | ------------ | -------------- |
| `.nmesh` v1    | 1 (`>=1 <2`) | 2              |

| Surface          | Runtime                   | Stability |
| ---------------- | ------------------------- | --------- |
| Package root API | ES2022 browser or Node.js | 0.x       |
| `meshwork-nmesh` | Node.js 22.12 or later    | 0.x       |

## Migration from experimental g7.1

Replace the experimental `0.0.0-experimental.g7.1` tarball with `@meshwork/package-format@0.1.0` and import only from `@meshwork/package-format`. Remove imports of experimental or internal subpaths. Generic SHA-256, ZIP, image, and canonical helpers are no longer public; use `packNmesh`, `validateNmeshArchive`, and `computePackageDigest` for their format-specific operations. The supported CLI command name remains `meshwork-nmesh`.
