/// <reference types="@quasar/app-vite/client" />

import type { ValidatedNmeshPackage } from "@meshwork/package-format";
import type { Guest, GuestSettingsSnapshot } from "./protocol";
import { createGuestClient } from "./transport";

interface GuestWorkerUrlPolicy {
  createScriptURL(value: string): unknown;
}

interface GuestWorkerPolicyFactory {
  createPolicy(
    name: string,
    rules: { createScriptURL(value: string): string }
  ): GuestWorkerUrlPolicy;
}

let workerPolicy: GuestWorkerUrlPolicy | undefined;

function createBrowserWorker(assetUrl: string): Worker {
  const url = new URL(assetUrl, document.baseURI);
  if (
    url.origin !== location.origin ||
    (url.protocol !== "https:" && url.protocol !== "http:")
  ) {
    throw new Error("Guest worker must be a same-origin application asset");
  }
  const trustedTypes = (
    window as Window & { readonly trustedTypes?: GuestWorkerPolicyFactory }
  ).trustedTypes;
  if (!trustedTypes || import.meta.env.DEV)
    return new Worker(url, { type: "module" });

  const fixedUrl = url.href;
  workerPolicy ??= trustedTypes.createPolicy("meshwork-guest-worker", {
    createScriptURL(value) {
      if (value !== fixedUrl)
        throw new TypeError("Guest worker policy rejected an unexpected URL");
      return fixedUrl;
    }
  });
  // The DOM types don't yet accept TrustedScriptURL for the Worker constructor.
  return new Worker(workerPolicy.createScriptURL(fixedUrl) as string, {
    type: "module"
  });
}

export async function createGuest(
  graph: readonly ValidatedNmeshPackage[],
  root: ValidatedNmeshPackage,
  settings: GuestSettingsSnapshot
): Promise<Guest> {
  // Vite supplies this URL only in the browser build; worker transport runs independently in Bun tests.
  const { default: workerUrl } = await import("./guest-worker?worker&url");
  return createGuestClient(graph, root, settings, () =>
    createBrowserWorker(workerUrl)
  );
}
