import type { JsonValue } from "@meshwork/core";
import {
  findFirstPartyGame,
  findFirstPartyGameImplementation,
  type TrustedGameDefinitions
} from "../first-party-games";
import type { RulesApprovalEntry } from "../packages/types";
import {
  SessionRecordError,
  type SessionGameId,
  type TrustedGameSession
} from "./types";

export type { TrustedGameDefinitions } from "../first-party-games";

function trustedEntry(gameId: SessionGameId, approval?: RulesApprovalEntry) {
  const entry = approval
    ? findFirstPartyGameImplementation(
        gameId,
        approval.rulesContract,
        approval.implementationId
      )
    : findFirstPartyGame(gameId);
  if (entry === undefined)
    throw new SessionRecordError(
      "identity-mismatch",
      "identity",
      `No trusted first-party implementation is registered for ${gameId}`
    );
  return entry;
}

export function validateGameCommand(
  gameId: SessionGameId,
  value: JsonValue
): void {
  const entry = trustedEntry(gameId);
  try {
    entry.validateCommand(value);
  } catch (cause) {
    throw new SessionRecordError(
      "invalid-command",
      "semantics",
      `Invalid ${gameId} command payload`,
      { cause }
    );
  }
}

export function createTrustedGameSession(
  gameId: SessionGameId,
  initialSeed: number,
  definitions: TrustedGameDefinitions,
  approval: RulesApprovalEntry
): TrustedGameSession {
  const entry = trustedEntry(gameId, approval);
  try {
    entry.validateDefinitions(definitions);
  } catch (cause) {
    throw new SessionRecordError(
      "identity-mismatch",
      "identity",
      `Pinned ${gameId} definitions are not supported by the approved implementation`,
      { cause }
    );
  }
  try {
    entry.validateApproval(approval);
  } catch (cause) {
    throw new SessionRecordError(
      "identity-mismatch",
      "identity",
      `Record approval does not match the pinned ${gameId} implementation`,
      { cause }
    );
  }
  return entry.createTrustedSession(initialSeed, definitions);
}
