import { freezeJson } from "@meshwork/core";
import { MICRO_TACTICS_IMPLEMENTATION_DIGEST } from "./implementation-digest";
import { microTacticsRules } from "./rules";
import type { MicroTacticsApproval, MicroTacticsRules } from "./types";

export const MICRO_TACTICS_RULES_CONTRACT =
  "@meshwork/rules-micro-tactics/v1" as const;
export const MICRO_TACTICS_IMPLEMENTATION_ID =
  "meshwork.rules.micro-tactics.g4" as const;

const CLOSURE_FILES = freezeJson([
  "apps/platform-web/src/rulesets/micro-tactics/approval.ts",
  "apps/platform-web/src/rulesets/micro-tactics/index.ts",
  "apps/platform-web/src/rulesets/micro-tactics/mechanics.ts",
  "apps/platform-web/src/rulesets/micro-tactics/rules.ts",
  "apps/platform-web/src/rulesets/micro-tactics/types.ts",
  "apps/platform-web/src/rulesets/micro-tactics/validation.ts"
]);
const SCHEMAS = freezeJson({
  command: "schema:meshwork.rules.micro-tactics.command:v1" as const,
  state: "schema:meshwork.rules.micro-tactics.state:v1" as const,
  event: "schema:meshwork.rules.micro-tactics.event:v1" as const
});
const METADATA = freezeJson({
  digestProcess: "meshwork-static-source-closure-sha256:v1" as const,
  closureVersion: 1 as const,
  closureFiles: CLOSURE_FILES
});

export const MICRO_TACTICS_APPROVAL: MicroTacticsApproval = freezeJson({
  implementationId: MICRO_TACTICS_IMPLEMENTATION_ID,
  implementationDigest: MICRO_TACTICS_IMPLEMENTATION_DIGEST,
  schemas: SCHEMAS,
  metadata: METADATA
});

function exactSnapshot(
  value: unknown,
  keys: readonly string[]
): Record<string, unknown> | null {
  try {
    if (value === null || typeof value !== "object" || Array.isArray(value))
      return null;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return null;
    const actual = Reflect.ownKeys(value);
    if (
      actual.length !== keys.length ||
      actual.some(key => typeof key !== "string") ||
      keys.some(key => !actual.includes(key))
    )
      return null;
    const snapshot: Record<string, unknown> = Object.create(null);
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (
        descriptor === undefined ||
        !descriptor.enumerable ||
        !("value" in descriptor)
      )
        return null;
      snapshot[key] = descriptor.value;
    }
    return snapshot;
  } catch {
    return null;
  }
}

function closureFilesSnapshot(value: unknown): readonly unknown[] | null {
  try {
    if (!Array.isArray(value)) return null;
    const lengthDescriptor = Object.getOwnPropertyDescriptor(value, "length");
    if (
      lengthDescriptor === undefined ||
      !("value" in lengthDescriptor) ||
      lengthDescriptor.value !== CLOSURE_FILES.length
    )
      return null;
    const length = lengthDescriptor.value as number;
    const actual = Reflect.ownKeys(value);
    if (actual.length !== length + 1 || !actual.includes("length")) return null;
    const snapshot: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (
        descriptor === undefined ||
        !descriptor.enumerable ||
        !("value" in descriptor)
      )
        return null;
      snapshot.push(descriptor.value);
    }
    return snapshot;
  } catch {
    return null;
  }
}

function matchesApproval(value: unknown): value is MicroTacticsApproval {
  const approval = exactSnapshot(value, [
    "implementationId",
    "implementationDigest",
    "schemas",
    "metadata"
  ]);
  if (
    approval === null ||
    approval.implementationId !== MICRO_TACTICS_IMPLEMENTATION_ID ||
    approval.implementationDigest !== MICRO_TACTICS_IMPLEMENTATION_DIGEST
  )
    return false;

  const schemas = exactSnapshot(approval.schemas, [
    "command",
    "state",
    "event"
  ]);
  if (
    schemas === null ||
    schemas.command !== SCHEMAS.command ||
    schemas.state !== SCHEMAS.state ||
    schemas.event !== SCHEMAS.event
  )
    return false;

  const metadata = exactSnapshot(approval.metadata, [
    "digestProcess",
    "closureVersion",
    "closureFiles"
  ]);
  if (
    metadata === null ||
    metadata.digestProcess !== METADATA.digestProcess ||
    metadata.closureVersion !== METADATA.closureVersion
  )
    return false;
  const closureFiles = closureFilesSnapshot(metadata.closureFiles);
  return (
    closureFiles !== null &&
    closureFiles.every((file, index) => file === CLOSURE_FILES[index])
  );
}

export function resolveApprovedMicroTacticsRules(
  approval: MicroTacticsApproval
): MicroTacticsRules {
  if (!matchesApproval(approval))
    throw new Error("Micro-tactics rules approval mismatch");
  return microTacticsRules;
}
