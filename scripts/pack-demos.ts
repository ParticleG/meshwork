import {
  NMESH_MANIFEST_MAX_BYTES,
  packNmesh,
  parseStrictJson,
  type NmeshAuthorManifest
} from "@meshwork/package-format";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const repositoryRoot = join(import.meta.dir, "..");
const demoRoot = join(repositoryRoot, "demos");
export const catalogRoot = join(
  repositoryRoot,
  "apps/platform-web/public/assets/catalog"
);
const safeArchiveFilename = /^[a-z0-9][a-z0-9._-]*\.nmesh$/;

export function archiveFilename(id: string, version: string): string {
  const filename = `${id.replace(/^@/, "").replace("/", ".")}--${version}.nmesh`;
  if (!safeArchiveFilename.test(filename))
    throw new Error(`Unsafe catalog filename for ${id}@${version}`);
  return filename;
}

async function authoredFiles(
  directory: string,
  entry: NmeshAuthorManifest["entry"],
  dependencies: NmeshAuthorManifest["dependencies"]
): Promise<Record<string, Uint8Array>> {
  const files: Record<string, Uint8Array> = Object.create(null);
  async function collect(relativeDirectory = ""): Promise<void> {
    const names = await readdir(join(directory, relativeDirectory), {
      withFileTypes: true
    });
    for (const file of names) {
      const path = relativeDirectory
        ? `${relativeDirectory}/${file.name}`
        : file.name;
      if (
        file.name.startsWith(".") ||
        file.name === "node_modules" ||
        ["src", "test", "tests", "dist"].includes(path) ||
        path === "nmesh.json" ||
        /^(?:tsconfig(?:\..+)?|package)\.json$/.test(path) ||
        /\.(?:test|spec)\.[cm]?js$/.test(path)
      )
        continue;
      if (file.isDirectory()) await collect(path);
      else if (/\.(?:js|wasm|json|png|webp)$/.test(path)) {
        if (!file.isFile())
          throw new Error(`Not a regular payload: ${join(directory, path)}`);
        files[path] = await readFile(join(directory, path));
      }
    }
  }
  await collect();

  if (entry === "main.js" && !Object.hasOwn(files, entry)) {
    const source = join(directory, "src/main.ts");
    const build = await Bun.build({
      entrypoints: [source],
      target: "browser",
      format: "esm",
      root: repositoryRoot,
      // Per-demo test configs map guest aliases to source. Keep them external,
      // like the settings module the host provides to every package.
      tsconfig: join(repositoryRoot, "tsconfig.json"),
      external: [...Object.keys(dependencies), "meshwork:settings"]
    });
    const [output] = build.outputs;
    if (build.outputs.length !== 1 || !output || output.kind !== "entry-point")
      throw new Error(`Expected one JavaScript entry from ${source}`);
    files[entry] = new Uint8Array(await output.arrayBuffer());
  }
  return files;
}

async function main(): Promise<void> {
  const archives = new Map<string, Uint8Array>();
  const coordinates = new Set<string>();
  const edges: { from: string; to: string }[] = [];
  const directories = await readdir(demoRoot, { withFileTypes: true });
  for (const directory of directories) {
    if (!directory.isDirectory()) continue;
    const source = join(demoRoot, directory.name);
    const descriptor = join(source, "nmesh.json");
    const descriptorFile = Bun.file(descriptor);
    if (!(await descriptorFile.exists())) continue;
    const manifest = parseStrictJson(await descriptorFile.bytes(), {
      maxBytes: NMESH_MANIFEST_MAX_BYTES
    }) as unknown as NmeshAuthorManifest;
    const files = await authoredFiles(
      source,
      manifest.entry,
      manifest.dependencies
    );
    const { bytes, manifest: packed } = await packNmesh({ manifest, files });
    const { id, version } = packed.package;
    const coordinate = `${id}@${version}`;
    const filename = archiveFilename(id, version);
    if (archives.has(filename))
      throw new Error(`Duplicate catalog filename: ${filename}`);
    archives.set(filename, bytes);
    coordinates.add(coordinate);
    for (const dependency of Object.values(packed.dependencies))
      edges.push({
        from: coordinate,
        to: `${dependency.id}@${dependency.version}`
      });
  }
  if (archives.size === 0)
    throw new Error(`No demo manifests found in ${demoRoot}`);
  for (const edge of edges) {
    if (!coordinates.has(edge.to))
      throw new Error(
        `${edge.from} depends on missing catalog package ${edge.to}`
      );
  }

  await mkdir(catalogRoot, { recursive: true });
  const indexPath = join(catalogRoot, "index.json");
  const existing = await readdir(catalogRoot, { withFileTypes: true });
  const index = existing.find(entry => entry.name === "index.json");
  if (index && !index.isFile())
    throw new Error(`Not a regular catalog index: ${indexPath}`);
  const previous: unknown = index ? await Bun.file(indexPath).json() : [];
  if (
    !Array.isArray(previous) ||
    previous.some(
      entry => typeof entry !== "string" || !safeArchiveFilename.test(entry)
    )
  )
    throw new Error(`Invalid generated catalog index: ${indexPath}`);
  for (const entry of existing) {
    const bytes = archives.get(entry.name);
    if (!bytes) continue;
    if (
      !entry.isFile() ||
      (!previous.includes(entry.name) &&
        !(await readFile(join(catalogRoot, entry.name))).equals(bytes))
    )
      throw new Error(
        `Refusing to overwrite unmanaged catalog file ${entry.name}`
      );
  }

  const filenames = [...archives.keys()].sort();
  for (const filename of filenames)
    await writeFile(join(catalogRoot, filename), archives.get(filename)!);
  await writeFile(indexPath, `${JSON.stringify(filenames, null, 2)}\n`);
  console.log(`Packed ${filenames.length} packages in ${catalogRoot}`);
}

if (import.meta.main) await main();
