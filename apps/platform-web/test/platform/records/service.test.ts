import { describe, expect, test } from "bun:test";
import {
  isNmeshGameManifest,
  isNmeshRulesManifest
} from "@meshwork/package-format";
import { createBundledPackageCatalog } from "../../../src/platform/packages/bundled";
import { createTrustedGameSession } from "../../../src/platform/records/game-adapters";
import { decodeSessionRecord } from "../../../src/platform/records/schema";
import { SessionRecordService } from "../../../src/platform/records/service";
import { createSessionRecord } from "../../../src/platform/records/verification";
import {
  SessionRecordError,
  type SessionRecord,
  type SessionRecordEnvironment,
  type SessionRecordIdentity,
  type SessionRecordKind,
  type SessionRecordPinStore,
  type SessionRecordRepository,
  type StoredSessionRecord
} from "../../../src/platform/records/types";
import type { PackageReference } from "../../../src/platform/packages/types";

function ownerKey(identity: SessionRecordIdentity): string {
  return `${identity.kind}\0${identity.id}`;
}

function deferred<T = void>(): {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (cause: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

class FaultRepository implements SessionRecordRepository {
  readonly records = new Map<string, StoredSessionRecord>();
  readonly getCalls: SessionRecordIdentity[] = [];
  readonly putTitles: string[] = [];
  readonly quarantineCalls: SessionRecordIdentity[] = [];
  getGate: Promise<void> | null = null;
  failNextPut: unknown = null;
  deleteFailure: unknown = null;

  async list(): Promise<readonly StoredSessionRecord[]> {
    return [...this.records.values()];
  }

  async get(
    identity: SessionRecordIdentity
  ): Promise<StoredSessionRecord | null> {
    this.getCalls.push({ ...identity });
    if (this.getGate !== null) await this.getGate;
    return this.records.get(ownerKey(identity)) ?? null;
  }

  async put(record: StoredSessionRecord): Promise<void> {
    if (this.failNextPut !== null) {
      const cause = this.failNextPut;
      this.failNextPut = null;
      throw cause;
    }
    if (record.kind === null) throw new Error("kind required");
    const copy = { ...record, bytes: record.bytes.slice() };
    this.records.set(ownerKey({ kind: record.kind, id: record.id }), copy);
    this.putTitles.push(decodeSessionRecord(copy.bytes).title);
  }

  async delete(identity: SessionRecordIdentity): Promise<void> {
    if (this.deleteFailure !== null) throw this.deleteFailure;
    this.records.delete(ownerKey(identity));
  }

  async quarantine(
    identity: SessionRecordIdentity,
    code: string,
    message: string
  ): Promise<void> {
    this.quarantineCalls.push({ ...identity });
    const record = this.records.get(ownerKey(identity));
    if (record !== undefined)
      this.records.set(ownerKey(identity), {
        ...record,
        quarantined: true,
        error: { code, message }
      });
  }
}

class FaultPins implements SessionRecordPinStore {
  readonly commits: {
    readonly identity: SessionRecordIdentity;
    readonly references: readonly PackageReference[];
  }[] = [];
  readonly removals: SessionRecordIdentity[] = [];
  commitHook: (() => Promise<void>) | null = null;
  removeFailure: unknown = null;

  async commit(
    identity: SessionRecordIdentity,
    references: readonly PackageReference[]
  ): Promise<void> {
    this.commits.push({
      identity: { ...identity },
      references: references.map(reference => ({ ...reference }))
    });
    if (this.commitHook !== null) await this.commitHook();
  }

  async remove(identity: SessionRecordIdentity): Promise<void> {
    this.removals.push({ ...identity });
    if (this.removeFailure !== null) throw this.removeFailure;
  }
}

async function fixture(
  kind: SessionRecordKind,
  id: string,
  title: string
): Promise<{
  readonly environment: SessionRecordEnvironment;
  readonly record: SessionRecord;
}> {
  const catalog = await createBundledPackageCatalog();
  const resolved = catalog.gameLocks["disk-flipping"];
  if (resolved === undefined)
    throw new Error("Missing disk-flipping lock fixture");
  const game = catalog.packages.find(
    pkg => pkg.packageDigest === resolved.lock.rootPackageDigest
  )!;
  const rulesNode = resolved.lock.nodes.find(node => node.kind === "rules")!;
  const rules = catalog.packages.find(
    pkg => pkg.packageDigest === rulesNode.packageDigest
  )!;
  const resource = catalog.packages.find(
    pkg => pkg.manifest.package.id === "@meshwork/resources-plain"
  )!;
  const gameManifest = game.manifest;
  const rulesManifest = rules.manifest;
  if (
    !isNmeshGameManifest(gameManifest) ||
    !isNmeshRulesManifest(rulesManifest)
  )
    throw new Error("Expected game and rules manifests");
  const gameConfig = game.payloads[gameManifest.game.config];
  const rulesDefaults = rules.payloads[rulesManifest.rules.defaults];
  if (gameConfig === undefined || rulesDefaults === undefined)
    throw new Error("Expected bundled definition payloads");
  const environment: SessionRecordEnvironment = {
    activation: {
      lock: resolved.lock,
      lockDigest: resolved.lockDigest,
      selectedResourcePackageDigest: resource.packageDigest
    },
    packages: catalog.packages,
    gameConfig,
    rulesDefaults
  };
  const session = createTrustedGameSession(
    "disk-flipping",
    17,
    {
      gameConfig: environment.gameConfig,
      rulesDefaults: environment.rulesDefaults
    },
    environment.activation.lock.rulesApproval
  );
  return {
    environment,
    record: createSessionRecord({
      id,
      title,
      kind,
      gameId: "disk-flipping",
      initialSeed: 17,
      transcript: session.transcript(),
      environment
    })
  };
}

describe("session record service atomicity", () => {
  test("serializes writes for one composite owner", async () => {
    const first = await fixture("save", "owner", "first");
    const second = await fixture("save", "owner", "second");
    const repository = new FaultRepository();
    const gate = deferred();
    repository.getGate = gate.promise;
    const service = new SessionRecordService(repository);

    const firstWrite = service.write(first.record, first.environment);
    const secondWrite = service.write(second.record, second.environment);
    await Promise.resolve();
    expect(repository.getCalls).toEqual([{ kind: "save", id: "owner" }]);

    gate.resolve();
    await Promise.all([firstWrite, secondWrite]);
    expect(repository.putTitles).toEqual(["first", "second"]);
  });

  test("a delete waits for an in-flight write of the same owner", async () => {
    const saved = await fixture("save", "write-delete", "saved");
    const repository = new FaultRepository();
    const pins = new FaultPins();
    const gate = deferred();
    repository.getGate = gate.promise;
    const service = new SessionRecordService(repository, pins);

    const write = service.write(saved.record, saved.environment);
    const deletion = service.delete({ kind: "save", id: "write-delete" });
    await Promise.resolve();
    expect(repository.getCalls).toEqual([{ kind: "save", id: "write-delete" }]);

    gate.resolve();
    await write;
    await deletion;
    expect(repository.records.has("save\0write-delete")).toBe(false);
    expect(pins.removals).toEqual([{ kind: "save", id: "write-delete" }]);
  });

  test("same-id save and replay owners proceed independently and retain distinct pins", async () => {
    const save = await fixture("save", "shared", "save");
    const replay = await fixture("replay", "shared", "replay");
    const repository = new FaultRepository();
    const pins = new FaultPins();
    const gate = deferred();
    repository.getGate = gate.promise;
    const service = new SessionRecordService(repository, pins);

    const saveWrite = service.write(save.record, save.environment);
    const replayWrite = service.write(replay.record, replay.environment);
    await Promise.resolve();
    expect(repository.getCalls).toEqual([
      { kind: "save", id: "shared" },
      { kind: "replay", id: "shared" }
    ]);

    gate.resolve();
    await Promise.all([saveWrite, replayWrite]);
    expect(pins.commits.map(call => call.identity)).toEqual([
      { kind: "save", id: "shared" },
      { kind: "replay", id: "shared" }
    ]);
    expect(repository.records.size).toBe(2);
  });

  test("all write side effects use the immutable staged record", async () => {
    const original = await fixture("save", "stable", "stable");
    const repository = new FaultRepository();
    const pins = new FaultPins();
    const gate = deferred();
    repository.getGate = gate.promise;
    const service = new SessionRecordService(repository, pins);

    const callerRecord = structuredClone(original.record);
    const write = service.write(callerRecord, original.environment);
    expect(Reflect.set(callerRecord, "id", "mutated")).toBe(true);
    expect(Reflect.set(callerRecord, "kind", "replay")).toBe(true);
    expect(Reflect.set(callerRecord, "title", "mutated")).toBe(true);
    gate.resolve();

    const verified = await write;
    expect(repository.getCalls).toEqual([{ kind: "save", id: "stable" }]);
    expect(pins.commits[0]?.identity).toEqual({ kind: "save", id: "stable" });
    expect(verified.record.id).toBe("stable");
    expect(
      decodeSessionRecord(repository.records.get("save\0stable")!.bytes).title
    ).toBe("stable");
  });

  test("a failed write rollback completes before the next owner write", async () => {
    const first = await fixture("save", "owner", "first");
    const second = await fixture("save", "owner", "second");
    const repository = new FaultRepository();
    const pins = new FaultPins();
    const firstCommit = deferred();
    let commitCount = 0;
    pins.commitHook = async () => {
      commitCount += 1;
      if (commitCount === 1) await firstCommit.promise;
    };
    const service = new SessionRecordService(repository, pins);

    const failedWrite = service.write(first.record, first.environment);
    const successfulWrite = service.write(second.record, second.environment);
    await Promise.resolve();
    firstCommit.reject(new Error("pin commit failed"));

    expect(failedWrite).rejects.toMatchObject({ code: "pin-failure" });
    await successfulWrite;
    expect(repository.putTitles).toEqual(["first", "second"]);
    expect(
      decodeSessionRecord(repository.records.get("save\0owner")!.bytes).title
    ).toBe("second");
    expect(pins.commits.at(-1)?.identity).toEqual({
      kind: "save",
      id: "owner"
    });
  });

  test("write exposes pin commit and record rollback causes when repair is required", async () => {
    const saved = await fixture("save", "broken-write", "saved");
    const repository = new FaultRepository();
    const pins = new FaultPins();
    const commitCause = new Error("pin commit failed");
    const rollbackCause = new Error("record rollback failed");
    pins.commitHook = async () => {
      throw commitCause;
    };
    repository.deleteFailure = rollbackCause;
    const service = new SessionRecordService(repository, pins);

    let failure: unknown;
    try {
      await service.write(saved.record, saved.environment);
    } catch (cause) {
      failure = cause;
    }

    expect(failure).toBeInstanceOf(SessionRecordError);
    expect(failure).toMatchObject({
      code: "repository-failure",
      phase: "repository",
      cause: { originalCause: commitCause, rollbackCause }
    });
    expect((failure as Error).message).toContain("repair required");
  });

  test("read and list quarantine the exact composite owner", async () => {
    const saved = await fixture("save", "hostile", "saved");
    const repository = new FaultRepository();
    const invalid = new TextEncoder().encode("{");
    repository.records.set("save\0hostile", {
      id: "hostile",
      kind: "save",
      bytes: invalid,
      quarantined: false,
      error: null
    });
    repository.records.set("replay\0hostile", {
      id: "hostile",
      kind: "replay",
      bytes: invalid,
      quarantined: false,
      error: null
    });
    const service = new SessionRecordService(repository);

    const read = service.read(
      { kind: "save", id: "hostile" },
      saved.environment
    );
    expect(read).rejects.toBeInstanceOf(SessionRecordError);
    await read.catch(() => undefined);
    await service.list(saved.environment);

    expect(repository.quarantineCalls).toEqual([
      { kind: "save", id: "hostile" },
      { kind: "replay", id: "hostile" }
    ]);
  });

  test("delete clears stale pins for a quarantined malformed placeholder without decoding it", async () => {
    const repository = new FaultRepository();
    const pins = new FaultPins();
    repository.records.set("save\0placeholder", {
      id: "placeholder",
      kind: "save",
      bytes: new TextEncoder().encode("{"),
      quarantined: true,
      error: { code: "invalid-json", message: "malformed" }
    });
    const service = new SessionRecordService(repository, pins);

    await service.delete({ kind: "save", id: "placeholder" });

    expect(repository.records.has("save\0placeholder")).toBe(false);
    expect(pins.removals).toEqual([{ kind: "save", id: "placeholder" }]);
  });

  test("delete reports pin removal plus record restoration failure as repair-required", async () => {
    const saved = await fixture("save", "broken-delete", "saved");
    const repository = new FaultRepository();
    const pins = new FaultPins();
    const service = new SessionRecordService(repository, pins);
    await service.write(saved.record, saved.environment);
    const removeCause = new Error("pin remove failed");
    const restoreCause = new Error("record restore failed");
    pins.removeFailure = removeCause;
    repository.failNextPut = restoreCause;

    let failure: unknown;
    try {
      await service.delete({ kind: "save", id: "broken-delete" });
    } catch (cause) {
      failure = cause;
    }

    expect(failure).toBeInstanceOf(SessionRecordError);
    expect(failure).toMatchObject({
      code: "repository-failure",
      phase: "repository",
      cause: { originalCause: removeCause, rollbackCause: restoreCause }
    });
    expect((failure as Error).message).toContain("repair required");
    expect(repository.records.has("save\0broken-delete")).toBe(false);
  });
});
