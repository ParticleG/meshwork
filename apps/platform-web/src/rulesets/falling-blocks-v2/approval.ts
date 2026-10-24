import { canonicalSerialize, freezeJson } from "@meshwork/core";
import { FALLING_BLOCKS_IMPLEMENTATION_DIGEST } from "./implementation-digest";
import { fallingBlocksRules } from "./rules";
import type { FallingBlocksApproval, FallingBlocksRules } from "./types";

export const FALLING_BLOCKS_RULES_CONTRACT =
  "@meshwork/rules-falling-blocks/v2";
export const FALLING_BLOCKS_DEFAULT_CONFIG = freezeJson({
  schemaVersion: 2,
  board: { width: 10, height: 20 },
  gravityIntervalTicks: 1,
  lockDelayTicks: 2,
  pieces: ["i", "j", "l", "o", "s", "t", "z"],
  previewCount: 5,
  hold: true,
  rotationSystem: "guideline-srs"
});
export const FALLING_BLOCKS_APPROVAL: FallingBlocksApproval =
  freezeJson<FallingBlocksApproval>({
    implementationId: "meshwork.rules.falling-blocks.v2",
    implementationDigest: FALLING_BLOCKS_IMPLEMENTATION_DIGEST,
    schemas: {
      command: "schema:meshwork.rules.falling-blocks.command:v2",
      state: "schema:meshwork.rules.falling-blocks.state:v2",
      event: "schema:meshwork.rules.falling-blocks.event:v2",
      schedulerPayload:
        "schema:meshwork.rules.falling-blocks.scheduler-payload:v1"
    },
    metadata: {
      digestProcess: "meshwork-static-source-closure-sha256:v1",
      closureVersion: 1,
      closureFiles: [
        "apps/platform-web/src/rulesets/falling-blocks-v2/approval.ts",
        "apps/platform-web/src/rulesets/falling-blocks-v2/index.ts",
        "apps/platform-web/src/rulesets/falling-blocks-v2/mechanics.ts",
        "apps/platform-web/src/rulesets/falling-blocks-v2/rules.ts",
        "apps/platform-web/src/rulesets/falling-blocks-v2/types.ts",
        "apps/platform-web/src/rulesets/falling-blocks-v2/validation.ts"
      ]
    }
  });
export function resolveFallingBlocksRules(
  approval: FallingBlocksApproval
): FallingBlocksRules {
  if (
    canonicalSerialize(approval) !== canonicalSerialize(FALLING_BLOCKS_APPROVAL)
  )
    throw new Error("Falling-blocks v2 rules approval mismatch");
  return fallingBlocksRules;
}
