import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { createMemoryHistory, createRouter } from "vue-router";
import { selectGrants } from "../src/features/play/permissions";
import {
  packageDetailsPath,
  packagePlayTarget,
  readLaunchSeed,
  recordPlayTarget,
  routeValue
} from "../src/router/platform-paths";
import type { ValidatedNmeshPackage } from "../src/runtime/platform";

const importedApp = {
  manifest: {
    formatVersion: 2,
    package: {
      id: "@external/my-game",
      version: "2.3.1",
      kind: "application",
      title: "Catalog proof"
    },
    entry: "main.js",
    dependencies: {},
    files: {}
  },
  archiveDigest: `sha256:${"a".repeat(64)}`,
  packageDigest: `sha256:${"b".repeat(64)}`,
  entries: {},
  payloads: {},
  images: {}
} satisfies ValidatedNmeshPackage;

describe("application library routing", () => {
  test("a namespaced imported app round-trips through the generic exact-version route", () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: "/play/:gameId", name: "//play/[gameId]", component: {} }
      ]
    });
    const link = router.resolve(packagePlayTarget(importedApp));
    expect(link.path).toContain("%2F");
    expect(router.resolve(link.fullPath)).toMatchObject({
      params: { gameId: "@external/my-game" },
      query: { version: "2.3.1" }
    });
    const details = packageDetailsPath(importedApp);
    expect(decodeURIComponent(details.slice("/library/".length))).toBe(
      importedApp.packageDigest
    );
  });

  test("an interactive save and a read-only replay have separate fixed routes", () => {
    expect(recordPlayTarget({ kind: "save", id: "save-id" })).toEqual({
      path: "/records/view",
      query: { id: "save-id" }
    });
    expect(recordPlayTarget({ kind: "replay", id: "replay-id" })).toEqual({
      path: "/replay",
      query: { id: "replay-id" }
    });
    expect(routeValue(["unexpected", "repeat"])).toBe("");
  });

  test("seed parsing distinguishes missing, valid zero, and invalid input", () => {
    expect(readLaunchSeed(undefined)).toBeUndefined();
    expect(readLaunchSeed("0")).toBe(0);
    expect(readLaunchSeed("8")).toBe(8);
    expect(readLaunchSeed("4294967295")).toBe(0xffffffff);
    for (const invalid of [
      null,
      "",
      "-1",
      "1.5",
      "1e3",
      "4294967296",
      ["8", "9"]
    ]) {
      expect(readLaunchSeed(invalid)).toBeNull();
    }
  });
});

describe("session grants", () => {
  const request = {
    network: ["https://example.invalid", "https://other.invalid"],
    userData: true
  };

  test("no access is granted without explicit selection", () => {
    expect(selectGrants(request, [], false)).toEqual({
      network: [],
      userData: false
    });
  });

  test("only selected, declared permissions are forwarded", () => {
    expect(
      selectGrants(
        request,
        ["https://other.invalid", "https://different.invalid"],
        true
      )
    ).toEqual({
      network: ["https://other.invalid"],
      userData: true
    });
    expect(selectGrants(undefined, request.network, true)).toEqual({
      network: [],
      userData: false
    });
  });
});

test("the archive import form supports one explicit multiple-file installation", async () => {
  const source = await readFile(
    new URL("../src/features/installer/ImportPackages.vue", import.meta.url),
    "utf8"
  );
  expect(source).toMatch(/<q-file\b[^>]*\baccept="\.nmesh"[^>]*\bmultiple\b/);
  expect(source).toContain('@click="install"');
  expect(source).toContain("await installFiles(files)");
  expect(source).toContain('role="alert"');
  expect(source).toContain('role="status"');
});
