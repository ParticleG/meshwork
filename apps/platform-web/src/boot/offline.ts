import { defineBoot } from "#q-app";

export const OFFLINE_WORKER_URL = "/sw.js";
export const OFFLINE_WORKER_POLICY_NAME = "meshwork-offline-worker";

interface OfflineTrustedTypePolicy {
  createScriptURL(value: string): unknown;
}

interface OfflineTrustedTypePolicyFactory {
  createPolicy(
    name: string,
    rules: Readonly<{ createScriptURL(value: string): string }>
  ): OfflineTrustedTypePolicy;
}

declare global {
  interface Window {
    readonly trustedTypes?: OfflineTrustedTypePolicyFactory;
  }
}

export interface OfflineWorkerEnvironment {
  readonly isSecureContext: boolean;
  readonly serviceWorker?: Pick<ServiceWorkerContainer, "register">;
  readonly trustedTypes?: OfflineTrustedTypePolicyFactory;
}

const registrations = new WeakMap<
  object,
  Promise<ServiceWorkerRegistration | undefined>
>();

function browserEnvironment(): OfflineWorkerEnvironment | undefined {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return undefined;
  }

  const trustedTypes = window.trustedTypes;

  return {
    isSecureContext: window.isSecureContext,
    serviceWorker: navigator.serviceWorker,
    ...(trustedTypes ? { trustedTypes } : {})
  };
}

function createWorkerScriptUrl(
  trustedTypes: OfflineTrustedTypePolicyFactory | undefined
): string | URL {
  if (!trustedTypes) {
    return OFFLINE_WORKER_URL;
  }

  const policy = trustedTypes.createPolicy(OFFLINE_WORKER_POLICY_NAME, {
    createScriptURL(value) {
      if (value !== OFFLINE_WORKER_URL) {
        throw new TypeError("Offline worker policy rejected an unexpected URL");
      }
      return OFFLINE_WORKER_URL;
    }
  });
  // TypeScript's ServiceWorker API has not adopted the TrustedScriptURL input type.
  const scriptUrl = policy.createScriptURL(OFFLINE_WORKER_URL) as string | URL;
  return scriptUrl;
}

export function registerOfflineWorker(
  environment: OfflineWorkerEnvironment | undefined = browserEnvironment()
): Promise<ServiceWorkerRegistration | undefined> {
  const serviceWorker = environment?.serviceWorker;
  if (!environment?.isSecureContext || !serviceWorker) {
    return Promise.resolve(undefined);
  }

  const key = serviceWorker as object;
  const existing = registrations.get(key);
  if (existing) {
    return existing;
  }

  const registration = Promise.resolve()
    .then(() =>
      serviceWorker.register(createWorkerScriptUrl(environment.trustedTypes), {
        scope: "/"
      })
    )
    .catch(() => undefined);
  registrations.set(key, registration);
  return registration;
}

export default defineBoot(() => {
  void registerOfflineWorker();
});
