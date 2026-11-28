import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";

export const BUILD_PRECACHE_MARKER = "/* MESHWORK_BUILD_PRECACHE */";
export const BUILD_ID_TOKEN = "__MESHWORK_BUILD_ID__";
export const MAX_BUILD_PRECACHE_ENTRIES = 256;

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

const MAX_PRECACHE_URL_LENGTH = 512;
// Mirrors the shell allowlist in public/sw.js so the injected build precache
// and the runtime network-first handler accept exactly the same resources.
const SHELL_STATIC_DIRECTORIES = ["assets", "icons"] as const;
const SHELL_STATIC_FILES = [
  "/favicon.ico",
  "/manifest.json",
  "/manifest.webmanifest"
] as const;

export interface BuildAsset {
  readonly filePath: string;
  readonly urlPath: string;
}

function replaceExactlyOnce(
  source: string,
  search: string,
  replacement: string
): string {
  const first = source.indexOf(search);
  if (first < 0 || source.indexOf(search, first + search.length) >= 0) {
    throw new Error(`Expected exactly one offline worker marker: ${search}`);
  }
  return `${source.slice(0, first)}${replacement}${source.slice(first + search.length)}`;
}

function validatePrecacheUrl(urlPath: string): void {
  const segments = urlPath.split("/");
  const isShellStaticFile =
    SHELL_STATIC_DIRECTORIES.some(directory =>
      urlPath.startsWith(`/${directory}/`)
    ) && STATIC_EXTENSIONS.has(extname(urlPath).toLowerCase());
  const isShellRootFile = (SHELL_STATIC_FILES as readonly string[]).includes(
    urlPath
  );

  if (
    urlPath.length > MAX_PRECACHE_URL_LENGTH ||
    !urlPath.startsWith("/") ||
    urlPath.includes("?") ||
    urlPath.includes("#") ||
    urlPath.includes("\\") ||
    segments.some(segment => segment === "." || segment === "..") ||
    (!isShellStaticFile && !isShellRootFile)
  ) {
    throw new Error(`Invalid build precache URL: ${urlPath}`);
  }
}

export function renderOfflineWorker(
  template: string,
  urlPaths: readonly string[],
  buildId: string
): string {
  if (!/^[a-f0-9]{16}$/.test(buildId)) {
    throw new Error("Offline worker build ID must be 16 lowercase hex digits");
  }

  const uniquePaths = [...new Set(urlPaths)].sort();
  if (uniquePaths.length > MAX_BUILD_PRECACHE_ENTRIES) {
    throw new Error(
      `Offline worker precache exceeds ${MAX_BUILD_PRECACHE_ENTRIES} entries`
    );
  }
  for (const urlPath of uniquePaths) {
    validatePrecacheUrl(urlPath);
  }

  const renderedPaths = uniquePaths
    .map(urlPath => `  ${JSON.stringify(urlPath)}`)
    .join(",\n");
  const withPaths = replaceExactlyOnce(
    template,
    BUILD_PRECACHE_MARKER,
    renderedPaths
  );
  return replaceExactlyOnce(withPaths, BUILD_ID_TOKEN, `v-${buildId}`);
}

async function collectStaticDirectory(
  directory: string,
  urlPrefix: string,
  assets: BuildAsset[]
): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true });
  entries.sort((left, right) => left.name.localeCompare(right.name));

  for (const entry of entries) {
    const filePath = join(directory, entry.name);
    if (entry.isDirectory()) {
      await collectStaticDirectory(
        filePath,
        `${urlPrefix}/${entry.name}`,
        assets
      );
      continue;
    }
    if (!entry.isFile()) {
      throw new Error(`Unexpected non-file build asset: ${filePath}`);
    }
    const urlPath = `${urlPrefix}/${entry.name}`;
    validatePrecacheUrl(urlPath);
    assets.push({ filePath, urlPath });
  }
}

/**
 * Lists every shell resource the production build ships, using the same
 * allowlist as the offline worker. Assets and icons are enumerated from disk
 * so the precache tracks the output instead of whatever the shell HTML
 * happens to reference.
 */
export async function collectShellPrecache(
  distRoot: string
): Promise<BuildAsset[]> {
  const assets: BuildAsset[] = [];
  await collectStaticDirectory(resolve(distRoot, "assets"), "/assets", assets);

  const iconsRoot = resolve(distRoot, "icons");
  let hasIcons = false;
  try {
    hasIcons = (await stat(iconsRoot)).isDirectory();
  } catch (error) {
    const notFound =
      error instanceof Error && "code" in error && error.code === "ENOENT";
    if (!notFound) {
      throw error;
    }
  }
  if (hasIcons) {
    await collectStaticDirectory(iconsRoot, "/icons", assets);
  }

  const rootEntries = await readdir(distRoot, { withFileTypes: true });
  for (const urlPath of SHELL_STATIC_FILES) {
    const name = urlPath.slice(1);
    const entry = rootEntries.find(candidate => candidate.name === name);
    if (!entry) {
      continue;
    }
    if (!entry.isFile()) {
      throw new Error(`Unexpected non-file build asset: ${name}`);
    }
    validatePrecacheUrl(urlPath);
    assets.push({ filePath: join(distRoot, name), urlPath });
  }

  assets.sort((left, right) => left.urlPath.localeCompare(right.urlPath));
  if (assets.length === 0) {
    throw new Error("Production build contains no precacheable assets");
  }
  return assets;
}

async function buildId(
  indexPath: string,
  assets: readonly BuildAsset[]
): Promise<string> {
  const hash = createHash("sha256");
  hash.update(await readFile(indexPath));
  for (const asset of assets) {
    hash.update("\0");
    hash.update(asset.urlPath);
    hash.update("\0");
    hash.update(await readFile(asset.filePath));
  }
  return hash.digest("hex").slice(0, 16);
}

export async function finalizeOfflineWorker(
  appRoot = resolve(import.meta.dir, "..")
): Promise<void> {
  const distRoot = resolve(appRoot, "dist/spa");
  const catalog = resolve(distRoot, "assets/catalog");
  // Even a build without demos must answer the catalog request offline.
  await mkdir(catalog, { recursive: true });
  try {
    await writeFile(join(catalog, "index.json"), "[]\n", { flag: "wx" });
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST"))
      throw error;
  }
  const assets = await collectShellPrecache(distRoot);

  const template = await readFile(resolve(appRoot, "public/sw.js"), "utf8");
  const rendered = renderOfflineWorker(
    template,
    assets.map(asset => asset.urlPath),
    await buildId(resolve(distRoot, "index.html"), assets)
  );
  await writeFile(resolve(distRoot, "sw.js"), rendered, "utf8");
}

if (import.meta.main) {
  await finalizeOfflineWorker();
}
