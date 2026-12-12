import { coordinate, type EnginePackage } from "./protocol";

/**
 * Reserved import that resolves, per importing JS package, to that package's
 * own settings. A manifest can never declare it as a dependency alias.
 */
export const SETTINGS_SPECIFIER = "meshwork:settings";

export type ModuleType = "js" | "json" | "wasm";

export function moduleType(path: string): ModuleType | undefined {
  if (path.endsWith(".js")) return "js";
  if (path.endsWith(".json")) return "json";
  if (path.endsWith(".wasm")) return "wasm";
  return undefined;
}

export interface ModulePackage {
  readonly coordinate: string;
  readonly manifest: EnginePackage["manifest"];
  readonly files: ReadonlyMap<string, GuestModule>;
}

export interface GuestModule {
  readonly name: string;
  readonly owner: ModulePackage;
  readonly path: string;
  readonly type: ModuleType;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

export function isApplicationEntry(file: GuestModule): boolean {
  return (
    file.owner.manifest.package.kind === "application" &&
    file.path === file.owner.manifest.entry
  );
}

function relativePath(base: string, specifier: string): string | undefined {
  if (specifier.includes("\\") || specifier.includes(":")) return undefined;
  const parts = base.split("/");
  parts.pop();
  for (const part of specifier.split("/")) {
    if (part === ".") continue;
    if (part === "..") {
      if (parts.pop() === undefined) return undefined;
    } else {
      if (part === "") return undefined;
      parts.push(part);
    }
  }
  return parts.join("/");
}

export class ModuleGraph {
  readonly root: GuestModule;
  readonly files: ReadonlyMap<string, GuestModule>;
  /** Packages reachable from the root, keyed by coordinate. */
  readonly packages: ReadonlyMap<string, ModulePackage>;

  constructor(rows: readonly EnginePackage[], root: string) {
    const available = new Map<string, EnginePackage>();
    for (const row of rows) {
      const { id, version } = row.manifest.package;
      const key = coordinate(id, version);
      if (available.has(key))
        throw new Error(`Duplicate guest package: ${key}`);
      if (Object.hasOwn(row.manifest.dependencies, SETTINGS_SPECIFIER))
        throw new Error(
          `Reserved guest import ${SETTINGS_SPECIFIER} declared by ${key}`
        );
      available.set(key, row);
    }

    const files = new Map<string, GuestModule>();
    const packages = new Map<string, ModulePackage>();
    const visiting = new Set<string>();
    const visit = (key: string): ModulePackage => {
      if (visiting.has(key))
        throw new Error(`Cyclic guest package dependency: ${key}`);
      const existing = packages.get(key);
      if (existing) return existing;
      const row = available.get(key);
      if (!row) throw new Error(`Missing guest package: ${key}`);
      visiting.add(key);
      for (const { id, version } of Object.values(row.manifest.dependencies)) {
        visit(coordinate(id, version));
      }
      visiting.delete(key);
      const packageFiles = new Map<string, GuestModule>();
      const owner = {
        coordinate: key,
        manifest: row.manifest,
        files: packageFiles
      };
      for (const [path, bytes] of row.entries) {
        const type = moduleType(path);
        if (!type || packageFiles.has(path))
          throw new Error(`Invalid guest module: ${key}/${path}`);
        const name = `meshwork:${key}/${path}`;
        const file = { name, owner, path, type, bytes };
        packageFiles.set(path, file);
        files.set(name, file);
      }
      if (!packageFiles.has(row.manifest.entry))
        throw new Error(`Missing guest entry: ${key}`);
      packages.set(key, owner);
      return owner;
    };
    const main = visit(root);
    const entry = main.files.get(main.manifest.entry);
    if (!entry || !isApplicationEntry(entry))
      throw new Error("Guest root must be an application");
    this.root = entry;
    this.files = files;
    this.packages = packages;
  }

  resolve(base: GuestModule, specifier: string): GuestModule {
    if (specifier.length <= 1_024) {
      if (specifier.startsWith("./") || specifier.startsWith("../")) {
        const path = relativePath(base.path, specifier);
        const target =
          path === undefined ? undefined : base.owner.files.get(path);
        if (target) return target;
      } else if (Object.hasOwn(base.owner.manifest.dependencies, specifier)) {
        const dependency = base.owner.manifest.dependencies[specifier];
        const owner =
          dependency &&
          this.packages.get(coordinate(dependency.id, dependency.version));
        const target = owner?.files.get(owner.manifest.entry);
        if (target) return target;
      }
    }
    throw new Error(
      `Undeclared guest import ${JSON.stringify(specifier.slice(0, 240))} from ${base.name}`
    );
  }
}
