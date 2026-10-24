import type { FirstPartyGameId } from "../first-party-games";
import { canonicalHash, type JsonValue } from "@meshwork/core";
import type { Sha256Digest } from "@meshwork/package-format";
import type {
  ActivationRecord,
  InstalledNmeshPackage,
  RulesApprovalEntry
} from "./types";

export const TRUSTED_INITIAL_DEFINITION_DOMAIN =
  "Meshwork-Trusted-Initial-Definition-v1" as const;

export type PackageGameId = FirstPartyGameId;

export interface PackageLaunchDescriptor {
  readonly gameId: PackageGameId;
  readonly activation: ActivationRecord;
  readonly packages: readonly InstalledNmeshPackage[];
  readonly gamePackage: InstalledNmeshPackage;
  readonly rulesPackage: InstalledNmeshPackage;
  readonly resourcePackage: InstalledNmeshPackage | null;
  readonly rulesApproval: RulesApprovalEntry;
  readonly gameConfig: JsonValue;
  readonly rulesDefaults: JsonValue;
  readonly resourceTheme: JsonValue | null;
  readonly trustedInitialDefinitionDigest: Sha256Digest;
}

export interface TrustedInitialDefinition {
  readonly gameConfig: JsonValue;
  readonly rulesDefaults: JsonValue;
}

export function computeTrustedInitialDefinitionDigest(
  definition: TrustedInitialDefinition
): Sha256Digest {
  return `sha256:${canonicalHash({
    domain: TRUSTED_INITIAL_DEFINITION_DOMAIN,
    gameConfig: definition.gameConfig,
    rulesDefaults: definition.rulesDefaults
  })}`;
}
