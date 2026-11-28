import { dependencies } from "../../../package.json";

export const RECORD_RUNTIME = {
  guestAbiVersion: 1,
  engineIdentity: `meshwork-engine-1/quickjs-${dependencies["quickjs-emscripten-core"]}/browser-sync-${dependencies["@jitl/quickjs-singlefile-browser-release-sync"]}`
} as const;

// Bump the ABI version for incompatible guest contracts and the engine revision
// for changes to execution or host semantics that can affect a transcript.
export function assertRecordRuntime(record: {
  guestAbiVersion?: number;
  engineIdentity?: string;
}): void {
  if (record.guestAbiVersion !== RECORD_RUNTIME.guestAbiVersion)
    throw new Error("Record uses an unsupported guest ABI version");
  if (record.engineIdentity !== RECORD_RUNTIME.engineIdentity)
    throw new Error("Record requires a different execution engine");
}
