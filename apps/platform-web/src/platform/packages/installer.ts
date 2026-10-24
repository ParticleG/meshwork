import {
  NMESH_ARCHIVE_MAX_BYTES,
  validateNmeshArchive,
  type NmeshCompatibility,
  type NmeshDependency,
  type NmeshFile,
  type NmeshPackageKind,
  type Sha256Digest,
  type ValidatedNmeshPackage
} from "@meshwork/package-format";
import { PackageError } from "./errors";
import { freezeData } from "./repository";
export const LOCAL_ARCHIVE_MAX_BYTES = NMESH_ARCHIVE_MAX_BYTES;

export type PackageInstallerState =
  | "empty"
  | "staging"
  | "validating"
  | "review"
  | "activating"
  | "succeeded"
  | "failed";

export const LOCAL_PACKAGE_TRUST = "local-untrusted-declarative" as const;

export interface PackageInstallReview {
  readonly sourceLabel: string;
  readonly kind: NmeshPackageKind;
  readonly id: string;
  readonly version: string;
  readonly packageDigest: Sha256Digest;
  readonly archiveDigest: Sha256Digest;
  readonly files: Readonly<Record<string, NmeshFile>>;
  readonly dependencies: readonly NmeshDependency[];
  readonly compatibility: NmeshCompatibility;
  readonly trust: typeof LOCAL_PACKAGE_TRUST;
}

export interface PackageInstallerFailure {
  readonly code: string;
  readonly phase: string;
  readonly message: string;
  readonly recovery: Readonly<{
    canRetry: boolean;
    canRemove: boolean;
  }>;
}

export interface PackageInstallerSummary {
  readonly state: PackageInstallerState;
  readonly generation: number;
  readonly review: PackageInstallReview | null;
  readonly failure: PackageInstallerFailure | null;
}

interface StagedPackage {
  readonly generation: number;
  readonly bytes: Uint8Array;
  readonly sourceLabel: string;
  readonly validated: ValidatedNmeshPackage;
  readonly review: PackageInstallReview;
}

export type PackageInstallCommit = (
  staged: Readonly<{
    bytes: Uint8Array;
    sourceLabel: string;
    validated: ValidatedNmeshPackage;
  }>,
  ownsGeneration: () => boolean
) => Promise<void>;

function failureOf(error: unknown, canRetry: boolean): PackageInstallerFailure {
  const packageError =
    error instanceof PackageError
      ? error
      : new PackageError(
          "ARCHIVE_INVALID",
          "archive",
          error instanceof Error ? error.message : "Package operation failed"
        );
  return freezeData({
    code: packageError.code,
    phase: packageError.phase,
    message: packageError.message,
    recovery: { canRetry, canRemove: true }
  });
}

function reviewOf(
  validated: ValidatedNmeshPackage,
  sourceLabel: string
): PackageInstallReview {
  const manifest = validated.manifest;
  return freezeData({
    sourceLabel,
    kind: manifest.package.kind,
    id: manifest.package.id,
    version: manifest.package.version,
    packageDigest: validated.packageDigest,
    archiveDigest: validated.archiveDigest,
    files: { ...manifest.files },
    dependencies: [...manifest.dependencies],
    compatibility: {
      platformApi: manifest.compatibility.platformApi,
      coreSemantics: [...manifest.compatibility.coreSemantics] as [2]
    },
    trust: LOCAL_PACKAGE_TRUST
  });
}

export class PackageInstaller {
  readonly #commit: PackageInstallCommit;
  readonly #listeners = new Set<(summary: PackageInstallerSummary) => void>();
  #state: PackageInstallerState = "empty";
  #generation = 0;
  #review: PackageInstallReview | null = null;
  #failure: PackageInstallerFailure | null = null;
  #staged: StagedPackage | null = null;
  #pending: Readonly<{ bytes: Uint8Array; sourceLabel: string }> | null = null;
  #controller: AbortController | null = null;
  #commitTail: Promise<void> = Promise.resolve();

  constructor(commit: PackageInstallCommit) {
    this.#commit = commit;
  }

  getSummary(): PackageInstallerSummary {
    return freezeData({
      state: this.#state,
      generation: this.#generation,
      review: this.#review,
      failure: this.#failure
    });
  }

  subscribe(listener: (summary: PackageInstallerSummary) => void): () => void {
    this.#listeners.add(listener);
    listener(this.getSummary());
    return () => this.#listeners.delete(listener);
  }

  #publish(): void {
    const summary = this.getSummary();
    for (const listener of this.#listeners) listener(summary);
  }

  #setState(state: PackageInstallerState): void {
    this.#state = state;
    this.#publish();
  }

  #applyCancel(): void {
    this.#controller?.abort();
    this.#controller = null;
    this.#generation += 1;
    this.#staged = null;
    this.#pending = null;
    this.#review = null;
    this.#failure = null;
    this.#setState("empty");
  }

  async #withCommitGate(work: () => Promise<void>): Promise<void> {
    const release = Promise.withResolvers<void>();
    const previous = this.#commitTail;
    this.#commitTail = previous.then(
      () => release.promise,
      () => release.promise
    );
    await previous.catch(() => undefined);
    try {
      await work();
    } finally {
      release.resolve();
    }
  }

  async stageLocalArchive(
    bytes: Uint8Array,
    sourceLabel: string
  ): Promise<PackageInstallReview> {
    if (sourceLabel.trim().length === 0)
      throw new PackageError(
        "ARCHIVE_INVALID",
        "archive",
        "Source label must not be empty"
      );
    if (bytes.byteLength > LOCAL_ARCHIVE_MAX_BYTES)
      throw new PackageError(
        "ARCHIVE_LIMIT",
        "archive",
        "Local archive exceeds the compressed byte quota",
        { bytes: bytes.byteLength, limit: LOCAL_ARCHIVE_MAX_BYTES }
      );
    this.#controller?.abort();
    const generation = ++this.#generation;
    const snapshot = bytes.slice();
    this.#pending = Object.freeze({ bytes: snapshot, sourceLabel });
    this.#staged = null;
    this.#review = null;
    this.#failure = null;
    this.#setState("staging");
    const controller = new AbortController();
    this.#controller = controller;
    this.#setState("validating");
    try {
      const validated = await validateNmeshArchive(snapshot, {
        signal: controller.signal
      });
      if (generation !== this.#generation || controller.signal.aborted)
        throw new PackageError(
          "ARCHIVE_INVALID",
          "archive",
          "Staged validation was superseded"
        );
      const review = reviewOf(validated, sourceLabel);
      this.#staged = Object.freeze({
        generation,
        bytes: snapshot,
        sourceLabel,
        validated,
        review
      });
      this.#review = review;
      this.#controller = null;
      this.#setState("review");
      return review;
    } catch (error) {
      if (generation === this.#generation) {
        this.#controller = null;
        this.#failure = failureOf(error, true);
        this.#setState("failed");
      }
      throw error;
    }
  }

  async confirmStagedInstall(): Promise<void> {
    const staged = this.#staged;
    if (!staged || staged.generation !== this.#generation)
      throw new PackageError(
        "REPOSITORY_NOT_FOUND",
        "repository",
        "No current staged package is available for confirmation"
      );
    const generation = staged.generation;
    this.#failure = null;
    this.#setState("activating");
    const ownsGeneration = () =>
      generation === this.#generation && this.#staged === staged;
    try {
      await this.#withCommitGate(async () => {
        if (!ownsGeneration())
          throw new PackageError(
            "REPOSITORY_CONFLICT",
            "repository",
            "Staged confirmation was superseded before commit"
          );
        await this.#commit(
          {
            bytes: staged.bytes.slice(),
            sourceLabel: staged.sourceLabel,
            validated: staged.validated
          },
          ownsGeneration
        );
      });
      if (!ownsGeneration())
        throw new PackageError(
          "REPOSITORY_CONFLICT",
          "repository",
          "Staged confirmation was superseded"
        );
      this.#staged = null;
      this.#pending = null;
      this.#setState("succeeded");
    } catch (error) {
      if (generation === this.#generation) {
        this.#failure = failureOf(error, true);
        this.#setState("failed");
      }
      throw error;
    }
  }

  async retryStagedInstall(): Promise<PackageInstallReview> {
    const pending = this.#pending;
    if (!pending)
      throw new PackageError(
        "REPOSITORY_NOT_FOUND",
        "repository",
        "No staged package is available to retry"
      );
    return this.stageLocalArchive(pending.bytes, pending.sourceLabel);
  }

  cancel(): void {
    this.#applyCancel();
  }

  removeStagedPackage(): void {
    this.cancel();
  }
}
