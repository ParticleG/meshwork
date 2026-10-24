import { afterEach, describe, expect, test } from "bun:test";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  computeStaticSourceClosureDigest,
  discoverStaticSourceClosure,
  RULESET_DIGEST_TARGETS,
  verifyRulesetDigest
} from "./verify-ruleset-digests";

const roots: string[] = [];

function writeSource(root: string, path: string, source: string): void {
  const absolutePath = join(root, path);
  mkdirSync(dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, source);
}

function createRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "meshwork-rules-digest-"));
  roots.push(root);
  return root;
}

function target(
  closureFiles: readonly string[],
  implementationDigest = "sha256:pending",
  generatedFiles: readonly string[] = []
) {
  return {
    approval: {
      implementationId: "fixture.rules",
      implementationDigest,
      metadata: {
        digestProcess: "meshwork-static-source-closure-sha256:v1" as const,
        closureVersion: 1 as const,
        closureFiles
      }
    },
    entryFiles: ["rules/entry.ts"],
    generatedFiles
  };
}

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

describe("ruleset source-closure digests", () => {
  test("registers every reviewed first-party rules closure", () => {
    expect(
      RULESET_DIGEST_TARGETS.map(target => target.approval.implementationId)
    ).toEqual([
      "meshwork.rules.disk-flipping.g1",
      "meshwork.rules.falling-blocks.g2",
      "meshwork.rules.micro-tactics.g4",
      "meshwork.rules.match-three.g5",
      "meshwork.rules.capsule-virus.g6",
      "meshwork.rules.falling-blocks.v2"
    ]);
  });

  test("discovers the complete sorted relative static closure", () => {
    const root = createRoot();
    writeSource(
      root,
      "rules/entry.ts",
      'import { value } from "./dep"; export const result = value;\n'
    );
    writeSource(root, "rules/dep.ts", "export const value = 1;\n");

    expect(
      discoverStaticSourceClosure(root, "fixture.rules", ["rules/entry.ts"])
    ).toEqual(["rules/dep.ts", "rules/entry.ts"]);
    expect(
      computeStaticSourceClosureDigest(
        root,
        target(["rules/dep.ts", "rules/entry.ts"])
      )
    ).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  test("fails when a new transitive static import is not declared", () => {
    const root = createRoot();
    writeSource(root, "rules/entry.ts", 'import "./new-behavior";\n');
    writeSource(
      root,
      "rules/new-behavior.ts",
      "export const changed = true;\n"
    );

    expect(() =>
      computeStaticSourceClosureDigest(root, target(["rules/entry.ts"]))
    ).toThrow("declared closure does not match transitive static imports");
  });

  test("excludes only an explicitly discovered generated digest module", () => {
    const root = createRoot();
    writeSource(
      root,
      "rules/entry.ts",
      'import "./behavior"; import "./generated";\n'
    );
    writeSource(root, "rules/behavior.ts", "export const value = 1;\n");
    writeSource(
      root,
      "rules/generated.ts",
      'export const digest = "pending";\n'
    );
    const digest = computeStaticSourceClosureDigest(
      root,
      target(["rules/behavior.ts", "rules/entry.ts"], "sha256:pending", [
        "rules/generated.ts"
      ])
    );

    writeSource(
      root,
      "rules/generated.ts",
      'export const digest = "updated";\n'
    );
    expect(
      computeStaticSourceClosureDigest(
        root,
        target(["rules/behavior.ts", "rules/entry.ts"], "sha256:pending", [
          "rules/generated.ts"
        ])
      )
    ).toBe(digest);
  });

  test("rejects a symlinked source that escapes the workspace", () => {
    const root = createRoot();
    const outside = createRoot();
    writeSource(root, "rules/entry.ts", 'import "./outside";\n');
    writeSource(outside, "outside.ts", "export const escaped = true;\n");
    symlinkSync(join(outside, "outside.ts"), join(root, "rules/outside.ts"));

    expect(() =>
      discoverStaticSourceClosure(root, "fixture.rules", ["rules/entry.ts"])
    ).toThrow("source path escapes workspace");
  });

  test("fails closed when source bytes no longer match the pinned digest", () => {
    const root = createRoot();
    writeSource(root, "rules/entry.ts", "export const value = 1;\n");
    const pending = target(["rules/entry.ts"]);
    const digest = computeStaticSourceClosureDigest(root, pending);
    verifyRulesetDigest(root, target(["rules/entry.ts"], digest));

    writeSource(root, "rules/entry.ts", "export const value = 2;\n");
    expect(() =>
      verifyRulesetDigest(root, target(["rules/entry.ts"], digest))
    ).toThrow("implementation digest mismatch");
  });
});
