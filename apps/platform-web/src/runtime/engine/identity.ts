import { dependencies } from "../../../package.json";

export const RECORD_RUNTIME = {
  guestAbiVersion: 2,
  engineIdentity: `meshwork-engine-2/quickjs-${dependencies["quickjs-emscripten-core"]}/browser-sync-${dependencies["@jitl/quickjs-singlefile-browser-release-sync"]}`
} as const;

// Bump the ABI version for incompatible guest contracts and the engine revision
// for changes to execution or host semantics that can affect a transcript.
type RuntimeIdentity = {
  guestAbiVersion?: number;
  engineIdentity?: string;
};

export function recordRuntimeError(
  record: RuntimeIdentity
): string | undefined {
  if (record.guestAbiVersion !== RECORD_RUNTIME.guestAbiVersion)
    return `Record uses an unsupported guest ABI version. This platform requires ABI ${RECORD_RUNTIME.guestAbiVersion}.`;
  if (record.engineIdentity !== RECORD_RUNTIME.engineIdentity)
    return "Record requires a different execution engine";
}

export function assertRecordRuntime(record: RuntimeIdentity): void {
  const error = recordRuntimeError(record);
  if (error) throw new Error(error);
}
