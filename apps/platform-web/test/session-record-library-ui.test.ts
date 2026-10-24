import { describe, expect, test } from "bun:test";
import type { Sha256Digest } from "@meshwork/package-format";
import { readFile } from "node:fs/promises";
import {
  findFirstPartyGame,
  validateGameId
} from "../src/platform/first-party-games";
import { findFirstPartyPlayRoute } from "../src/platform/play-routes";
import type {
  BrowserSessionRecordSummary,
  OpenedBrowserSessionRecord
} from "../src/platform/records/browser-service";
import type {
  SessionGameId,
  SessionRecordIdentity,
  SessionRecordKind
} from "../src/platform/records/types";
import type { PackageActivationOptions } from "../src/platform/packages/repository";
import {
  createSessionRecordLibraryController,
  sessionRecordDetailRoute,
  sessionRecordOwner,
  sessionRecordPlayRoute,
  type SessionRecordNetworkPort,
  type SessionRecordServicePort
} from "../src/features/records/useSessionRecordLibrary";

function digest(character: string): Sha256Digest {
  return `sha256:${character.repeat(64)}` as Sha256Digest;
}

function identity(kind: SessionRecordKind, id: string): SessionRecordIdentity {
  return Object.freeze({ kind, id });
}

function summary(
  kind: SessionRecordKind,
  id: string,
  overrides: Partial<BrowserSessionRecordSummary> = {}
): BrowserSessionRecordSummary {
  return Object.freeze({
    identity: identity(kind, id),
    kind,
    id,
    title: `${kind} ${id}`,
    gameId: "disk-flipping",
    quarantined: false,
    error: null,
    recordDigest: digest(kind === "save" ? "a" : "b"),
    lockDigest: digest("c"),
    ...overrides
  });
}

function opened(
  kind: SessionRecordKind,
  id: string,
  gameId: SessionGameId = "disk-flipping"
): OpenedBrowserSessionRecord {
  return {
    record: {
      kind,
      id,
      gameId,
      title: `${kind} ${id}`,
      recordDigest: digest("d")
    }
  } as unknown as OpenedBrowserSessionRecord;
}

function deferred<T>() {
  let resolvePromise!: (value: T | PromiseLike<T>) => void;
  let rejectPromise!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });
  return { promise, resolve: resolvePromise, reject: rejectPromise };
}

const offlineNetwork: SessionRecordNetworkPort = {
  isOnline: () => false,
  subscribe: () => () => undefined
};

class FakeRecordService implements SessionRecordServicePort {
  records: BrowserSessionRecordSummary[];
  initializeCalls = 0;
  listCalls = 0;
  openCalls: SessionRecordIdentity[] = [];
  openSignals: AbortSignal[] = [];
  activateCalls: SessionRecordIdentity[] = [];
  activateSignals: AbortSignal[] = [];
  deleteCalls: SessionRecordIdentity[] = [];
  openImplementation: (
    identity: SessionRecordIdentity,
    options?: PackageActivationOptions
  ) => Promise<OpenedBrowserSessionRecord | null> = requested =>
    Promise.resolve(opened(requested.kind, requested.id));
  activateImplementation: (
    identity: SessionRecordIdentity,
    options?: PackageActivationOptions
  ) => Promise<OpenedBrowserSessionRecord | null> = requested =>
    Promise.resolve(opened(requested.kind, requested.id));

  constructor(records: BrowserSessionRecordSummary[]) {
    this.records = records;
  }

  async initialize(): Promise<void> {
    this.initializeCalls += 1;
  }

  async listRecords(): Promise<readonly BrowserSessionRecordSummary[]> {
    this.listCalls += 1;
    return this.records;
  }

  open(
    requested: SessionRecordIdentity,
    options?: PackageActivationOptions
  ): Promise<OpenedBrowserSessionRecord | null> {
    this.openCalls.push(Object.freeze({ ...requested }));
    if (options?.signal) this.openSignals.push(options.signal);
    return this.openImplementation(requested, options);
  }

  activateAndOpen(
    requested: SessionRecordIdentity,
    options?: PackageActivationOptions
  ): Promise<OpenedBrowserSessionRecord | null> {
    this.activateCalls.push(Object.freeze({ ...requested }));
    if (options?.signal) this.activateSignals.push(options.signal);
    return this.activateImplementation(requested, options);
  }

  async delete(requested: SessionRecordIdentity): Promise<void> {
    this.deleteCalls.push(Object.freeze({ ...requested }));
    this.records = this.records.filter(
      item =>
        item.identity.kind !== requested.kind ||
        item.identity.id !== requested.id
    );
  }
}

describe("session record library controller", () => {
  test("keeps same-ID saves and replays distinct and sorts each group", async () => {
    const service = new FakeRecordService([
      summary("replay", "shared", { title: "Zulu replay" }),
      summary("save", "later", { title: "Zulu save" }),
      summary("save", "shared", { title: "Alpha save" })
    ]);
    const library = createSessionRecordLibraryController(
      async () => service,
      offlineNetwork
    );

    await library.start();

    expect(library.offline.value).toBe(true);
    expect(
      library.saves.value.map(item => sessionRecordOwner(item.identity))
    ).toEqual(["save:shared", "save:later"]);
    expect(
      library.replays.value.map(item => sessionRecordOwner(item.identity))
    ).toEqual(["replay:shared"]);
    expect(service.initializeCalls).toBe(1);
    expect(service.listCalls).toBe(1);
  });

  test("suppresses an older strict-open result after composite navigation changes", async () => {
    const saveGate = deferred<OpenedBrowserSessionRecord | null>();
    const replayGate = deferred<OpenedBrowserSessionRecord | null>();
    const service = new FakeRecordService([
      summary("save", "shared"),
      summary("replay", "shared")
    ]);
    service.openImplementation = requested =>
      requested.kind === "save" ? saveGate.promise : replayGate.promise;
    const library = createSessionRecordLibraryController(
      async () => service,
      offlineNetwork
    );
    await library.start();

    const older = library.selectRecord(identity("save", "shared"));
    const newer = library.selectRecord(identity("replay", "shared"));
    replayGate.resolve(opened("replay", "shared"));
    await newer;
    saveGate.resolve(opened("save", "shared"));
    await older;

    expect(library.selectedIdentity.value).toEqual(
      identity("replay", "shared")
    );
    expect(library.openedRecord.value?.record.kind).toBe("replay");
    expect(library.selectedCanPlay.value).toBe(true);
  });

  test("keeps quarantined missing-package records visible and enables play only after retry succeeds", async () => {
    const missingPackage = Object.assign(
      new Error("Pinned release is absent"),
      {
        code: "missing-package",
        phase: "repository"
      }
    );
    const service = new FakeRecordService([
      summary("save", "recover-me", {
        quarantined: true,
        error: { code: "missing-package", message: "Pinned release is absent" }
      })
    ]);
    let packageRestored = false;
    service.openImplementation = requested =>
      packageRestored
        ? Promise.resolve(opened(requested.kind, requested.id))
        : Promise.reject(missingPackage);
    const library = createSessionRecordLibraryController(
      async () => service,
      offlineNetwork
    );
    await library.start();

    expect(
      await library.selectRecord(identity("save", "recover-me"))
    ).toBeNull();
    expect(library.status.value?.code).toBe("missing-package");
    expect(library.status.value?.message).toContain(
      "exact pinned package release"
    );
    expect(library.selectedCanPlay.value).toBe(false);
    expect(library.saves.value[0]?.quarantined).toBe(true);

    packageRestored = true;
    expect(await library.retrySelected()).not.toBeNull();
    expect(library.selectedCanPlay.value).toBe(true);
    expect(service.openCalls).toEqual([
      identity("save", "recover-me"),
      identity("save", "recover-me")
    ]);
  });

  test("strictly reopens on every detail selection and revalidates again before a fixed play route", async () => {
    const service = new FakeRecordService([summary("replay", "a/b?c")]);
    const library = createSessionRecordLibraryController(
      async () => service,
      offlineNetwork
    );
    await library.start();
    const requested = identity("replay", "a/b?c");

    await library.selectRecord(requested);
    await library.selectRecord(requested);
    const route = await library.activateSelectedForPlay();

    expect(service.openCalls).toEqual([requested, requested]);
    expect(service.activateCalls).toEqual([requested]);
    expect(route).toBe(
      "/play/disk-flipping?recordKind=replay&recordId=a%2Fb%3Fc"
    );
    expect(sessionRecordDetailRoute(requested)).toBe(
      "/records/view?kind=replay&id=a%2Fb%3Fc"
    );
    expect(
      sessionRecordPlayRoute({
        kind: "save",
        id: "unsafe value&next=/elsewhere",
        gameId: "falling-blocks"
      })
    ).toBe(
      "/play/falling-blocks?recordKind=save&recordId=unsafe%20value%26next%3D%2Felsewhere"
    );
    expect(
      sessionRecordPlayRoute({
        kind: "replay",
        id: "micro-owner",
        gameId: "micro-tactics"
      })
    ).toBe("/play/micro-tactics?recordKind=replay&recordId=micro-owner");
    expect(
      sessionRecordPlayRoute({
        kind: "save",
        id: "match-owner",
        gameId: "match-three"
      })
    ).toBe("/play/match-three?recordKind=save&recordId=match-owner");
    expect(
      sessionRecordPlayRoute({
        kind: "replay",
        id: "capsule-owner",
        gameId: "capsule-virus"
      })
    ).toBe("/play/capsule-virus?recordKind=replay&recordId=capsule-owner");
    expect(
      sessionRecordPlayRoute({
        kind: "save",
        id: "known-owner",
        gameId: validateGameId("package-controlled-game")
      })
    ).toBeNull();
    expect(findFirstPartyGame("package-controlled-game")).toBeUndefined();
    expect(findFirstPartyPlayRoute("package-controlled-game")).toBeUndefined();
    expect(findFirstPartyPlayRoute("constructor")).toBeUndefined();
    expect(() => validateGameId("1package-controlled")).toThrow();
  });

  test("a failed re-open removes the previously verified play capability", async () => {
    const service = new FakeRecordService([summary("save", "volatile")]);
    const library = createSessionRecordLibraryController(
      async () => service,
      offlineNetwork
    );
    await library.start();
    await library.selectRecord(identity("save", "volatile"));
    expect(library.selectedCanPlay.value).toBe(true);

    service.openImplementation = () =>
      Promise.reject(new Error("Digest mismatch"));
    await library.retrySelected();

    expect(library.openedRecord.value).toBeNull();
    expect(library.selectedCanPlay.value).toBe(false);
    expect(await library.activateSelectedForPlay()).toBeNull();
    expect(service.activateCalls).toHaveLength(0);
  });

  test("deletes only the confirmed composite owner and releases the selection", async () => {
    const service = new FakeRecordService([
      summary("save", "shared"),
      summary("replay", "shared")
    ]);
    const library = createSessionRecordLibraryController(
      async () => service,
      offlineNetwork
    );
    await library.start();
    await library.selectRecord(identity("save", "shared"));

    library.requestDelete(identity("save", "shared"));
    expect(await library.confirmDelete()).toBe(true);

    expect(service.deleteCalls).toEqual([identity("save", "shared")]);
    expect(
      library.records.value.map(item => sessionRecordOwner(item.identity))
    ).toEqual(["replay:shared"]);
    expect(library.selectedIdentity.value).toBeNull();
    expect(library.status.value?.message).toContain(
      "pinned package releases were not deleted"
    );
  });

  test("initializes and refreshes local records while offline without a fetch dependency", async () => {
    const service = new FakeRecordService([summary("save", "offline")]);
    const library = createSessionRecordLibraryController(
      async () => service,
      offlineNetwork
    );

    await library.start();
    await library.refreshRecords();

    expect(library.offline.value).toBe(true);
    expect(service.initializeCalls).toBe(1);
    expect(service.listCalls).toBe(2);
    expect(library.records.value).toHaveLength(1);
  });

  test("drops initialization results after lifecycle ownership ends", async () => {
    const providerGate = deferred<SessionRecordServicePort>();
    const service = new FakeRecordService([summary("save", "stale")]);
    const library = createSessionRecordLibraryController(
      () => providerGate.promise,
      offlineNetwork
    );

    const starting = library.start();
    library.stop();
    providerGate.resolve(service);
    await starting;

    expect(service.initializeCalls).toBe(0);
    expect(library.ready.value).toBe(false);
    expect(library.records.value).toEqual([]);
  });
  test("silently aborts a superseded strict selection open without overwriting the newer result", async () => {
    const service = new FakeRecordService([
      summary("save", "older-open"),
      summary("replay", "newer-open")
    ]);
    service.openImplementation = (requested, options) => {
      if (requested.id === "newer-open")
        return Promise.resolve(opened(requested.kind, requested.id));
      const { promise, reject } =
        Promise.withResolvers<OpenedBrowserSessionRecord | null>();
      options?.signal?.addEventListener(
        "abort",
        () => reject(new DOMException("Superseded", "AbortError")),
        { once: true }
      );
      return promise;
    };
    const library = createSessionRecordLibraryController(
      async () => service,
      offlineNetwork
    );
    await library.start();

    const staleOpen = library.selectRecord(identity("save", "older-open"));
    const newerOpen = library.selectRecord(identity("replay", "newer-open"));
    await newerOpen;
    expect(await staleOpen).toBeNull();

    expect(service.openSignals).toHaveLength(2);
    expect(service.openSignals[0]?.aborted).toBe(true);
    expect(service.openSignals[1]?.aborted).toBe(false);
    expect(library.selectedIdentity.value).toEqual(
      identity("replay", "newer-open")
    );
    expect(library.openedRecord.value?.record.id).toBe("newer-open");
    expect(library.status.value?.code).toBe("RECORD_VERIFIED");
    expect(library.status.value?.tone).toBe("success");
  });

  test("silently cancels a superseded play activation when a newer record is selected", async () => {
    const service = new FakeRecordService([
      summary("save", "older"),
      summary("replay", "newer")
    ]);
    service.activateImplementation = (_requested, options) => {
      const { promise, reject } =
        Promise.withResolvers<OpenedBrowserSessionRecord | null>();
      options?.signal?.addEventListener(
        "abort",
        () => reject(new DOMException("Superseded", "AbortError")),
        { once: true }
      );
      return promise;
    };
    const library = createSessionRecordLibraryController(
      async () => service,
      offlineNetwork
    );
    await library.start();
    await library.selectRecord(identity("save", "older"));

    const stalePlay = library.activateSelectedForPlay();
    await library.selectRecord(identity("replay", "newer"));
    expect(await stalePlay).toBeNull();

    expect(service.activateSignals).toHaveLength(1);
    expect(service.activateSignals[0]?.aborted).toBe(true);
    expect(library.selectedIdentity.value).toEqual(identity("replay", "newer"));
    expect(library.status.value?.code).toBe("RECORD_VERIFIED");
    expect(library.status.value?.tone).toBe("success");
  });

  test("all first-party play views cancel record opens on query replacement and teardown", async () => {
    for (const name of [
      "DiskFlippingPlayView.vue",
      "FallingBlocksPlayView.vue",
      "MicroTacticsPlayView.vue",
      "MatchThreePlayView.vue",
      "CapsuleVirusPlayView.vue"
    ]) {
      const source = await readFile(
        new URL(`../src/features/play/${name}`, import.meta.url),
        "utf8"
      );
      expect(source).toContain(
        "let recordOpenController: AbortController | null = null"
      );
      expect(source).toContain("recordOpenController?.abort()");
      expect(source).toContain("signal: controller.signal");
      expect(source).toContain("watch(recordRequestKey");
      expect(source).toMatch(
        /onBeforeUnmount\([\s\S]*?(?:unload\(\)|recordOpenController\?\.abort\(\))/
      );
    }
  });
});
