import { describe, expect, test } from "bun:test";
import {
  packNmesh,
  validateNmeshArchive,
  type NmeshResourceAuthorManifest,
  type Sha256Digest
} from "@meshwork/package-format";
import { IndexedDbPackageRepository } from "../src/platform/packages/indexeddb-repository";
import { computeLockDigest } from "../src/platform/packages/lock";
import { MemoryPackageRepository } from "../src/platform/packages/memory-repository";
import type {
  ActivationRecord,
  ExactLock,
  InstalledNmeshPackage,
  PackageReference
} from "../src/platform/packages/types";

const encoder = new TextEncoder();
const IMPLEMENTATION_DIGEST = `sha256:${"9".repeat(64)}` as Sha256Digest;

async function packageFixture(
  version: string,
  archiveText = `archive-${version}`
): Promise<InstalledNmeshPackage> {
  const payloadPath = "resources/en.json";
  const payloadBytes = encoder.encode(JSON.stringify({ archiveText }));
  const manifest: NmeshResourceAuthorManifest = {
    formatVersion: 1,
    apiVersion: 1,
    coreSemanticsVersion: 2,
    package: { id: "@meshwork/resource-test", version, kind: "resource" },
    compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
    dependencies: [],
    resource: {
      contracts: ["@meshwork/rules-test/v1"],
      assets: {},
      locales: { en: payloadPath }
    }
  };
  const packed = await packNmesh({
    manifest,
    files: { [payloadPath]: payloadBytes }
  });
  return {
    ...(await validateNmeshArchive(packed.bytes)),
    archiveBytes: packed.bytes
  };
}

function activationFixture(record: InstalledNmeshPackage): ActivationRecord {
  const lock: ExactLock = {
    lockVersion: 1,
    rootPackageDigest: record.packageDigest,
    platformApiVersion: 1,
    coreSemanticsVersion: 2,
    nodes: [
      {
        id: record.manifest.package.id,
        version: record.manifest.package.version,
        kind: record.manifest.package.kind,
        packageDigest: record.packageDigest,
        archiveDigest: record.archiveDigest,
        dependencies: []
      }
    ],
    rulesApproval: {
      rulesPackageDigest: record.packageDigest,
      rulesContract: "@meshwork/rules-test/v1",
      apiVersion: 1,
      coreSemanticsVersion: 2,
      implementationId: "meshwork.rules.test",
      implementationDigest: IMPLEMENTATION_DIGEST,
      schemas: {
        command: "meshwork.schema.command.test.v1",
        config: "meshwork.schema.config.test.v1",
        state: "meshwork.schema.state.test.v1",
        event: "meshwork.schema.event.test.v1"
      }
    }
  };
  return {
    lock,
    lockDigest: computeLockDigest(lock),
    selectedResourcePackageDigest: record.packageDigest
  };
}

function reference(record: InstalledNmeshPackage): PackageReference {
  return {
    packageDigest: record.packageDigest,
    archiveDigest: record.archiveDigest
  };
}

async function corruptIndexedDbArchive(
  referenceValue: PackageReference
): Promise<void> {
  if (!globalThis.indexedDB) throw new Error("IndexedDB unavailable");
  const open = globalThis.indexedDB.open("meshwork-packages", 1);
  const {
    promise: opened,
    resolve: resolveOpen,
    reject: rejectOpen
  } = Promise.withResolvers<IDBDatabase>();
  open.onsuccess = () => resolveOpen(open.result);
  open.onerror = () => rejectOpen(open.error);
  const database = await opened;
  const transaction = database.transaction("packages", "readwrite");
  const store = transaction.objectStore("packages");
  const key = `${referenceValue.packageDigest}\u0000${referenceValue.archiveDigest}`;
  const get = store.get(key) as IDBRequest<{
    key: string;
    packageDigest: Sha256Digest;
    archiveDigest: Sha256Digest;
    value: InstalledNmeshPackage;
  }>;
  const {
    promise: loaded,
    resolve: resolveLoad,
    reject: rejectLoad
  } = Promise.withResolvers<typeof get.result>();
  get.onsuccess = () => resolveLoad(get.result);
  get.onerror = () => rejectLoad(get.error);
  const stored = await loaded;
  stored.value.archiveBytes[0] ^= 0xff;
  store.put(stored);
  const {
    promise: completed,
    resolve: resolveComplete,
    reject: rejectComplete
  } = Promise.withResolvers<void>();
  transaction.oncomplete = () => resolveComplete();
  transaction.onabort = () => rejectComplete(transaction.error);
  transaction.onerror = () => undefined;
  await completed;
  database.close();
}

async function overwriteIndexedDbValue(
  storeName: "packages" | "state",
  key: string,
  transform: (value: unknown) => unknown
): Promise<void> {
  if (!globalThis.indexedDB) throw new Error("IndexedDB unavailable");
  const open = globalThis.indexedDB.open("meshwork-packages", 1);
  const opened = Promise.withResolvers<IDBDatabase>();
  open.onsuccess = () => opened.resolve(open.result);
  open.onerror = () => opened.reject(open.error);
  const database = await opened.promise;
  const transaction = database.transaction(storeName, "readwrite");
  const store = transaction.objectStore(storeName);
  const loaded = Promise.withResolvers<unknown>();
  const get = store.get(key);
  get.onsuccess = () => loaded.resolve(get.result);
  get.onerror = () => loaded.reject(get.error);
  const transformed = transform(await loaded.promise);
  if (storeName === "packages") store.put(transformed);
  else store.put(transformed, key);
  const completed = Promise.withResolvers<void>();
  transaction.oncomplete = () => completed.resolve();
  transaction.onabort = () => completed.reject(transaction.error);
  transaction.onerror = () => undefined;
  await completed.promise;
  database.close();
}
describe("MemoryPackageRepository", () => {
  test("publishes no part of a failed batch", async () => {
    const repository = new MemoryPackageRepository();
    const first = await packageFixture("1.0.0");
    const corrupt = await packageFixture("2.0.0");
    corrupt.archiveBytes[0] ^= 0xff;

    expect(repository.installBatch([first, corrupt])).rejects.toThrow(
      "Corrupt archive bytes"
    );
    expect(await repository.list()).toEqual([]);
    expect(await repository.getActive()).toBeUndefined();
  });

  test("serializes concurrent copy-on-write installs without losing either commit", async () => {
    const repository = new MemoryPackageRepository();
    const first = await packageFixture("1.0.0");
    const second = await packageFixture("2.0.0");

    await Promise.all([
      repository.installBatch([first]),
      repository.installBatch([second])
    ]);

    expect(
      (await repository.list()).map(item => item.manifest.package.version)
    ).toEqual(["1.0.0", "2.0.0"]);
  });

  test("rolls failed activation back to the prior exact lock", async () => {
    const repository = new MemoryPackageRepository();
    const installed = await packageFixture("1.0.0");
    const active = activationFixture(installed);
    await repository.installBatch([installed], active);

    const missing = await packageFixture("2.0.0");
    expect(repository.activate(activationFixture(missing))).rejects.toThrow(
      "missing package"
    );
    expect(await repository.getActive()).toEqual(active);
  });

  test("does not swap active state when activation is aborted at commit", async () => {
    const repository = new MemoryPackageRepository();
    const first = await packageFixture("1.0.0");
    const second = await packageFixture("2.0.0");
    const active = activationFixture(first);
    await repository.installBatch([first, second], active);
    const controller = new AbortController();
    controller.abort();

    expect(
      repository.activate(activationFixture(second), {
        signal: controller.signal
      })
    ).rejects.toHaveProperty("name", "AbortError");
    expect(await repository.getActive()).toEqual(active);
  });

  test("rejects a selected resource outside the exact activation lock", async () => {
    const repository = new MemoryPackageRepository();
    const first = await packageFixture("1.0.0");
    const second = await packageFixture("2.0.0");
    const active = activationFixture(first);
    await repository.installBatch([first, second], active);

    expect(
      repository.activate({
        ...active,
        selectedResourcePackageDigest: second.packageDigest
      })
    ).rejects.toThrow("not part of the activation lock");
    expect(await repository.getActive()).toEqual(active);
  });

  test("rejects an exact digest key with different or corrupt bytes and keeps prior bytes", async () => {
    const repository = new MemoryPackageRepository();
    const installed = await packageFixture("1.0.0");
    await repository.installBatch([installed]);

    const collision = await packageFixture("2.0.0", "different-archive");
    const forged: InstalledNmeshPackage = {
      ...collision,
      archiveDigest: installed.archiveDigest
    };
    expect(repository.installBatch([collision, forged])).rejects.toThrow(
      "Corrupt archive bytes"
    );

    const stored = await repository.getByArchiveDigest(installed.archiveDigest);
    expect(stored?.archiveBytes).toEqual(installed.archiveBytes);
    stored?.archiveBytes.fill(0);
    expect(
      (await repository.getByArchiveDigest(installed.archiveDigest))
        ?.archiveBytes
    ).toEqual(installed.archiveBytes);
  });

  test("retains multiple exact versions of one package coordinate", async () => {
    const repository = new MemoryPackageRepository();
    const first = await packageFixture("1.0.0");
    const second = await packageFixture("2.0.0");
    await repository.installBatch([second, first]);

    expect(
      (await repository.list()).map(item => item.manifest.package.version)
    ).toEqual(["1.0.0", "2.0.0"]);
    expect((await repository.get(reference(first)))?.archiveDigest).toBe(
      first.archiveDigest
    );
    expect((await repository.get(reference(second)))?.archiveDigest).toBe(
      second.archiveDigest
    );
    expect(
      (await repository.listByPackageDigest(first.packageDigest)).map(
        item => item.archiveDigest
      )
    ).toEqual([first.archiveDigest]);
  });

  test("orders same-ID versions by SemVer rather than lexical text", async () => {
    const repository = new MemoryPackageRepository();
    const earlier = await packageFixture("1.2.0");
    const later = await packageFixture("1.10.0");
    await repository.installBatch([later, earlier]);

    expect(
      (await repository.list()).map(item => item.manifest.package.version)
    ).toEqual(["1.2.0", "1.10.0"]);
  });

  test("rejects malformed activation before it can be persisted", async () => {
    const repository = new MemoryPackageRepository();
    const installed = await packageFixture("3.0.0");
    await repository.installBatch([installed]);
    const active = activationFixture(installed);

    expect(
      repository.activate({
        ...active,
        lockDigest: `sha256:${"0".repeat(64)}`
      })
    ).rejects.toThrow("lock digest mismatch");
    expect(await repository.getActive()).toBeUndefined();
  });

  test("preflights active, save, and replay pins and reports forced removal", async () => {
    const repository = new MemoryPackageRepository();
    const installed = await packageFixture("1.0.0");
    const packageReference = reference(installed);
    const active = activationFixture(installed);
    await repository.installBatch([installed], active);
    await repository.setPinnedReferences("save", "save-1", [packageReference]);
    await repository.setPinnedReferences("replay", "replay-1", [
      packageReference
    ]);

    const preflight = await repository.deletePreflight(packageReference);
    expect(preflight.canDelete).toBe(false);
    expect(
      preflight.affectedReferences.map(item => `${item.kind}:${item.ownerId}`)
    ).toEqual([
      `active:${active.lockDigest}`,
      "replay:replay-1",
      "save:save-1"
    ]);
    expect((await repository.deletePackage(packageReference)).deleted).toBe(
      false
    );

    const removed = await repository.deletePackage(packageReference, true);
    expect(removed.deleted).toBe(true);
    expect(removed.affectedReferences).toEqual(preflight.affectedReferences);
    expect(await repository.getActive()).toBeUndefined();
    expect(await repository.list()).toEqual([]);
  });

  test("defensively copies installed metadata, bytes, pins, and activation", async () => {
    const repository = new MemoryPackageRepository();
    const installed = await packageFixture("1.0.0");
    const active = activationFixture(installed);
    const originalByte = installed.archiveBytes[0];
    await repository.installBatch([installed], active);

    installed.archiveBytes[0] ^= 0xff;
    expect(
      (await repository.getByArchiveDigest(installed.archiveDigest))
        ?.archiveBytes[0]
    ).toBe(originalByte);
    expect(await repository.getActive()).toEqual(active);
  });
});

describe("IndexedDbPackageRepository", () => {
  test("persists exact packages and activation across repository instances", async () => {
    if (!globalThis.indexedDB) {
      expect(new IndexedDbPackageRepository(undefined).list()).rejects.toThrow(
        "IndexedDB is unavailable"
      );
      return;
    }
    const installed = await packageFixture(
      "7.8.9",
      "indexeddb-persistent-archive"
    );
    const active = activationFixture(installed);
    await new IndexedDbPackageRepository(globalThis.indexedDB).installBatch(
      [installed],
      active
    );

    const reopened = new IndexedDbPackageRepository(globalThis.indexedDB);
    expect(await reopened.getByArchiveDigest(installed.archiveDigest)).toEqual(
      installed
    );
    expect(await reopened.getActive()).toEqual(active);

    const corrupt = await packageFixture("7.9.0", "indexeddb-corrupt-batch");
    corrupt.archiveBytes[0] ^= 0xff;
    expect(
      reopened.installBatch([corrupt], activationFixture(corrupt))
    ).rejects.toThrow("Corrupt archive bytes");
    expect(await reopened.getActive()).toEqual(active);
  });

  test("aborts an IndexedDB activation transaction before ACTIVE_KEY commits", async () => {
    if (!globalThis.indexedDB) return;
    const first = await packageFixture("7.8.11", "indexeddb-active-before");
    const second = await packageFixture("7.8.12", "indexeddb-active-after");
    const active = activationFixture(first);
    const repository = new IndexedDbPackageRepository(globalThis.indexedDB);
    await repository.installBatch([first, second], active);
    const controller = new AbortController();

    const activation = repository.activate(activationFixture(second), {
      signal: controller.signal
    });
    controller.abort();

    expect(activation).rejects.toHaveProperty("name", "AbortError");
    expect(await repository.getActive()).toEqual(active);
  });

  test("rehashes persisted raw bytes and rejects a corrupt read", async () => {
    if (!globalThis.indexedDB) return;
    const installed = await packageFixture("7.8.10", "indexeddb-corrupt-read");
    const repository = new IndexedDbPackageRepository(globalThis.indexedDB);
    await repository.installBatch([installed]);
    await corruptIndexedDbArchive(reference(installed));
    const packageReference = reference(installed);
    const key = `${packageReference.packageDigest}\u0000${packageReference.archiveDigest}`;

    expect(
      new IndexedDbPackageRepository(globalThis.indexedDB).getByArchiveDigest(
        installed.archiveDigest
      )
    ).rejects.toThrow("Corrupt archive bytes");
    await overwriteIndexedDbValue("packages", key, () => ({
      key,
      packageDigest: installed.packageDigest,
      archiveDigest: installed.archiveDigest,
      value: installed
    }));
  });

  test("rejects substituted IndexedDB wrapper and nested identities on every lookup", async () => {
    if (!globalThis.indexedDB) return;
    const installed = await packageFixture("8.0.0", "indexeddb-substitution");
    const packageReference = reference(installed);
    const repository = new IndexedDbPackageRepository(globalThis.indexedDB);
    await repository.installBatch([installed]);
    const key = `${packageReference.packageDigest}\u0000${packageReference.archiveDigest}`;
    await overwriteIndexedDbValue("packages", key, value => {
      const stored = value as {
        key: string;
        packageDigest: Sha256Digest;
        archiveDigest: Sha256Digest;
        value: InstalledNmeshPackage;
      };
      return {
        ...stored,
        value: {
          ...stored.value,
          packageDigest: `sha256:${"a".repeat(64)}`
        }
      };
    });

    const reopened = new IndexedDbPackageRepository(globalThis.indexedDB);
    expect(reopened.get(packageReference)).rejects.toThrow(
      "Stored package identity mismatch"
    );
    expect(
      reopened.listByPackageDigest(packageReference.packageDigest)
    ).rejects.toThrow("Stored package identity mismatch");
    expect(
      reopened.getByArchiveDigest(packageReference.archiveDigest)
    ).rejects.toThrow("Stored package identity mismatch");
    expect(reopened.list()).rejects.toThrow("Stored package identity mismatch");
    await overwriteIndexedDbValue("packages", key, () => ({
      key,
      packageDigest: installed.packageDigest,
      archiveDigest: installed.archiveDigest,
      value: installed
    }));
  });

  test("rejects malformed persisted activation at the repository boundary", async () => {
    if (!globalThis.indexedDB) return;
    const installed = await packageFixture("8.1.0", "indexeddb-bad-activation");
    const repository = new IndexedDbPackageRepository(globalThis.indexedDB);
    await repository.installBatch([installed], activationFixture(installed));
    await overwriteIndexedDbValue("state", "active", value => ({
      ...(value as ActivationRecord),
      lockDigest: `sha256:${"0".repeat(64)}`
    }));

    expect(repository.getActive()).rejects.toThrow("lock digest mismatch");
  });

  test("orders persisted same-ID versions by SemVer precedence", async () => {
    if (!globalThis.indexedDB) return;
    const earlier = await packageFixture("1.2.0", "indexeddb-semver-earlier");
    const later = await packageFixture("1.10.0", "indexeddb-semver-later");
    const repository = new IndexedDbPackageRepository(globalThis.indexedDB);
    await repository.installBatch([later, earlier]);

    expect(
      (await repository.list())
        .filter(
          item => item.manifest.package.id === earlier.manifest.package.id
        )
        .map(item => item.manifest.package.version)
    ).toEqual(expect.arrayContaining(["1.2.0", "1.10.0"]));
    const positions = (await repository.list())
      .filter(item => item.manifest.package.id === earlier.manifest.package.id)
      .map(item => item.manifest.package.version);
    expect(positions.indexOf("1.2.0")).toBeLessThan(
      positions.indexOf("1.10.0")
    );
  });
});
