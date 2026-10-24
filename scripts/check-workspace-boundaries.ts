import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { builtinModules } from "node:module";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import ts from "typescript";

const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies"
] as const;
const REQUIRED_WORKSPACE_PATHS: Record<string, true> = {
  "apps/platform-web": true,
  "packages/core": true,
  "packages/package-format": true
};
const NODE_BUILTINS = new Set(
  builtinModules.map(module => module.replace(/^node:/, "").toLowerCase())
);
const FORBIDDEN_CORE_PACKAGES = [
  "vue",
  "@vue/",
  "quasar",
  "@quasar/",
  "pinia",
  "pixi.js",
  "@pixi/",
  "elysia",
  "pg",
  "postgres",
  "postgres.js",
  "pg-promise",
  "sqlite",
  "sqlite3",
  "better-sqlite3",
  "drizzle-orm",
  "@libsql/",
  "localforage",
  "idb",
  "idb-keyval",
  "@ionic/storage",
  "@capacitor/preferences",
  "fs-extra",
  "memfs",
  "execa",
  "ws",
  "undici",
  "node-fetch"
] as const;
const FORBIDDEN_RULESET_IMPORT_SEGMENT =
  /(?:^|[-_.])(?:vue|quasar|pinia|pixi(?:\.js)?|dom|adapters?|features?|platform|renderer|stores?|pages?|boot|network|storage|filesystem|fs|process|env|environment|clock|random(?:ness)?|server)(?:[-_.]|$)/;
const RULESET_AMBIENT_IDENTIFIERS: Record<string, true> = {
  require: true,
  Date: true,
  Math: true,
  crypto: true,
  performance: true,
  setTimeout: true,
  clearTimeout: true,
  setInterval: true,
  clearInterval: true,
  setImmediate: true,
  clearImmediate: true,
  queueMicrotask: true,
  requestAnimationFrame: true,
  cancelAnimationFrame: true,
  window: true,
  document: true,
  navigator: true,
  fetch: true,
  XMLHttpRequest: true,
  WebSocket: true,
  Worker: true,
  SharedWorker: true,
  localStorage: true,
  sessionStorage: true,
  indexedDB: true,
  process: true,
  Bun: true,
  globalThis: true,
  self: true
};
const CRYPTO_RANDOM_MEMBERS: Record<string, true> = {
  getRandomValues: true,
  randomUUID: true,
  subtle: true
};
const SOURCE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mts",
  ".cts",
  ".mjs",
  ".cjs"
]);
const IGNORED_DIRECTORIES = new Set([
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".git",
  ".quasar"
]);

export type BoundaryRule =
  | "duplicate-workspace-path"
  | "missing-workspace-path"
  | "undeclared-workspace-path"
  | "duplicate-package-name"
  | "missing-check-script"
  | "package-to-app-dependency"
  | "forbidden-core-import"
  | "forbidden-package-format-import"
  | "cross-workspace-relative-import"
  | "workspace-internal-import"
  | "ruleset-import"
  | "ruleset-internal-import"
  | "ruleset-ambient-authority";

export interface BoundaryViolation {
  rule: BoundaryRule;
  workspace: string;
  offending: string;
  message: string;
  file?: string;
}

export interface WorkspaceBoundaryReport {
  root: string;
  workspaces: string[];
  violations: BoundaryViolation[];
}

interface PackageManifest {
  name?: string;
  scripts?: Record<string, string>;
  workspaces?: string[] | { packages?: string[] };
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  exports?: unknown;
}

interface Workspace {
  relativePath: string;
  absolutePath: string;
  kind: "app" | "package";
  manifest: PackageManifest;
}

function readManifest(path: string): PackageManifest {
  return JSON.parse(readFileSync(path, "utf8")) as PackageManifest;
}

function normalizeWorkspacePath(path: string): string {
  const normalized = path
    .replaceAll("\\", "/")
    .replace(/^\.\//, "")
    .replace(/\/$/, "");
  return normalized || ".";
}

function declaredWorkspacePaths(manifest: PackageManifest): string[] {
  if (Array.isArray(manifest.workspaces)) return manifest.workspaces;
  return manifest.workspaces?.packages ?? [];
}

function matchesWorkspacePattern(path: string, pattern: string): boolean {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  const expression = escaped
    .replaceAll("**", "\u0000")
    .replaceAll("*", "[^/]*")
    .replaceAll("\u0000", ".*");
  return new RegExp(`^${expression}$`).test(path);
}

function discoverWorkspacePaths(root: string): string[] {
  const found: string[] = [];
  for (const category of ["apps", "packages"]) {
    const categoryRoot = join(root, category);
    if (!existsSync(categoryRoot)) continue;
    const visit = (directory: string): void => {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (!entry.isDirectory() || IGNORED_DIRECTORIES.has(entry.name))
          continue;
        const child = join(directory, entry.name);
        if (existsSync(join(child, "package.json"))) {
          found.push(normalizeWorkspacePath(relative(root, child)));
        } else {
          visit(child);
        }
      }
    };
    visit(categoryRoot);
  }
  return found.sort();
}

function workspaceKind(path: string): "app" | "package" | undefined {
  if (path === "apps" || path.startsWith("apps/")) return "app";
  if (path === "packages" || path.startsWith("packages/")) return "package";
  return undefined;
}

function isWithin(path: string, directory: string): boolean {
  const pathFromDirectory = relative(directory, path);
  return (
    pathFromDirectory === "" ||
    (!pathFromDirectory.startsWith(`..${sep}`) &&
      pathFromDirectory !== ".." &&
      !isAbsolute(pathFromDirectory))
  );
}

function sourceFileKind(path: string): ts.ScriptKind {
  if (path.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (path.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (path.endsWith(".js") || path.endsWith(".mjs") || path.endsWith(".cjs"))
    return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function staticModuleSpecifier(node: ts.Expression): string | undefined {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    return node.text;
  return undefined;
}

function collectModuleSpecifiers(path: string, source: string): string[] {
  const specifiers: string[] = [];
  const inspectScript = (script: string, suffix = path): void => {
    const sourceFile = ts.createSourceFile(
      suffix,
      script,
      ts.ScriptTarget.Latest,
      true,
      sourceFileKind(suffix)
    );
    const visit = (node: ts.Node): void => {
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier
      ) {
        const specifier = staticModuleSpecifier(node.moduleSpecifier);
        if (specifier !== undefined) specifiers.push(specifier);
      } else if (
        ts.isImportEqualsDeclaration(node) &&
        ts.isExternalModuleReference(node.moduleReference) &&
        node.moduleReference.expression
      ) {
        const specifier = staticModuleSpecifier(
          node.moduleReference.expression
        );
        if (specifier !== undefined) specifiers.push(specifier);
      } else if (
        ts.isImportTypeNode(node) &&
        ts.isLiteralTypeNode(node.argument)
      ) {
        const specifier = staticModuleSpecifier(node.argument.literal);
        if (specifier !== undefined) specifiers.push(specifier);
      } else if (ts.isCallExpression(node) && node.arguments.length === 1) {
        const isRequire =
          ts.isIdentifier(node.expression) &&
          node.expression.text === "require";
        const isImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
        if (isRequire || isImport) {
          const specifier = staticModuleSpecifier(node.arguments[0]!);
          if (specifier !== undefined) specifiers.push(specifier);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  };

  if (!path.endsWith(".vue")) {
    inspectScript(source);
    return specifiers;
  }
  const scriptPattern = /<script(?:\s[^>]*)?>([\s\S]*?)<\/script\s*>/gi;
  for (const match of source.matchAll(scriptPattern))
    inspectScript(match[1] ?? "", `${path}.ts`);
  return specifiers;
}

function walkSourceFiles(directory: string): string[] {
  const files: string[] = [];
  const visit = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!IGNORED_DIRECTORIES.has(entry.name))
          visit(join(current, entry.name));
        continue;
      }
      if (!entry.isFile()) continue;
      const extension = entry.name.slice(entry.name.lastIndexOf("."));
      if (SOURCE_EXTENSIONS.has(extension) || extension === ".vue")
        files.push(join(current, entry.name));
    }
  };
  visit(directory);
  return files.sort();
}

function packageAndSubpath(
  specifier: string,
  packageNames: Set<string>
): { packageName: string; subpath: string } | undefined {
  for (const packageName of packageNames) {
    if (specifier === packageName) return { packageName, subpath: "." };
    if (specifier.startsWith(`${packageName}/`))
      return {
        packageName,
        subpath: `./${specifier.slice(packageName.length + 1)}`
      };
  }
  return undefined;
}

function exportsSubpath(exportsField: unknown, subpath: string): boolean {
  if (exportsField === undefined || exportsField === null) return false;
  if (subpath === ".") {
    if (typeof exportsField === "string" || Array.isArray(exportsField))
      return true;
    if (typeof exportsField !== "object") return false;
    const keys = Object.keys(exportsField as object);
    return (
      !keys.some(key => key.startsWith(".")) ||
      Object.hasOwn(exportsField as object, ".")
    );
  }
  if (typeof exportsField !== "object" || Array.isArray(exportsField))
    return false;
  for (const key of Object.keys(exportsField as object)) {
    if (key === subpath) return true;
    if (!key.includes("*")) continue;
    const [prefix, suffix = ""] = key.split("*");
    if (subpath.startsWith(prefix!) && subpath.endsWith(suffix)) return true;
  }
  return false;
}

function matchesPackage(specifier: string, packageName: string): boolean {
  return packageName.endsWith("/")
    ? specifier.startsWith(packageName)
    : specifier === packageName || specifier.startsWith(`${packageName}/`);
}

function isForbiddenCoreImport(specifier: string): boolean {
  const lower = specifier.toLowerCase();
  if (lower.startsWith("node:") || lower.startsWith("bun:")) return true;
  const bareBuiltin = lower
    .split("/")
    .slice(0, lower.startsWith("@") ? 2 : 1)
    .join("/");
  if (NODE_BUILTINS.has(lower) || NODE_BUILTINS.has(bareBuiltin)) return true;
  if (FORBIDDEN_CORE_PACKAGES.some(name => matchesPackage(lower, name)))
    return true;
  return lower
    .split(/[\\/]/)
    .some(segment =>
      /^(?:adapter-?dom(?:-|$)|dom-adapter(?:-|$)|adapter-?(?:browser|database|filesystem|indexeddb|network|process|storage)(?:-|$)|database(?:-|$)|db(?:-|$)|filesystem(?:-|$)|network(?:-|$)|process(?:-|$)|storage(?:-|$)|server(?:-|$)|app(?:-|$))/.test(
        segment
      )
    );
}

function isNodeOrBunImport(specifier: string): boolean {
  const lower = specifier.toLowerCase();
  if (lower === "bun" || lower.startsWith("bun:") || lower.startsWith("node:"))
    return true;
  const bareBuiltin = lower
    .split("/")
    .slice(0, lower.startsWith("@") ? 2 : 1)
    .join("/");
  return NODE_BUILTINS.has(lower) || NODE_BUILTINS.has(bareBuiltin);
}

function packageFormatSourceKind(
  file: string,
  workspace: Workspace
): "cli" | "library" | undefined {
  const sourceRoot = join(workspace.absolutePath, "src");
  if (!isWithin(file, sourceRoot)) return undefined;
  const sourcePath = normalizeWorkspacePath(relative(sourceRoot, file));
  return sourcePath === "cli.ts" || sourcePath.startsWith("cli/")
    ? "cli"
    : "library";
}

function dependencyFileTarget(
  workspace: Workspace,
  specifier: string
): string | undefined {
  if (!specifier.startsWith("file:")) return undefined;
  return resolve(workspace.absolutePath, specifier.slice("file:".length));
}

function compilerOptionsFor(
  file: string,
  root: string,
  cache: Map<string, ts.CompilerOptions>
): ts.CompilerOptions {
  const configPath =
    ts.findConfigFile(dirname(file), ts.sys.fileExists) ??
    ts.findConfigFile(root, ts.sys.fileExists);
  if (!configPath) return {};
  const cached = cache.get(configPath);
  if (cached) return cached;
  const loaded = ts.readConfigFile(configPath, ts.sys.readFile);
  const options = loaded.error
    ? {}
    : ts.parseJsonConfigFileContent(loaded.config, ts.sys, dirname(configPath))
        .options;
  cache.set(configPath, options);
  return options;
}

function resolvedImportTarget(
  specifier: string,
  file: string,
  root: string,
  cache: Map<string, ts.CompilerOptions>
): string | undefined {
  const resolvedModule = ts.resolveModuleName(
    specifier,
    file,
    compilerOptionsFor(file, root, cache),
    ts.sys
  ).resolvedModule?.resolvedFileName;
  return (
    resolvedModule ?? (isAbsolute(specifier) ? resolve(specifier) : undefined)
  );
}

function internalRulesetTarget(
  target: string,
  sourceFile: string,
  appWorkspaces: Workspace[]
): { ruleset: string; target: string } | undefined {
  for (const app of appWorkspaces) {
    const rulesetsRoot = join(app.absolutePath, "src", "rulesets");
    if (!isWithin(target, rulesetsRoot) || target === rulesetsRoot) continue;
    const targetFromRulesets = relative(rulesetsRoot, target);
    const [ruleset, ...internalPath] = targetFromRulesets.split(sep);
    if (!ruleset || internalPath.length === 0) continue;
    const rulesetRoot = join(rulesetsRoot, ruleset);
    if (isWithin(sourceFile, rulesetRoot)) continue;
    if (internalPath.length === 1 && internalPath[0] === "index.ts") continue;
    return {
      ruleset,
      target: normalizeWorkspacePath(targetFromRulesets)
    };
  }
  return undefined;
}
function isRulesetImportSegmentForbidden(specifier: string): boolean {
  return specifier
    .toLowerCase()
    .split(/[\\/]/)
    .some(segment => FORBIDDEN_RULESET_IMPORT_SEGMENT.test(segment));
}

function isIdentifierReference(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (!parent) return true;
  if (
    (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
    (ts.isPropertyAssignment(parent) && parent.name === node) ||
    (ts.isMethodDeclaration(parent) && parent.name === node) ||
    (ts.isPropertyDeclaration(parent) && parent.name === node) ||
    (ts.isMethodSignature(parent) && parent.name === node) ||
    (ts.isPropertySignature(parent) && parent.name === node) ||
    (ts.isGetAccessorDeclaration(parent) && parent.name === node) ||
    (ts.isSetAccessorDeclaration(parent) && parent.name === node) ||
    (ts.isVariableDeclaration(parent) && parent.name === node) ||
    (ts.isBindingElement(parent) &&
      (parent.name === node || parent.propertyName === node)) ||
    (ts.isParameter(parent) && parent.name === node) ||
    (ts.isFunctionDeclaration(parent) && parent.name === node) ||
    (ts.isFunctionExpression(parent) && parent.name === node) ||
    (ts.isClassDeclaration(parent) && parent.name === node) ||
    (ts.isClassExpression(parent) && parent.name === node) ||
    (ts.isInterfaceDeclaration(parent) && parent.name === node) ||
    (ts.isTypeAliasDeclaration(parent) && parent.name === node) ||
    (ts.isEnumDeclaration(parent) && parent.name === node) ||
    (ts.isTypeParameterDeclaration(parent) && parent.name === node) ||
    ts.isImportClause(parent) ||
    ts.isImportSpecifier(parent) ||
    ts.isNamespaceImport(parent) ||
    ts.isExportSpecifier(parent) ||
    (ts.isQualifiedName(parent) && parent.right === node) ||
    (ts.isLabeledStatement(parent) && parent.label === node) ||
    ((ts.isBreakStatement(parent) || ts.isContinueStatement(parent)) &&
      parent.label === node)
  )
    return false;
  return true;
}

function staticElementName(
  node: ts.ElementAccessExpression
): string | undefined {
  const argument = node.argumentExpression;
  return argument &&
    (ts.isStringLiteral(argument) ||
      ts.isNoSubstitutionTemplateLiteral(argument))
    ? argument.text
    : undefined;
}

function ambientMemberSymbol(node: ts.Node): string | undefined {
  const expression = ts.isPropertyAccessExpression(node)
    ? node.expression
    : ts.isElementAccessExpression(node)
      ? node.expression
      : undefined;
  const member = ts.isPropertyAccessExpression(node)
    ? node.name.text
    : ts.isElementAccessExpression(node)
      ? staticElementName(node)
      : undefined;
  if (!expression || !member || !ts.isIdentifier(expression)) return undefined;
  if (expression.text === "Math" && member === "random") return "Math.random";
  if (
    expression.text === "crypto" &&
    Object.hasOwn(CRYPTO_RANDOM_MEMBERS, member)
  )
    return `crypto.${member}`;
  return undefined;
}

function collectRulesetViolations(
  file: string,
  source: string,
  rulesetRoot: string,
  workspace: Workspace,
  coreManifest: PackageManifest | undefined,
  displayFile: string
): BoundaryViolation[] {
  const violations: BoundaryViolation[] = [];
  const seen = new Set<string>();
  const report = (
    rule: Extract<BoundaryRule, "ruleset-import" | "ruleset-ambient-authority">,
    offending: string,
    message: string
  ): void => {
    const key = `${rule}\0${offending}`;
    if (seen.has(key)) return;
    seen.add(key);
    violations.push({
      rule,
      workspace: workspace.relativePath,
      offending,
      file: displayFile,
      message
    });
  };
  const reportImport = (specifier: string, reason: string): void => {
    report(
      "ruleset-import",
      specifier,
      `Browser-free ruleset import '${specifier}' is forbidden: ${reason}. Rulesets may only use relative imports that remain under 'src/rulesets' or declared @meshwork/core exports.`
    );
  };
  const validateStaticImport = (specifier: string): void => {
    if (isRulesetImportSegmentForbidden(specifier)) {
      reportImport(
        specifier,
        "it targets a browser, platform, or authority module"
      );
      return;
    }
    if (specifier.startsWith(".")) {
      if (!isWithin(resolve(dirname(file), specifier), rulesetRoot))
        reportImport(specifier, "the relative target escapes 'src/rulesets'");
      return;
    }
    if (specifier === "@meshwork/core") {
      if (!exportsSubpath(coreManifest?.exports, "."))
        reportImport(specifier, "the @meshwork/core root is not exported");
      return;
    }
    if (specifier.startsWith("@meshwork/core/")) {
      const subpath = `./${specifier.slice("@meshwork/core/".length)}`;
      if (!exportsSubpath(coreManifest?.exports, subpath))
        reportImport(
          specifier,
          `subpath '${subpath}' is not declared by @meshwork/core exports`
        );
      return;
    }
    reportImport(specifier, "bare packages and app imports are not allowed");
  };
  if (file.endsWith(".vue"))
    reportImport("<vue-source>", "Vue single-file components are not allowed");

  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    sourceFileKind(file)
  );
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier
    ) {
      const specifier = staticModuleSpecifier(node.moduleSpecifier);
      if (specifier !== undefined) validateStaticImport(specifier);
    } else if (ts.isImportEqualsDeclaration(node)) {
      reportImport("require", "CommonJS require imports are not allowed");
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument)
    ) {
      const specifier = staticModuleSpecifier(node.argument.literal);
      if (specifier !== undefined) validateStaticImport(specifier);
    } else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const specifier =
          node.arguments.length === 1
            ? staticModuleSpecifier(node.arguments[0]!)
            : undefined;
        reportImport(
          specifier ?? "import()",
          "dynamic import() is not allowed"
        );
      } else if (
        ts.isIdentifier(node.expression) &&
        node.expression.text === "require"
      ) {
        const specifier =
          node.arguments.length === 1
            ? staticModuleSpecifier(node.arguments[0]!)
            : undefined;
        reportImport(
          specifier ?? "require",
          "CommonJS require() is not allowed"
        );
      }
    }

    if (
      ts.isMetaProperty(node) &&
      node.keywordToken === ts.SyntaxKind.ImportKeyword &&
      node.name.text === "meta"
    ) {
      report(
        "ruleset-ambient-authority",
        "import.meta",
        "Browser-free ruleset uses ambient authority 'import.meta'."
      );
    }
    const memberSymbol = ambientMemberSymbol(node);
    if (memberSymbol)
      report(
        "ruleset-ambient-authority",
        memberSymbol,
        `Browser-free ruleset uses ambient authority '${memberSymbol}'.`
      );
    if (
      ts.isIdentifier(node) &&
      Object.hasOwn(RULESET_AMBIENT_IDENTIFIERS, node.text) &&
      isIdentifierReference(node)
    )
      report(
        "ruleset-ambient-authority",
        node.text,
        `Browser-free ruleset uses ambient authority '${node.text}'.`
      );
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return violations;
}

function addViolation(
  violations: BoundaryViolation[],
  violation: BoundaryViolation
): void {
  violations.push(violation);
}

export function checkWorkspaceBoundaries(
  rootPath: string
): WorkspaceBoundaryReport {
  const root = realpathSync(rootPath);
  const rootManifest = readManifest(join(root, "package.json"));
  const rawDeclared = declaredWorkspacePaths(rootManifest).map(
    normalizeWorkspacePath
  );
  const discovered = discoverWorkspacePaths(root);
  const violations: BoundaryViolation[] = [];
  const seenPatterns = new Set<string>();
  const seenPaths = new Set<string>();
  const selectedByPattern = new Map<string, string>();
  for (const requiredPath of Object.keys(REQUIRED_WORKSPACE_PATHS)) {
    if (!rawDeclared.includes(requiredPath)) {
      addViolation(violations, {
        rule: "missing-workspace-path",
        workspace: requiredPath,
        offending: requiredPath,
        message: `Required workspace path '${requiredPath}' must be declared explicitly in the root manifest.`
      });
    }
  }

  for (const pattern of rawDeclared) {
    if (seenPatterns.has(pattern)) {
      addViolation(violations, {
        rule: "duplicate-workspace-path",
        workspace: pattern,
        offending: pattern,
        message: `Workspace pattern '${pattern}' is declared more than once in the root manifest.`
      });
    }
    seenPatterns.add(pattern);
    if (!Object.hasOwn(REQUIRED_WORKSPACE_PATHS, pattern)) {
      addViolation(violations, {
        rule: "undeclared-workspace-path",
        workspace: pattern,
        offending: pattern,
        message: `Root workspace declaration '${pattern}' is not allowed; only 'apps/platform-web', 'packages/core', and 'packages/package-format' may be workspaces.`
      });
    }

    const usesGlob = pattern.includes("*");
    const matches = usesGlob
      ? discovered.filter(workspacePath =>
          matchesWorkspacePattern(workspacePath, pattern)
        )
      : existsSync(join(resolve(root, pattern), "package.json")) &&
          isWithin(resolve(root, pattern), root)
        ? [pattern]
        : [];
    if (matches.length === 0) {
      addViolation(violations, {
        rule: "missing-workspace-path",
        workspace: pattern,
        offending: pattern,
        message: `Declared workspace pattern '${pattern}' does not match a directory containing package.json.`
      });
    }
    for (const workspacePath of matches) {
      const previousPattern = selectedByPattern.get(workspacePath);
      if (previousPattern !== undefined && previousPattern !== pattern) {
        addViolation(violations, {
          rule: "duplicate-workspace-path",
          workspace: workspacePath,
          offending: workspacePath,
          message: `Workspace path '${workspacePath}' is selected by both '${previousPattern}' and '${pattern}'.`
        });
      }
      selectedByPattern.set(workspacePath, pattern);
      seenPaths.add(workspacePath);
      if (!Object.hasOwn(REQUIRED_WORKSPACE_PATHS, workspacePath)) {
        addViolation(violations, {
          rule: "undeclared-workspace-path",
          workspace: workspacePath,
          offending: workspacePath,
          message: `Workspace '${workspacePath}' is not allowed; the root workspace set is fixed.`
        });
      }
    }
  }

  for (const workspacePath of discovered) {
    if (!seenPaths.has(workspacePath)) {
      addViolation(violations, {
        rule: "undeclared-workspace-path",
        workspace: workspacePath,
        offending: workspacePath,
        message: `Workspace '${workspacePath}' has a package.json but is not declared by the root manifest.`
      });
    }
  }

  const workspaces: Workspace[] = [];
  for (const relativePath of [...seenPaths].sort()) {
    const absolutePath = resolve(root, relativePath);
    const kind = workspaceKind(relativePath);
    if (
      !kind ||
      !isWithin(absolutePath, root) ||
      !existsSync(join(absolutePath, "package.json"))
    )
      continue;
    workspaces.push({
      relativePath,
      absolutePath,
      kind,
      manifest: readManifest(join(absolutePath, "package.json"))
    });
  }

  const names = new Map<string, Workspace>();
  for (const workspace of workspaces) {
    const name = workspace.manifest.name;
    if (name) {
      const previous = names.get(name);
      if (previous) {
        addViolation(violations, {
          rule: "duplicate-package-name",
          workspace: workspace.relativePath,
          offending: name,
          message: `Package name '${name}' is also used by workspace '${previous.relativePath}'.`
        });
      } else names.set(name, workspace);
    }
    if (
      typeof workspace.manifest.scripts?.check !== "string" ||
      workspace.manifest.scripts.check.trim() === ""
    ) {
      addViolation(violations, {
        rule: "missing-check-script",
        workspace: workspace.relativePath,
        offending: "scripts.check",
        message: `Workspace '${workspace.relativePath}' must define a non-empty local 'check' script.`
      });
    }
  }

  const appWorkspaces = workspaces.filter(({ kind }) => kind === "app");
  const appNames = new Set(
    appWorkspaces
      .filter(({ manifest }) => manifest.name)
      .map(({ manifest }) => manifest.name!)
  );
  for (const workspace of workspaces.filter(({ kind }) => kind === "package")) {
    for (const field of DEPENDENCY_FIELDS) {
      for (const [dependency, version] of Object.entries(
        workspace.manifest[field] ?? {}
      ).sort(([left], [right]) => left.localeCompare(right))) {
        const fileTarget = dependencyFileTarget(workspace, version);
        const namedWorkspace = names.get(dependency);
        const fileWorkspace =
          fileTarget === undefined
            ? undefined
            : workspaces.find(candidate =>
                isWithin(fileTarget, candidate.absolutePath)
              );
        const targetsApp =
          appNames.has(dependency) ||
          (fileWorkspace !== undefined && fileWorkspace.kind === "app");
        if (
          workspace.manifest.name === "@meshwork/package-format" &&
          (dependency === "@meshwork/core" ||
            (namedWorkspace !== undefined && namedWorkspace !== workspace) ||
            (fileWorkspace !== undefined && fileWorkspace !== workspace))
        ) {
          addViolation(violations, {
            rule: "forbidden-package-format-import",
            workspace: workspace.relativePath,
            offending: dependency,
            file: `${workspace.relativePath}/package.json`,
            message: `@meshwork/package-format declares monorepo workspace dependency '${dependency}' as '${version}' in ${field}; package-format must remain independent of other workspaces.`
          });
        }
        if (targetsApp) {
          addViolation(violations, {
            rule: "package-to-app-dependency",
            workspace: workspace.relativePath,
            offending: dependency,
            file: `${workspace.relativePath}/package.json`,
            message: `Package workspace '${workspace.relativePath}' declares app workspace dependency '${dependency}' as '${version}' in ${field}; packages must never depend on apps.`
          });
        }
      }
    }
  }
  const coreWorkspace = names.get("@meshwork/core");
  const coreManifest = coreWorkspace?.manifest;
  const packageNames = new Set(names.keys());
  const compilerOptions = new Map<string, ts.CompilerOptions>();
  for (const workspace of workspaces) {
    const rulesetRoot = join(workspace.absolutePath, "src", "rulesets");
    for (const file of walkSourceFiles(workspace.absolutePath)) {
      const displayFile = normalizeWorkspacePath(relative(root, file));
      const source = readFileSync(file, "utf8");
      const packageFormatSource =
        workspace.manifest.name === "@meshwork/package-format"
          ? packageFormatSourceKind(file, workspace)
          : undefined;
      if (
        workspace.kind === "app" &&
        isWithin(file, rulesetRoot) &&
        file !== rulesetRoot
      )
        violations.push(
          ...collectRulesetViolations(
            file,
            source,
            rulesetRoot,
            workspace,
            coreManifest,
            displayFile
          )
        );
      for (const specifier of collectModuleSpecifiers(file, source)) {
        if (
          workspace.manifest.name === "@meshwork/core" &&
          isForbiddenCoreImport(specifier) &&
          !(
            specifier === "bun:test" &&
            isWithin(file, join(workspace.absolutePath, "test"))
          )
        ) {
          addViolation(violations, {
            rule: "forbidden-core-import",
            workspace: workspace.relativePath,
            offending: specifier,
            file: displayFile,
            message: `Browser-free @meshwork/core imports forbidden module '${specifier}'. Move this integration behind an adapter workspace.`
          });
        }
        const resolvedTarget = resolvedImportTarget(
          specifier,
          file,
          root,
          compilerOptions
        );
        const internalRuleset = resolvedTarget
          ? internalRulesetTarget(resolvedTarget, file, appWorkspaces)
          : undefined;
        if (internalRuleset) {
          addViolation(violations, {
            rule: "ruleset-internal-import",
            workspace: workspace.relativePath,
            offending: specifier,
            file: displayFile,
            message: `Import '${specifier}' resolves to internal ruleset module '${internalRuleset.target}' in '${internalRuleset.ruleset}'. Files outside a ruleset may import only its public 'index.ts'.`
          });
        }
        const imported = packageAndSubpath(specifier, packageNames);
        const importedWorkspace =
          imported === undefined ? undefined : names.get(imported.packageName);
        const resolvedWorkspace =
          resolvedTarget === undefined
            ? undefined
            : workspaces.find(candidate =>
                isWithin(resolvedTarget, candidate.absolutePath)
              );
        const aliasedApp =
          resolvedWorkspace?.kind === "app" ? resolvedWorkspace : undefined;
        if (
          workspace.manifest.name === "@meshwork/package-format" &&
          ((packageFormatSource === "library" &&
            isNodeOrBunImport(specifier)) ||
            matchesPackage(specifier, "@meshwork/core") ||
            (importedWorkspace !== undefined &&
              importedWorkspace !== workspace) ||
            (resolvedWorkspace !== undefined &&
              resolvedWorkspace !== workspace))
        ) {
          addViolation(violations, {
            rule: "forbidden-package-format-import",
            workspace: workspace.relativePath,
            offending: specifier,
            file: displayFile,
            message: `@meshwork/package-format imports forbidden module '${specifier}'. Only CLI, test, and tooling files may import Node or Bun builtins; no package-format file may depend on another monorepo workspace.`
          });
        }
        if (workspace.kind === "package" && aliasedApp) {
          addViolation(violations, {
            rule: "package-to-app-dependency",
            workspace: workspace.relativePath,
            offending: specifier,
            file: displayFile,
            message: `Package workspace '${workspace.relativePath}' imports app workspace '${aliasedApp.relativePath}' through '${specifier}'; packages must never depend on apps.`
          });
          continue;
        }
        if (specifier.startsWith(".")) {
          const target = resolve(dirname(file), specifier);
          const targetWorkspace = workspaces.find(
            candidate =>
              candidate !== workspace &&
              isWithin(target, candidate.absolutePath)
          );
          if (targetWorkspace) {
            addViolation(violations, {
              rule: "cross-workspace-relative-import",
              workspace: workspace.relativePath,
              offending: specifier,
              file: displayFile,
              message: `Relative import '${specifier}' crosses from '${workspace.relativePath}' into '${targetWorkspace.relativePath}'. Import through the target package exports instead.`
            });
          }
          continue;
        }
        if (!imported) continue;
        const targetWorkspace = names.get(imported.packageName)!;
        if (workspace.kind === "package" && targetWorkspace.kind === "app") {
          addViolation(violations, {
            rule: "package-to-app-dependency",
            workspace: workspace.relativePath,
            offending: specifier,
            file: displayFile,
            message: `Package workspace '${workspace.relativePath}' imports app workspace '${specifier}'; packages must never depend on apps.`
          });
          continue;
        }
        if (
          targetWorkspace === workspace ||
          exportsSubpath(targetWorkspace.manifest.exports, imported.subpath)
        )
          continue;
        addViolation(violations, {
          rule: "workspace-internal-import",
          workspace: workspace.relativePath,
          offending: specifier,
          file: displayFile,
          message: `Import '${specifier}' is not exposed by package exports of '${imported.packageName}'.`
        });
      }
    }
  }

  violations.sort(
    (left, right) =>
      left.workspace.localeCompare(right.workspace) ||
      (left.file ?? "").localeCompare(right.file ?? "") ||
      left.rule.localeCompare(right.rule) ||
      left.offending.localeCompare(right.offending)
  );
  return {
    root,
    workspaces: workspaces.map(({ relativePath }) => relativePath),
    violations
  };
}

export function formatBoundaryViolation(violation: BoundaryViolation): string {
  const location = violation.file ? `${violation.file}: ` : "";
  return `${location}[${violation.rule}] ${violation.message}`;
}

if (import.meta.main) {
  try {
    const report = checkWorkspaceBoundaries(process.cwd());
    if (report.violations.length > 0) {
      console.error(
        `Workspace boundary check failed with ${report.violations.length} violation(s):`
      );
      for (const violation of report.violations)
        console.error(`- ${formatBoundaryViolation(violation)}`);
      process.exitCode = 1;
    } else {
      console.log(
        `Workspace boundary check passed for ${report.workspaces.length} workspace(s).`
      );
    }
  } catch (error) {
    console.error(
      `Workspace boundary check could not run: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exitCode = 1;
  }
}
