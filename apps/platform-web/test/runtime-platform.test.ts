import { afterAll, expect, mock, spyOn, test } from "bun:test";
import { rejects } from "node:assert/strict";
import type { JsonValue } from "@meshwork/core";
import type { ValidatedNmeshPackage } from "@meshwork/package-format";
import type { SessionRecord } from "../src/runtime/session";
import type { AppSettings } from "../src/runtime/storage";
import { pack } from "./runtime-fixtures";

const installed: ValidatedNmeshPackage[] = [];
const appSettings = new Map<string, AppSettings>();
const records = new Map<string, SessionRecord>();
const guestSettings: unknown[] = [];

void mock.module("../src/runtime/storage", () => ({
  listInstalled: async () => installed,
  hasCatalogMarker: async () => true,
  installArchives: async () => {},
  deleteInstalled: async () => {},
  getEntries: async () => [...records.values()],
  async readEntry(id: string) {
    const record = records.get(id);
    if (!record) throw new Error(`Record ${id} was not found`);
    return record;
  },
  async putEntry(record: SessionRecord) {
    records.set(record.id, record);
  },
  async deleteEntry(id: string) {
    records.delete(id);
  },
  readUser: async () => null,
  writeUser: async () => {},
  readAppSettings: async (id: string) => appSettings.get(id),
  async writeAppSettings(value: AppSettings) {
    appSettings.set(value.application, value);
  },
  async deleteAppSettings(id: string) {
    appSettings.delete(id);
  }
}));
void mock.module("../src/runtime/engine/client", () => ({
  async createGuest(_graph: unknown, _root: unknown, settings: unknown) {
    guestSettings.push(settings);
    return {
      initial: async (seed: number) => seed,
      update: async (state: JsonValue) => Number(state) + 1,
      view: async (state: JsonValue) => ({
        width: 1,
        height: 1,
        cells: [],
        actions: [],
        status: `state ${JSON.stringify(state)}`
      }),
      close() {}
    };
  }
}));
// A shell-only distribution has no bundled catalog to seed.
const catalog = spyOn(globalThis, "fetch").mockResolvedValue(
  new Response(null, { status: 404 })
);
afterAll(() => catalog.mockRestore());

// A dynamic import is required so the storage and engine test doubles replace the real modules first.
const platform = await import("../src/runtime/platform");
const grants = { network: [], userData: false };

const lib = await pack({
  id: "@example/lib",
  kind: "lib",
  settings: {
    ghost: {
      type: "boolean",
      label: "Ghost piece",
      category: "display",
      live: true,
      default: true
    }
  }
});
const app = await pack({
  id: "@example/app",
  dependencies: { "@example/lib": { id: "@example/lib", version: "1.0.0" } },
  settings: {
    speed: {
      type: "integer",
      label: "Speed",
      category: "gameplay",
      minimum: 1,
      maximum: 9,
      default: 5
    }
  }
});
const future = await pack({ id: "@example/future", abi: 3 });
const current = await pack({ id: "@example/legacy" });
// Archives can no longer omit `abi`; installed rows from before it existed still can.
const legacy: ValidatedNmeshPackage = {
  ...current,
  manifest: { ...current.manifest, abi: undefined }
};
installed.push(lib, app, future, legacy);

test("launching requires the runtime interface this host implements", async () => {
  const before = guestSettings.length;
  expect(platform.HOST_ABI).toBe(2);
  const message = (abi: number) =>
    `This application targets runtime interface ${abi}; this platform supports interface 2`;
  await rejects(platform.startGame("@example/legacy", "1.0.0", 1, grants), {
    message: message(1)
  });
  await rejects(platform.startGame("@example/future", "1.0.0", 1, grants), {
    message: message(3)
  });
  records.set("legacy", {
    id: "legacy",
    title: "Legacy",
    kind: "save",
    createdAt: 0,
    packageId: "@example/legacy",
    version: "1.0.0",
    seed: 1,
    pins: [],
    settings: {},
    initialHash: "",
    steps: []
  });
  await rejects(platform.openRecord("legacy", grants), {
    message: message(1)
  });
  records.delete("legacy");
  expect(guestSettings).toHaveLength(before);
});

test("old local records stay listed but cannot be opened or stamped as ABI 2", async () => {
  const before = guestSettings.length;
  const old: SessionRecord = {
    id: "old-abi",
    title: "Old save",
    kind: "save",
    createdAt: 0,
    packageId: "@example/app",
    version: "1.0.0",
    seed: 1,
    pins: [],
    settings: {},
    initialHash: "",
    steps: []
  };
  // IndexedDB rows written by ABI 1 have no settings, with or without an identity.
  Reflect.deleteProperty(old, "settings");
  records.set(old.id, old);
  try {
    for (const stamped of [false, true]) {
      if (stamped) {
        old.guestAbiVersion = 1;
        old.engineIdentity = "meshwork-engine-1";
      }
      await rejects(
        platform.openRecord(old.id, grants),
        /unsupported guest ABI/
      );
      await rejects(
        platform.exportRecord(old.id, false),
        /unsupported guest ABI/
      );
      const listed = (await platform.listRecords()).find(
        entry => entry.id === old.id
      );
      expect(listed?.incompatibility).toContain("unsupported guest ABI");
    }
    expect(guestSettings).toHaveLength(before);
  } finally {
    records.delete(old.id);
  }
});

test("new games resolve stored user values; records keep their own settings", async () => {
  appSettings.set("@example/app", {
    application: "@example/app",
    values: { "@example/app": { speed: 9 }, "@example/lib": { ghost: false } }
  });
  const stored = {
    "@example/lib@1.0.0": { ghost: false },
    "@example/app@1.0.0": { speed: 9 }
  };
  const live = await platform.startGame("@example/app", "1.0.0", 7, grants);
  expect(live.settings).toEqual(stored);
  expect(guestSettings.at(-1)).toEqual(stored);
  await live.input({ type: "cell", x: 0, y: 0, at: 5 });
  await live.save("save");
  live.close();
  const [saved] = [...records.values()];
  expect(saved?.settings).toEqual(stored);

  appSettings.set("@example/app", {
    application: "@example/app",
    values: { "@example/app": { speed: 2 } }
  });
  const resumed = await platform.openRecord(saved!.id, grants);
  expect(resumed.settings).toEqual(stored);
  expect(guestSettings.at(-1)).toEqual(stored);
  expect(resumed.scene.status).toBe("state 8");
  resumed.close();
  const fresh = await platform.startGame("@example/app", "1.0.0", 7, grants);
  expect(fresh.settings).toEqual({
    "@example/lib@1.0.0": { ghost: true },
    "@example/app@1.0.0": { speed: 2 }
  });
  fresh.close();

  records.set("mismatch", {
    ...saved!,
    id: "mismatch",
    settings: { "@example/app@1.0.0": { speed: 2 } }
  });
  await rejects(
    platform.openRecord("mismatch", grants),
    /Record settings do not match its packages/
  );
});

test("portable sessions restore launch and live settings, not the recipient's profile", async () => {
  const id = "@example/app";
  const previous = appSettings.get(id);
  const existing = new Set(records.keys());
  appSettings.set(id, { application: id, values: { [id]: { speed: 8 } } });
  try {
    const game = await platform.startGame(id, "1.0.0", 42, grants);
    const changes = { "@example/lib@1.0.0": { ghost: false } };
    await game.input({ type: "settings", changes, at: 123 });
    await game.save("save");
    game.close();
    const source = [...records.values()].find(
      entry => !existing.has(entry.id)
    )!;
    const recipient = { application: id, values: { [id]: { speed: 2 } } };
    appSettings.set(id, recipient);
    for (const bundled of [false, true]) {
      // The feature preview stored ABI 2 settings but no runtime identity.
      if (bundled) {
        delete source.guestAbiVersion;
        delete source.engineIdentity;
      }
      const file = await platform.exportRecord(source.id, bundled);
      await platform.importRecord(file);
      const imported = [...records.values()].at(-1)!;
      expect(imported.id).not.toBe(source.id);
      expect(imported.guestAbiVersion).toBe(2);
      expect(imported.settings).toEqual({
        "@example/app@1.0.0": { speed: 8 },
        "@example/lib@1.0.0": { ghost: true }
      });
      const resumed = await platform.openRecord(imported.id, grants);
      expect(guestSettings.at(-1)).toEqual(imported.settings);
      expect(resumed.settings).toEqual({ ...imported.settings, ...changes });
      expect(resumed.lastAt).toBe(123);
      expect(appSettings.get(id)).toEqual(recipient);
      resumed.close();
    }
    source.steps[0]!.hash = "a".repeat(64);
    await rejects(platform.exportRecord(source.id, false), /Replay diverged/);
  } finally {
    for (const key of records.keys())
      if (!existing.has(key)) records.delete(key);
    if (previous) appSettings.set(id, previous);
    else appSettings.delete(id);
  }
});

test("an application's graph resolves without launching it", async () => {
  expect(
    (await platform.applicationGraph("@example/app", "1.0.0")).map(
      pkg => pkg.manifest.package.id
    )
  ).toEqual(["@example/lib", "@example/app"]);
  await rejects(
    platform.applicationGraph("@example/lib", "1.0.0"),
    /Application is not installed/
  );
});
