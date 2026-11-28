# @meshwork/package-format

Strict `.nmesh` v2 validation, deterministic authoring, and exact dependency
resolution for Meshwork. Library version `0.3.0` supports v2 only; v1 archives
and author descriptors are rejected. The `0.x` API and CLI are unstable.

## Author a package

Place a strict JSON descriptor at `SOURCE_DIR/nmesh.json`, next to the
already-built payload files:

```json
{
  "formatVersion": 2,
  "package": {
    "id": "@example/board",
    "version": "1.0.0",
    "kind": "application",
    "title": "Board"
  },
  "abi": 2,
  "entry": "main.js",
  "dependencies": {
    "controls": { "id": "@example/controls", "version": "2.1.0" }
  },
  "permissions": {
    "network": ["https://example.org"],
    "userData": true
  },
  "settings": {
    "repeatDelay": {
      "type": "integer",
      "label": "Repeat delay",
      "category": "controls",
      "live": true,
      "minimum": 50,
      "maximum": 500,
      "step": 10,
      "unit": "ms",
      "default": 170
    },
    "boardFace": {
      "type": "image",
      "label": "Board face",
      "category": "display",
      "maxBytes": 262144,
      "maxWidth": 512,
      "maxHeight": 512,
      "default": "images/face.png"
    }
  }
}
```

`title`, `permissions` and `settings` are optional. IDs use lowercase
`@scope/name` and versions use exact `major.minor.patch` without ranges or
prereleases. Each bare import specifier can refer to any exact package
coordinate, including through an alias. Dependency declarations do not grant
permissions.

| Kind                             | Root entry               | Supplemental files                       |
| -------------------------------- | ------------------------ | ---------------------------------------- |
| `application`, `lib`, `template` | `main.js` or `main.wasm` | `.js`, `.wasm`, `.json`, `.png`, `.webp` |
| `assets`                         | `data.json`              | `.json`, `.png`, `.webp`                 |

Paths are normalized relative ASCII paths. The format validates JavaScript
UTF-8, WebAssembly magic/version, strict JSON, and image signatures and
dimensions; it does not compile or execute entries. Network permissions are
exact canonical HTTPS origins, with HTTP allowed only for `localhost` and
`127.0.0.1`. Origins can include a non-default port, but not a wildcard,
credentials, a path, a trailing slash, a query, or a fragment. The network
list is bounded to 32 unique origins of at most 512 UTF-8 bytes each.

The ZIP contains a generated root `manifest.json` with an exhaustive `files`
table recording byte lengths, media types, and SHA-256 digests. Do not supply
that table or either descriptor as a payload file. The archive rejects
unlisted content, duplicate and case-colliding paths, unsafe ZIP features,
corruption, and entries exceeding its quotas. The raw archive limit is
32 MiB; the uncompressed ZIP limit is 128 MiB with up to 255 payload files.

### Runtime interface

`abi` is the guest runtime interface an application targets. It is required
for `application` packages and forbidden for every other kind, and must be an
integer from 1 to 65535. The format does not know which interfaces a host
supports; hosts reject applications whose `abi` they do not implement.

### Settings

`settings` declares typed, user-configurable values. It is allowed for
`application` packages and for `lib` and `template` packages with a `main.js`
entry; it is forbidden for `assets` packages and for `main.wasm` libraries and
templates. At most 64 keys are allowed, each matching
`^[a-z][A-Za-z0-9]{0,31}$`. Every spec has:

- `type`: one of the types below.
- `label`: 1 to 80 UTF-16 code units; optional `description` up to 512.
- `category`: `gameplay`, `controls`, `display`, `audio`, `accessibility` or
  `other`. Hosts group settings by category.
- optional `live`: `true` when the value may change during a running session
  (default `false`).

Unknown fields are rejected, and every `default` must satisfy its own spec.

| Type      | Fields                                                                                                                                                                                                                                                                                       |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `boolean` | `default`: boolean                                                                                                                                                                                                                                                                           |
| `integer` | `minimum` ≤ `maximum` (safe integers), optional `step` (positive integer, default 1), optional `unit` (≤ 16), `default` within bounds and on the step grid counted from `minimum`                                                                                                            |
| `number`  | finite `minimum` ≤ `maximum`, optional positive `step`, optional `unit`, `default` within bounds; with a `step`, `(default - minimum) / step` must be within 1e-9 of an integer                                                                                                              |
| `string`  | `maxLength` (1 to 1024), optional `pattern` (≤ 256, a Unicode `RegExp` matched against the whole value), optional `multiline` (line breaks are rejected unless `true`), `default` string                                                                                                     |
| `choice`  | `options` (1 to 64 `{ value, label }`, unique values matching `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`), `minItems` (0 to option count), `maxItems` (1 to option count, ≥ `minItems`), `default`: distinct option values in declaration order. Use `minItems: 1, maxItems: 1` for a single choice |
| `json`    | `maxBytes` (1 to 65536), `default`: any JSON value whose canonical UTF-8 encoding fits in `maxBytes`                                                                                                                                                                                         |
| `image`   | `maxBytes` (1 to 1048576), `maxWidth` and `maxHeight` (1 to 4096), optional `default`: a PNG or WebP file of this package within `maxBytes` and the maximum dimensions                                                                                                                       |
| `binary`  | `maxBytes` (1 to 262144), optional informative `mediaType` (1 to 128), optional `default`: any file of this package within `maxBytes`                                                                                                                                                        |

Image and binary `default` paths are checked against the complete `files`
table when packing and when validating an archive. Without a default, an image
or binary setting has no value until a user provides one.

## API

Use the ESM package root `@meshwork/package-format` in a browser or Node.js.

- `packNmesh({ manifest, files }): Promise<PackedNmesh>` takes an
  `NmeshAuthorManifest` and a readonly record of payload paths to `Uint8Array`.
  It returns `{ bytes, manifest, packageDigest, archiveDigest }`. Packing uses
  a fixed ZIP timestamp and deterministic level-9 DEFLATE, falling back to
  STORE when an entry would exceed the expansion-ratio limit.
- `validateNmeshArchive(bytes, { signal }?): Promise<ValidatedNmeshPackage>`
  validates an archive without loading code. The result has `manifest`,
  `entries`, `payloads` (parsed JSON), `images` (metadata), `packageDigest`, and
  `archiveDigest`. Reading an entry returns an independent byte snapshot.
- `resolvePackages(root, installed): ValidatedNmeshPackage[]` resolves one
  validated root against a readonly array of installed packages. It returns
  each reachable package once in dependency-first order, visiting sibling
  import specifiers lexically. Missing exact dependencies, cycles, and duplicate
  installed coordinates fail. If the root coordinate is already installed,
  both digests must match. Different versions of a package may coexist.
- `validateNmeshManifest(value)`, `computePackageDigest(manifest)`, and
  `parseStrictJson(bytes, options?)` expose validation and digest primitives.
- `checkSettingValue(spec, value): boolean` validates a value for a
  `boolean`, `integer`, `number`, `string`, `choice` or `json` setting with the
  same rules as its `default`. It returns `false` for `image` and `binary`
  settings, whose values hosts validate themselves.
  `NMESH_SETTING_CATEGORIES` and `NMESH_SETTINGS_MAX_KEYS` expose the setting
  limits.

`packageDigest` identifies the normalized v2 manifest and payload digests;
`archiveDigest` identifies exact ZIP bytes. An installer validates bytes and
resolves the graph before committing packages, retaining both digests for each
immutable exact coordinate. This library has no persistent install state.

## CLI

```text
meshwork-nmesh pack SOURCE_DIR --output FILE.nmesh --json
meshwork-nmesh validate FILE.nmesh --json
```

`pack` reads only bounded regular files and refuses symlinks and existing
output files. Both commands report `coordinate`, `kind`, `byteCount`,
`packageDigest`, `archiveDigest`, and `outputPath` as JSON. Errors go to
stderr with a nonzero exit code. The CLI requires Node.js 22.12 or later.

## Build and distribution

The declaration build uses TypeScript 5.9 because `tsup` 8 injects a `baseUrl`
that TypeScript 6 rejects. This pin is local to the package-format workspace.

Run these commands from the repository root:

```sh
bun run --cwd packages/package-format check
bun run --cwd packages/package-format test
bun run --cwd packages/package-format build
bun run --cwd packages/package-format artifact
```

`artifact` builds and packs the public npm tarball. Install it in another
project with `bun add /path/to/meshwork-package-format-0.3.0.tgz`. Only the
root module, its declarations, the CLI and package metadata, README and license
are distributed. Internal ZIP, image, serialization and hashing helpers are
not exported.
