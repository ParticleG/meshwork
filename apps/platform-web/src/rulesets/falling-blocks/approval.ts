import { FALLING_BLOCKS_IMPLEMENTATION_DIGEST } from "./implementation-digest";
import { fallingBlocksRules } from "./rules";
import type { FallingBlocksApproval, FallingBlocksRules } from "./types";

const CLOSURE_FILES = Object.freeze([
  "apps/platform-web/src/rulesets/falling-blocks/approval.ts",
  "apps/platform-web/src/rulesets/falling-blocks/index.ts",
  "apps/platform-web/src/rulesets/falling-blocks/mechanics.ts",
  "apps/platform-web/src/rulesets/falling-blocks/rules.ts",
  "apps/platform-web/src/rulesets/falling-blocks/types.ts",
  "apps/platform-web/src/rulesets/falling-blocks/validation.ts"
] as const);
const SCHEMAS = Object.freeze({
  command: "schema:meshwork.rules.falling-blocks.command:v1" as const,
  state: "schema:meshwork.rules.falling-blocks.state:v1" as const,
  event: "schema:meshwork.rules.falling-blocks.event:v1" as const,
  schedulerPayload:
    "schema:meshwork.rules.falling-blocks.scheduler-payload:v1" as const
});
const METADATA = Object.freeze({
  digestProcess: "meshwork-static-source-closure-sha256:v1" as const,
  closureVersion: 1 as const,
  closureFiles: CLOSURE_FILES
});

export const FALLING_BLOCKS_APPROVAL: FallingBlocksApproval = Object.freeze({
  implementationId: "meshwork.rules.falling-blocks.g2",
  implementationDigest: FALLING_BLOCKS_IMPLEMENTATION_DIGEST,
  schemas: SCHEMAS,
  metadata: METADATA
});

function hasExactKeys(value: object, keys: readonly string[]): boolean {
  const actual = Object.keys(value);
  return (
    actual.length === keys.length && keys.every(key => actual.includes(key))
  );
}

function matchesApproval(value: unknown): value is FallingBlocksApproval {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    !hasExactKeys(value, [
      "implementationId",
      "implementationDigest",
      "schemas",
      "metadata"
    ])
  )
    return false;
  const approval = value as Partial<FallingBlocksApproval>;
  if (
    approval.implementationId !== FALLING_BLOCKS_APPROVAL.implementationId ||
    approval.implementationDigest !==
      FALLING_BLOCKS_APPROVAL.implementationDigest ||
    typeof approval.schemas !== "object" ||
    approval.schemas === null ||
    Array.isArray(approval.schemas) ||
    !hasExactKeys(approval.schemas, [
      "command",
      "state",
      "event",
      "schedulerPayload"
    ]) ||
    approval.schemas.command !== SCHEMAS.command ||
    approval.schemas.state !== SCHEMAS.state ||
    approval.schemas.event !== SCHEMAS.event ||
    approval.schemas.schedulerPayload !== SCHEMAS.schedulerPayload ||
    typeof approval.metadata !== "object" ||
    approval.metadata === null ||
    Array.isArray(approval.metadata) ||
    !hasExactKeys(approval.metadata, [
      "digestProcess",
      "closureVersion",
      "closureFiles"
    ]) ||
    approval.metadata.digestProcess !== METADATA.digestProcess ||
    approval.metadata.closureVersion !== 1 ||
    !Array.isArray(approval.metadata.closureFiles) ||
    approval.metadata.closureFiles.length !== CLOSURE_FILES.length
  )
    return false;
  return CLOSURE_FILES.every(
    (file, index) => approval.metadata?.closureFiles[index] === file
  );
}

export function resolveFallingBlocksRules(
  approval: FallingBlocksApproval
): FallingBlocksRules {
  if (!matchesApproval(approval))
    throw new Error("Falling-blocks rules approval mismatch");
  return fallingBlocksRules;
}
