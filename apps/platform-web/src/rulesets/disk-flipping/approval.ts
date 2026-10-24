import { DISK_FLIPPING_IMPLEMENTATION_DIGEST } from "./implementation-digest";
import { diskFlippingRules } from "./rules";
import type { DiskFlippingApproval, DiskFlippingRules } from "./types";

const CLOSURE_FILES = Object.freeze([
  "apps/platform-web/src/rulesets/disk-flipping/approval.ts",
  "apps/platform-web/src/rulesets/disk-flipping/index.ts",
  "apps/platform-web/src/rulesets/disk-flipping/mechanics.ts",
  "apps/platform-web/src/rulesets/disk-flipping/rules.ts",
  "apps/platform-web/src/rulesets/disk-flipping/types.ts",
  "apps/platform-web/src/rulesets/disk-flipping/validation.ts"
] as const);

const SCHEMAS = Object.freeze({
  command: "schema:meshwork.rules.disk-flipping.command:v1" as const,
  state: "schema:meshwork.rules.disk-flipping.state:v1" as const,
  event: "schema:meshwork.rules.disk-flipping.event:v1" as const
});

const METADATA = Object.freeze({
  digestProcess: "meshwork-static-source-closure-sha256:v1" as const,
  closureVersion: 1 as const,
  closureFiles: CLOSURE_FILES
});

export const DISK_FLIPPING_APPROVAL: DiskFlippingApproval = Object.freeze({
  implementationId: "meshwork.rules.disk-flipping.g1",
  implementationDigest: DISK_FLIPPING_IMPLEMENTATION_DIGEST,
  schemas: SCHEMAS,
  metadata: METADATA
});

function hasExactKeys(value: object, keys: readonly string[]): boolean {
  const actual = Object.keys(value);
  return (
    actual.length === keys.length && keys.every(key => actual.includes(key))
  );
}

function matchesApproval(value: unknown): value is DiskFlippingApproval {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return false;
  if (
    !hasExactKeys(value, [
      "implementationId",
      "implementationDigest",
      "schemas",
      "metadata"
    ])
  ) {
    return false;
  }
  const approval = value as Partial<DiskFlippingApproval>;
  if (
    approval.implementationId !== DISK_FLIPPING_APPROVAL.implementationId ||
    approval.implementationDigest !==
      DISK_FLIPPING_APPROVAL.implementationDigest ||
    typeof approval.schemas !== "object" ||
    approval.schemas === null ||
    Array.isArray(approval.schemas) ||
    !hasExactKeys(approval.schemas, ["command", "state", "event"]) ||
    approval.schemas.command !== SCHEMAS.command ||
    approval.schemas.state !== SCHEMAS.state ||
    approval.schemas.event !== SCHEMAS.event ||
    typeof approval.metadata !== "object" ||
    approval.metadata === null ||
    Array.isArray(approval.metadata) ||
    !hasExactKeys(approval.metadata, [
      "digestProcess",
      "closureVersion",
      "closureFiles"
    ]) ||
    approval.metadata.digestProcess !== METADATA.digestProcess ||
    approval.metadata.closureVersion !== METADATA.closureVersion ||
    !Array.isArray(approval.metadata.closureFiles) ||
    approval.metadata.closureFiles.length !== CLOSURE_FILES.length
  ) {
    return false;
  }
  return CLOSURE_FILES.every(
    (file, index) => approval.metadata?.closureFiles[index] === file
  );
}

export function resolveDiskFlippingRules(
  approval: DiskFlippingApproval
): DiskFlippingRules {
  if (!matchesApproval(approval))
    throw new Error("Disk-flipping rules approval mismatch");
  return diskFlippingRules;
}
