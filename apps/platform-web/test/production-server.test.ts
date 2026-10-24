import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createProductionRequestHandler,
  MIME_TYPES,
  PRODUCTION_SECURITY_HEADERS,
  productionServerOptions
} from "../scripts/production-server";

let fixtureRoot = "";
let outsideFile = "";
let handleRequest: (request: Request) => Promise<Response>;

beforeAll(async () => {
  fixtureRoot = await mkdtemp(join(tmpdir(), "meshwork-production-server-"));
  outsideFile = join(
    fixtureRoot,
    "..",
    `meshwork-outside-${crypto.randomUUID()}.js`
  );
  await mkdir(join(fixtureRoot, "assets"));
  await writeFile(
    join(fixtureRoot, "index.html"),
    "<!doctype html><title>fixture</title>"
  );
  await writeFile(
    join(fixtureRoot, "assets", "app.js"),
    "export const ready = true;\n"
  );
  await writeFile(
    join(fixtureRoot, "assets", "app.css"),
    "body { color: black; }\n"
  );
  await writeFile(join(fixtureRoot, "sw.js"), '"use strict";\n');
  await writeFile(join(fixtureRoot, "assets", "data.json"), "{}\n");
  await writeFile(join(fixtureRoot, "assets", "mark.svg"), "<svg></svg>\n");
  await writeFile(
    join(fixtureRoot, "assets", "font.woff2"),
    new Uint8Array([1, 2, 3])
  );
  await writeFile(join(fixtureRoot, ".secret"), "hidden");
  await writeFile(join(fixtureRoot, "assets", "app.js.map"), "{}");
  await writeFile(
    join(fixtureRoot, "assets", "unknown.bin"),
    new Uint8Array([4])
  );
  await writeFile(outsideFile, "outside");
  await symlink(outsideFile, join(fixtureRoot, "assets", "escape.js"));
  handleRequest = createProductionRequestHandler({ rootDir: fixtureRoot });
});

afterAll(async () => {
  await rm(fixtureRoot, { force: true, recursive: true });
  await rm(outsideFile, { force: true });
});

function request(pathname: string, init?: RequestInit): Promise<Response> {
  return handleRequest(new Request(`http://production.test${pathname}`, init));
}

function expectSecurityHeaders(response: Response): void {
  for (const [name, value] of Object.entries(PRODUCTION_SECURITY_HEADERS)) {
    expect(response.headers.get(name)).toBe(value);
  }
}

describe("production security headers", () => {
  test("sends the exact browser security profile on successful and error responses", async () => {
    for (const response of [await request("/"), await request("/missing.js")]) {
      expectSecurityHeaders(response);
    }
    const policy = (await request("/")).headers.get("Content-Security-Policy");
    expect(policy).toBe(
      "default-src 'self'; base-uri 'none'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; font-src 'self'; media-src 'none'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; require-trusted-types-for 'script'; trusted-types vue meshwork-offline-worker"
    );
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("require-trusted-types-for 'script'");
    expect(policy).toContain("trusted-types vue meshwork-offline-worker");
  });
});

describe("production static file handling", () => {
  test("serves the app shell and extensionless SPA routes", async () => {
    const root = await request("/");
    const route = await request("/games/falling-blocks");
    expect(root.status).toBe(200);
    expect(route.status).toBe(200);
    expect(await route.text()).toBe(await root.text());
    expect(route.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
  });

  test("uses an explicit MIME allowlist for built assets", async () => {
    const cases = [
      ["/assets/app.js", ".js"],
      ["/assets/app.css", ".css"],
      ["/assets/data.json", ".json"],
      ["/assets/mark.svg", ".svg"],
      ["/assets/font.woff2", ".woff2"]
    ] as const;

    for (const [pathname, extension] of cases) {
      const response = await request(pathname);
      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe(MIME_TYPES[extension]);
      expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    }
  });
  test("serves the fixed worker with update checks and security headers", async () => {
    const response = await request("/sw.js");
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe(
      "text/javascript; charset=utf-8"
    );
    expect(response.headers.get("Cache-Control")).toBe(
      "no-cache, must-revalidate"
    );
    expect(response.headers.get("Service-Worker-Allowed")).toBe("/");
    expectSecurityHeaders(response);
  });

  test("implements HEAD without transferring the body", async () => {
    const get = await request("/assets/app.js");
    const head = await request("/assets/app.js", { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers.get("Content-Length")).toBe(
      get.headers.get("Content-Length")
    );
    expect(await head.text()).toBe("");
    expectSecurityHeaders(head);
  });

  test("rejects traversal, hidden files, source maps, directories, and escaping symlinks", async () => {
    const rejectedPaths = [
      ["/%2e%2e%2findex.html", 404],
      ["/assets%2f..%2f.secret", 404],
      ["/assets%5capp.js", 400],
      ["/.secret", 404],
      ["/%2esecret", 404],
      ["/assets/app.js.map", 404],
      ["/assets/", 404],
      ["/assets/escape.js", 404]
    ] as const;

    for (const [pathname, expectedStatus] of rejectedPaths) {
      const response = await request(pathname);
      expect(response.status).toBe(expectedStatus);
      expectSecurityHeaders(response);
    }
  });

  test("does not turn missing assets or unknown media into the SPA shell", async () => {
    const missing = await request("/assets/missing.js");
    const unknown = await request("/assets/unknown.bin");
    expect(missing.status).toBe(404);
    expect(unknown.status).toBe(415);
    expect(await missing.text()).toBe("Not Found");
    expect(await unknown.text()).toBe("Unsupported Media Type");
  });

  test("returns secured errors for malformed paths and unsupported methods", async () => {
    const malformed = await request("/%E0%A4%A");
    const method = await request("/", { method: "POST" });
    expect(malformed.status).toBe(400);
    expect(method.status).toBe(405);
    expect(method.headers.get("Allow")).toBe("GET, HEAD");
    expectSecurityHeaders(malformed);
    expectSecurityHeaders(method);
  });
});

describe("production server composition", () => {
  test("uses loopback defaults and validates process configuration", () => {
    const defaults = productionServerOptions({});
    expect(defaults.hostname).toBe("127.0.0.1");
    expect(defaults.port).toBe(4173);
    expect(
      productionServerOptions({ HOST: "0.0.0.0", PORT: "8080" }).port
    ).toBe(8080);
    expect(() => productionServerOptions({ PORT: "0" })).toThrow();
    expect(() => productionServerOptions({ PORT: "not-a-port" })).toThrow();
  });

  test("is side-effect-free when imported", async () => {
    const moduleUrl = new URL(
      "../scripts/production-server.ts",
      import.meta.url
    );
    // A subprocess is required because this assertion covers module import lifecycle.
    const child = Bun.spawn(
      [
        process.execPath,
        "-e",
        `await import(${JSON.stringify(moduleUrl.href)})`
      ],
      {
        stderr: "pipe",
        stdout: "pipe"
      }
    );
    const exitCode = await child.exited;
    expect(exitCode).toBe(0);
    expect(await new Response(child.stdout).text()).toBe("");
    expect(await new Response(child.stderr).text()).toBe("");
  });
});
