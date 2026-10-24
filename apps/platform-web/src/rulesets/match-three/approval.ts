import { freezeJson } from "@meshwork/core";
import { MATCH_THREE_IMPLEMENTATION_DIGEST } from "./implementation-digest";
import { matchThreeRules } from "./rules";
import type { MatchThreeApproval, MatchThreeRules } from "./types";

export const MATCH_THREE_RULES_CONTRACT =
  "@meshwork/rules-match-three/v1" as const;
export const MATCH_THREE_IMPLEMENTATION_ID =
  "meshwork.rules.match-three.g5" as const;

const CLOSURE_FILES = freezeJson([
  "apps/platform-web/src/rulesets/match-three/approval.ts",
  "apps/platform-web/src/rulesets/match-three/index.ts",
  "apps/platform-web/src/rulesets/match-three/mechanics.ts",
  "apps/platform-web/src/rulesets/match-three/rules.ts",
  "apps/platform-web/src/rulesets/match-three/types.ts",
  "apps/platform-web/src/rulesets/match-three/validation.ts"
]);
const SCHEMAS = freezeJson({
  command: "schema:meshwork.rules.match-three.command:v1" as const,
  state: "schema:meshwork.rules.match-three.state:v1" as const,
  event: "schema:meshwork.rules.match-three.event:v1" as const
});
const METADATA = freezeJson({
  digestProcess: "meshwork-static-source-closure-sha256:v1" as const,
  closureVersion: 1 as const,
  closureFiles: CLOSURE_FILES
});
export const MATCH_THREE_APPROVAL: MatchThreeApproval = freezeJson({
  implementationId: MATCH_THREE_IMPLEMENTATION_ID,
  implementationDigest: MATCH_THREE_IMPLEMENTATION_DIGEST,
  schemas: SCHEMAS,
  metadata: METADATA
});

function exact(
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
    const result: Record<string, unknown> = Object.create(null);
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (
        descriptor === undefined ||
        !descriptor.enumerable ||
        !("value" in descriptor)
      )
        return null;
      result[key] = descriptor.value;
    }
    return result;
  } catch {
    return null;
  }
}
function closure(value: unknown): boolean {
  try {
    if (!Array.isArray(value)) return false;
    const length = Object.getOwnPropertyDescriptor(value, "length");
    if (
      length === undefined ||
      !("value" in length) ||
      length.value !== CLOSURE_FILES.length
    )
      return false;
    if (Reflect.ownKeys(value).length !== CLOSURE_FILES.length + 1)
      return false;
    for (let index = 0; index < CLOSURE_FILES.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (
        descriptor === undefined ||
        !descriptor.enumerable ||
        !("value" in descriptor) ||
        descriptor.value !== CLOSURE_FILES[index]
      )
        return false;
    }
    return true;
  } catch {
    return false;
  }
}
function matches(value: unknown): value is MatchThreeApproval {
  const approval = exact(value, [
    "implementationId",
    "implementationDigest",
    "schemas",
    "metadata"
  ]);
  if (
    approval === null ||
    approval.implementationId !== MATCH_THREE_IMPLEMENTATION_ID ||
    approval.implementationDigest !== MATCH_THREE_IMPLEMENTATION_DIGEST
  )
    return false;
  const schemas = exact(approval.schemas, ["command", "state", "event"]);
  if (
    schemas === null ||
    schemas.command !== SCHEMAS.command ||
    schemas.state !== SCHEMAS.state ||
    schemas.event !== SCHEMAS.event
  )
    return false;
  const metadata = exact(approval.metadata, [
    "digestProcess",
    "closureVersion",
    "closureFiles"
  ]);
  return (
    metadata !== null &&
    metadata.digestProcess === METADATA.digestProcess &&
    metadata.closureVersion === 1 &&
    closure(metadata.closureFiles)
  );
}
export function resolveApprovedMatchThreeRules(
  approval: MatchThreeApproval
): MatchThreeRules {
  if (!matches(approval))
    throw new Error("Match-three rules approval mismatch");
  return matchThreeRules;
}
