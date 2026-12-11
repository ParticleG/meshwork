import { describe, expect, mock, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import {
  BUILD_ID_TOKEN,
  BUILD_PRECACHE_MARKER,
  collectShellPrecache,
  MAX_BUILD_PRECACHE_ENTRIES,
  renderOfflineWorker
} from "../scripts/finalize-offline-worker";

void mock.module("#q-app", () => ({
  defineBoot: <T>(boot: T): T => boot
}));

// A dynamic import is required so the build-only #q-app test double exists first.
const {
  OFFLINE_WORKER_POLICY_NAME,
  OFFLINE_WORKER_URL,
  registerOfflineWorker
} = await import("../src/boot/offline");

describe("offline worker boot", () => {
  test("does nothing in unsupported or insecure environments", async () => {
    expect(await registerOfflineWorker(undefined)).toBeUndefined();
    expect(
      await registerOfflineWorker({
        isSecureContext: false,
        serviceWorker: {
          register: () => {
            throw new Error("must not register");
          }
        }
      })
    ).toBeUndefined();
  });

  test("registers the fixed worker and scope exactly once", async () => {
    const calls: Array<[string | URL, RegistrationOptions | undefined]> = [];
    const registration = {} as ServiceWorkerRegistration;
    const serviceWorker = {
      register: async (url: string | URL, options?: RegistrationOptions) => {
        calls.push([url, options]);
        return registration;
      }
    };
    const environment = { isSecureContext: true, serviceWorker };

    const [first, second] = await Promise.all([
      registerOfflineWorker(environment),
      registerOfflineWorker(environment)
    ]);

    expect(first).toBe(registration);
    expect(second).toBe(registration);
    expect(calls).toEqual([["/sw.js", { scope: "/" }]]);
  });

  test("restricts TrustedScriptURL creation to the fixed worker", async () => {
    const registration = {} as ServiceWorkerRegistration;
    const trustedScriptUrl = Object.freeze({ kind: "TrustedScriptURL" });
    const registeredUrls: unknown[] = [];
    const policyInputs: string[] = [];
    let policyName: string | undefined;
    let policyRule: ((value: string) => string) | undefined;

    const result = await registerOfflineWorker({
      isSecureContext: true,
      serviceWorker: {
        register: async (url: string | URL) => {
          registeredUrls.push(url);
          return registration;
        }
      },
      trustedTypes: {
        createPolicy(name, rules) {
          policyName = name;
          policyRule = rules.createScriptURL;
          return {
            createScriptURL(value) {
              policyInputs.push(value);
              return trustedScriptUrl;
            }
          };
        }
      }
    });

    expect(result).toBe(registration);
    expect(policyName).toBe(OFFLINE_WORKER_POLICY_NAME);
    expect(policyInputs).toEqual([OFFLINE_WORKER_URL]);
    expect(registeredUrls).toEqual([trustedScriptUrl]);
    expect(policyRule?.(OFFLINE_WORKER_URL)).toBe(OFFLINE_WORKER_URL);
    expect(() => policyRule?.("/package-worker.js")).toThrow(TypeError);
  });

  test("absorbs registration failure so app bootstrap can continue", async () => {
    const result = await registerOfflineWorker({
      isSecureContext: true,
      serviceWorker: {
        register: () => Promise.reject(new Error("offline"))
      }
    });
    expect(result).toBeUndefined();
  });
});

describe("offline worker build finalizer", () => {
  const template = [
    `const cache = "${BUILD_ID_TOKEN}";`,
    `const urls = [${BUILD_PRECACHE_MARKER}];`
  ].join("\n");

  test("embeds a stable, sorted, deduplicated asset set and build ID", () => {
    const rendered = renderOfflineWorker(
      template,
      ["/assets/z.js", "/assets/a.css", "/assets/z.js"],
      "0123456789abcdef"
    );

    expect(rendered).toContain('const cache = "v-0123456789abcdef"');
    expect(rendered.indexOf('"/assets/a.css"')).toBeLessThan(
      rendered.indexOf('"/assets/z.js"')
    );
    expect(rendered.match(/\/assets\/z\.js/g)).toHaveLength(1);
    expect(rendered).not.toContain(BUILD_PRECACHE_MARKER);
    expect(rendered).not.toContain(BUILD_ID_TOKEN);
  });

  test("rejects non-asset paths, unknown extensions, and oversized sets", () => {
    expect(() =>
      renderOfflineWorker(template, ["/package.js"], "0123456789abcdef")
    ).toThrow("Invalid build precache URL");
    expect(() =>
      renderOfflineWorker(template, ["/assets/data.bin"], "0123456789abcdef")
    ).toThrow("Invalid build precache URL");
    expect(() =>
      renderOfflineWorker(template, ["/icons/notes.txt"], "0123456789abcdef")
    ).toThrow("Invalid build precache URL");
    expect(() =>
      renderOfflineWorker(template, ["/records/a.json"], "0123456789abcdef")
    ).toThrow("Invalid build precache URL");
    expect(() =>
      renderOfflineWorker(
        template,
        Array.from(
          { length: MAX_BUILD_PRECACHE_ENTRIES + 1 },
          (_, index) => `/assets/${index}.js`
        ),
        "0123456789abcdef"
      )
    ).toThrow("precache exceeds");
  });

  test("accepts every shipped shell icon and root resource", () => {
    const rendered = renderOfflineWorker(
      template,
      [
        "/favicon.ico",
        "/icons/favicon-128x128.png",
        "/icons/favicon-16x16.png",
        "/icons/favicon-32x32.png",
        "/icons/favicon-96x96.png",
        "/manifest.webmanifest",
        "/assets/app.js"
      ],
      "0123456789abcdef"
    );

    expect(rendered).toContain('"/favicon.ico"');
    expect(rendered).toContain('"/icons/favicon-16x16.png"');
    expect(rendered).toContain('"/manifest.webmanifest"');
  });
});

describe("offline worker shell collection", () => {
  async function buildFixture(
    write: (distRoot: string) => Promise<void>
  ): Promise<string> {
    const distRoot = await mkdtemp(join(tmpdir(), "meshwork-shell-cache-"));
    await write(distRoot);
    return distRoot;
  }

  test("lists assets, icons, and root shell files from the build output", async () => {
    const distRoot = await buildFixture(async root => {
      await mkdir(join(root, "assets"), { recursive: true });
      await mkdir(join(root, "icons"), { recursive: true });
      await writeFile(join(root, "index.html"), "<!doctype html>");
      await writeFile(join(root, "favicon.ico"), "icon");
      await writeFile(join(root, "assets", "app.js"), "app");
      await writeFile(join(root, "icons", "favicon-16x16.png"), "png");
    });

    try {
      const assets = await collectShellPrecache(distRoot);
      expect(assets.map(asset => asset.urlPath)).toEqual([
        "/assets/app.js",
        "/favicon.ico",
        "/icons/favicon-16x16.png"
      ]);
    } finally {
      await rm(distRoot, { force: true, recursive: true });
    }
  });

  test("rejects unsupported files instead of silently skipping them", async () => {
    const distRoot = await buildFixture(async root => {
      await mkdir(join(root, "assets"), { recursive: true });
      await mkdir(join(root, "icons"), { recursive: true });
      await writeFile(join(root, "index.html"), "<!doctype html>");
      await writeFile(join(root, "assets", "app.js"), "app");
      await writeFile(join(root, "icons", "notes.txt"), "notes");
    });

    try {
      await rejects(
        collectShellPrecache(distRoot),
        /Invalid build precache URL/
      );
    } finally {
      await rm(distRoot, { force: true, recursive: true });
    }
  });
});

interface ShellResponseStub {
  readonly ok: boolean;
  readonly type: string;
  clone(): ShellResponseStub;
  text(): Promise<string>;
}

interface CacheStub {
  put(key: string | Request, response: ShellResponseStub): Promise<void>;
  match(key: string | Request): Promise<ShellResponseStub | undefined>;
}

interface WorkerEventStub {
  readonly request: Request;
  readonly data?: unknown;
  waitUntil?(promise: Promise<unknown>): void;
  respondWith?(response: Promise<ShellResponseStub>): void;
}

interface WorkerHarness {
  readonly origin: string;
  readonly entries: Map<string, ShellResponseStub>;
  install(): Promise<void>;
  offline(): void;
  message(data: unknown): Promise<void>;
  skipWaitingCalls(): number;
  respond(request: Request): Promise<ShellResponseStub> | undefined;
}

const WORKER_ORIGIN = "https://meshwork.test";

function stubResponse(body: string): ShellResponseStub {
  return {
    ok: true,
    type: "basic",
    clone: () => stubResponse(body),
    text: async () => body
  };
}

async function createWorkerHarness(
  html: string,
  availableUrls: readonly string[],
  workerSource?: string
): Promise<WorkerHarness> {
  const source =
    workerSource ??
    (await readFile(new URL("../public/sw.js", import.meta.url), "utf8"));
  const resources = new Map<string, ShellResponseStub>([
    [`${WORKER_ORIGIN}/`, stubResponse(html)]
  ]);
  for (const url of availableUrls) {
    resources.set(`${WORKER_ORIGIN}${url}`, stubResponse("asset"));
  }

  const entries = new Map<string, ShellResponseStub>();
  const cache: CacheStub = {
    async put(key, response) {
      entries.set(typeof key === "string" ? key : key.url, response);
    },
    async match(key) {
      return entries.get(typeof key === "string" ? key : key.url);
    }
  };
  const cachesStub = {
    open: async () => cache,
    keys: async () => [...entries.keys()],
    delete: async () => {
      entries.clear();
      return true;
    }
  };
  const listeners = new Map<string, (event: WorkerEventStub) => void>();
  let skipWaitingCalls = 0;
  const selfStub = {
    location: { origin: WORKER_ORIGIN },
    addEventListener(
      type: string,
      listener: (event: WorkerEventStub) => void
    ): void {
      listeners.set(type, listener);
    },
    clients: { claim: async () => undefined },
    async skipWaiting() {
      skipWaitingCalls++;
    }
  };
  const fetchStub = async (
    input: string | Request
  ): Promise<ShellResponseStub> => {
    const url = typeof input === "string" ? input : input.url;
    const response = resources.get(url);
    if (!response) {
      throw new TypeError(`Failed to fetch: ${url}`);
    }
    return response;
  };

  runInNewContext(source, {
    self: selfStub,
    caches: cachesStub,
    fetch: fetchStub,
    URL
  });

  const listener = (type: string): ((event: WorkerEventStub) => void) => {
    const registered = listeners.get(type);
    if (!registered) {
      throw new Error(`${type} listener was not registered`);
    }
    return registered;
  };

  return {
    origin: WORKER_ORIGIN,
    entries,
    async install() {
      let pending: Promise<unknown> | undefined;
      listener("install")({
        request: new Request(`${WORKER_ORIGIN}/`),
        waitUntil(promise) {
          pending = promise;
        }
      });
      await pending;
    },
    offline() {
      resources.clear();
    },
    async message(data) {
      let pending: Promise<unknown> | undefined;
      listener("message")({
        data,
        request: new Request(`${WORKER_ORIGIN}/`),
        waitUntil(promise) {
          pending = promise;
        }
      });
      await pending;
    },
    skipWaitingCalls: () => skipWaitingCalls,
    respond(request) {
      let response: Promise<ShellResponseStub> | undefined;
      listener("fetch")({
        request,
        respondWith(promise) {
          response = promise;
        }
      });
      return response;
    }
  };
}

describe("offline worker shell cache behavior", () => {
  const minifiedShell = [
    "<!doctype html><html><head>",
    "<link rel=icon type=image/png sizes=16x16 ",
    "href=/icons/favicon-16x16.png>",
    "<link rel=icon type=image/ico href=/favicon.ico>",
    "</head><body></body></html>"
  ].join("");

  test("caches minified, unquoted shell icon references during install", async () => {
    const worker = await createWorkerHarness(minifiedShell, [
      "/icons/favicon-16x16.png",
      "/favicon.ico"
    ]);
    await worker.install();

    expect(worker.entries.has(`${worker.origin}/`)).toBe(true);
    expect(worker.entries.has(`${worker.origin}/icons/favicon-16x16.png`)).toBe(
      true
    );
    expect(worker.entries.has(`${worker.origin}/favicon.ico`)).toBe(true);
  });

  test("a shell update waits until the page explicitly requests activation", async () => {
    const worker = await createWorkerHarness(minifiedShell, [
      "/icons/favicon-16x16.png",
      "/favicon.ico"
    ]);
    await worker.install();
    await worker.message({ type: "other" });
    expect(worker.skipWaitingCalls()).toBe(0);

    await worker.message({ type: "SKIP_WAITING" });
    expect(worker.skipWaitingCalls()).toBe(1);
  });

  test("serves cached icons offline and still fails uncached requests", async () => {
    const worker = await createWorkerHarness(minifiedShell, [
      "/icons/favicon-16x16.png",
      "/favicon.ico"
    ]);
    await worker.install();
    worker.offline();

    const cachedIcon = new Request(`${worker.origin}/favicon.ico`);
    expect(await worker.respond(cachedIcon)).toBe(
      worker.entries.get(cachedIcon.url)
    );

    const uncachedIcon = worker.respond(
      new Request(`${worker.origin}/icons/favicon-32x32.png`)
    );
    await rejects(uncachedIcon!, /Failed to fetch/);

    expect(
      worker.respond(new Request(`${worker.origin}/api/records`))
    ).toBeUndefined();
  });

  test("caches build-injected icons even without shell icon links", async () => {
    const source = renderOfflineWorker(
      await readFile(new URL("../public/sw.js", import.meta.url), "utf8"),
      ["/icons/favicon-96x96.png"],
      "0123456789abcdef"
    );
    const worker = await createWorkerHarness(
      "<!doctype html><html><head></head></html>",
      ["/icons/favicon-96x96.png"],
      source
    );
    await worker.install();
    worker.offline();

    expect(worker.entries.has(`${worker.origin}/icons/favicon-96x96.png`)).toBe(
      true
    );

    const request = new Request(`${worker.origin}/icons/favicon-96x96.png`);
    expect(await worker.respond(request)).toBe(worker.entries.get(request.url));
  });

  test("does not install a partial shell when an icon cannot be fetched", async () => {
    const worker = await createWorkerHarness(
      `${minifiedShell}<link rel=icon href=/icons/favicon-32x32.png>`,
      ["/icons/favicon-16x16.png", "/favicon.ico"]
    );

    await rejects(worker.install(), /Failed to fetch/);
    expect(worker.entries.size).toBe(0);
  });
});
