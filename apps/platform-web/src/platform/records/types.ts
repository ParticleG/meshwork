import type { JsonValue, ReplayTranscript, Snapshot } from "@meshwork/core";
import type {
  FirstPartyGameId,
  TrustedFirstPartySession
} from "../first-party-games";
import type { Sha256Digest } from "@meshwork/package-format";
import type {
  ActivationRecord,
  ExactLock,
  InstalledNmeshPackage,
  PackageReference,
  RulesApprovalEntry
} from "../packages/types";

export const RECORD_FORMAT_VERSION = 1 as const;
export const SESSION_RECORD_DOMAIN = "Meshwork-Session-Record-v1" as const;
export const TRUSTED_INITIAL_DEFINITION_DOMAIN =
  "Meshwork-Trusted-Initial-Definition-v1" as const;
export const MAX_RECORD_BYTES = 8 * 1024 * 1024;
export const MAX_RECORD_DEPTH = 64;
export const MAX_RECORD_ITEMS = 500_000;
export const MAX_TRANSCRIPT_RECORDS = 50_000;
export const MAX_CHECKPOINTS = 256;
export const MAX_RECORD_TEXT_BYTES = 128;
export const CHECKPOINT_INTERVAL = 256;

export type SessionGameId = FirstPartyGameId;
export type SessionRecordKind = "save" | "replay";
export interface SessionRecordIdentity {
  readonly kind: SessionRecordKind;
  readonly id: string;
}
export type TrustedGameSession = TrustedFirstPartySession;

export interface SessionRecordCheckpoint {
  readonly recordIndex: number;
  readonly snapshot: Snapshot;
}

export interface SessionRecordBody {
  readonly recordFormatVersion: 1;
  readonly id: string;
  readonly title: string;
  readonly kind: SessionRecordKind;
  readonly gameId: SessionGameId;
  readonly gamePackageDigest: Sha256Digest;
  readonly lockDigest: Sha256Digest;
  readonly lock: ExactLock;
  readonly rulesApproval: RulesApprovalEntry;
  readonly selectedResourcePackageDigest: Sha256Digest | null;
  readonly trustedInitialDefinitionDigest: Sha256Digest;
  readonly initialSeed: number;
  readonly transcript: ReplayTranscript;
  readonly claimedCheckpoints: readonly SessionRecordCheckpoint[];
  readonly resumeSnapshot: Snapshot | null;
}

export interface SessionRecord extends SessionRecordBody {
  readonly recordDigest: Sha256Digest;
}

export interface SessionRecordEnvironment {
  readonly activation: ActivationRecord;
  readonly packages: readonly InstalledNmeshPackage[];
  readonly gameConfig: JsonValue;
  readonly rulesDefaults: JsonValue;
}

export interface CreateSessionRecordOptions {
  readonly id: string;
  readonly title: string;
  readonly kind: SessionRecordKind;
  readonly gameId: SessionGameId;
  readonly initialSeed: number;
  readonly transcript: ReplayTranscript;
  readonly environment: SessionRecordEnvironment;
}

export type SessionRecordPhase =
  | "decode"
  | "schema"
  | "identity"
  | "semantics"
  | "repository"
  | "pin";

export type SessionRecordErrorCode =
  | "invalid-json"
  | "record-too-large"
  | "invalid-schema"
  | "invalid-record-digest"
  | "identity-mismatch"
  | "missing-package"
  | "invalid-command"
  | "replay-diverged"
  | "checkpoint-diverged"
  | "resume-diverged"
  | "quota-exceeded"
  | "repository-failure"
  | "pin-failure";

export class SessionRecordError extends Error {
  override readonly name = "SessionRecordError";
  constructor(
    readonly code: SessionRecordErrorCode,
    readonly phase: SessionRecordPhase,
    message: string,
    options?: { readonly cause?: unknown }
  ) {
    super(message, options);
  }
}

export interface VerifiedSessionRecord {
  readonly record: SessionRecord;
  readonly session: TrustedGameSession;
  readonly createReplaySession: () => TrustedGameSession;
  readonly packageReferences: readonly PackageReference[];
}

export interface StoredSessionRecord {
  readonly id: string;
  readonly kind: SessionRecordKind | null;
  readonly bytes: Uint8Array;
  readonly quarantined: boolean;
  readonly error: { readonly code: string; readonly message: string } | null;
}

export interface SessionRecordRepository {
  list(): Promise<readonly StoredSessionRecord[]>;
  get(identity: SessionRecordIdentity): Promise<StoredSessionRecord | null>;
  put(record: StoredSessionRecord): Promise<void>;
  delete(identity: SessionRecordIdentity): Promise<void>;
  quarantine(
    identity: SessionRecordIdentity,
    code: string,
    message: string
  ): Promise<void>;
  clearQuarantine?(
    identity: SessionRecordIdentity,
    expectedRecordDigest: Sha256Digest
  ): Promise<boolean>;
}

export interface SessionRecordPinStore {
  commit(
    identity: SessionRecordIdentity,
    references: readonly PackageReference[]
  ): Promise<void>;
  remove(identity: SessionRecordIdentity): Promise<void>;
}
