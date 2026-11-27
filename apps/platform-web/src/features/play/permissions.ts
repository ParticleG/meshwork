import type { Grants, ValidatedNmeshPackage } from "../../runtime/platform";

type Permissions = ValidatedNmeshPackage["manifest"]["permissions"];

export function selectGrants(
  requested: Permissions,
  selectedOrigins: readonly string[],
  allowUserData: boolean
): Grants {
  return {
    network: (requested?.network ?? []).filter(origin =>
      selectedOrigins.includes(origin)
    ),
    userData: requested?.userData === true && allowUserData
  };
}
