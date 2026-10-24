import { describe, expect, test } from "bun:test";
import {
  NMESH_IMAGE_MAX_BYTES,
  computePackageDigest,
  validateNmeshManifest,
  type NmeshManifest
} from "../src/index.js";

const HASH = `sha256:${"a".repeat(64)}`;

function common(kind: "game" | "rules" | "resource", id: string) {
  return {
    formatVersion: 1,
    apiVersion: 1,
    coreSemanticsVersion: 2,
    package: { id, version: "1.2.3", kind },
    compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
    dependencies: [] as Array<{ id: string; range: string; role: string }>,
    files: {}
  };
}

function gameManifest() {
  return {
    ...common("game", "@meshwork/game"),
    dependencies: [
      { id: "@meshwork/rules-disk", range: "^1.0.0", role: "rules" },
      { id: "@meshwork/resources-a", range: "1.2.3", role: "resource" }
    ],
    files: {
      "game/config.json": {
        sha256: HASH,
        bytes: 2,
        mediaType: "application/json"
      }
    },
    game: {
      gameId: "disk-flipping",
      rules: "@meshwork/rules-disk",
      config: "game/config.json",
      topology: "square",
      defaultResources: ["@meshwork/resources-a"]
    }
  };
}

function rulesManifest() {
  return {
    ...common("rules", "@meshwork/rules-disk"),
    files: {
      "rules/defaults.json": {
        sha256: HASH,
        bytes: 2,
        mediaType: "application/json"
      }
    },
    rules: {
      contract: "@meshwork/rules-disk-flipping/v1",
      topologies: ["square"],
      defaults: "rules/defaults.json"
    }
  };
}

function resourceManifest() {
  return {
    ...common("resource", "@meshwork/resources-a"),
    files: {
      "resources/board.png": {
        sha256: HASH,
        bytes: 100,
        mediaType: "image/png"
      },
      "resources/en.json": {
        sha256: `sha256:${"b".repeat(64)}`,
        bytes: 2,
        mediaType: "application/json"
      }
    },
    resource: {
      contracts: ["@meshwork/rules-disk-flipping/v1"],
      assets: { board: "resources/board.png" },
      locales: { en: "resources/en.json" }
    }
  };
}

function copy<T>(value: T): T {
  return structuredClone(value);
}

describe(".nmesh manifest contract", () => {
  test("validates and deeply freezes all three package kinds", () => {
    for (const value of [gameManifest(), rulesManifest(), resourceManifest()]) {
      const manifest = validateNmeshManifest(value);
      expect(manifest.package.kind).toBe(value.package.kind);
      expect(Object.isFrozen(manifest)).toBe(true);
      expect(Object.isFrozen(manifest.package)).toBe(true);
      expect(Object.isFrozen(manifest.dependencies)).toBe(true);
      expect(Object.isFrozen(manifest.files)).toBe(true);
      expect(computePackageDigest(manifest)).toMatch(/^sha256:[0-9a-f]{64}$/);
    }
  });

  test("rejects unknown fields and duplicate semantic entries", () => {
    expect(() =>
      validateNmeshManifest({ ...gameManifest(), executable: "x" })
    ).toThrow("unknown field");
    const duplicateDependency = copy(gameManifest());
    duplicateDependency.dependencies.push({
      id: "@meshwork/rules-disk",
      range: "1.0.0",
      role: "resource"
    });
    expect(() => validateNmeshManifest(duplicateDependency)).toThrow(
      "duplicate dependency"
    );
    const duplicateContract = copy(resourceManifest());
    duplicateContract.resource.contracts.push(
      "@meshwork/rules-disk-flipping/v1"
    );
    expect(() => validateNmeshManifest(duplicateContract)).toThrow("duplicate");
  });

  test("enforces IDs, exact versions, exact/caret ranges, and display bounds", () => {
    for (const id of [
      "meshwork/game",
      "@Meshwork/game",
      "@meshwork/-game"
    ] as const) {
      const value = gameManifest();
      value.package.id = id;
      expect(() => validateNmeshManifest(value)).toThrow("package ID");
    }
    const version = gameManifest();
    version.package.version = "1.2";
    expect(() => validateNmeshManifest(version)).toThrow("major.minor.patch");
    const range = gameManifest();
    range.dependencies[0]!.range = ">=1.0.0";
    expect(() => validateNmeshManifest(range)).toThrow("exact or caret");
    const title = gameManifest();
    Object.assign(title.package, { title: "x".repeat(129) });
    expect(() => validateNmeshManifest(title)).toThrow("128 UTF-8 bytes");
    const pairedSurrogate = gameManifest();
    Object.assign(pairedSurrogate.package, {
      title: "Valid pair \ud83d\ude00"
    });
    expect(validateNmeshManifest(pairedSurrogate).package.title).toBe(
      "Valid pair \ud83d\ude00"
    );
    for (const illFormed of ["\ud800", "\udc00", "x\ud800"] as const) {
      const invalidText = gameManifest();
      Object.assign(invalidText.package, { description: illFormed });
      expect(() => validateNmeshManifest(invalidText)).toThrow(
        "unpaired UTF-16 surrogate"
      );
    }
  });

  test("accepts bounded game IDs and canonical topology subsets", () => {
    const game = gameManifest();
    game.game.gameId = "unknown-well-formed-game";
    game.game.topology = "hex";
    expect(validateNmeshManifest(game)).toMatchObject({
      game: {
        gameId: "unknown-well-formed-game",
        topology: "hex"
      }
    });

    const rules = rulesManifest();
    rules.rules.topologies = ["square", "hex", "graph"];
    expect(validateNmeshManifest(rules)).toMatchObject({
      rules: { topologies: ["square", "hex", "graph"] }
    });

    const malformed = gameManifest();
    malformed.game.gameId = "Not-Kebab";
    expect(() => validateNmeshManifest(malformed)).toThrow(
      "lowercase kebab-case"
    );
    const duplicate = rulesManifest();
    const oversizedId = gameManifest();
    oversizedId.game.gameId = `g-${"x".repeat(63)}`;
    expect(() => validateNmeshManifest(oversizedId)).toThrow(
      "at most 64 characters"
    );
    duplicate.rules.topologies = ["hex", "hex"];
    expect(() => validateNmeshManifest(duplicate)).toThrow("duplicate");
    const noncanonical = rulesManifest();
    noncanonical.rules.topologies = ["hex", "square"];
    expect(() => validateNmeshManifest(noncanonical)).toThrow("canonical");
    const empty = rulesManifest();
    empty.rules.topologies = [];
    expect(() => validateNmeshManifest(empty)).toThrow("nonempty");
  });

  test("enforces path, file, and kind-specific bounds", () => {
    const oversized = resourceManifest();
    oversized.files["resources/board.png"]!.bytes = NMESH_IMAGE_MAX_BYTES + 1;
    expect(() => validateNmeshManifest(oversized)).toThrow("size quota");
    const wrongRoot = rulesManifest();
    wrongRoot.rules.defaults = "rules/" + "x".repeat(235) + ".json";
    expect(() => validateNmeshManifest(wrongRoot)).toThrow(
      "normalized ASCII path"
    );
    expect(() =>
      validateNmeshManifest({ ...rulesManifest(), game: gameManifest().game })
    ).toThrow("exactly one kind object");
  });
  test("rejects strict-JSON-forbidden resource map keys", () => {
    for (const reservedKey of [
      "__proto__",
      "constructor",
      "prototype"
    ] as const) {
      const reserved = resourceManifest();
      const locales = reserved.resource.locales as Record<string, string>;
      delete locales.en;
      Object.defineProperty(locales, reservedKey, {
        value: "resources/en.json",
        enumerable: true,
        configurable: true
      });
      expect(() => validateNmeshManifest(reserved)).toThrow("invalid key");
    }
  });

  test("validates public package-digest inputs before hashing", () => {
    const invalidText = gameManifest();
    Object.assign(invalidText.package, { title: "\ud800" });
    expect(() =>
      computePackageDigest(invalidText as unknown as NmeshManifest)
    ).toThrow("unpaired UTF-16 surrogate");

    const invalidKey = resourceManifest();
    const locales = invalidKey.resource.locales as Record<string, string>;
    delete locales.en;
    Object.defineProperty(locales, "constructor", {
      value: "resources/en.json",
      enumerable: true,
      configurable: true
    });
    expect(() =>
      computePackageDigest(invalidKey as unknown as NmeshManifest)
    ).toThrow("invalid key constructor");
  });

  test("enforces kind roots and depth-one dependency semantics", () => {
    const missingRules = gameManifest();
    missingRules.dependencies = missingRules.dependencies.filter(
      item => item.role !== "rules"
    );
    expect(() => validateNmeshManifest(missingRules)).toThrow(
      "exactly one matching rules"
    );
    const childDependency = rulesManifest();
    childDependency.dependencies.push({
      id: "@meshwork/other",
      range: "1.0.0",
      role: "resource"
    });
    expect(() => validateNmeshManifest(childDependency)).toThrow(
      "cannot have dependencies"
    );
    const unlisted = resourceManifest();
    unlisted.resource.assets.board = "resources/missing.png";
    expect(() => validateNmeshManifest(unlisted)).toThrow(
      "listed compatible file"
    );
  });

  test("requires game and rules payload declarations to exhaust their closed schemas", () => {
    for (const [manifestFactory, root] of [
      [gameManifest, "game"],
      [rulesManifest, "rules"]
    ] as const) {
      expect(() => validateNmeshManifest(manifestFactory())).not.toThrow();
      for (const [name, mediaType, bytes] of [
        ["orphan.json", "application/json", 2],
        ["orphan.png", "image/png", 33]
      ] as const) {
        const orphaned = manifestFactory();
        Object.assign(orphaned.files, {
          [`${root}/${name}`]: { sha256: HASH, bytes, mediaType }
        });
        expect(() => validateNmeshManifest(orphaned)).toThrow(
          "must exhaustively reference every file"
        );
      }
    }
  });
});
