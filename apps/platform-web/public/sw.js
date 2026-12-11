"use strict";

const SHELL_CACHE_PREFIX = "meshwork-shell-";
const SHELL_CACHE = `${SHELL_CACHE_PREFIX}__MESHWORK_BUILD_ID__`;
const SHELL_URL = "/";
const MAX_BUILD_PRECACHE_ENTRIES = 256;
const MAX_BUILD_PRECACHE_URL_LENGTH = 512;
const BUILD_PRECACHE_URLS = Object.freeze([/* MESHWORK_BUILD_PRECACHE */]);
const STATIC_EXTENSIONS = new Set([
  ".avif",
  ".css",
  ".gif",
  ".ico",
  ".jpeg",
  ".jpg",
  ".js",
  ".mjs",
  ".json",
  ".nmesh",
  ".png",
  ".svg",
  ".wasm",
  ".webp",
  ".woff",
  ".woff2"
]);

function extension(pathname) {
  const filename = pathname.slice(pathname.lastIndexOf("/") + 1);
  const dot = filename.lastIndexOf(".");
  return dot < 0 ? "" : filename.slice(dot).toLowerCase();
}

function isStaticShellUrl(url) {
  if (url.origin !== self.location.origin || url.pathname === "/sw.js") {
    return false;
  }
  if (
    url.pathname === "/manifest.json" ||
    url.pathname === "/manifest.webmanifest"
  ) {
    return true;
  }
  return (
    (url.pathname.startsWith("/assets/") ||
      url.pathname.startsWith("/icons/") ||
      url.pathname === "/favicon.ico") &&
    STATIC_EXTENSIONS.has(extension(url.pathname))
  );
}

function isUsableResponse(response) {
  return response.ok && response.type === "basic";
}

function shellReferences(html, baseUrl) {
  const references = new Set();
  // Production builds minify attributes without quotes, so both forms must
  // resolve to the same shell references.
  const attribute =
    /\b(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
  for (const match of html.matchAll(attribute)) {
    const value = match[1] ?? match[2] ?? match[3];
    if (!value) {
      continue;
    }
    let candidate;
    try {
      candidate = new URL(value, baseUrl);
    } catch {
      continue;
    }
    if (isStaticShellUrl(candidate)) {
      references.add(candidate.href);
    }
  }
  return [...references];
}

function buildPrecacheReferences(baseUrl) {
  if (BUILD_PRECACHE_URLS.length > MAX_BUILD_PRECACHE_ENTRIES) {
    throw new Error("The build precache contains too many entries");
  }

  const references = new Set();
  for (const candidate of BUILD_PRECACHE_URLS) {
    if (
      typeof candidate !== "string" ||
      candidate.length > MAX_BUILD_PRECACHE_URL_LENGTH
    ) {
      throw new Error("The build precache contains an invalid URL");
    }
    const url = new URL(candidate, baseUrl);
    if (!isStaticShellUrl(url)) {
      throw new Error(
        `The build precache URL is outside the shell: ${candidate}`
      );
    }
    references.add(url.href);
  }
  return [...references];
}

self.addEventListener("install", event => {
  event.waitUntil(
    (async () => {
      const shellUrl = new URL(SHELL_URL, self.location.origin).href;
      const shellResponse = await fetch(shellUrl, { cache: "reload" });
      if (!isUsableResponse(shellResponse)) {
        throw new Error("The production shell could not be cached");
      }
      const assetUrls = [
        ...new Set([
          ...shellReferences(await shellResponse.clone().text(), shellUrl),
          ...buildPrecacheReferences(shellUrl)
        ])
      ];
      const assetResponses = await Promise.all(
        assetUrls.map(async url => {
          const response = await fetch(url, { cache: "reload" });
          if (!isUsableResponse(response)) {
            throw new Error(`Shell asset could not be cached: ${url}`);
          }
          return [url, response];
        })
      );
      // Every shell response is fetched and validated before the first write,
      // so a build cache is only ever populated from a complete shell.
      const cache = await caches.open(SHELL_CACHE);
      await Promise.all([
        cache.put(shellUrl, shellResponse),
        ...assetResponses.map(([url, response]) => cache.put(url, response))
      ]);
    })()
  );
});

self.addEventListener("message", event => {
  if (event.data?.type === "SKIP_WAITING") {
    event.waitUntil(self.skipWaiting());
  }
});

self.addEventListener("activate", event => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter(
            name => name.startsWith(SHELL_CACHE_PREFIX) && name !== SHELL_CACHE
          )
          .map(name => caches.delete(name))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || request.headers.has("Range")) {
    return;
  }
  const url = new URL(request.url);
  const isNavigation = request.mode === "navigate" && url.pathname === "/";
  if (
    url.origin !== self.location.origin ||
    url.pathname === "/sw.js" ||
    (!isNavigation && !isStaticShellUrl(url))
  ) {
    return;
  }
  event.respondWith(
    (async () => {
      try {
        const response = await fetch(request);
        if (isUsableResponse(response)) {
          try {
            const cache = await caches.open(SHELL_CACHE);
            const cacheKey = isNavigation
              ? new URL(SHELL_URL, self.location.origin).href
              : request;
            await cache.put(cacheKey, response.clone());
          } catch {
            // A cache write failure must not discard a usable response.
          }
        }
        return response;
      } catch (error) {
        const cache = await caches.open(SHELL_CACHE);
        const cached = await cache.match(
          isNavigation ? new URL(SHELL_URL, self.location.origin).href : request
        );
        if (cached) {
          return cached;
        }
        throw error;
      }
    })()
  );
});
