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
  expect(guestSettings).toHaveLength(0);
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
