import type { JsonValue } from "@meshwork/core";
import type { NmeshManifest } from "@meshwork/package-format";
import type { Effect } from "./scene";

export type Grants = { network: string[]; userData: boolean };
export type UserStore = {
  readUser(namespace: string, key: string): Promise<JsonValue>;
  writeUser(namespace: string, key: string, value: JsonValue): Promise<void>;
};
const MAX_NETWORK_BYTES = 64 * 1024;

async function readResponse(response: Response): Promise<JsonValue> {
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const reader = response.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let result = "";
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > MAX_NETWORK_BYTES) {
        await reader.cancel();
        throw new Error("Network response exceeds 64 KiB");
      }
      result += decoder.decode(chunk.value, { stream: true });
    }
    result += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  return response.headers.get("Content-Type")?.split(";")[0]?.trim() ===
    "application/json"
    ? (JSON.parse(result) as JsonValue)
    : result;
}

/** The complete pinned application graph is one principal. No ambient credentials. */
export function createBroker(
  manifest: NmeshManifest,
  grants: Grants,
  namespace: string,
  storage: UserStore,
  signal: AbortSignal
) {
  const origins = new Set(
    grants.network.filter(origin =>
      manifest.permissions?.network?.includes(origin)
    )
  );
  const userData = grants.userData && manifest.permissions?.userData === true;
  return async (effect: Effect): Promise<JsonValue> => {
    signal.throwIfAborted();
    try {
      let data: JsonValue = null;
      if (effect.kind === "network") {
        const url = new URL(effect.url);
        if (
          url.username ||
          url.password ||
          !origins.has(url.origin) ||
          !(
            url.protocol === "https:" ||
            (url.protocol === "http:" &&
              ["localhost", "127.0.0.1"].includes(url.hostname))
          )
        )
          throw new Error("Network permission denied");
        const post = effect.method === "POST";
        const body = post ? JSON.stringify(effect.value ?? null) : undefined;
        if (
          body &&
          new TextEncoder().encode(body).byteLength > MAX_NETWORK_BYTES
        )
          throw new Error("Network request exceeds 64 KiB");
        data = await readResponse(
          await fetch(url, {
            method: post ? "POST" : "GET",
            ...(body === undefined
              ? {}
              : { body, headers: { "Content-Type": "application/json" } }),
            credentials: "omit",
            redirect: "error",
            referrerPolicy: "no-referrer",
            cache: "no-store",
            signal: AbortSignal.any([signal, AbortSignal.timeout(10000)])
          })
        );
      } else {
        if (!userData) throw new Error("User data permission denied");
        if (effect.kind === "userData.get")
          data = await storage.readUser(namespace, effect.key);
        else
          await storage.writeUser(namespace, effect.key, effect.value ?? null);
      }
      return { ok: true, data };
    } catch (error) {
      signal.throwIfAborted();
      return {
        ok: false,
        error: error instanceof Error ? error.message : "Capability failed"
      };
    }
  };
}
