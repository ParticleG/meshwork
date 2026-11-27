import type { NmeshPackageCoordinate, ValidatedNmeshPackage } from "./types.js";

function coordinate({ id, version }: NmeshPackageCoordinate): string {
  return `${id}@${version}`;
}

function fail(message: string): never {
  throw new Error(`Cannot resolve nmesh packages: ${message}`);
}

interface Frame {
  readonly key: string;
  readonly pkg: ValidatedNmeshPackage;
  readonly imports: readonly string[];
  next: number;
}

export function resolvePackages(
  root: ValidatedNmeshPackage,
  installed: readonly ValidatedNmeshPackage[]
): ValidatedNmeshPackage[] {
  const packages = new Map<string, ValidatedNmeshPackage>();
  for (const pkg of installed) {
    const key = coordinate(pkg.manifest.package);
    if (packages.has(key)) fail(`duplicate installed coordinate ${key}`);
    packages.set(key, pkg);
  }
  const rootKey = coordinate(root.manifest.package);
  const installedRoot = packages.get(rootKey);
  if (
    installedRoot &&
    (installedRoot.archiveDigest !== root.archiveDigest ||
      installedRoot.packageDigest !== root.packageDigest)
  )
    fail(`different content for installed coordinate ${rootKey}`);
  packages.set(rootKey, root);

  const resolved: ValidatedNmeshPackage[] = [];
  const stack: Frame[] = [];
  const states = new Map<string, "visiting" | "resolved">();
  function visit(key: string, pkg: ValidatedNmeshPackage): void {
    states.set(key, "visiting");
    stack.push({
      key,
      pkg,
      imports: Object.keys(pkg.manifest.dependencies).sort(),
      next: 0
    });
  }
  visit(rootKey, root);
  for (let current = stack.at(-1); current; current = stack.at(-1)) {
    const specifier = current.imports[current.next++];
    if (specifier === undefined) {
      states.set(current.key, "resolved");
      resolved.push(current.pkg);
      stack.pop();
      continue;
    }

    const key = coordinate(current.pkg.manifest.dependencies[specifier]!);
    const target = packages.get(key);
    if (!target)
      fail(`missing ${key} imported as ${specifier} by ${current.key}`);
    const state = states.get(key);
    if (state === "resolved") continue;
    if (state === "visiting") {
      const first = stack.findIndex(frame => frame.key === key);
      const cycle = stack.slice(first).map(frame => frame.key);
      cycle.push(key);
      fail(`dependency cycle: ${cycle.join(" -> ")}`);
    }
    visit(key, target);
  }
  return resolved;
}
