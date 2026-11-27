import { realpath, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { env, file, serve } from "bun";
import {
  applyProductionSecurityHeaders,
  GUEST_WORKER_POLICY,
  PRODUCTION_SECURITY_HEADERS
} from "../src/platform/security-policy";

const MIME_TYPES: Readonly<Record<string, string>> = Object.freeze({
  ".avif": "image/avif",
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".htm": "text/html; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".nmesh": "application/octet-stream",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2"
});

export interface ProductionRequestHandlerOptions {
  rootDir?: string;
}

export type ProductionRequestHandler = (request: Request) => Promise<Response>;

function securedResponse(
  body: BodyInit | null,
  status: number,
  headers?: HeadersInit,
  guestWorker = false
): Response {
  const responseHeaders = applyProductionSecurityHeaders(new Headers(headers));
  if (guestWorker) {
    responseHeaders.set("Content-Security-Policy", GUEST_WORKER_POLICY);
  }
  return new Response(body, { status, headers: responseHeaders });
}

function plainError(
  status: number,
  message: string,
  headers?: HeadersInit
): Response {
  return securedResponse(message, status, {
    "Content-Type": "text/plain; charset=utf-8",
    ...Object.fromEntries(new Headers(headers))
  });
}

function requestPathname(request: Request): string | null | undefined {
  let encodedPathname: string;
  try {
    encodedPathname = new URL(request.url).pathname;
  } catch {
    return undefined;
  }

  let pathname: string;
  try {
    pathname = decodeURIComponent(encodedPathname);
  } catch {
    return undefined;
  }

  if (pathname.includes("\\") || pathname.includes("\0")) {
    return undefined;
  }

  const segments = pathname.split("/");
  if (
    segments.some(
      segment => segment === "." || segment === ".." || segment.startsWith(".")
    ) ||
    pathname.endsWith(".map")
  ) {
    return null;
  }

  return pathname;
}

function isContained(rootDir: string, candidate: string): boolean {
  return candidate === rootDir || candidate.startsWith(`${rootDir}${sep}`);
}

export function createProductionRequestHandler(
  options: ProductionRequestHandlerOptions = {}
): ProductionRequestHandler {
  const configuredRoot = resolve(
    options.rootDir ?? fileURLToPath(new URL("../dist/spa", import.meta.url))
  );
  const realRootPromise = realpath(configuredRoot);

  return async request => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return plainError(405, "Method Not Allowed", { Allow: "GET, HEAD" });
    }

    const pathname = requestPathname(request);
    if (pathname === undefined) {
      return plainError(400, "Bad Request");
    }
    if (pathname === null) {
      return plainError(404, "Not Found");
    }

    try {
      const rootDir = await realRootPromise;
      const relativePath = pathname === "/" ? "index.html" : pathname.slice(1);
      const lexicalCandidate = resolve(rootDir, relativePath);
      if (!isContained(rootDir, lexicalCandidate)) {
        return plainError(404, "Not Found");
      }

      let candidate = lexicalCandidate;
      let candidateStats;
      try {
        candidateStats = await stat(candidate);
      } catch {
        candidateStats = undefined;
      }

      if (candidateStats?.isDirectory()) {
        return plainError(404, "Not Found");
      }
      if (!candidateStats?.isFile()) {
        if (extname(relativePath) !== "") {
          return plainError(404, "Not Found");
        }
        candidate = resolve(rootDir, "index.html");
        candidateStats = await stat(candidate);
      }

      if (!candidateStats.isFile()) {
        return plainError(404, "Not Found");
      }

      const realCandidate = await realpath(candidate);
      if (!isContained(rootDir, realCandidate)) {
        return plainError(404, "Not Found");
      }

      const contentType = MIME_TYPES[extname(realCandidate).toLowerCase()];
      if (!contentType) {
        return plainError(415, "Unsupported Media Type");
      }

      const headers = new Headers({
        "Content-Length": String(candidateStats.size),
        "Content-Type": contentType
      });
      if (realCandidate === resolve(rootDir, "sw.js")) {
        headers.set("Cache-Control", "no-cache, must-revalidate");
        headers.set("Service-Worker-Allowed", "/");
      }
      return securedResponse(
        request.method === "HEAD" ? null : file(realCandidate),
        200,
        headers,
        /^\/assets\/guest-worker-[\w-]+\.js$/.test(pathname)
      );
    } catch {
      return plainError(404, "Not Found");
    }
  };
}

export interface ProductionServerEnvironment {
  readonly HOST?: string | undefined;
  readonly PORT?: string | undefined;
}

export interface ProductionServerOptions {
  readonly fetch: ProductionRequestHandler;
  readonly hostname: string;
  readonly port: number;
}

export function productionServerOptions(
  environment: ProductionServerEnvironment = {
    HOST: env.HOST,
    PORT: env.PORT
  }
): ProductionServerOptions {
  const configuredPort = environment.PORT ?? "4173";
  if (!/^\d+$/.test(configuredPort)) {
    throw new Error("PORT must be an integer from 1 to 65535");
  }
  const port = Number(configuredPort);
  if (port < 1 || port > 65_535) {
    throw new Error("PORT must be an integer from 1 to 65535");
  }

  return {
    fetch: createProductionRequestHandler(),
    hostname: environment.HOST || "127.0.0.1",
    port
  };
}

export { MIME_TYPES, PRODUCTION_SECURITY_HEADERS };

if (import.meta.main) {
  const options = productionServerOptions();
  const server = serve(options);
  console.log(`Serving dist/spa at http://${server.hostname}:${server.port}`);
}
