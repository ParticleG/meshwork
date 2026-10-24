import type {
  NmeshDependencyRole,
  NmeshPackageKind,
  Sha256Digest,
  ValidatedNmeshPackage
} from "@meshwork/package-format";

export const LOCK_VERSION = 1 as const;
export const LOCK_DIGEST_DOMAIN = "Meshwork-Lock-v1" as const;

export interface InstalledNmeshPackage extends ValidatedNmeshPackage {
  readonly archiveBytes: Uint8Array;
}

export interface RulesApprovalSchemas {
  readonly command: string;
  readonly config: string;
  readonly state: string;
  readonly event: string;
  readonly schedulerPayload?: string;
}

export interface RulesApprovalEntry {
  readonly rulesPackageDigest: Sha256Digest;
  readonly rulesContract: string;
  readonly apiVersion: 1;
  readonly coreSemanticsVersion: 2;
  readonly implementationId: string;
  readonly implementationDigest: Sha256Digest;
  readonly schemas: RulesApprovalSchemas;
}

export interface ExactLockDependency {
  readonly role: NmeshDependencyRole;
  readonly id: string;
  readonly packageDigest: Sha256Digest;
}

export interface ExactLockNode {
  readonly id: string;
  readonly version: string;
  readonly kind: NmeshPackageKind;
  readonly packageDigest: Sha256Digest;
  readonly archiveDigest: Sha256Digest;
  readonly dependencies: readonly ExactLockDependency[];
}

export interface ExactLock {
  readonly lockVersion: 1;
  readonly rootPackageDigest: Sha256Digest;
  readonly platformApiVersion: 1;
  readonly coreSemanticsVersion: 2;
  readonly nodes: readonly ExactLockNode[];
  readonly rulesApproval: RulesApprovalEntry;
}

export interface ResolvedExactLock {
  readonly lock: ExactLock;
  readonly lockDigest: Sha256Digest;
}

export interface ActivationRecord {
  readonly lock: ExactLock;
  readonly lockDigest: Sha256Digest;
  readonly selectedResourcePackageDigest: Sha256Digest | null;
}

export interface PackageReference {
  readonly packageDigest: Sha256Digest;
  readonly archiveDigest: Sha256Digest;
}
