export const NMESH_FORMAT_VERSION = 1 as const;
export const PLATFORM_API_VERSION = 1 as const;
export const CORE_SEMANTICS_VERSION = 2 as const;
export const PACKAGE_DIGEST_DOMAIN = "Meshwork-Package-v1" as const;

export type JsonPrimitive = null | boolean | number | string;
export type JsonValue =
  | JsonPrimitive
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };
export type Sha256Digest = `sha256:${string}`;
export type NmeshPackageKind = "game" | "rules" | "resource";
export type NmeshDependencyRole = "rules" | "resource";
export type NmeshMediaType = "application/json" | "image/png" | "image/webp";
export type NmeshTopology = "square" | "hex" | "graph";

export interface NmeshPackageIdentity {
  readonly id: string;
  readonly version: string;
  readonly kind: NmeshPackageKind;
  readonly title?: string;
  readonly description?: string;
}
export interface NmeshCompatibility {
  readonly platformApi: ">=1 <2";
  readonly coreSemantics: readonly [2];
}
export interface NmeshDependency {
  readonly id: string;
  readonly range: string;
  readonly role: NmeshDependencyRole;
}
export interface NmeshFile {
  readonly sha256: Sha256Digest;
  readonly bytes: number;
  readonly mediaType: NmeshMediaType;
}
export interface NmeshGameKind {
  readonly gameId: string;
  readonly rules: string;
  readonly config: string;
  readonly topology: NmeshTopology;
  readonly defaultResources: readonly string[];
}
export interface NmeshRulesKind {
  readonly contract: string;
  readonly topologies: readonly NmeshTopology[];
  readonly defaults: string;
}
export interface NmeshResourceKind {
  readonly contracts: readonly string[];
  readonly assets: Readonly<Record<string, string>>;
  readonly locales: Readonly<Record<string, string>>;
}
interface NmeshManifestCommon {
  readonly formatVersion: 1;
  readonly apiVersion: 1;
  readonly coreSemanticsVersion: 2;
  readonly package: NmeshPackageIdentity;
  readonly compatibility: NmeshCompatibility;
  readonly dependencies: readonly NmeshDependency[];
  readonly files: Readonly<Record<string, NmeshFile>>;
}
interface NmeshAuthorManifestCommon extends Omit<
  NmeshManifestCommon,
  "files"
> {}
export interface NmeshGameManifest extends NmeshManifestCommon {
  readonly package: NmeshPackageIdentity & { readonly kind: "game" };
  readonly game: NmeshGameKind;
}
export interface NmeshRulesManifest extends NmeshManifestCommon {
  readonly package: NmeshPackageIdentity & { readonly kind: "rules" };
  readonly rules: NmeshRulesKind;
}
export interface NmeshResourceManifest extends NmeshManifestCommon {
  readonly package: NmeshPackageIdentity & { readonly kind: "resource" };
  readonly resource: NmeshResourceKind;
}
export type NmeshManifest =
  | NmeshGameManifest
  | NmeshRulesManifest
  | NmeshResourceManifest;

export function isNmeshGameManifest(
  manifest: NmeshManifest
): manifest is NmeshGameManifest {
  return manifest.package.kind === "game";
}

export function isNmeshRulesManifest(
  manifest: NmeshManifest
): manifest is NmeshRulesManifest {
  return manifest.package.kind === "rules";
}

export function isNmeshResourceManifest(
  manifest: NmeshManifest
): manifest is NmeshResourceManifest {
  return manifest.package.kind === "resource";
}
export interface NmeshGameAuthorManifest extends NmeshAuthorManifestCommon {
  readonly package: NmeshPackageIdentity & { readonly kind: "game" };
  readonly game: NmeshGameKind;
}
export interface NmeshRulesAuthorManifest extends NmeshAuthorManifestCommon {
  readonly package: NmeshPackageIdentity & { readonly kind: "rules" };
  readonly rules: NmeshRulesKind;
}
export interface NmeshResourceAuthorManifest extends NmeshAuthorManifestCommon {
  readonly package: NmeshPackageIdentity & { readonly kind: "resource" };
  readonly resource: NmeshResourceKind;
}
export type NmeshAuthorManifest =
  | NmeshGameAuthorManifest
  | NmeshRulesAuthorManifest
  | NmeshResourceAuthorManifest;
export interface NmeshImageMetadata {
  readonly mediaType: "image/png" | "image/webp";
  readonly width: number;
  readonly height: number;
}
export interface ValidateNmeshArchiveOptions {
  readonly signal?: AbortSignal;
}
export interface ValidatedNmeshPackage {
  readonly manifest: NmeshManifest;
  readonly archiveDigest: Sha256Digest;
  readonly packageDigest: Sha256Digest;
  readonly entries: Readonly<Record<string, Uint8Array>>;
  readonly payloads: Readonly<Record<string, JsonValue>>;
  readonly images: Readonly<Record<string, NmeshImageMetadata>>;
}
export interface PackNmeshInput {
  readonly manifest: NmeshAuthorManifest;
  readonly files: Readonly<Record<string, Uint8Array>>;
}
export interface PackedNmesh {
  readonly bytes: Uint8Array;
  readonly manifest: NmeshManifest;
  readonly packageDigest: Sha256Digest;
  readonly archiveDigest: Sha256Digest;
}
