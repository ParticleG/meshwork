import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import {
  dirname,
  extname,
  isAbsolute,
  relative,
  resolve,
  sep
} from "node:path";
import ts from "typescript";
import { CAPSULE_VIRUS_APPROVAL } from "../apps/platform-web/src/rulesets/capsule-virus";
import { DISK_FLIPPING_APPROVAL } from "../apps/platform-web/src/rulesets/disk-flipping";
import { FALLING_BLOCKS_APPROVAL } from "../apps/platform-web/src/rulesets/falling-blocks";
import { FALLING_BLOCKS_APPROVAL as FALLING_BLOCKS_V2_APPROVAL } from "../apps/platform-web/src/rulesets/falling-blocks-v2";
import { MATCH_THREE_APPROVAL } from "../apps/platform-web/src/rulesets/match-three";
import { MICRO_TACTICS_APPROVAL } from "../apps/platform-web/src/rulesets/micro-tactics";

interface RulesApprovalDigest {
  readonly implementationId: string;
  readonly implementationDigest: string;
  readonly metadata: {
    readonly digestProcess: "meshwork-static-source-closure-sha256:v1";
    readonly closureVersion: 1;
    readonly closureFiles: readonly string[];
  };
}

interface RulesetDigestTarget {
  readonly approval: RulesApprovalDigest;
  readonly entryFiles: readonly string[];
  readonly generatedFiles?: readonly string[];
}

function lengthPrefix(length: number): Buffer {
  const prefix = Buffer.allocUnsafe(8);
  prefix.writeBigUInt64BE(BigInt(length));
  return prefix;
}

function pathWithinRoot(root: string, path: string, label: string): string {
  const realPath = realpathSync(path);
  const pathFromRoot = relative(root, realPath);
  if (
    pathFromRoot === ".." ||
    pathFromRoot.startsWith(`..${sep}`) ||
    isAbsolute(pathFromRoot)
  ) {
    throw new Error(`${label}: source path escapes workspace: ${path}`);
  }
  return pathFromRoot.split(sep).join("/");
}

function moduleSpecifiers(path: string, source: string): readonly string[] {
  const sourceFile = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS
  );
  const specifiers: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      node.moduleReference.expression &&
      ts.isStringLiteralLike(node.moduleReference.expression)
    ) {
      specifiers.push(node.moduleReference.expression.text);
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteralLike(node.argument.literal)
    ) {
      specifiers.push(node.argument.literal.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      throw new Error(`${path}: dynamic import is not a static rules closure`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return specifiers;
}

function resolveRelativeModule(fromFile: string, specifier: string): string {
  const unresolved = resolve(dirname(fromFile), specifier);
  const candidates = [
    unresolved,
    `${unresolved}.ts`,
    `${unresolved}.tsx`,
    `${unresolved}.mts`,
    resolve(unresolved, "index.ts"),
    resolve(unresolved, "index.tsx"),
    resolve(unresolved, "index.mts")
  ];
  if (extname(unresolved) === ".js") {
    candidates.push(unresolved.slice(0, -3) + ".ts");
  }
  const resolved = candidates.find(
    candidate => existsSync(candidate) && statSync(candidate).isFile()
  );
  if (!resolved) {
    throw new Error(
      `${fromFile}: unresolved static rules import '${specifier}'`
    );
  }
  return resolved;
}

export function discoverStaticSourceClosure(
  rootPath: string,
  implementationId: string,
  entryFiles: readonly string[]
): readonly string[] {
  const root = realpathSync(rootPath);
  if (entryFiles.length === 0)
    throw new Error(`${implementationId}: no rules closure entry file`);

  const pending = entryFiles.map(file => {
    if (isAbsolute(file))
      throw new Error(
        `${implementationId}: entry path must be relative: ${file}`
      );
    return resolve(root, file);
  });
  const discovered = new Map<string, string>();
  while (pending.length > 0) {
    const sourcePath = pending.pop()!;
    const canonicalPath = pathWithinRoot(root, sourcePath, implementationId);
    if (discovered.has(canonicalPath)) continue;
    discovered.set(canonicalPath, realpathSync(sourcePath));

    const source = readFileSync(sourcePath, "utf8");
    for (const specifier of moduleSpecifiers(canonicalPath, source)) {
      if (!specifier.startsWith(".")) continue;
      pending.push(resolveRelativeModule(sourcePath, specifier));
    }
  }
  return [...discovered.keys()].sort();
}

export function computeStaticSourceClosureDigest(
  rootPath: string,
  target: RulesetDigestTarget
): string {
  const root = realpathSync(rootPath);
  const { approval } = target;
  const discoveredFiles = discoverStaticSourceClosure(
    root,
    approval.implementationId,
    target.entryFiles
  );
  const generatedFiles = [...(target.generatedFiles ?? [])];
  const sortedGeneratedFiles = [...generatedFiles].sort();
  if (
    new Set(generatedFiles).size !== generatedFiles.length ||
    generatedFiles.some(
      (file, index) => file !== sortedGeneratedFiles[index]
    ) ||
    generatedFiles.some(file => !discoveredFiles.includes(file))
  ) {
    throw new Error(
      `${approval.implementationId}: invalid generated closure exclusions`
    );
  }
  const generated = new Set(generatedFiles);
  const closureFiles = discoveredFiles.filter(file => !generated.has(file));
  const declaredFiles = [...approval.metadata.closureFiles];
  if (
    approval.metadata.closureVersion !== 1 ||
    declaredFiles.length === 0 ||
    new Set(declaredFiles).size !== declaredFiles.length ||
    declaredFiles.some(
      (file, index) => file !== [...declaredFiles].sort()[index]
    ) ||
    declaredFiles.length !== closureFiles.length ||
    declaredFiles.some((file, index) => file !== closureFiles[index])
  ) {
    throw new Error(
      `${approval.implementationId}: declared closure does not match transitive static imports; declared ${JSON.stringify(declaredFiles)}, discovered ${JSON.stringify(closureFiles)}`
    );
  }

  const hash = createHash("sha256");
  hash.update(`${approval.metadata.digestProcess}\0`, "utf8");
  for (const file of closureFiles) {
    const pathBytes = Buffer.from(file, "utf8");
    const sourceBytes = readFileSync(resolve(root, file));
    hash.update(lengthPrefix(pathBytes.byteLength));
    hash.update(pathBytes);
    hash.update(lengthPrefix(sourceBytes.byteLength));
    hash.update(sourceBytes);
  }
  return `sha256:${hash.digest("hex")}`;
}

export function verifyRulesetDigest(
  rootPath: string,
  target: RulesetDigestTarget
): void {
  const actual = computeStaticSourceClosureDigest(rootPath, target);
  if (actual !== target.approval.implementationDigest) {
    throw new Error(
      `${target.approval.implementationId}: implementation digest mismatch; expected ${target.approval.implementationDigest}, computed ${actual}`
    );
  }
}

export const DISK_FLIPPING_DIGEST_TARGET: RulesetDigestTarget = Object.freeze({
  approval: DISK_FLIPPING_APPROVAL,
  entryFiles: Object.freeze([
    "apps/platform-web/src/rulesets/disk-flipping/index.ts"
  ]),
  generatedFiles: Object.freeze([
    "apps/platform-web/src/rulesets/disk-flipping/implementation-digest.ts"
  ])
});

export const FALLING_BLOCKS_DIGEST_TARGET: RulesetDigestTarget = Object.freeze({
  approval: FALLING_BLOCKS_APPROVAL,
  entryFiles: Object.freeze([
    "apps/platform-web/src/rulesets/falling-blocks/index.ts"
  ]),
  generatedFiles: Object.freeze([
    "apps/platform-web/src/rulesets/falling-blocks/implementation-digest.ts"
  ])
});

export const FALLING_BLOCKS_V2_DIGEST_TARGET: RulesetDigestTarget =
  Object.freeze({
    approval: FALLING_BLOCKS_V2_APPROVAL,
    entryFiles: Object.freeze([
      "apps/platform-web/src/rulesets/falling-blocks-v2/index.ts"
    ]),
    generatedFiles: Object.freeze([
      "apps/platform-web/src/rulesets/falling-blocks-v2/implementation-digest.ts"
    ])
  });

export const MICRO_TACTICS_DIGEST_TARGET: RulesetDigestTarget = Object.freeze({
  approval: MICRO_TACTICS_APPROVAL,
  entryFiles: Object.freeze([
    "apps/platform-web/src/rulesets/micro-tactics/index.ts"
  ]),
  generatedFiles: Object.freeze([
    "apps/platform-web/src/rulesets/micro-tactics/implementation-digest.ts"
  ])
});

export const MATCH_THREE_DIGEST_TARGET: RulesetDigestTarget = Object.freeze({
  approval: MATCH_THREE_APPROVAL,
  entryFiles: Object.freeze([
    "apps/platform-web/src/rulesets/match-three/index.ts"
  ]),
  generatedFiles: Object.freeze([
    "apps/platform-web/src/rulesets/match-three/implementation-digest.ts"
  ])
});

export const CAPSULE_VIRUS_DIGEST_TARGET: RulesetDigestTarget = Object.freeze({
  approval: CAPSULE_VIRUS_APPROVAL,
  entryFiles: Object.freeze([
    "apps/platform-web/src/rulesets/capsule-virus/index.ts"
  ]),
  generatedFiles: Object.freeze([
    "apps/platform-web/src/rulesets/capsule-virus/implementation-digest.ts"
  ])
});

export const RULESET_DIGEST_TARGETS: readonly RulesetDigestTarget[] =
  Object.freeze([
    DISK_FLIPPING_DIGEST_TARGET,
    FALLING_BLOCKS_DIGEST_TARGET,
    MICRO_TACTICS_DIGEST_TARGET,
    MATCH_THREE_DIGEST_TARGET,
    CAPSULE_VIRUS_DIGEST_TARGET,
    FALLING_BLOCKS_V2_DIGEST_TARGET
  ]);

if (import.meta.main) {
  try {
    for (const target of RULESET_DIGEST_TARGETS) {
      verifyRulesetDigest(process.cwd(), target);
      console.log(
        `Ruleset digest verified: ${target.approval.implementationId} ${target.approval.implementationDigest}`
      );
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
