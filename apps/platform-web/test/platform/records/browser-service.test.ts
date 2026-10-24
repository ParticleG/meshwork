import { describe, expect, test } from "bun:test";
import { zipSync, type Zippable } from "fflate";
import {
  validateNmeshArchive,
  type Sha256Digest
} from "@meshwork/package-format";
import { createBundledPackageCatalog } from "../../../src/platform/packages/bundled";
import { computeLockDigest } from "../../../src/platform/packages/lock";
import type { PackageLaunchDescriptor } from "../../../src/platform/packages/launch-descriptor";
import { MemoryPackageRepository } from "../../../src/platform/packages/memory-repository";
import type { PackageActivationOptions } from "../../../src/platform/packages/repository";
import { PackagePlatformService } from "../../../src/platform/packages/service";
import type {
  ActivationRecord,
  InstalledNmeshPackage
} from "../../../src/platform/packages/types";
import {
  BrowserRecordPlatformService,
  createBrowserRecordPlatformService
} from "../../../src/platform/records/browser-service";
import { createTrustedGameSession } from "../../../src/platform/records/game-adapters";
import { MemorySessionRecordRepository } from "../../../src/platform/records/memory-repository";
import type {
  SessionRecordIdentity,
  SessionRecordRepository,
  StoredSessionRecord
} from "../../../src/platform/records/types";

async function fixture(
  packageRepository: MemoryPackageRepository = new MemoryPackageRepository()
) {
  const packageService = new PackagePlatformService(packageRepository);
  const recordRepository = new MemorySessionRecordRepository();
  const service = createBrowserRecordPlatformService({
    packageService,
    packageRepository,
    recordRepository
  });
  await service.initialize();
  return { packageRepository, packageService, recordRepository, service };
}

function emptyTranscript(descriptor: PackageLaunchDescriptor, seed: number) {
  return createTrustedGameSession(
    descriptor.gameId,
    seed,
    {
      gameConfig: descriptor.gameConfig,
      rulesDefaults: descriptor.rulesDefaults
    },
    descriptor.rulesApproval
  ).transcript();
}

async function writeRecord(
  service: BrowserRecordPlatformService,
  packageService: PackagePlatformService,
  options: {
    readonly id: string;
    readonly kind: "save" | "replay";
    readonly gameId?:
      | "disk-flipping"
      | "falling-blocks"
      | "match-three"
      | "capsule-virus";
    readonly seed?: number;
  }
) {
  const gameId = options.gameId ?? "disk-flipping";
  const seed = options.seed ?? 17;
  const launchDescriptor = await packageService.getLaunchDescriptor(gameId);
  return service.createRecord({
    id: options.id,
    title: `${options.kind} ${options.id}`,
    kind: options.kind,
    gameId,
    descriptor: launchDescriptor,
    initialSeed: seed,
    transcript: emptyTranscript(launchDescriptor, seed)
  });
}

interface Deferred {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
}

class GatedActivationRepository extends MemoryPackageRepository {
  #gate:
    | {
        readonly reached: Deferred;
        readonly release: Deferred;
      }
    | undefined;

  gateNextActivation() {
    const gate = {
      reached: deferred(),
      release: deferred()
    };
    this.#gate = gate;
    return gate;
  }

  override async activate(
    activation: ActivationRecord,
    options: PackageActivationOptions = {}
  ): Promise<void> {
    const gate = this.#gate;
    if (gate !== undefined) {
      this.#gate = undefined;
      gate.reached.resolve();
      await gate.release.promise;
    }
    return super.activate(activation, options);
  }
}

function deferred(): Deferred {
  return Promise.withResolvers<void>();
}

async function alternateArchive(
  record: InstalledNmeshPackage
): Promise<InstalledNmeshPackage> {
  const validated = await validateNmeshArchive(record.archiveBytes);
  const entries: Zippable = {
    "manifest.json": new TextEncoder().encode(
      JSON.stringify(validated.manifest)
    ),
    ...validated.entries
  };
  const archiveBytes = zipSync(entries, {
    level: 0,
    mtime: new Date(2001, 0, 1)
  });
  const alternate = {
    ...(await validateNmeshArchive(archiveBytes)),
    archiveBytes
  };
  expect(alternate.packageDigest).toBe(record.packageDigest);
  expect(alternate.archiveDigest).not.toBe(record.archiveDigest);
  return alternate;
}

async function alternateDiskActivation(
  packageRepository: MemoryPackageRepository
): Promise<ActivationRecord> {
  const catalog = await createBundledPackageCatalog();
  const resolved = catalog.gameLocks["disk-flipping"];
  if (resolved === undefined)
    throw new Error("Missing disk-flipping lock fixture");
  const game = catalog.packages.find(
    item => item.packageDigest === resolved.lock.rootPackageDigest
  )!;
  const alternate = await alternateArchive(game);
  await packageRepository.installBatch([alternate]);
  const lock = Object.freeze({
    ...resolved.lock,
    nodes: Object.freeze(
      resolved.lock.nodes.map(node =>
        node.packageDigest === game.packageDigest
          ? Object.freeze({ ...node, archiveDigest: alternate.archiveDigest })
          : node
      )
    )
  });
  return Object.freeze({
    lock,
    lockDigest: computeLockDigest(lock),
    selectedResourcePackageDigest:
      resolved.lock.nodes.find(node => node.kind === "resource")
        ?.packageDigest ?? null
  });
}

class SwapAfterReadRecordRepository implements SessionRecordRepository {
  #armed = true;

  constructor(
    private readonly inner: SessionRecordRepository,
    private readonly replacement: StoredSessionRecord
  ) {}

  list(): Promise<readonly StoredSessionRecord[]> {
    return this.inner.list();
  }

  async get(
    identity: SessionRecordIdentity
  ): Promise<StoredSessionRecord | null> {
    const captured = await this.inner.get(identity);
    if (this.#armed && captured !== null) {
      this.#armed = false;
      await this.inner.put(this.replacement);
    }
    return captured;
  }

  put(record: StoredSessionRecord): Promise<void> {
    return this.inner.put(record);
  }

  delete(identity: SessionRecordIdentity): Promise<void> {
    return this.inner.delete(identity);
  }

  quarantine(
    identity: SessionRecordIdentity,
    code: string,
    message: string
  ): Promise<void> {
    return this.inner.quarantine(identity, code, message);
  }
  clearQuarantine(
    identity: SessionRecordIdentity,
    expectedRecordDigest: Sha256Digest
  ): Promise<boolean> {
    if (this.inner.clearQuarantine === undefined)
      throw new Error("Inner repository does not support quarantine recovery");
    return this.inner.clearQuarantine(identity, expectedRecordDigest);
  }
}

class PausingRecordRepository implements SessionRecordRepository {
  #nextGet:
    | {
        readonly reached: Deferred;
        readonly release: Deferred;
      }
    | undefined;
  #nextList:
    | {
        readonly reached: Deferred;
        readonly release: Deferred;
      }
    | undefined;

  constructor(private readonly inner: SessionRecordRepository) {}

  pauseNextGet() {
    const gate = { reached: deferred(), release: deferred() };
    this.#nextGet = gate;
    return gate;
  }

  pauseNextList() {
    const gate = { reached: deferred(), release: deferred() };
    this.#nextList = gate;
    return gate;
  }

  async list(): Promise<readonly StoredSessionRecord[]> {
    const records = await this.inner.list();
    const gate = this.#nextList;
    if (gate !== undefined) {
      this.#nextList = undefined;
      gate.reached.resolve();
      await gate.release.promise;
    }
    return records;
  }

  async get(
    identity: SessionRecordIdentity
  ): Promise<StoredSessionRecord | null> {
    const record = await this.inner.get(identity);
    const gate = this.#nextGet;
    if (gate !== undefined) {
      this.#nextGet = undefined;
      gate.reached.resolve();
      await gate.release.promise;
    }
    return record;
  }

  put(record: StoredSessionRecord): Promise<void> {
    return this.inner.put(record);
  }

  delete(identity: SessionRecordIdentity): Promise<void> {
    return this.inner.delete(identity);
  }

  quarantine(
    identity: SessionRecordIdentity,
    code: string,
    message: string
  ): Promise<void> {
    return this.inner.quarantine(identity, code, message);
  }

  clearQuarantine(
    identity: SessionRecordIdentity,
    expectedRecordDigest: Sha256Digest
  ): Promise<boolean> {
    if (this.inner.clearQuarantine === undefined)
      throw new Error("Inner repository does not support quarantine recovery");
    return this.inner.clearQuarantine(identity, expectedRecordDigest);
  }
}

class PausingPinRepository extends MemoryPackageRepository {
  #removal:
    | {
        readonly reached: Deferred;
        readonly release: Deferred;
      }
    | undefined;

  pauseNextPinRemoval() {
    const gate = { reached: deferred(), release: deferred() };
    this.#removal = gate;
    return gate;
  }

  override async setPinnedReferences(
    ownerKind: "save" | "replay",
    ownerId: string,
    references: Parameters<MemoryPackageRepository["setPinnedReferences"]>[2]
  ): Promise<void> {
    const gate = references.length === 0 ? this.#removal : undefined;
    if (gate !== undefined) {
      this.#removal = undefined;
      gate.reached.resolve();
      await gate.release.promise;
    }
    await super.setPinnedReferences(ownerKind, ownerId, references);
  }
}

describe("browser session record composition", () => {
  test("initializes and verifies records without network access", async () => {
    const originalFetch = globalThis.fetch;
    let fetchCalls = 0;
    const offlinePreconnect: typeof fetch.preconnect = () => {};
    const offlineFetchRequest = (
      ..._arguments: Parameters<typeof fetch>
    ): Promise<Response> => {
      fetchCalls += 1;
      throw new Error("network access is forbidden");
    };
    const throwingFetch = Object.assign(offlineFetchRequest, {
      preconnect: offlinePreconnect
    }) satisfies typeof fetch;
    globalThis.fetch = throwingFetch;
    try {
      const { packageService, service } = await fixture();
      await packageService.activateGame("match-three");
      await writeRecord(service, packageService, {
        id: "match-save-offline",
        kind: "save",
        gameId: "match-three",
        seed: 8
      });
      await writeRecord(service, packageService, {
        id: "match-replay-offline",
        kind: "replay",
        gameId: "match-three",
        seed: 8
      });
      await packageService.activateGame("capsule-virus");
      await writeRecord(service, packageService, {
        id: "capsule-save-offline",
        kind: "save",
        gameId: "capsule-virus",
        seed: 9
      });
      await writeRecord(service, packageService, {
        id: "capsule-replay-offline",
        kind: "replay",
        gameId: "capsule-virus",
        seed: 9
      });
      expect(
        await service.open({ kind: "save", id: "capsule-save-offline" })
      ).not.toBeNull();
      expect(
        await service.open({ kind: "replay", id: "capsule-replay-offline" })
      ).not.toBeNull();
      expect(
        await service.open({ kind: "save", id: "match-save-offline" })
      ).not.toBeNull();
      expect(
        await service.open({ kind: "replay", id: "match-replay-offline" })
      ).not.toBeNull();
      const summaries = await service.listRecords();
      expect(summaries).toHaveLength(4);
      expect(new Set(summaries.map(summary => summary.gameId))).toEqual(
        new Set(["match-three", "capsule-virus"])
      );
      for (const summary of summaries) {
        expect(summary.quarantined).toBe(false);
        expect(summary.error).toBeNull();
        expect(summary.recordDigest?.startsWith("sha256:")).toBe(true);
        expect(summary.lockDigest?.startsWith("sha256:")).toBe(true);
      }
      expect(fetchCalls).toBe(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("preserves an exact alternate archive through open and activation", async () => {
    const { packageRepository, packageService, service } = await fixture();
    const activation = await alternateDiskActivation(packageRepository);
    const launchDescriptor =
      await packageService.getLaunchDescriptorForActivation(
        "disk-flipping",
        activation
      );
    await service.createRecord({
      id: "alternate",
      title: "alternate archive",
      kind: "replay",
      gameId: "disk-flipping",
      descriptor: launchDescriptor,
      initialSeed: 4,
      transcript: emptyTranscript(launchDescriptor, 4)
    });
    await packageService.activateGame("falling-blocks");

    const opened = await service.activateAndOpen({
      kind: "replay",
      id: "alternate"
    });
    const active = await packageRepository.getActive();
    expect(opened?.descriptor.activation.lockDigest).toBe(
      activation.lockDigest
    );
    expect(active?.lockDigest).toBe(activation.lockDigest);
    expect(
      active?.lock.nodes.find(node => node.kind === "game")?.archiveDigest
    ).toBe(
      activation.lock.nodes.find(node => node.kind === "game")?.archiveDigest
    );
  });

  test("atomically replaces stale pins and restores missing valid pins", async () => {
    const { packageRepository, packageService, recordRepository, service } =
      await fixture();
    const opened = await writeRecord(service, packageService, {
      id: "kept",
      kind: "save"
    });
    const reference = opened.packageReferences[0]!;
    await packageRepository.setPinnedReferences("save", "kept", []);
    await packageRepository.setPinnedReferences("save", "stale", [reference]);

    const restarted = new BrowserRecordPlatformService({
      packageService,
      packageRepository,
      recordRepository
    });
    await restarted.initialize();

    const affected = (await packageRepository.deletePreflight(reference))
      .affectedReferences;
    expect(
      affected.some(item => item.kind === "save" && item.ownerId === "kept")
    ).toBe(true);
    expect(
      affected.some(item => item.kind === "save" && item.ownerId === "stale")
    ).toBe(false);
  });

  test("quarantines malformed records and records missing an exact archive", async () => {
    const { packageRepository, packageService, recordRepository, service } =
      await fixture();
    await recordRepository.put({
      id: "malformed",
      kind: "save",
      bytes: new TextEncoder().encode("{}"),
      quarantined: false,
      error: null
    });

    const activation = await alternateDiskActivation(packageRepository);
    const launchDescriptor =
      await packageService.getLaunchDescriptorForActivation(
        "disk-flipping",
        activation
      );
    const missing = await service.createRecord({
      id: "missing",
      title: "missing exact archive",
      kind: "replay",
      gameId: "disk-flipping",
      descriptor: launchDescriptor,
      initialSeed: 8,
      transcript: emptyTranscript(launchDescriptor, 8)
    });
    const missingReference = missing.packageReferences.find(
      reference =>
        reference.archiveDigest ===
        activation.lock.nodes.find(node => node.kind === "game")?.archiveDigest
    )!;
    await packageRepository.deletePackage(missingReference, true);

    const restarted = new BrowserRecordPlatformService({
      packageService,
      packageRepository,
      recordRepository
    });
    await restarted.initialize();
    const statuses = await restarted.listRecords();
    expect(statuses.find(item => item.id === "malformed")?.quarantined).toBe(
      true
    );
    expect(statuses.find(item => item.id === "missing")?.quarantined).toBe(
      true
    );
    expect(statuses.find(item => item.id === "missing")?.error).not.toBeNull();
    await restarted.delete({ kind: "save", id: "malformed" });
    expect(
      await recordRepository.get({ kind: "save", id: "malformed" })
    ).toBeNull();
  });

  test("stores a save and replay with the same id as distinct records", async () => {
    const { packageService, service } = await fixture();
    await writeRecord(service, packageService, {
      id: "shared",
      kind: "save"
    });
    await writeRecord(service, packageService, {
      id: "shared",
      kind: "replay"
    });

    expect(await service.open({ kind: "save", id: "shared" })).not.toBeNull();
    expect(await service.open({ kind: "replay", id: "shared" })).not.toBeNull();
    expect(
      (await service.listRecords()).filter(item => item.id === "shared")
    ).toHaveLength(2);
  });

  test("leaves the active activation unchanged when validation fails", async () => {
    const { packageRepository, packageService, recordRepository, service } =
      await fixture();
    await writeRecord(service, packageService, {
      id: "corrupt-match",
      kind: "save",
      gameId: "match-three",
      seed: 8
    });
    await packageService.activateGame("falling-blocks");
    const before = await packageRepository.getActive();
    const stored = await recordRepository.get({
      kind: "save",
      id: "corrupt-match"
    });
    const bytes = stored!.bytes.slice();
    bytes[bytes.length - 2] = (bytes[bytes.length - 2] ?? 0) ^ 1;
    await recordRepository.put({ ...stored!, bytes });

    expect(
      service.activateAndOpen({ kind: "save", id: "corrupt-match" })
    ).rejects.toThrow();
    expect(await packageRepository.getActive()).toEqual(before);
  });

  test("rejects a Match record missing its exact v3 resource before activation", async () => {
    const { packageRepository, packageService, service } = await fixture();
    const created = await writeRecord(service, packageService, {
      id: "match-missing-v3",
      kind: "replay",
      gameId: "match-three",
      seed: 8
    });
    const descriptor = await packageService.getLaunchDescriptor("match-three");
    const selectedDigest = descriptor.activation.selectedResourcePackageDigest;
    const selectedNode = descriptor.activation.lock.nodes.find(
      node => node.kind === "resource" && node.packageDigest === selectedDigest
    );
    if (!selectedNode || selectedNode.version !== "0.3.0")
      throw new Error("Expected exact Match v3 resource");
    const selectedReference = created.packageReferences.find(
      reference =>
        reference.packageDigest === selectedNode.packageDigest &&
        reference.archiveDigest === selectedNode.archiveDigest
    );
    if (!selectedReference)
      throw new Error("Expected Match record resource reference");
    await packageRepository.deletePackage(selectedReference, true);
    await packageService.activateGame("falling-blocks");
    const before = await packageRepository.getActive();
    expect(
      service.activateAndOpen({ kind: "replay", id: "match-missing-v3" })
    ).rejects.toMatchObject({
      code: "LOCK_INVALID",
      phase: "activation",
      context: {
        id: selectedNode.id,
        packageDigest: selectedNode.packageDigest
      }
    });
    expect(await packageRepository.getActive()).toEqual(before);
  });

  test("fully verifies the same immutable bytes used for descriptor derivation", async () => {
    const { packageRepository, packageService, recordRepository, service } =
      await fixture();
    const descriptor =
      await packageService.getLaunchDescriptor("disk-flipping");
    const transcript = emptyTranscript(descriptor, 31);
    const first = await service.createRecord({
      id: "race",
      title: "captured",
      kind: "save",
      gameId: "disk-flipping",
      descriptor,
      initialSeed: 31,
      transcript
    });
    const captured = await recordRepository.get({
      kind: "save",
      id: "race"
    });
    await service.createRecord({
      id: "race",
      title: "replacement",
      kind: "save",
      gameId: "disk-flipping",
      descriptor,
      initialSeed: 31,
      transcript
    });
    const replacement = await recordRepository.get({
      kind: "save",
      id: "race"
    });
    await recordRepository.put(captured!);
    const swappingRepository = new SwapAfterReadRecordRepository(
      recordRepository,
      replacement!
    );
    const racingService = new BrowserRecordPlatformService({
      packageService,
      packageRepository,
      recordRepository: swappingRepository
    });

    const opened = await racingService.open({ kind: "save", id: "race" });

    expect(opened?.record.recordDigest).toBe(first.record.recordDigest);
    expect(opened?.record.title).toBe("captured");
    expect(
      (await recordRepository.get({ kind: "save", id: "race" }))?.bytes
    ).toEqual(replacement?.bytes);
    await recordRepository.put(captured!);
    const activatingService = new BrowserRecordPlatformService({
      packageService,
      packageRepository,
      recordRepository: new SwapAfterReadRecordRepository(
        recordRepository,
        replacement!
      )
    });
    expect(
      activatingService.activateAndOpen({ kind: "save", id: "race" })
    ).rejects.toMatchObject({
      code: "repository-failure",
      phase: "repository"
    });
  });
  test("transient exact-package lookup aborts restart without quarantine or pin loss", async () => {
    const { packageRepository, packageService, recordRepository, service } =
      await fixture();
    const opened = await writeRecord(service, packageService, {
      id: "transient-lookup",
      kind: "save"
    });
    const reference = opened.packageReferences[0]!;
    const originalList = packageRepository.list.bind(packageRepository);
    Object.defineProperty(packageRepository, "list", {
      configurable: true,
      value: async () => {
        throw new Error("temporary IndexedDB package lookup failure");
      }
    });
    const restarted = new BrowserRecordPlatformService({
      packageService,
      packageRepository,
      recordRepository
    });

    expect(restarted.initialize()).rejects.toThrow(
      "temporary IndexedDB package lookup failure"
    );
    expect(
      await recordRepository.get({ kind: "save", id: "transient-lookup" })
    ).toMatchObject({ quarantined: false, error: null });
    expect(
      (await packageRepository.deletePreflight(reference)).affectedReferences
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "save", ownerId: "transient-lookup" })
      ])
    );

    Object.defineProperty(packageRepository, "list", {
      configurable: true,
      value: originalList
    });
    await restarted.initialize();
    expect(
      await recordRepository.get({ kind: "save", id: "transient-lookup" })
    ).toMatchObject({ quarantined: false, error: null });
  });

  test("pin replacement failure preserves prior global pins and record state across retry", async () => {
    const { packageRepository, packageService, recordRepository, service } =
      await fixture();
    const opened = await writeRecord(service, packageService, {
      id: "pin-retry",
      kind: "replay"
    });
    const reference = opened.packageReferences[0]!;
    await packageRepository.setPinnedReferences("save", "prior-owner", [
      reference
    ]);
    const originalReplace =
      packageRepository.replacePinnedReferences.bind(packageRepository);
    Object.defineProperty(packageRepository, "replacePinnedReferences", {
      configurable: true,
      value: async () => {
        throw new Error("temporary pin store failure");
      }
    });
    const restarted = new BrowserRecordPlatformService({
      packageService,
      packageRepository,
      recordRepository
    });

    expect(restarted.initialize()).rejects.toThrow(
      "temporary pin store failure"
    );
    expect(
      await recordRepository.get({ kind: "replay", id: "pin-retry" })
    ).toMatchObject({ quarantined: false, error: null });
    const beforeRetry = (await packageRepository.deletePreflight(reference))
      .affectedReferences;
    expect(beforeRetry).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "replay", ownerId: "pin-retry" }),
        expect.objectContaining({ kind: "save", ownerId: "prior-owner" })
      ])
    );

    Object.defineProperty(packageRepository, "replacePinnedReferences", {
      configurable: true,
      value: originalReplace
    });
    await restarted.initialize();
    const afterRetry = (await packageRepository.deletePreflight(reference))
      .affectedReferences;
    expect(
      afterRetry.some(
        item => item.kind === "replay" && item.ownerId === "pin-retry"
      )
    ).toBe(true);
    expect(
      afterRetry.some(
        item => item.kind === "save" && item.ownerId === "prior-owner"
      )
    ).toBe(false);
  });

  test("deletion preflight failure retains the record-owned package pins", async () => {
    const { packageRepository, packageService, recordRepository, service } =
      await fixture();
    const opened = await writeRecord(service, packageService, {
      id: "delete-preflight",
      kind: "save"
    });
    const reference = opened.packageReferences[0]!;
    const originalGet = recordRepository.get.bind(recordRepository);
    Object.defineProperty(recordRepository, "get", {
      configurable: true,
      value: async () => {
        throw new Error("temporary record lookup failure");
      }
    });

    expect(
      service.delete({ kind: "save", id: "delete-preflight" })
    ).rejects.toThrow("temporary record lookup failure");
    expect(
      (await packageRepository.deletePreflight(reference)).affectedReferences
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "save", ownerId: "delete-preflight" })
      ])
    );

    Object.defineProperty(recordRepository, "get", {
      configurable: true,
      value: originalGet
    });
    expect(
      await recordRepository.get({ kind: "save", id: "delete-preflight" })
    ).not.toBeNull();
  });

  test("successful exact retry clears persisted sticky quarantine", async () => {
    const { packageRepository, packageService, recordRepository, service } =
      await fixture();
    await packageService.activateGame("capsule-virus");
    await writeRecord(service, packageService, {
      id: "recoverable",
      kind: "save",
      gameId: "capsule-virus",
      seed: 9
    });
    await recordRepository.quarantine(
      { kind: "save", id: "recoverable" },
      "repository-failure",
      "old transient lookup failure"
    );
    const restarted = new BrowserRecordPlatformService({
      packageService,
      packageRepository,
      recordRepository
    });

    await restarted.initialize();

    expect(
      await recordRepository.get({ kind: "save", id: "recoverable" })
    ).toMatchObject({ quarantined: false, error: null });
  });

  test("stale quarantine recovery cannot clear a newer record digest", async () => {
    const { packageRepository, packageService, recordRepository, service } =
      await fixture();
    await writeRecord(service, packageService, {
      id: "quarantine-race",
      kind: "save",
      seed: 1
    });
    await recordRepository.quarantine(
      { kind: "save", id: "quarantine-race" },
      "repository-failure",
      "recoverable old failure"
    );
    const captured = await recordRepository.get({
      kind: "save",
      id: "quarantine-race"
    });
    await writeRecord(service, packageService, {
      id: "quarantine-race",
      kind: "save",
      seed: 2
    });
    await recordRepository.quarantine(
      { kind: "save", id: "quarantine-race" },
      "repository-failure",
      "newer failure"
    );
    const replacement = await recordRepository.get({
      kind: "save",
      id: "quarantine-race"
    });
    await recordRepository.put(captured!);
    const racingService = new BrowserRecordPlatformService({
      packageService,
      packageRepository,
      recordRepository: new SwapAfterReadRecordRepository(
        recordRepository,
        replacement!
      )
    });

    await racingService.open({ kind: "save", id: "quarantine-race" });

    expect(
      await recordRepository.get({ kind: "save", id: "quarantine-race" })
    ).toMatchObject({
      bytes: replacement?.bytes,
      quarantined: true,
      error: { message: "newer failure" }
    });
  });
  test("serializes initialize reconciliation before a concurrent cross-instance create", async () => {
    const packageRepository = new MemoryPackageRepository();
    const packageService = new PackagePlatformService(packageRepository);
    const innerRecords = new MemorySessionRecordRepository();
    const pausingRecords = new PausingRecordRepository(innerRecords);
    const initializing = new BrowserRecordPlatformService({
      packageService,
      packageRepository,
      recordRepository: pausingRecords
    });
    const creating = new BrowserRecordPlatformService({
      packageService,
      packageRepository,
      recordRepository: innerRecords
    });
    const descriptor =
      await packageService.getLaunchDescriptor("disk-flipping");
    const gate = pausingRecords.pauseNextList();
    const initialization = initializing.initialize();
    await gate.reached.promise;
    const created = creating.createRecord({
      id: "initialize-create-race",
      title: "new owner",
      kind: "save",
      gameId: descriptor.gameId,
      descriptor,
      initialSeed: 41,
      transcript: emptyTranscript(descriptor, 41)
    });

    gate.release.resolve();
    await initialization;
    const opened = await created;

    expect(
      (await packageRepository.deletePreflight(opened.packageReferences[0]!))
        .affectedReferences
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "save",
          ownerId: "initialize-create-race"
        })
      ])
    );
  });

  test("serializes a paused open before a same-identity replacement", async () => {
    const { packageRepository, packageService, recordRepository, service } =
      await fixture();
    await writeRecord(service, packageService, {
      id: "open-replace-race",
      kind: "save",
      gameId: "disk-flipping"
    });
    const pausingRecords = new PausingRecordRepository(recordRepository);
    const opening = new BrowserRecordPlatformService({
      packageService,
      packageRepository,
      recordRepository: pausingRecords
    });
    const replacing = new BrowserRecordPlatformService({
      packageService,
      packageRepository,
      recordRepository
    });
    const gate = pausingRecords.pauseNextGet();
    const staleOpen = opening.open({
      kind: "save",
      id: "open-replace-race"
    });
    await gate.reached.promise;
    const replacement = writeRecord(replacing, packageService, {
      id: "open-replace-race",
      kind: "save",
      gameId: "match-three"
    });

    gate.release.resolve();
    await staleOpen;
    const newer = await replacement;

    expect(
      (await replacing.listRecords()).find(
        item => item.id === "open-replace-race"
      )?.recordDigest
    ).toBe(newer.record.recordDigest);
    expect(
      (await packageRepository.deletePreflight(newer.packageReferences[0]!))
        .affectedReferences
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "save",
          ownerId: "open-replace-race"
        })
      ])
    );
  });

  test("aborted open performs no late pin repair", async () => {
    const { packageRepository, packageService, recordRepository, service } =
      await fixture();
    const record = await writeRecord(service, packageService, {
      id: "aborted-open",
      kind: "save"
    });
    await packageRepository.setPinnedReferences("save", "aborted-open", []);
    const pausingRecords = new PausingRecordRepository(recordRepository);
    const opening = new BrowserRecordPlatformService({
      packageService,
      packageRepository,
      recordRepository: pausingRecords
    });
    const gate = pausingRecords.pauseNextGet();
    const controller = new AbortController();
    const pending = opening.open(
      { kind: "save", id: "aborted-open" },
      { signal: controller.signal }
    );
    await gate.reached.promise;

    controller.abort();
    gate.release.resolve();

    expect(pending).rejects.toHaveProperty("name", "AbortError");
    expect(
      (
        await packageRepository.deletePreflight(record.packageReferences[0]!)
      ).affectedReferences.some(
        item => item.kind === "save" && item.ownerId === "aborted-open"
      )
    ).toBe(false);
  });

  test("stale invalid open cannot quarantine a valid replacement", async () => {
    const { packageRepository, packageService, recordRepository, service } =
      await fixture();
    await writeRecord(service, packageService, {
      id: "invalid-replacement-race",
      kind: "save"
    });
    const valid = await recordRepository.get({
      kind: "save",
      id: "invalid-replacement-race"
    });
    const invalidBytes = valid!.bytes.slice();
    invalidBytes[0] = 0;
    await recordRepository.put({ ...valid!, bytes: invalidBytes });
    const pausingRecords = new PausingRecordRepository(recordRepository);
    const opening = new BrowserRecordPlatformService({
      packageService,
      packageRepository,
      recordRepository: pausingRecords
    });
    const gate = pausingRecords.pauseNextGet();
    const stale = opening.open({
      kind: "save",
      id: "invalid-replacement-race"
    });
    await gate.reached.promise;

    await recordRepository.put(valid!);
    gate.release.resolve();

    expect(stale).rejects.toMatchObject({ code: "invalid-json" });
    expect(
      await recordRepository.get({
        kind: "save",
        id: "invalid-replacement-race"
      })
    ).toMatchObject({ bytes: valid?.bytes, quarantined: false, error: null });
  });

  test("preserves replacement pin ownership across cross-instance delete and replace", async () => {
    const packageRepository = new PausingPinRepository();
    const { packageService, recordRepository, service } =
      await fixture(packageRepository);
    const prior = await writeRecord(service, packageService, {
      id: "delete-replace-race",
      kind: "save",
      gameId: "disk-flipping"
    });
    const replacing = new BrowserRecordPlatformService({
      packageService,
      packageRepository,
      recordRepository
    });
    const gate = packageRepository.pauseNextPinRemoval();
    const deletion = service.delete({
      kind: "save",
      id: "delete-replace-race"
    });
    await gate.reached.promise;
    const replacement = writeRecord(replacing, packageService, {
      id: "delete-replace-race",
      kind: "save",
      gameId: "match-three"
    });

    gate.release.resolve();
    await deletion;
    const newer = await replacement;
    const priorRoot = prior.packageReferences.find(
      reference => reference.packageDigest === prior.record.gamePackageDigest
    )!;
    const newerRoot = newer.packageReferences.find(
      reference => reference.packageDigest === newer.record.gamePackageDigest
    )!;

    expect(
      (
        await packageRepository.deletePreflight(priorRoot)
      ).affectedReferences.some(
        item => item.kind === "save" && item.ownerId === "delete-replace-race"
      )
    ).toBe(false);
    expect(
      (await packageRepository.deletePreflight(newerRoot)).affectedReferences
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "save",
          ownerId: "delete-replace-race"
        })
      ])
    );
  });

  test("aborts a stale record activation before commit and preserves the newer exact activation", async () => {
    const packageRepository = new GatedActivationRepository();
    const { packageService, service } = await fixture(packageRepository);
    await writeRecord(service, packageService, {
      id: "stale-disk",
      kind: "save",
      gameId: "disk-flipping"
    });
    await writeRecord(service, packageService, {
      id: "newer-match",
      kind: "save",
      gameId: "match-three"
    });
    const gate = packageRepository.gateNextActivation();
    const staleController = new AbortController();
    const stale = service.activateAndOpen(
      { kind: "save", id: "stale-disk" },
      { signal: staleController.signal }
    );
    await gate.reached.promise;
    const newer = service.activateAndOpen({
      kind: "save",
      id: "newer-match"
    });

    staleController.abort();
    gate.release.resolve();

    const staleError = await stale.then(
      () => null,
      (error: unknown) => error
    );
    expect(staleError).toHaveProperty("name", "AbortError");
    const opened = await newer;
    const active = await packageRepository.getActive();
    expect(active?.lockDigest).toBe(opened?.descriptor.activation.lockDigest);
    expect(opened?.record.gameId).toBe("match-three");
  });
});
