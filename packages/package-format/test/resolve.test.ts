import { describe, expect, test } from "bun:test";
import {
  resolvePackages,
  validateNmeshArchive,
  type NmeshAuthorManifest,
  type NmeshPackageKind,
  type ValidatedNmeshPackage
} from "../src/index.js";
import {
  assetsArchive,
  encoder,
  fixtureArchive,
  packageDescriptor
} from "./archive-fixtures.js";

function graphPackage(
  id: string,
  dependencies: NmeshAuthorManifest["dependencies"] = {},
  kind: NmeshPackageKind = "lib",
  version = "1.0.0"
): Promise<ValidatedNmeshPackage> {
  const descriptor = packageDescriptor(kind);
  const assets = kind === "assets";
  return validateNmeshArchive(
    fixtureArchive(
      { ...descriptor, package: { id, version, kind }, dependencies },
      [
        {
          name: descriptor.entry,
          bytes: encoder.encode(assets ? "{}" : "export default 1;"),
          mediaType: assets ? "application/json" : "text/javascript"
        }
      ]
    )
  );
}

describe("exact package graph resolution", () => {
  test("orders transitive dependencies by import specifier, shares aliases, and permits application reuse", async () => {
    const shared = await graphPackage("@fixture/shared", {}, "assets");
    const sharedV2 = await graphPackage(
      "@fixture/shared",
      {},
      "assets",
      "2.0.0"
    );
    const older = { id: "@fixture/shared", version: "1.0.0" };
    const template = await graphPackage(
      "@fixture/template",
      { older },
      "template"
    );
    const application = await graphPackage(
      "@fixture/base",
      { older },
      "application"
    );
    const root = await graphPackage(
      "@fixture/root",
      {
        zBase: { id: "@fixture/base", version: "1.0.0" },
        bShared: { id: "@fixture/shared", version: "2.0.0" },
        aTemplate: { id: "@fixture/template", version: "1.0.0" },
        anotherAlias: { id: "@fixture/template", version: "1.0.0" }
      },
      "application"
    );
    const expected = [shared, template, sharedV2, application, root];
    const installed = [application, root, template, sharedV2, shared];
    expect(resolvePackages(root, installed)).toEqual(expected);
    expect(resolvePackages(root, [...installed].reverse())).toEqual(expected);
  });

  test("never substitutes a different version for a missing dependency", async () => {
    const root = await graphPackage("@fixture/root", {
      alias: { id: "@fixture/library", version: "2.0.0" }
    });
    const otherVersion = await graphPackage("@fixture/library");
    expect(() => resolvePackages(root, [otherVersion])).toThrow(
      "missing @fixture/library@2.0.0 imported as alias by @fixture/root@1.0.0"
    );
  });

  test("rejects transitive cycles involving the root even if it is not installed", async () => {
    const root = await graphPackage("@fixture/root", {
      child: { id: "@fixture/child", version: "1.0.0" }
    });
    const child = await graphPackage("@fixture/child", {
      parent: { id: "@fixture/root", version: "1.0.0" }
    });
    expect(() => resolvePackages(root, [child])).toThrow(
      "dependency cycle: @fixture/root@1.0.0 -> @fixture/child@1.0.0 -> @fixture/root@1.0.0"
    );
  });

  test("requires a single installed record and both original digests for each coordinate", async () => {
    const root = await validateNmeshArchive(assetsArchive());
    const same = await validateNmeshArchive(assetsArchive());
    const reencoded = await validateNmeshArchive(assetsArchive(undefined, 8));
    const changed = await validateNmeshArchive(
      assetsArchive(encoder.encode("{}"))
    );
    expect(resolvePackages(root, [same])).toEqual([root]);
    expect(() => resolvePackages(root, [same, same])).toThrow(
      "duplicate installed coordinate @fixture/assets@1.0.0"
    );
    expect(reencoded.packageDigest).toBe(root.packageDigest);
    expect(reencoded.archiveDigest).not.toBe(root.archiveDigest);
    for (const conflict of [reencoded, changed])
      expect(() => resolvePackages(root, [conflict])).toThrow(
        "different content for installed coordinate @fixture/assets@1.0.0"
      );
  });
});
