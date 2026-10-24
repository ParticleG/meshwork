export type PackageErrorPhase =
  | "manifest"
  | "archive"
  | "resolver"
  | "repository"
  | "activation";

export type PackageErrorCode =
  | "MANIFEST_INVALID"
  | "ARCHIVE_INVALID"
  | "ARCHIVE_LIMIT"
  | "ARCHIVE_DIGEST_MISMATCH"
  | "PACKAGE_DIGEST_MISMATCH"
  | "DEPENDENCY_UNRESOLVED"
  | "DEPENDENCY_INVALID"
  | "APPROVAL_REJECTED"
  | "LOCK_INVALID"
  | "REPOSITORY_CONFLICT"
  | "REPOSITORY_NOT_FOUND"
  | "REPOSITORY_PINNED"
  | "REPOSITORY_CORRUPT"
  | "ACTIVATION_INVALID";

export type PackageErrorContextValue = string | number | boolean;
export type PackageErrorContext = Readonly<
  Record<string, PackageErrorContextValue>
>;

function copyContext(context: PackageErrorContext): PackageErrorContext {
  const copy: Record<string, PackageErrorContextValue> = Object.create(
    null
  ) as Record<string, PackageErrorContextValue>;
  for (const [key, value] of Object.entries(context)) copy[key] = value;
  return Object.freeze(copy);
}

/** A stable, payload-safe failure crossing package subsystem boundaries. */
export class PackageError extends Error {
  readonly code: PackageErrorCode;
  readonly phase: PackageErrorPhase;
  readonly context: PackageErrorContext;

  constructor(
    code: PackageErrorCode,
    phase: PackageErrorPhase,
    message: string,
    context: PackageErrorContext = {}
  ) {
    super(message);
    this.name = "PackageError";
    this.code = code;
    this.phase = phase;
    this.context = copyContext(context);
  }
}
