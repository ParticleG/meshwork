export const NMESH_FORMAT_VERSION = 2 as const;
export const PACKAGE_DIGEST_DOMAIN = "Meshwork-Package-v2" as const;

export type JsonPrimitive = null | boolean | number | string;
export type JsonValue =
  | JsonPrimitive
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };
export type Sha256Digest = `sha256:${string}`;
export type NmeshPackageKind = "application" | "lib" | "assets" | "template";
export type NmeshEntry = "main.js" | "main.wasm" | "data.json";
export type NmeshMediaType =
  | "text/javascript"
  | "application/wasm"
  | "application/json"
  | "image/png"
  | "image/webp";

export interface NmeshPackageCoordinate {
  readonly id: string;
  readonly version: string;
}
export interface NmeshPackageIdentity extends NmeshPackageCoordinate {
  readonly kind: NmeshPackageKind;
  readonly title?: string;
}
export type NmeshDependency = NmeshPackageCoordinate;
export interface NmeshPermissions {
  readonly network?: readonly string[];
  readonly userData?: boolean;
}
export interface NmeshFile {
  readonly sha256: Sha256Digest;
  readonly bytes: number;
  readonly mediaType: NmeshMediaType;
}
export interface NmeshAuthorManifest {
  readonly formatVersion: typeof NMESH_FORMAT_VERSION;
  readonly package: NmeshPackageIdentity;
  readonly entry: NmeshEntry;
  readonly dependencies: Readonly<Record<string, NmeshDependency>>;
  readonly permissions?: NmeshPermissions;
}
export interface NmeshManifest extends NmeshAuthorManifest {
  readonly files: Readonly<Record<string, NmeshFile>>;
}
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
