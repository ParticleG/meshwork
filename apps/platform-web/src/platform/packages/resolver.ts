import { findFirstPartyGameImplementation } from "../first-party-games";
import { findRulesApproval } from "./approval";
import { createExactLock } from "./lock";
import {
  CORE_SEMANTICS_VERSION,
  NMESH_FORMAT_VERSION,
  PLATFORM_API_VERSION,
  computePackageDigest,
  type NmeshDependency,
  type NmeshPackageKind,
  type Sha256Digest,
  type ValidatedNmeshPackage
} from "@meshwork/package-format";
import type {
  ExactLockDependency,
  ExactLockNode,
  ResolvedExactLock,
  RulesApprovalEntry
} from "./types";

export interface ExactSemver {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
}

const EXACT_SEMVER = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
const RANGE_SEMVER = /^(\^)?(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;

export function parseExactSemver(value: string): ExactSemver {
  const match = EXACT_SEMVER.exec(value);
  if (match === null) throw new TypeError(`Invalid exact SemVer: ${value}`);
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (![major, minor, patch].every(Number.isSafeInteger))
    throw new TypeError(
      `SemVer component exceeds the safe integer range: ${value}`
    );
  return Object.freeze({ major, minor, patch });
}

export function compareSemver(left: string, right: string): number {
  const leftVersion = parseExactSemver(left);
  const rightVersion = parseExactSemver(right);
  return (
    leftVersion.major - rightVersion.major ||
    leftVersion.minor - rightVersion.minor ||
    leftVersion.patch - rightVersion.patch
  );
}

function compareParsed(left: ExactSemver, right: ExactSemver): number {
  return (
    left.major - right.major ||
    left.minor - right.minor ||
    left.patch - right.patch
  );
}

export function satisfiesDependencyRange(
  version: string,
  range: string
): boolean {
  const candidate = parseExactSemver(version);
  const match = RANGE_SEMVER.exec(range);
  if (match === null) throw new TypeError(`Invalid dependency range: ${range}`);
  const minimum = Object.freeze({
    major: Number(match[2]),
    minor: Number(match[3]),
    patch: Number(match[4])
  });
  if (
    ![minimum.major, minimum.minor, minimum.patch].every(Number.isSafeInteger)
  )
    throw new TypeError(
      `Dependency range exceeds the safe integer range: ${range}`
    );
  if (match[1] === undefined) return compareParsed(candidate, minimum) === 0;
  const upperComponent =
    minimum.major > 0
      ? minimum.major
      : minimum.minor > 0
        ? minimum.minor
        : minimum.patch;
  if (upperComponent === Number.MAX_SAFE_INTEGER)
    throw new TypeError(`Caret range exceeds the safe integer range: ${range}`);
  const upper: ExactSemver =
    minimum.major > 0
      ? { major: minimum.major + 1, minor: 0, patch: 0 }
      : minimum.minor > 0
        ? { major: 0, minor: minimum.minor + 1, patch: 0 }
        : { major: 0, minor: 0, patch: minimum.patch + 1 };
  return (
    compareParsed(candidate, minimum) >= 0 &&
    compareParsed(candidate, upper) < 0
  );
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function assertDigest(
  value: string,
  field: string
): asserts value is Sha256Digest {
  if (!DIGEST_PATTERN.test(value))
    throw new TypeError(`${field} is not an exact SHA-256 digest`);
}

function assertPackageIntegrity(candidate: ValidatedNmeshPackage): void {
  assertDigest(candidate.packageDigest, "packageDigest");
  assertDigest(candidate.archiveDigest, "archiveDigest");
  if (computePackageDigest(candidate.manifest) !== candidate.packageDigest)
    throw new Error(
      `Logical package digest substitution for ${candidate.manifest.package.id}`
    );
  const manifest = candidate.manifest;
  if (
    manifest.formatVersion !== NMESH_FORMAT_VERSION ||
    manifest.apiVersion !== PLATFORM_API_VERSION ||
    manifest.coreSemanticsVersion !== CORE_SEMANTICS_VERSION ||
    manifest.compatibility.platformApi !== ">=1 <2" ||
    manifest.compatibility.coreSemantics.length !== 1 ||
    manifest.compatibility.coreSemantics[0] !== CORE_SEMANTICS_VERSION
  ) {
    throw new Error(
      `Package ${manifest.package.id} is incompatible with this host`
    );
  }
  parseExactSemver(manifest.package.version);
}

function rejectAmbiguousCoordinates(
  installed: readonly ValidatedNmeshPackage[]
): void {
  const identityByCoordinate = new Map<string, Sha256Digest>();
  for (const candidate of installed) {
    assertPackageIntegrity(candidate);
    const coordinate = `${candidate.manifest.package.id}@${candidate.manifest.package.version}`;
    const known = identityByCoordinate.get(coordinate);
    if (known !== undefined && known !== candidate.packageDigest)
      throw new Error(`Ambiguous installed coordinate ${coordinate}`);
    identityByCoordinate.set(coordinate, candidate.packageDigest);
  }
}

function selectCandidate(
  dependency: NmeshDependency,
  kind: Exclude<NmeshPackageKind, "game">,
  installed: readonly ValidatedNmeshPackage[]
): ValidatedNmeshPackage {
  const candidates = installed
    .filter(
      candidate =>
        candidate.manifest.package.id === dependency.id &&
        candidate.manifest.package.kind === kind &&
        satisfiesDependencyRange(
          candidate.manifest.package.version,
          dependency.range
        )
    )
    .sort(
      (left, right) =>
        compareSemver(
          right.manifest.package.version,
          left.manifest.package.version
        ) || compareText(left.archiveDigest, right.archiveDigest)
    );
  const selected = candidates[0];
  if (selected === undefined)
    throw new Error(
      `Missing compatible ${kind} dependency ${dependency.id}@${dependency.range}`
    );
  return selected;
}

function assertChild(
  candidate: ValidatedNmeshPackage,
  expectedKind: "rules" | "resource"
): void {
  if (candidate.manifest.package.kind !== expectedKind)
    throw new Error(
      `Dependency ${candidate.manifest.package.id} has the wrong package kind`
    );
  if (candidate.manifest.dependencies.length !== 0)
    throw new Error(
      `Depth-one dependency ${candidate.manifest.package.id} declares a child dependency or cycle`
    );
}

function lockNode(
  candidate: ValidatedNmeshPackage,
  dependencies: readonly ExactLockDependency[]
): ExactLockNode {
  return {
    id: candidate.manifest.package.id,
    version: candidate.manifest.package.version,
    kind: candidate.manifest.package.kind,
    packageDigest: candidate.packageDigest,
    archiveDigest: candidate.archiveDigest,
    dependencies
  };
}

export function resolveExactLock(
  rootPackageDigest: Sha256Digest,
  installed: readonly ValidatedNmeshPackage[],
  approvals: readonly RulesApprovalEntry[]
): ResolvedExactLock {
  assertDigest(rootPackageDigest, "rootPackageDigest");
  rejectAmbiguousCoordinates(installed);
  const roots = installed
    .filter(candidate => candidate.packageDigest === rootPackageDigest)
    .sort((left, right) =>
      compareText(left.archiveDigest, right.archiveDigest)
    );
  const root = roots[0];
  if (root === undefined)
    throw new Error(`Missing root package ${rootPackageDigest}`);
  if (!("game" in root.manifest))
    throw new Error("Root package must be a game");
  const gameManifest = root.manifest;

  const rulesDependencies = gameManifest.dependencies.filter(
    dependency => dependency.role === "rules"
  );
  const resourceDependencies = gameManifest.dependencies.filter(
    dependency => dependency.role === "resource"
  );
  if (rulesDependencies.length !== 1)
    throw new Error("Game root must have exactly one direct rules dependency");
  const dependencyIds = new Set(
    gameManifest.dependencies.map(dependency => dependency.id)
  );
  if (dependencyIds.size !== gameManifest.dependencies.length)
    throw new Error("Game root has duplicate dependency IDs");

  const rulesDependency = rulesDependencies[0] as NmeshDependency;
  if (gameManifest.game.rules !== rulesDependency.id)
    throw new Error("Game rules reference does not match its dependency");
  const rulesPackage = selectCandidate(rulesDependency, "rules", installed);
  assertChild(rulesPackage, "rules");
  if (!("rules" in rulesPackage.manifest))
    throw new Error("Selected rules manifest is invalid");
  const rulesManifest = rulesPackage.manifest;
  const approval = findRulesApproval(
    approvals,
    rulesPackage.packageDigest,
    rulesManifest.rules.contract,
    rulesManifest.apiVersion,
    rulesManifest.coreSemanticsVersion
  );
  const game = findFirstPartyGameImplementation(
    gameManifest.game.gameId,
    approval.rulesContract,
    approval.implementationId
  );
  if (!game) throw new Error("Game has no reviewed first-party implementation");
  if (gameManifest.game.topology !== game.topology)
    throw new Error(
      "Reviewed game implementation does not support the declared topology"
    );
  if (rulesManifest.rules.contract !== game.rulesContract)
    throw new Error("Game and rules contract do not match");
  if (!rulesManifest.rules.topologies.includes(gameManifest.game.topology))
    throw new Error(
      "Selected rules package does not support the game topology"
    );

  const resourcePackages = resourceDependencies.map(dependency => {
    const candidate = selectCandidate(dependency, "resource", installed);
    assertChild(candidate, "resource");
    if (
      !("resource" in candidate.manifest) ||
      !candidate.manifest.resource.contracts.includes(
        rulesManifest.rules.contract
      )
    ) {
      throw new Error(
        `Resource ${candidate.manifest.package.id} is incompatible with the rules contract`
      );
    }
    return { dependency, candidate };
  });
  const selectedResourceIds = new Set(
    resourcePackages.map(item => item.dependency.id)
  );
  if (
    gameManifest.game.defaultResources.length !== selectedResourceIds.size ||
    !gameManifest.game.defaultResources.every(id => selectedResourceIds.has(id))
  ) {
    throw new Error(
      "Game default resource references do not match resolved dependencies"
    );
  }

  game.validateApproval(approval);
  assertDigest(approval.implementationDigest, "approval implementationDigest");
  const edges: ExactLockDependency[] = [
    {
      role: "rules",
      id: rulesDependency.id,
      packageDigest: rulesPackage.packageDigest
    },
    ...resourcePackages.map(({ dependency, candidate }) => ({
      role: "resource" as const,
      id: dependency.id,
      packageDigest: candidate.packageDigest
    }))
  ];
  const nodes: ExactLockNode[] = [
    lockNode(root, edges),
    lockNode(rulesPackage, []),
    ...resourcePackages.map(({ candidate }) => lockNode(candidate, []))
  ];
  return createExactLock({
    rootPackageDigest,
    platformApiVersion: PLATFORM_API_VERSION,
    coreSemanticsVersion: CORE_SEMANTICS_VERSION,
    nodes,
    rulesApproval: approval
  });
}
