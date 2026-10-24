import { createHash } from "node:crypto";
import {
  access,
  copyFile,
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile
} from "node:fs/promises";
import { isBuiltin } from "node:module";
import { arch, platform, release, tmpdir } from "node:os";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep
} from "node:path";
import { fileURLToPath } from "node:url";

const EXPECTED_PACKAGE_NAME = "@meshwork/package-format";
const EXPECTED_PACKAGE_VERSION = "0.1.0";
const EXPECTED_COORDINATE = "@fixture/rules-only-game@0.2.0";
const EXPECTED_PAYLOAD_FILES = ["game/config.json"] as const;
const SHA256_PATTERN = /^sha256:[0-9a-f]{64}$/;
const COMMAND_TIMEOUT_MS = 120_000;
const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(scriptDirectory, "..");
const fixtureRoot = join(repositoryRoot, "experiments/g7-out-of-tree-fixture");
const authorRoot = join(fixtureRoot, "author");
const temporaryRoots: string[] = [];

interface Arguments {
  readonly tarball: string;
  readonly output: string;
  readonly keepTemp: boolean;
}

interface CommandResult {
  readonly argv: readonly string[];
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

interface CliIdentity {
  readonly archiveDigest: string;
  readonly packageDigest: string;
  readonly coordinate: string;
  readonly files?: readonly string[];
  readonly raw: Record<string, unknown>;
}

interface PackageInspection {
  readonly packageFiles: readonly string[];
  readonly nodeModulesFiles: readonly string[];
  readonly symlinks: readonly { path: string; target: string }[];
  readonly importSpecifiers: readonly { file: string; specifier: string }[];
  readonly fflateEntry: string;
  readonly packageMetadata: Record<string, unknown>;
}

interface PositiveProof {
  readonly root: string;
  readonly archivePath: string;
  readonly archiveBytes: Uint8Array;
  readonly packFirst: CliIdentity;
  readonly packSecond: CliIdentity;
  readonly validateFirst: CliIdentity;
  readonly validateSecond: CliIdentity;
  readonly api: CliIdentity;
  readonly archiveSha256: string;
  readonly resolvedFileList: readonly string[];
  readonly inspection: PackageInspection;
}

function fail(message: string): never {
  throw new Error(`G7 out-of-tree proof failed: ${message}`);
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) fail(message);
}

function parseArguments(argv: readonly string[]): Arguments {
  let tarball: string | undefined;
  let output: string | undefined;
  let keepTemp = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]!;
    if (argument === "--keep-temp") {
      keepTemp = true;
      continue;
    }
    const equals = argument.indexOf("=");
    const name = equals === -1 ? argument : argument.slice(0, equals);
    const inlineValue = equals === -1 ? undefined : argument.slice(equals + 1);
    if (name !== "--tarball" && name !== "--output")
      fail(
        `unknown argument ${JSON.stringify(argument)}; expected --tarball, --output, or --keep-temp`
      );
    const value = inlineValue ?? argv[++index];
    assert(value && !value.startsWith("--"), `${name} requires a path value`);
    if (name === "--tarball") tarball = value;
    else output = value;
  }
  assert(tarball, "missing required --tarball PATH");
  assert(output, "missing required --output DIRECTORY");
  return { tarball: resolve(tarball), output: resolve(output), keepTemp };
}

function cleanEnvironment(root: string): Record<string, string> {
  const environment: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== "NODE_PATH") environment[key] = value;
  }
  environment.BUN_INSTALL_CACHE_DIR = join(root, ".bun-cache");
  environment.BUN_INSTALL_GLOBAL_DIR = join(root, ".bun-global");
  return environment;
}

async function runCommand(
  argv: readonly string[],
  cwd: string,
  expected: "success" | "failure" = "success"
): Promise<CommandResult> {
  const child = Bun.spawn([...argv], {
    cwd,
    env: cleanEnvironment(cwd),
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe"
  });
  const stdoutPromise = new Response(child.stdout).text();
  const stderrPromise = new Response(child.stderr).text();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    child.kill();
  }, COMMAND_TIMEOUT_MS);
  const exitCode = await child.exited;
  clearTimeout(timeout);
  const [stdout, stderr] = await Promise.all([stdoutPromise, stderrPromise]);
  const rendered = argv.map(value => JSON.stringify(value)).join(" ");
  assert(
    !timedOut,
    `command timed out after ${COMMAND_TIMEOUT_MS} ms in ${cwd}: ${rendered}`
  );
  if (expected === "success" && exitCode !== 0)
    fail(
      `command exited ${exitCode} in ${cwd}: ${rendered}\nstdout:\n${stdout}\nstderr:\n${stderr}`
    );
  if (expected === "failure" && exitCode === 0)
    fail(
      `command unexpectedly succeeded in ${cwd}: ${rendered}\nstdout:\n${stdout}\nstderr:\n${stderr}`
    );
  return { argv, exitCode, stdout, stderr };
}

function parseJsonObject(text: string, label: string): Record<string, unknown> {
  const trimmed = text.trim();
  assert(trimmed.length > 0, `${label} emitted empty stdout instead of JSON`);
  try {
    const value: unknown = JSON.parse(trimmed);
    assert(
      value !== null && typeof value === "object" && !Array.isArray(value),
      `${label} JSON must be an object`
    );
    return value as Record<string, unknown>;
  } catch (error) {
    fail(
      `${label} emitted invalid JSON: ${error instanceof Error ? error.message : String(error)}; stdout=${JSON.stringify(trimmed)}`
    );
  }
}

function identityFromJson(
  raw: Record<string, unknown>,
  label: string
): CliIdentity {
  const archiveDigest = raw.archiveDigest;
  const packageDigest = raw.packageDigest;
  assert(
    typeof archiveDigest === "string" && SHA256_PATTERN.test(archiveDigest),
    `${label}.archiveDigest must be a lowercase sha256 digest`
  );
  assert(
    typeof packageDigest === "string" && SHA256_PATTERN.test(packageDigest),
    `${label}.packageDigest must be a lowercase sha256 digest`
  );
  const coordinate = raw.coordinate;
  assert(
    typeof coordinate === "string",
    `${label}.coordinate must be a string`
  );
  const files = Array.isArray(raw.files)
    ? raw.files.map((value, index) => {
        assert(
          typeof value === "string",
          `${label}.files[${index}] must be a string`
        );
        return value;
      })
    : undefined;
  return { archiveDigest, packageDigest, coordinate, files, raw };
}

function sha256(bytes: Uint8Array): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1)
    if (left[index] !== right[index]) return false;
  return true;
}

function pathIsInside(path: string, root: string): boolean {
  const child = relative(root, path);
  return (
    child === "" ||
    (!child.startsWith(`..${sep}`) && child !== ".." && !isAbsolute(child))
  );
}

async function listTree(root: string): Promise<string[]> {
  const files: string[] = [];
  async function visit(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => compareText(left.name, right.name));
    for (const entry of entries) {
      const absolute = join(directory, entry.name);
      const name = relative(root, absolute).split(sep).join("/");
      files.push(name + (entry.isDirectory() ? "/" : ""));
      if (entry.isDirectory()) await visit(absolute);
    }
  }
  await visit(root);
  return files;
}

async function assertFixtureDefinition(): Promise<Record<string, unknown>> {
  const descriptor = parseJsonObject(
    await readFile(join(fixtureRoot, "descriptor.json"), "utf8"),
    "fixture descriptor"
  );
  assert(
    descriptor.coordinate === EXPECTED_COORDINATE,
    `fixture descriptor coordinate must be ${EXPECTED_COORDINATE}`
  );
  assert(
    descriptor.authorRoot === "author",
    "fixture descriptor authorRoot must be author"
  );
  const fixturePackage = parseJsonObject(
    await readFile(join(fixtureRoot, "package.json"), "utf8"),
    "external package descriptor"
  );
  assert(fixturePackage.type === "module", "external package must be ESM");
  assert(
    !("workspaces" in fixturePackage),
    "external package must not declare workspaces"
  );
  assert(
    !("imports" in fixturePackage),
    "external package must not declare path aliases/import maps"
  );
  const dependencies = fixturePackage.dependencies as
    | Record<string, unknown>
    | undefined;
  assert(
    dependencies && Object.keys(dependencies).length === 1,
    "external package must have exactly one direct dependency"
  );
  assert(
    dependencies[EXPECTED_PACKAGE_NAME] === "file:./candidate.tgz",
    "external package must depend directly on file:./candidate.tgz only"
  );
  const authorFiles = (await listTree(authorRoot)).filter(
    path => !path.endsWith("/")
  );
  assert(
    JSON.stringify(authorFiles) ===
      JSON.stringify(["game/config.json", "nmesh.json"]),
    `fixture author files changed unexpectedly: ${authorFiles.join(", ")}`
  );
  const manifest = parseJsonObject(
    await readFile(join(authorRoot, "nmesh.json"), "utf8"),
    "author nmesh.json"
  );
  assert(
    !("files" in manifest),
    "author nmesh.json must omit the derived files field"
  );
  assert(
    !JSON.stringify(manifest).includes("workspace:"),
    "author nmesh.json must not contain workspace dependencies"
  );
  return descriptor;
}

async function createFreshRoot(
  tarball: string,
  label: string
): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `meshwork-g7-${label}-`));
  temporaryRoots.push(root);
  const resolvedRoot = await realpath(root);
  const resolvedRepository = await realpath(repositoryRoot);
  assert(
    !pathIsInside(resolvedRoot, resolvedRepository),
    `temporary root unexpectedly lives inside the monorepo: ${resolvedRoot}`
  );
  await copyFile(tarball, join(root, "candidate.tgz"));
  await copyFile(join(fixtureRoot, "package.json"), join(root, "package.json"));
  await cp(authorRoot, join(root, "fixture"), {
    recursive: true,
    errorOnExist: true
  });
  const initialFiles = (await listTree(root)).filter(
    path => !path.endsWith("/")
  );
  assert(
    JSON.stringify(initialFiles) ===
      JSON.stringify([
        "candidate.tgz",
        "fixture/game/config.json",
        "fixture/nmesh.json",
        "package.json"
      ]),
    `fresh root contains unexpected inputs before install: ${initialFiles.join(", ")}`
  );
  return root;
}

async function assertExists(path: string, message: string): Promise<void> {
  try {
    await access(path);
  } catch {
    fail(message);
  }
}

async function resolveRelativeImport(
  sourceFile: string,
  specifier: string
): Promise<string> {
  const base = resolve(dirname(sourceFile), specifier);
  const candidates = [
    base,
    `${base}.js`,
    `${base}.mjs`,
    `${base}.json`,
    join(base, "index.js")
  ];
  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      // Try the next ESM-compatible emitted path.
    }
  }
  fail(
    `relative import ${JSON.stringify(specifier)} from ${sourceFile} does not resolve inside the installed package`
  );
}

async function findPackageMetadata(
  entry: string,
  boundary: string,
  expectedName: string
): Promise<Record<string, unknown>> {
  let directory = dirname(entry);
  while (pathIsInside(directory, boundary)) {
    const manifestPath = join(directory, "package.json");
    try {
      const metadata = parseJsonObject(
        await readFile(manifestPath, "utf8"),
        `${expectedName} package.json`
      );
      if (metadata.name === expectedName) return metadata;
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.startsWith("G7 out-of-tree proof failed:")
      )
        throw error;
    }
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  fail(
    `could not locate ${expectedName} package.json above resolved entry ${entry}`
  );
}

async function inspectInstalledPackage(
  root: string
): Promise<PackageInspection> {
  const packageRoot = join(root, "node_modules/@meshwork/package-format");
  const packageRootStat = await lstat(packageRoot);
  assert(
    !packageRootStat.isSymbolicLink(),
    "installed candidate package root must not be a symlink to a source checkout or cache"
  );
  const resolvedPackageRoot = await realpath(packageRoot);
  assert(
    pathIsInside(resolvedPackageRoot, root),
    `installed candidate resolves outside the fresh root: ${resolvedPackageRoot}`
  );
  const metadata = parseJsonObject(
    await readFile(join(packageRoot, "package.json"), "utf8"),
    "installed candidate package.json"
  );
  assert(
    metadata.name === EXPECTED_PACKAGE_NAME,
    `installed package name must be ${EXPECTED_PACKAGE_NAME}`
  );
  assert(
    metadata.version === EXPECTED_PACKAGE_VERSION,
    `installed package version must be ${EXPECTED_PACKAGE_VERSION}`
  );
  assert(metadata.type === "module", "installed package must be ESM");
  const dependencies = metadata.dependencies as
    | Record<string, unknown>
    | undefined;
  assert(
    dependencies &&
      Object.keys(dependencies).length === 1 &&
      dependencies.fflate === "0.8.2",
    "candidate runtime dependencies must be exactly fflate@0.8.2"
  );
  for (const section of [
    "dependencies",
    "optionalDependencies",
    "peerDependencies",
    "devDependencies"
  ]) {
    const declared = metadata[section];
    if (declared === undefined) continue;
    assert(
      declared !== null &&
        typeof declared === "object" &&
        !Array.isArray(declared),
      `candidate ${section} must be an object`
    );
    for (const [name, value] of Object.entries(
      declared as Record<string, unknown>
    )) {
      assert(
        typeof value === "string",
        `candidate ${section}.${name} must be a string`
      );
      assert(
        !value.startsWith("workspace:") && !value.startsWith("file:"),
        `candidate ${section}.${name} must not use workspace or file dependency resolution`
      );
      assert(
        name !== "@meshwork/core" && name !== "@meshwork/platform-web",
        `candidate ${section} must not declare monorepo sibling ${name}`
      );
    }
  }
  const exportsField = metadata.exports as Record<string, unknown> | undefined;
  assert(
    exportsField &&
      Object.keys(exportsField).length === 1 &&
      "." in exportsField,
    "candidate must export only the package root"
  );
  const bin = metadata.bin as Record<string, unknown> | undefined;
  assert(
    bin &&
      Object.keys(bin).length === 1 &&
      bin["meshwork-nmesh"] === "./dist/cli.js",
    "candidate must expose only meshwork-nmesh at ./dist/cli.js"
  );
  const packageFiles = await listTree(packageRoot);
  const topLevel = [
    ...new Set(packageFiles.map(path => path.replace(/\/$/, "").split("/")[0]))
  ].sort();
  assert(
    JSON.stringify(topLevel) ===
      JSON.stringify(["LICENSE", "README.md", "dist", "package.json"]),
    `installed tarball has unexpected top-level surface: ${topLevel.join(", ")}`
  );
  assert(
    packageFiles.some(path => path === "dist/index.js"),
    "installed tarball is missing dist/index.js"
  );
  assert(
    packageFiles.some(path => path === "dist/index.d.ts"),
    "installed tarball is missing dist/index.d.ts"
  );
  assert(
    packageFiles.some(path => path === "dist/cli.js"),
    "installed tarball is missing dist/cli.js"
  );
  assert(
    !packageFiles.some(path => path === "src/" || path.startsWith("src/")),
    "installed tarball must not expose source files"
  );

  const nodeModulesRoot = join(root, "node_modules");
  const nodeModulesFiles = await listTree(nodeModulesRoot);
  const symlinks: { path: string; target: string }[] = [];
  async function inspectRealpaths(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const absolute = join(directory, entry.name);
      const relativePath = relative(nodeModulesRoot, absolute)
        .split(sep)
        .join("/");
      const stat = await lstat(absolute);
      const resolved = await realpath(absolute);
      assert(
        pathIsInside(resolved, root),
        `node_modules path escapes the fresh root: ${relativePath} -> ${resolved}`
      );
      if (stat.isSymbolicLink())
        symlinks.push({
          path: relativePath,
          target: relative(root, resolved).split(sep).join("/")
        });
      else if (stat.isDirectory()) await inspectRealpaths(absolute);
    }
  }
  await inspectRealpaths(nodeModulesRoot);

  const importSpecifiers: { file: string; specifier: string }[] = [];
  const transpiler = new Bun.Transpiler({ loader: "js" });
  for (const packagedPath of packageFiles) {
    if (packagedPath.endsWith("/") || !packagedPath.endsWith(".js")) continue;
    const absolute = join(packageRoot, packagedPath);
    const scan = transpiler.scan(await readFile(absolute, "utf8"));
    for (const imported of scan.imports) {
      const specifier = imported.path;
      importSpecifiers.push({ file: packagedPath, specifier });
      if (specifier.startsWith(".") || specifier.startsWith("/")) {
        assert(
          !isAbsolute(specifier),
          `absolute import in ${packagedPath}: ${specifier}`
        );
        const target = await resolveRelativeImport(absolute, specifier);
        const resolvedTarget = await realpath(target);
        assert(
          pathIsInside(resolvedTarget, resolvedPackageRoot),
          `relative import escapes installed package in ${packagedPath}: ${specifier}`
        );
      } else {
        assert(
          isBuiltin(specifier) ||
            specifier.startsWith("node:") ||
            specifier.startsWith("bun:") ||
            specifier === "fflate",
          `undeclared or monorepo import in ${packagedPath}: ${specifier}`
        );
      }
    }
  }
  importSpecifiers.sort((left, right) =>
    compareText(
      `${left.file}\0${left.specifier}`,
      `${right.file}\0${right.specifier}`
    )
  );

  for (const packagedPath of packageFiles.filter(path =>
    path.endsWith(".map")
  )) {
    const map = parseJsonObject(
      await readFile(join(packageRoot, packagedPath), "utf8"),
      `source map ${packagedPath}`
    );
    assert(
      Array.isArray(map.sources),
      `source map ${packagedPath} must contain sources`
    );
    for (const source of map.sources) {
      assert(
        typeof source === "string" && !isAbsolute(source),
        `source map ${packagedPath} contains an absolute source path`
      );
      const lexicalTarget = resolve(
        dirname(join(packageRoot, packagedPath)),
        source
      );
      assert(
        pathIsInside(lexicalTarget, packageRoot),
        `source map ${packagedPath} points outside the installed tarball: ${source}`
      );
    }
  }

  const fflateEntry = Bun.resolveSync("fflate", packageRoot);
  const resolvedFflate = await realpath(fflateEntry);
  assert(
    pathIsInside(resolvedFflate, root),
    `fflate resolves outside the fresh root: ${resolvedFflate}`
  );
  const fflateMetadata = await findPackageMetadata(
    resolvedFflate,
    root,
    "fflate"
  );
  assert(
    fflateMetadata.version === "0.8.2",
    "resolved fflate runtime must be version 0.8.2"
  );
  return {
    packageFiles,
    nodeModulesFiles,
    symlinks: symlinks.sort((left, right) =>
      compareText(left.path, right.path)
    ),
    importSpecifiers,
    fflateEntry: relative(root, resolvedFflate).split(sep).join("/"),
    packageMetadata: metadata
  };
}

function assertSameIdentity(
  values: readonly [string, CliIdentity][],
  expectedArchiveDigest: string
): void {
  const packageDigests = new Set(
    values.map(([, value]) => value.packageDigest)
  );
  const archiveDigests = new Set(
    values.map(([, value]) => value.archiveDigest)
  );
  assert(
    packageDigests.size === 1,
    `package digest disagreement: ${values.map(([label, value]) => `${label}=${value.packageDigest}`).join(", ")}`
  );
  assert(
    archiveDigests.size === 1,
    `archive digest disagreement: ${values.map(([label, value]) => `${label}=${value.archiveDigest}`).join(", ")}`
  );
  assert(
    archiveDigests.has(expectedArchiveDigest),
    `archive digest does not equal SHA-256 of exact archive bytes: expected ${expectedArchiveDigest}`
  );
  assert(
    !packageDigests.has(expectedArchiveDigest),
    "logical package digest must remain distinct from the exact archive digest"
  );
  for (const [label, value] of values)
    assert(
      value.coordinate === EXPECTED_COORDINATE,
      `${label}.coordinate must be ${EXPECTED_COORDINATE}`
    );
}

async function runPositiveProof(
  tarball: string,
  label: string
): Promise<PositiveProof> {
  const root = await createFreshRoot(tarball, label);
  await runCommand(["bun", "install"], root);
  await assertExists(
    join(root, "bun.lock"),
    `initial install in ${root} did not create bun.lock`
  );
  await rm(join(root, "node_modules"), { recursive: true, force: true });
  let nodeModulesStillExists = true;
  try {
    await access(join(root, "node_modules"));
  } catch {
    nodeModulesStillExists = false;
  }
  assert(
    !nodeModulesStillExists,
    `node_modules deletion did not take effect in ${root}`
  );
  await runCommand(["bun", "install", "--frozen-lockfile"], root);
  const inspection = await inspectInstalledPackage(root);
  await mkdir(join(root, "out-a"));
  await mkdir(join(root, "out-b"));
  const firstArchive = join(root, "out-a/rules-only-game.nmesh");
  const secondArchive = join(root, "out-b/rules-only-game.nmesh");
  const packFirstCommand = await runCommand(
    [
      "bun",
      "run",
      "meshwork-nmesh",
      "--",
      "pack",
      "fixture",
      "--output",
      firstArchive,
      "--json"
    ],
    root
  );
  const packSecondCommand = await runCommand(
    [
      "bun",
      "run",
      "meshwork-nmesh",
      "--",
      "pack",
      "fixture",
      "--output",
      secondArchive,
      "--json"
    ],
    root
  );
  const validateFirstCommand = await runCommand(
    ["bun", "run", "meshwork-nmesh", "--", "validate", firstArchive, "--json"],
    root
  );
  const validateSecondCommand = await runCommand(
    ["bun", "run", "meshwork-nmesh", "--", "validate", secondArchive, "--json"],
    root
  );
  const packFirst = identityFromJson(
    parseJsonObject(packFirstCommand.stdout, `${label} first CLI pack`),
    `${label} first CLI pack`
  );
  const packSecond = identityFromJson(
    parseJsonObject(packSecondCommand.stdout, `${label} second CLI pack`),
    `${label} second CLI pack`
  );
  const validateFirst = identityFromJson(
    parseJsonObject(validateFirstCommand.stdout, `${label} first CLI validate`),
    `${label} first CLI validate`
  );
  const validateSecond = identityFromJson(
    parseJsonObject(
      validateSecondCommand.stdout,
      `${label} second CLI validate`
    ),
    `${label} second CLI validate`
  );
  const [archiveBytes, secondBytes] = await Promise.all([
    readFile(firstArchive),
    readFile(secondArchive)
  ]);
  assert(
    bytesEqual(archiveBytes, secondBytes),
    `${label} CLI pack outputs are not byte-identical`
  );
  const archiveSha256 = sha256(archiveBytes);
  for (const [commandLabel, identity] of [
    ["first CLI pack", packFirst],
    ["second CLI pack", packSecond],
    ["first CLI validate", validateFirst],
    ["second CLI validate", validateSecond]
  ] as const) {
    assert(
      identity.raw.kind === "game",
      `${label} ${commandLabel}.kind must be game`
    );
    assert(
      identity.raw.byteCount === archiveBytes.byteLength,
      `${label} ${commandLabel}.byteCount must equal exact archive length ${archiveBytes.byteLength}`
    );
    assert(
      typeof identity.raw.outputPath === "string" &&
        identity.raw.outputPath.length > 0,
      `${label} ${commandLabel}.outputPath must be a non-empty string`
    );
  }
  const apiSource = [
    'import { readFile } from "node:fs/promises";',
    `import { validateNmeshArchive } from ${JSON.stringify(EXPECTED_PACKAGE_NAME)};`,
    `const result = await validateNmeshArchive(new Uint8Array(await readFile(${JSON.stringify(firstArchive)})));`,
    "const coordinate = `${result.manifest.package.id}@${result.manifest.package.version}`;",
    "console.log(JSON.stringify({ coordinate, archiveDigest: result.archiveDigest, packageDigest: result.packageDigest, files: Object.keys(result.manifest.files).sort() }));"
  ].join("\n");
  const apiCommand = await runCommand(["bun", "--eval", apiSource], root);
  const api = identityFromJson(
    parseJsonObject(apiCommand.stdout, `${label} root API`),
    `${label} root API`
  );
  assert(
    api.files !== undefined,
    `${label} root API evidence must include manifest files`
  );
  assert(
    JSON.stringify(api.files) === JSON.stringify(EXPECTED_PAYLOAD_FILES),
    `${label} root API resolved file list must be ${EXPECTED_PAYLOAD_FILES.join(", ")}; got ${api.files.join(", ")}`
  );
  assertSameIdentity(
    [
      ["pack-a", packFirst],
      ["pack-b", packSecond],
      ["validate-a", validateFirst],
      ["validate-b", validateSecond],
      ["root-api", api]
    ],
    archiveSha256
  );
  return {
    root,
    archivePath: firstArchive,
    archiveBytes: new Uint8Array(archiveBytes),
    packFirst,
    packSecond,
    validateFirst,
    validateSecond,
    api,
    archiveSha256,
    resolvedFileList: api.files,
    inspection
  };
}

async function runIsolationProofs(
  tarball: string,
  installedRoot: string
): Promise<Record<string, unknown>> {
  const failures: Record<string, unknown> = {};
  for (const [name, specifier] of [
    ["undeclaredSubpath", "@meshwork/package-format/internal"],
    ["platformWeb", "@meshwork/platform-web"],
    ["core", "@meshwork/core"]
  ] as const) {
    const source = `await import(${JSON.stringify(specifier)});`;
    const result = await runCommand(
      ["bun", "--eval", source],
      installedRoot,
      "failure"
    );
    failures[name] = {
      specifier,
      exitCode: result.exitCode,
      stderr: result.stderr.trim()
    };
  }

  const workspaceRoot = await mkdtemp(
    join(tmpdir(), "meshwork-g7-negative-workspace-")
  );
  temporaryRoots.push(workspaceRoot);
  await copyFile(tarball, join(workspaceRoot, "candidate.tgz"));
  await writeFile(
    join(workspaceRoot, "package.json"),
    JSON.stringify(
      {
        name: "g7-negative-workspace",
        private: true,
        dependencies: { [EXPECTED_PACKAGE_NAME]: "workspace:*" }
      },
      null,
      2
    )
  );
  const workspaceResult = await runCommand(
    ["bun", "install"],
    workspaceRoot,
    "failure"
  );
  failures.workspaceDependency = {
    exitCode: workspaceResult.exitCode,
    stderr: workspaceResult.stderr.trim()
  };

  const fileRoot = await mkdtemp(join(tmpdir(), "meshwork-g7-negative-file-"));
  temporaryRoots.push(fileRoot);
  await copyFile(tarball, join(fileRoot, "candidate.tgz"));
  const forbiddenSpecifier = `file:${join(repositoryRoot, "experiments/package-format-candidate")}`;
  await writeFile(
    join(fileRoot, "package.json"),
    JSON.stringify(
      {
        name: "g7-negative-file",
        private: true,
        dependencies: { [EXPECTED_PACKAGE_NAME]: forbiddenSpecifier }
      },
      null,
      2
    )
  );
  const guardSource = [
    'import { readFile } from "node:fs/promises";',
    'const manifest = JSON.parse(await readFile("package.json", "utf8"));',
    `const expectedName = ${JSON.stringify(EXPECTED_PACKAGE_NAME)};`,
    "const entries = Object.entries(manifest.dependencies ?? {});",
    'if (entries.length !== 1 || entries[0][0] !== expectedName || entries[0][1] !== "file:./candidate.tgz") {',
    '  throw new Error("external proof rejects workspace and monorepo file dependency specifiers before install");',
    "}"
  ].join("\n");
  const fileResult = await runCommand(
    ["bun", "--eval", guardSource],
    fileRoot,
    "failure"
  );
  assert(
    fileResult.stderr.includes(
      "rejects workspace and monorepo file dependency specifiers"
    ),
    "explicit monorepo file dependency guard failed for an unrelated reason"
  );
  failures.monorepoFileDependency = {
    specifier: forbiddenSpecifier,
    exitCode: fileResult.exitCode,
    stderr: fileResult.stderr.trim()
  };
  return { failures };
}

function compactProof(proof: PositiveProof): Record<string, unknown> {
  return {
    tempRoot: proof.root,
    archiveDigest: proof.archiveSha256,
    packageDigest: proof.api.packageDigest,
    resolvedFileList: proof.resolvedFileList,
    cli: {
      packFirst: proof.packFirst.raw,
      packSecond: proof.packSecond.raw,
      validateFirst: proof.validateFirst.raw,
      validateSecond: proof.validateSecond.raw
    },
    api: proof.api.raw,
    installedTarballSurface: proof.inspection.packageFiles,
    installedNodeModulesSurface: proof.inspection.nodeModulesFiles,
    symlinks: proof.inspection.symlinks,
    importSpecifiers: proof.inspection.importSpecifiers,
    fflateEntry: proof.inspection.fflateEntry,
    packageMetadata: proof.inspection.packageMetadata
  };
}

const arguments_ = parseArguments(Bun.argv.slice(2));
try {
  await assertExists(
    arguments_.tarball,
    `tarball does not exist: ${arguments_.tarball}`
  );
  const tarballStat = await lstat(arguments_.tarball);
  assert(
    tarballStat.isFile(),
    `--tarball must name a regular file: ${arguments_.tarball}`
  );
  assert(
    basename(arguments_.tarball).endsWith(".tgz"),
    `--tarball must name a .tgz file: ${arguments_.tarball}`
  );
  const descriptor = await assertFixtureDefinition();
  const tarballBytes = await readFile(arguments_.tarball);
  const tarballDigest = sha256(tarballBytes);

  const first = await runPositiveProof(arguments_.tarball, "positive-a");
  const isolation = await runIsolationProofs(arguments_.tarball, first.root);
  const second = await runPositiveProof(arguments_.tarball, "positive-b");
  assert(
    first.archiveBytes.length === second.archiveBytes.length,
    `fresh-root archive lengths differ: ${first.archiveBytes.length} versus ${second.archiveBytes.length}`
  );
  assert(
    bytesEqual(first.archiveBytes, second.archiveBytes),
    "positive proofs in separate fresh roots produced different archive bytes"
  );
  assert(
    first.api.packageDigest === second.api.packageDigest,
    `fresh-root package digests differ: ${first.api.packageDigest} versus ${second.api.packageDigest}`
  );
  assert(
    first.archiveSha256 === second.archiveSha256,
    `fresh-root archive digests differ: ${first.archiveSha256} versus ${second.archiveSha256}`
  );
  assert(
    JSON.stringify(first.resolvedFileList) ===
      JSON.stringify(second.resolvedFileList),
    "fresh-root resolved file lists differ"
  );

  const evidence = {
    schemaVersion: 1,
    result: "pass",
    runtime: {
      bun: Bun.version,
      nodeCompatibility: process.version,
      platform: platform(),
      architecture: arch(),
      osRelease: release()
    },
    input: {
      tarballName: basename(arguments_.tarball),
      tarballBytes: tarballBytes.byteLength,
      tarballDigest,
      packageName: EXPECTED_PACKAGE_NAME,
      packageVersion: EXPECTED_PACKAGE_VERSION,
      fixture: descriptor
    },
    identities: {
      coordinate: EXPECTED_COORDINATE,
      archiveBytes: first.archiveBytes.byteLength,
      archiveDigest: first.archiveSha256,
      packageDigest: first.api.packageDigest,
      resolvedFileList: first.resolvedFileList
    },
    positiveProofs: [compactProof(first), compactProof(second)],
    isolationFailures: isolation.failures,
    keptTemporaryRoots: arguments_.keepTemp ? temporaryRoots : []
  };

  await mkdir(arguments_.output, { recursive: true });
  const archiveOutput = join(arguments_.output, "rules-only-game.nmesh");
  const evidenceOutput = join(arguments_.output, "evidence.json");
  await writeFile(archiveOutput, first.archiveBytes);
  await writeFile(evidenceOutput, `${JSON.stringify(evidence, null, 2)}\n`);
  const copiedArchive = await readFile(archiveOutput);
  assert(
    sha256(copiedArchive) === first.archiveSha256,
    `copied output archive digest changed at ${archiveOutput}`
  );
  const copiedEvidence = parseJsonObject(
    await readFile(evidenceOutput, "utf8"),
    "copied evidence.json"
  );
  assert(
    copiedEvidence.result === "pass",
    `copied evidence is not a passing proof at ${evidenceOutput}`
  );
  process.stdout.write(
    `${JSON.stringify({ archive: archiveOutput, evidence: evidenceOutput, archiveDigest: first.archiveSha256, packageDigest: first.api.packageDigest, tarballDigest, resolvedFileList: first.resolvedFileList, temporaryRoots: arguments_.keepTemp ? temporaryRoots : [] }, null, 2)}\n`
  );
} finally {
  if (!arguments_.keepTemp) {
    for (const root of temporaryRoots.reverse())
      await rm(root, { recursive: true, force: true });
  }
}
