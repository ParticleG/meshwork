import {
  FIRST_PARTY_GAMES,
  findFirstPartyGameByImplementation
} from "../first-party-games";
import type { Sha256Digest } from "@meshwork/package-format";
import type { RulesApprovalEntry } from "./types";

export type RulesPackageDigestsByGame = Readonly<Record<string, Sha256Digest>>;

const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
function assertDigest(
  value: unknown,
  field: string
): asserts value is Sha256Digest {
  if (typeof value !== "string" || !DIGEST_PATTERN.test(value))
    throw new TypeError(`${field} must be an exact SHA-256 digest`);
}

function freezeApproval(entry: RulesApprovalEntry): RulesApprovalEntry {
  Object.freeze(entry.schemas);
  return Object.freeze(entry);
}

export function buildRulesApprovalTable(
  digests: RulesPackageDigestsByGame
): readonly RulesApprovalEntry[] {
  const requestedGameIds = new Set(Object.keys(digests));
  const games = FIRST_PARTY_GAMES.filter(game =>
    requestedGameIds.delete(game.gameId)
  );
  const unknownGameId = [...requestedGameIds].sort()[0];
  if (unknownGameId)
    throw new TypeError(`Unknown first-party game ${unknownGameId}`);

  const seenDigests = new Set<Sha256Digest>();
  const approvals = games.map(game => {
    const rulesPackageDigest = digests[game.gameId];
    assertDigest(rulesPackageDigest, `${game.gameId} rules package digest`);
    if (seenDigests.has(rulesPackageDigest))
      throw new TypeError(
        "Bundled rules packages must have distinct logical digests"
      );
    seenDigests.add(rulesPackageDigest);
    return freezeApproval({
      rulesPackageDigest,
      ...game.approval,
      schemas: { ...game.approval.schemas }
    });
  });
  return Object.freeze(approvals);
}

function assertReviewedApproval(approval: RulesApprovalEntry): void {
  const game = findFirstPartyGameByImplementation(
    approval.rulesContract,
    approval.implementationId
  );
  if (!game) throw new Error("Reviewed rules approval identity mismatch");
  game.validateApproval(approval);
}

export function findRulesApproval(
  approvals: readonly RulesApprovalEntry[],
  rulesPackageDigest: Sha256Digest,
  rulesContract: string,
  apiVersion: number,
  coreSemanticsVersion: number
): RulesApprovalEntry {
  const matches = approvals.filter(
    approval =>
      approval.rulesPackageDigest === rulesPackageDigest &&
      approval.rulesContract === rulesContract &&
      approval.apiVersion === apiVersion &&
      approval.coreSemanticsVersion === coreSemanticsVersion
  );
  if (matches.length !== 1)
    throw new Error(
      matches.length === 0
        ? "No reviewed rules approval matches the selected package"
        : "Rules approval tuple is ambiguous"
    );
  const match = matches[0] as RulesApprovalEntry;
  assertReviewedApproval(match);
  return match;
}
