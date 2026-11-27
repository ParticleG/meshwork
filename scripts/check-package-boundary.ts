import { existsSync, readFileSync, readdirSync } from "node:fs";
import {
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep
} from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(import.meta.dir, "..");
const platform = join(root, "apps/platform-web");
const platformSource = join(platform, "src");
const demo = join(root, "demos");
const fixture = join(root, "experiments/external-author-v2");
const sourceExtension = /\.(?:[cm]?[jt]s|[jt]sx|vue)$/;

function within(rootPath: string, file: string): boolean {
  const rel = relative(rootPath, file);
  return (
    rel === "" ||
    (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
  );
}

function* sourcePaths(directory: string): Generator<string> {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (
      entry.name.startsWith(".") ||
      ["dist", "node_modules"].includes(entry.name)
    )
      continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* sourcePaths(path);
    else if (entry.isFile() && sourceExtension.test(entry.name)) yield path;
  }
}

function scripts(file: string): ts.SourceFile[] {
  const text = readFileSync(file, "utf8");
  if (extname(file) !== ".vue")
    return [ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)];

  return [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(
    match => {
      const start = match.index + match[0].indexOf(">") + 1;
      const prefix = text.slice(0, start).replace(/[^\r\n]/g, " ");
      return ts.createSourceFile(
        `${file}.tsx`,
        prefix + match[1],
        ts.ScriptTarget.Latest,
        true
      );
    }
  );
}

function* imports(node: ts.Node): Generator<ts.StringLiteralLike> {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    if (node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier))
      yield node.moduleSpecifier;
  } else if (ts.isExternalModuleReference(node)) {
    if (node.expression && ts.isStringLiteralLike(node.expression))
      yield node.expression;
  } else if (ts.isImportTypeNode(node)) {
    if (
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteralLike(node.argument.literal)
    )
      yield node.argument.literal;
  } else if (ts.isCallExpression(node)) {
    const callee = node.expression;
    const argument = node.arguments[0];
    if (
      argument &&
      (callee.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(callee) && callee.text === "require")) &&
      ts.isStringLiteralLike(argument)
    )
      yield argument;
    if (
      argument &&
      ts.isPropertyAccessExpression(callee) &&
      ts.isMetaProperty(callee.expression) &&
      callee.name.text === "glob"
    ) {
      if (ts.isStringLiteralLike(argument)) yield argument;
      else if (ts.isArrayLiteralExpression(argument)) {
        for (const element of argument.elements)
          if (ts.isStringLiteralLike(element)) yield element;
      }
    }
  }
}

function moduleTarget(file: string, specifier: string): string | undefined {
  const [path] = specifier.split(/[?*{]/, 1);
  const resolved = ts.resolveModuleName(
    path,
    file,
    { moduleResolution: ts.ModuleResolutionKind.Bundler },
    ts.sys
  ).resolvedModule?.resolvedFileName;
  if (resolved) return ts.sys.realpath?.(resolved) ?? resolved;
  if (path.startsWith("file:")) return fileURLToPath(path);
  if (path.startsWith("/@fs/")) return path.slice(4);
  if (path.startsWith("@/")) return join(platformSource, path.slice(2));
  if (path.startsWith("/")) {
    if (path.startsWith(`${root}/`)) return path;
    return join(platform, path);
  }
  if (path.startsWith(".")) return resolve(dirname(file), path);
  return undefined;
}

function check(): string[] {
  const findings = new Set<string>();
  const demoIds = new Set<string>();
  const platformPackage: unknown = JSON.parse(
    readFileSync(join(platform, "package.json"), "utf8")
  );
  if (
    !platformPackage ||
    typeof platformPackage !== "object" ||
    !("name" in platformPackage) ||
    typeof platformPackage.name !== "string"
  )
    throw new Error("Expected a package name for the platform");
  const platformId = platformPackage.name;
  for (const entry of readdirSync(demo, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const descriptor = join(demo, entry.name, "nmesh.json");
    if (!existsSync(descriptor)) continue;
    const manifest: unknown = JSON.parse(readFileSync(descriptor, "utf8"));
    if (
      !manifest ||
      typeof manifest !== "object" ||
      !("package" in manifest) ||
      !manifest.package ||
      typeof manifest.package !== "object" ||
      !("id" in manifest.package) ||
      typeof manifest.package.id !== "string"
    )
      throw new Error(`Expected a package ID in ${descriptor}`);
    demoIds.add(manifest.package.id);
  }

  for (const origin of [demo, fixture, platformSource]) {
    const host = origin === platformSource;
    for (const file of sourcePaths(origin)) {
      const location = relative(root, file);
      if (host && within(join(platformSource, "rulesets"), file))
        findings.add(
          `${location}: demo rules do not belong in the platform source`
        );
      for (const script of scripts(file)) {
        function visit(node: ts.Node): void {
          for (const imported of imports(node)) {
            const specifier = imported.text;
            const bare = specifier.replace(/[?#].*$/, "");
            const packageId = bare
              .split("/")
              .slice(0, bare.startsWith("@") ? 2 : 1)
              .join("/");
            const target = moduleTarget(file, specifier);
            const forbidden = host
              ? demoIds.has(packageId) ||
                (target && (within(demo, target) || within(fixture, target)))
              : packageId === platformId ||
                (target && within(platform, target));
            if (!forbidden) continue;
            const { line } = script.getLineAndCharacterOfPosition(
              imported.getStart(script)
            );
            const relation = host
              ? "platform imports demo source"
              : "guest imports platform source";
            findings.add(`${location}:${line + 1}: ${relation} ${specifier}`);
          }
          ts.forEachChild(node, visit);
        }
        visit(script);
      }
    }
  }
  return [...findings].sort();
}

const findings = check();
if (findings.length > 0) {
  console.error(findings.join("\n"));
  process.exitCode = 1;
} else {
  console.log("Package boundary check passed.");
}
