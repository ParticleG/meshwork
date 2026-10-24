import { describe, expect, test } from "bun:test";
import { findFirstPartyGame } from "../../../src/platform/first-party-games";
import {
  computePackageDigest,
  isNmeshGameManifest,
  isNmeshResourceManifest,
  isNmeshRulesManifest,
  validateNmeshManifest,
  type NmeshGameManifest,
  type NmeshManifest,
  type NmeshResourceManifest,
  type NmeshRulesManifest,
  type Sha256Digest,
  type ValidatedNmeshPackage
} from "@meshwork/package-format";
import { buildRulesApprovalTable } from "../../../src/platform/packages/approval";
import {
  compareSemver,
  parseExactSemver,
  resolveExactLock,
  satisfiesDependencyRange
} from "../../../src/platform/packages/resolver";
const diskFlipping = findFirstPartyGame("disk-flipping");
const fallingBlocks = findFirstPartyGame("falling-blocks");
if (!diskFlipping || !fallingBlocks)
  throw new Error("Expected bundled first-party game registry entries");
const DISK_FLIPPING_RULES_CONTRACT = diskFlipping.rulesContract;
const FALLING_BLOCKS_RULES_CONTRACT = fallingBlocks.rulesContract;
const DISK_FLIPPING_CONFIG_SCHEMA = diskFlipping.configSchema;
const FALLING_BLOCKS_CONFIG_SCHEMA = fallingBlocks.configSchema;

const fileDigest = (character: string) => `sha256:${character.repeat(64)}`;
const archiveDigest = (character: string) =>
  fileDigest(character) as Sha256Digest;

function validated<const Manifest extends NmeshManifest>(
  manifest: Manifest,
  archive: string,
  packageDigest = computePackageDigest(manifest)
): ValidatedNmeshPackage & { readonly manifest: Manifest } {
  return Object.freeze({
    manifest,
    packageDigest,
    archiveDigest: archiveDigest(archive),
    entries: Object.freeze({}),
    payloads: Object.freeze({}),
    images: Object.freeze({})
  });
}

function rules(version = "1.0.0", defaultsHash = "b"): NmeshRulesManifest {
  const manifest = validateNmeshManifest({
    formatVersion: 1,
    apiVersion: 1,
    coreSemanticsVersion: 2,
    package: { id: "@meshwork/rules-disk", version, kind: "rules" },
    compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
    dependencies: [],
    files: {
      "rules/defaults.json": {
        sha256: fileDigest(defaultsHash),
        bytes: 2,
        mediaType: "application/json"
      }
    },
    rules: {
      contract: DISK_FLIPPING_RULES_CONTRACT,
      topologies: ["square"],
      defaults: "rules/defaults.json"
    }
  });
  if (!isNmeshRulesManifest(manifest))
    throw new Error("Expected rules manifest");
  return manifest;
}

function resource(
  id: string,
  contract: string = DISK_FLIPPING_RULES_CONTRACT
): NmeshResourceManifest {
  const manifest = validateNmeshManifest({
    formatVersion: 1,
    apiVersion: 1,
    coreSemanticsVersion: 2,
    package: { id, version: "1.1.0", kind: "resource" },
    compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
    dependencies: [],
    files: {
      "resources/board.png": {
        sha256: fileDigest(id.endsWith("a") ? "c" : "d"),
        bytes: 10,
        mediaType: "image/png"
      }
    },
    resource: {
      contracts: [contract],
      assets: { board: "resources/board.png" },
      locales: {}
    }
  });
  if (!isNmeshResourceManifest(manifest))
    throw new Error("Expected resource manifest");
  return manifest;
}

function game(): NmeshGameManifest {
  const manifest = validateNmeshManifest({
    formatVersion: 1,
    apiVersion: 1,
    coreSemanticsVersion: 2,
    package: { id: "@meshwork/game", version: "2.0.0", kind: "game" },
    compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
    dependencies: [
      { id: "@meshwork/resources-b", range: "^1.0.0", role: "resource" },
      { id: "@meshwork/rules-disk", range: "^1.0.0", role: "rules" },
      { id: "@meshwork/resources-a", range: "1.1.0", role: "resource" }
    ],
    files: {
      "game/config.json": {
        sha256: fileDigest("a"),
        bytes: 2,
        mediaType: "application/json"
      }
    },
    game: {
      gameId: "disk-flipping",
      rules: "@meshwork/rules-disk",
      config: "game/config.json",
      topology: "square",
      defaultResources: ["@meshwork/resources-a", "@meshwork/resources-b"]
    }
  });
  if (!isNmeshGameManifest(manifest)) throw new Error("Expected game manifest");
  return manifest;
}

function fixture() {
  const root = validated(game(), "9");
  const lowRules = validated(rules("1.0.0"), "8");
  const highRulesLaterArchive = validated(rules("1.4.0"), "7");
  const highRulesEarlierArchive = validated(rules("1.4.0"), "6");
  const resourceA = validated(resource("@meshwork/resources-a"), "4");
  const resourceB = validated(resource("@meshwork/resources-b"), "5");
  const approvals = buildRulesApprovalTable({
    "disk-flipping": highRulesEarlierArchive.packageDigest,
    "falling-blocks": archiveDigest("f")
  });
  return {
    root,
    lowRules,
    highRulesLaterArchive,
    highRulesEarlierArchive,
    resourceA,
    resourceB,
    approvals,
    installed: [
      highRulesLaterArchive,
      root,
      resourceB,
      lowRules,
      resourceA,
      highRulesEarlierArchive
    ]
  };
}

describe("package SemVer", () => {
  test("accepts exact SemVer and applies npm-compatible caret boundaries", () => {
    expect(parseExactSemver("12.3.4")).toEqual({
      major: 12,
      minor: 3,
      patch: 4
    });
    expect(compareSemver("2.0.0", "1.99.99")).toBeGreaterThan(0);
    expect(satisfiesDependencyRange("1.9.0", "^1.2.3")).toBe(true);
    expect(satisfiesDependencyRange("2.0.0", "^1.2.3")).toBe(false);
    expect(satisfiesDependencyRange("0.2.9", "^0.2.3")).toBe(true);
    expect(satisfiesDependencyRange("0.3.0", "^0.2.3")).toBe(false);
    expect(satisfiesDependencyRange("0.0.4", "^0.0.3")).toBe(false);
    expect(() => parseExactSemver("1.0.0-beta")).toThrow(
      "Invalid exact SemVer"
    );
  });
});

describe("exact depth-one resolution", () => {
  test("selects highest SemVer then lowest archive digest and preserves multiple resources", () => {
    const value = fixture();
    const result = resolveExactLock(
      value.root.packageDigest,
      value.installed,
      value.approvals
    );
    const rootNode = result.lock.nodes.find(node => node.kind === "game");
    const rulesNode = result.lock.nodes.find(node => node.kind === "rules");
    expect(rulesNode).toMatchObject({
      version: "1.4.0",
      packageDigest: value.highRulesEarlierArchive.packageDigest,
      archiveDigest: value.highRulesEarlierArchive.archiveDigest
    });
    expect(rootNode?.dependencies).toEqual([
      {
        role: "resource",
        id: "@meshwork/resources-a",
        packageDigest: value.resourceA.packageDigest
      },
      {
        role: "resource",
        id: "@meshwork/resources-b",
        packageDigest: value.resourceB.packageDigest
      },
      {
        role: "rules",
        id: "@meshwork/rules-disk",
        packageDigest: value.highRulesEarlierArchive.packageDigest
      }
    ]);
    expect(
      result.lock.nodes.filter(node => node.kind === "resource")
    ).toHaveLength(2);
  });

  test("pins every exact lock and approval identity field", () => {
    const value = fixture();
    const result = resolveExactLock(
      value.root.packageDigest,
      value.installed,
      value.approvals
    );
    expect(Object.isFrozen(result.lock.rulesApproval.schemas)).toBe(true);
    expect(result.lock).toMatchObject({
      lockVersion: 1,
      rootPackageDigest: value.root.packageDigest,
      platformApiVersion: 1,
      coreSemanticsVersion: 2,
      rulesApproval: {
        rulesPackageDigest: value.highRulesEarlierArchive.packageDigest,
        rulesContract: DISK_FLIPPING_RULES_CONTRACT,
        apiVersion: 1,
        coreSemanticsVersion: 2,
        implementationId: expect.any(String),
        implementationDigest: expect.stringMatching(/^sha256:/),
        schemas: {
          command: expect.any(String),
          config: DISK_FLIPPING_CONFIG_SCHEMA,
          state: expect.any(String),
          event: expect.any(String)
        }
      }
    });
    for (const node of result.lock.nodes) {
      expect(node).toMatchObject({
        id: expect.any(String),
        version: expect.stringMatching(/^\d+\.\d+\.\d+$/),
        kind: expect.stringMatching(/^(game|rules|resource)$/),
        packageDigest: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
        archiveDigest: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
        dependencies: expect.any(Array)
      });
    }
    expect(result.lockDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(Object.isFrozen(result.lock.nodes)).toBe(true);
  });

  test("produces the same lock identity for equivalent repository ordering", () => {
    const value = fixture();
    const forward = resolveExactLock(
      value.root.packageDigest,
      value.installed,
      value.approvals
    );
    const reverse = resolveExactLock(
      value.root.packageDigest,
      [...value.installed].reverse(),
      [...value.approvals].reverse()
    );
    expect(reverse).toEqual(forward);
  });

  test("rejects missing dependencies and strictly invalid child manifests", () => {
    const value = fixture();
    expect(() =>
      resolveExactLock(
        value.root.packageDigest,
        value.installed.filter(
          item => item.manifest.package.id !== "@meshwork/resources-b"
        ),
        value.approvals
      )
    ).toThrow("Missing compatible resource dependency");

    const manifest = {
      ...value.highRulesEarlierArchive.manifest,
      dependencies: [{ id: "@meshwork/game", range: "2.0.0", role: "resource" }]
    } satisfies NmeshRulesManifest;
    const cyclicRulesEarlier = validated(
      manifest,
      "6",
      value.highRulesEarlierArchive.packageDigest
    );
    const cyclicRulesLater = validated(
      manifest,
      "7",
      value.highRulesEarlierArchive.packageDigest
    );
    const approvals = buildRulesApprovalTable({
      "disk-flipping": cyclicRulesEarlier.packageDigest,
      "falling-blocks": archiveDigest("f")
    });
    expect(() =>
      resolveExactLock(
        value.root.packageDigest,
        value.installed.map(item => {
          if (item === value.highRulesEarlierArchive) return cyclicRulesEarlier;
          if (item === value.highRulesLaterArchive) return cyclicRulesLater;
          return item;
        }),
        approvals
      )
    ).toThrow("rules packages cannot have dependencies");
  });

  test("rejects ambiguous coordinates and logical identity substitutions", () => {
    const value = fixture();
    const conflicting = validated(rules("1.4.0", "e"), "3");
    expect(() =>
      resolveExactLock(
        value.root.packageDigest,
        [...value.installed, conflicting],
        value.approvals
      )
    ).toThrow("Ambiguous installed coordinate");
    const substituted = {
      ...value.resourceA,
      packageDigest: archiveDigest("0")
    };
    expect(() =>
      resolveExactLock(
        value.root.packageDigest,
        value.installed.map(item =>
          item === value.resourceA ? substituted : item
        ),
        value.approvals
      )
    ).toThrow("digest substitution");
  });

  test("builds both reviewed approval mappings including Falling scheduler schema", () => {
    const approvals = buildRulesApprovalTable({
      "disk-flipping": archiveDigest("1"),
      "falling-blocks": archiveDigest("2")
    });
    expect(approvals[0]).toMatchObject({
      rulesContract: DISK_FLIPPING_RULES_CONTRACT,
      schemas: { config: DISK_FLIPPING_CONFIG_SCHEMA }
    });
    expect(approvals[1]).toMatchObject({
      rulesContract: FALLING_BLOCKS_RULES_CONTRACT,
      schemas: {
        config: FALLING_BLOCKS_CONFIG_SCHEMA,
        schedulerPayload:
          "schema:meshwork.rules.falling-blocks.scheduler-payload:v1"
      }
    });
    expect(Object.isFrozen(approvals)).toBe(true);
    expect(Object.isFrozen(approvals[1]?.schemas)).toBe(true);
  });

  test("requires selected rules to support the game's declared topology", () => {
    const value = fixture();
    const manifest = {
      ...value.highRulesEarlierArchive.manifest,
      rules: {
        ...value.highRulesEarlierArchive.manifest.rules,
        topologies: ["hex"]
      }
    } satisfies NmeshRulesManifest;
    const incompatibleRulesEarlier = validated(manifest, "6");
    const incompatibleRulesLater = validated(manifest, "7");
    const approvals = buildRulesApprovalTable({
      "disk-flipping": incompatibleRulesEarlier.packageDigest,
      "falling-blocks": archiveDigest("f")
    });
    expect(() =>
      resolveExactLock(
        value.root.packageDigest,
        value.installed.map(item => {
          if (item === value.highRulesEarlierArchive)
            return incompatibleRulesEarlier;
          if (item === value.highRulesLaterArchive)
            return incompatibleRulesLater;
          return item;
        }),
        approvals
      )
    ).toThrow("does not support the game topology");
  });

  test("rejects incompatible kinds, ranges, compatibility, and contracts", () => {
    const value = fixture();
    const wrongContract = validated(
      resource("@meshwork/resources-a", FALLING_BLOCKS_RULES_CONTRACT),
      "4"
    );
    expect(() =>
      resolveExactLock(
        value.root.packageDigest,
        value.installed.map(item =>
          item === value.resourceA ? wrongContract : item
        ),
        value.approvals
      )
    ).toThrow("incompatible with the rules contract");

    const wrongKindManifest = {
      ...rules("1.1.0"),
      package: {
        ...rules("1.1.0").package,
        id: "@meshwork/resources-b"
      }
    } satisfies NmeshRulesManifest;
    const wrongKind = validated(wrongKindManifest, "5");
    expect(() =>
      resolveExactLock(
        value.root.packageDigest,
        value.installed.map(item =>
          item === value.resourceB ? wrongKind : item
        ),
        value.approvals
      )
    ).toThrow("Missing compatible resource dependency");

    const outOfRangeManifest = {
      ...game(),
      dependencies: game().dependencies.map(dependency =>
        dependency.id === "@meshwork/resources-b"
          ? { ...dependency, range: "^9.0.0" }
          : dependency
      )
    } satisfies NmeshGameManifest;
    const outOfRangeRoot = validated(outOfRangeManifest, "9");
    expect(() =>
      resolveExactLock(
        outOfRangeRoot.packageDigest,
        value.installed.map(item =>
          item === value.root ? outOfRangeRoot : item
        ),
        value.approvals
      )
    ).toThrow("Missing compatible resource dependency");

    const incompatibleManifest = {
      ...game(),
      compatibility: { platformApi: ">=2 <3", coreSemantics: [2] }
    } as unknown as NmeshManifest;
    const incompatibleRoot = validated(
      incompatibleManifest,
      "9",
      value.root.packageDigest
    );
    expect(() =>
      resolveExactLock(
        incompatibleRoot.packageDigest,
        value.installed.map(item =>
          item === value.root ? incompatibleRoot : item
        ),
        value.approvals
      )
    ).toThrow("unsupported compatibility");
  });

  test("rejects missing and substituted approval identities", () => {
    const value = fixture();
    expect(() =>
      resolveExactLock(value.root.packageDigest, value.installed, [])
    ).toThrow("No reviewed rules approval");
    const substitutedApproval = value.approvals.map((approval, index) =>
      index === 0
        ? { ...approval, implementationDigest: archiveDigest("0") }
        : approval
    );
    expect(() =>
      resolveExactLock(
        value.root.packageDigest,
        value.installed,
        substitutedApproval
      )
    ).toThrow("approval");
  });
});
