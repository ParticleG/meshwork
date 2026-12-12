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
export const NMESH_SETTING_CATEGORIES = [
  "gameplay",
  "controls",
  "display",
  "audio",
  "accessibility",
  "other"
] as const;
export type NmeshSettingCategory = (typeof NMESH_SETTING_CATEGORIES)[number];
interface NmeshSettingCommon {
  readonly label: string;
  readonly description?: string;
  readonly category: NmeshSettingCategory;
  readonly live?: boolean;
}
export interface NmeshBooleanSetting extends NmeshSettingCommon {
  readonly type: "boolean";
  readonly default: boolean;
}
export interface NmeshIntegerSetting extends NmeshSettingCommon {
  readonly type: "integer";
  readonly minimum: number;
  readonly maximum: number;
  readonly step?: number;
  readonly unit?: string;
  readonly default: number;
}
export interface NmeshNumberSetting extends NmeshSettingCommon {
  readonly type: "number";
  readonly minimum: number;
  readonly maximum: number;
  readonly step?: number;
  readonly unit?: string;
  readonly default: number;
}
export interface NmeshStringSetting extends NmeshSettingCommon {
  readonly type: "string";
  readonly maxLength: number;
  readonly pattern?: string;
  readonly multiline?: boolean;
  readonly default: string;
}
export interface NmeshChoiceOption {
  readonly value: string;
  readonly label: string;
}
export interface NmeshChoiceSetting extends NmeshSettingCommon {
  readonly type: "choice";
  readonly options: readonly NmeshChoiceOption[];
  readonly minItems: number;
  readonly maxItems: number;
  readonly default: readonly string[];
}
export interface NmeshJsonSetting extends NmeshSettingCommon {
  readonly type: "json";
  readonly maxBytes: number;
  readonly default: JsonValue;
}
export interface NmeshImageSetting extends NmeshSettingCommon {
  readonly type: "image";
  readonly maxBytes: number;
  readonly maxWidth: number;
  readonly maxHeight: number;
  readonly default?: string;
}
export interface NmeshBinarySetting extends NmeshSettingCommon {
  readonly type: "binary";
  readonly maxBytes: number;
  readonly mediaType?: string;
  readonly default?: string;
}
export type NmeshSettingSpec =
  | NmeshBooleanSetting
  | NmeshIntegerSetting
  | NmeshNumberSetting
  | NmeshStringSetting
  | NmeshChoiceSetting
  | NmeshJsonSetting
  | NmeshImageSetting
  | NmeshBinarySetting;
export type NmeshSettingType = NmeshSettingSpec["type"];
export type NmeshSettings = Readonly<Record<string, NmeshSettingSpec>>;
export interface NmeshAuthorManifest {
  readonly formatVersion: typeof NMESH_FORMAT_VERSION;
  readonly package: NmeshPackageIdentity;
  readonly abi?: number;
  readonly entry: NmeshEntry;
  readonly dependencies: Readonly<Record<string, NmeshDependency>>;
  readonly permissions?: NmeshPermissions;
  readonly settings?: NmeshSettings;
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
