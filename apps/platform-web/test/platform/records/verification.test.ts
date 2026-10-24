import { describe, expect, test } from "bun:test";
import {
  isNmeshGameManifest,
  isNmeshRulesManifest
} from "@meshwork/package-format";
import { createBundledPackageCatalog } from "../../../src/platform/packages/bundled";
import { createPlacementCommand } from "../../../src/rulesets/disk-flipping";
import { createSwapCommand } from "../../../src/rulesets/match-three";
import { createTrustedGameSession } from "../../../src/platform/records/game-adapters";
import {
  computeSessionRecordDigest,
  decodeSessionRecord,
  encodeSessionRecord,
  recordBody,
  validateSessionRecord
} from "../../../src/platform/records/schema";
import {
  createSessionRecord,
  verifySessionRecord
} from "../../../src/platform/records/verification";
import { MemorySessionRecordRepository } from "../../../src/platform/records/memory-repository";
import { SessionRecordService } from "../../../src/platform/records/service";
import {
  assertJsonValue,
  canonicalSerialize,
  type ReplayTranscript,
  type Snapshot
} from "@meshwork/core";
import type { InstalledNmeshPackage } from "../../../src/platform/packages/types";
import type {
  SessionGameId,
  SessionRecord,
  SessionRecordEnvironment,
  TrustedGameSession
} from "../../../src/platform/records/types";

function expectSameJson(left: unknown, right: unknown): void {
  assertJsonValue(left);
  assertJsonValue(right);
  expect(canonicalSerialize(left)).toBe(canonicalSerialize(right));
}

async function fixture(
  gameId: SessionGameId,
  resourceId = "@meshwork/resources-plain"
) {
  const catalog = await createBundledPackageCatalog();
  const resolved = catalog.gameLocks[gameId];
  if (resolved === undefined) throw new Error(`Missing ${gameId} lock fixture`);
  const game = catalog.packages.find(
    pkg => pkg.packageDigest === resolved.lock.rootPackageDigest
  )!;
  const rulesNode = resolved.lock.nodes.find(node => node.kind === "rules")!;
  const rules = catalog.packages.find(
    pkg => pkg.packageDigest === rulesNode.packageDigest
  )!;
  const resourceNode = resolved.lock.nodes.find(
    node => node.kind === "resource" && node.id === resourceId
  );
  if (!resourceNode)
    throw new Error(`Missing ${gameId} resource ${resourceId}`);
  const resource = catalog.packages.find(
    pkg =>
      pkg.packageDigest === resourceNode.packageDigest &&
      pkg.archiveDigest === resourceNode.archiveDigest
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
  return { environment, game, rules };
}

function trustedSession(
  gameId: SessionGameId,
  seed: number,
  environment: SessionRecordEnvironment
): TrustedGameSession {
  return createTrustedGameSession(
    gameId,
    seed,
    {
      gameConfig: environment.gameConfig,
      rulesDefaults: environment.rulesDefaults
    },
    environment.activation.lock.rulesApproval
  );
}

function oneTransition(
  gameId: SessionGameId,
  seed: number,
  environment: SessionRecordEnvironment
): { readonly transcript: ReplayTranscript; readonly snapshot: Snapshot } {
  if (gameId === "disk-flipping") {
    const session = trustedSession("disk-flipping", seed, environment);
    session.transition({
      kind: "command",
      sequence: 0,
      command: createPlacementCommand("dark", 2, 3)
    });
    return { transcript: session.transcript(), snapshot: session.snapshot() };
  }
  if (gameId === "match-three") {
    const session = trustedSession("match-three", seed, environment);
    session.transition({
      kind: "command",
      sequence: 0,
      command: createSwapCommand({ x: 4, y: 0 }, { x: 5, y: 0 })
    });
    return { transcript: session.transcript(), snapshot: session.snapshot() };
  }
  const session = trustedSession(gameId, seed, environment);
  session.transition({ kind: "tick", sequence: 0, tick: 1 });
  return { transcript: session.transcript(), snapshot: session.snapshot() };
}

function redigest(
  record: SessionRecord,
  changes: Partial<SessionRecord>
): SessionRecord {
  const candidate = { ...record, ...changes };
  return {
    ...candidate,
    recordDigest: computeSessionRecordDigest(recordBody(candidate))
  };
}

describe("complete session record reconstruction", () => {
  for (const gameId of [
    "disk-flipping",
    "falling-blocks",
    "micro-tactics",
    "match-three",
    "capsule-virus"
  ] as const) {
    test(`${gameId} save and replay decode, fully verify, and persist offline`, async () => {
      const { environment } = await fixture(gameId);
      const expected = oneTransition(gameId, 12345, environment);
      const save = createSessionRecord({
        id: `${gameId}-save`,
        title: gameId,
        kind: "save",
        gameId,
        initialSeed: 12345,
        transcript: expected.transcript,
        environment
      });
      const decoded = decodeSessionRecord(encodeSessionRecord(save));
      expectSameJson(
        verifySessionRecord(decoded, environment).session.snapshot(),
        expected.snapshot
      );
      expect(decoded.resumeSnapshot).toEqual(expected.snapshot);

      const replay = createSessionRecord({
        id: `${gameId}-replay`,
        title: gameId,
        kind: "replay",
        gameId,
        initialSeed: 12345,
        transcript: expected.transcript,
        environment
      });
      expect(replay.resumeSnapshot).toBeNull();
      const verifiedReplay = verifySessionRecord(replay, environment);
      const playbackSession = verifiedReplay.createReplaySession();
      expectSameJson(
        playbackSession.snapshot(),
        replay.transcript.initialSnapshot
      );
      expect(playbackSession.transcript().records).toHaveLength(0);
      for (const record of replay.transcript.records)
        playbackSession.transition(record.input);
      expectSameJson(playbackSession.snapshot(), expected.snapshot);
      const reopenedPlayback = verifiedReplay.createReplaySession();
      expect(reopenedPlayback).not.toBe(playbackSession);
      expectSameJson(
        reopenedPlayback.snapshot(),
        replay.transcript.initialSnapshot
      );
      expectSameJson(verifiedReplay.session.snapshot(), expected.snapshot);
      expectSameJson(
        verifySessionRecord(replay, environment).session.snapshot(),
        expected.snapshot
      );

      const service = new SessionRecordService(
        new MemorySessionRecordRepository()
      );
      await service.write(save, environment);
      expect(
        (await service.read({ kind: save.kind, id: save.id }, environment))
          ?.record.recordDigest
      ).toBe(save.recordDigest);
    });
  }

  test("accepts a bounded unregistered game ID as data but cannot select code", async () => {
    const { environment } = await fixture("disk-flipping");
    const expected = oneTransition("disk-flipping", 71, environment);
    const registered = createSessionRecord({
      id: "unregistered-game",
      title: "unregistered",
      kind: "replay",
      gameId: "disk-flipping",
      initialSeed: 71,
      transcript: expected.transcript,
      environment
    });
    const unregistered = redigest(registered, {
      gameId: "well-formed-unregistered"
    });
    const frozen = Object.freeze(unregistered);

    expect(validateSessionRecord(frozen)).toBe(frozen);
    expect(validateSessionRecord(frozen).gameId).toBe(
      "well-formed-unregistered"
    );
    expect(() => verifySessionRecord(frozen, environment)).toThrow(
      "No trusted first-party implementation is registered"
    );
  });

  test("Match resource skin choice does not change replay convergence", async () => {
    const plain = await fixture("match-three", "@meshwork/resources-plain");
    const contrast = await fixture(
      "match-three",
      "@meshwork/resources-contrast"
    );
    const session = trustedSession("match-three", 8, plain.environment);
    session.transition({
      kind: "command",
      sequence: 0,
      command: createSwapCommand({ x: 4, y: 0 }, { x: 5, y: 0 })
    });
    const first = createSessionRecord({
      id: "match-plain",
      title: "plain",
      kind: "replay",
      gameId: "match-three",
      initialSeed: 8,
      transcript: session.transcript(),
      environment: plain.environment
    });
    const second = createSessionRecord({
      id: "match-contrast",
      title: "contrast",
      kind: "replay",
      gameId: "match-three",
      initialSeed: 8,
      transcript: session.transcript(),
      environment: contrast.environment
    });
    expect(
      verifySessionRecord(first, plain.environment).session.snapshot()
    ).toEqual(
      verifySessionRecord(second, contrast.environment).session.snapshot()
    );
  });

  test("selects the exact archive variant independent of installed order", async () => {
    const { environment } = await fixture("disk-flipping");
    const expected = oneTransition("disk-flipping", 41, environment);
    const record = createSessionRecord({
      id: "variant-order",
      title: "variant",
      kind: "replay",
      gameId: "disk-flipping",
      initialSeed: 41,
      transcript: expected.transcript,
      environment
    });
    const exactGame = environment.packages.find(
      pkg => pkg.packageDigest === record.gamePackageDigest
    )!;
    const substitute: InstalledNmeshPackage = {
      ...exactGame,
      archiveDigest: `sha256:${"f".repeat(64)}`
    };
    for (const packages of [
      [substitute, ...environment.packages],
      [...environment.packages, substitute]
    ])
      expectSameJson(
        verifySessionRecord(record, {
          ...environment,
          packages
        }).session.snapshot(),
        expected.snapshot
      );

    expect(() =>
      verifySessionRecord(record, {
        ...environment,
        packages: environment.packages.map(pkg =>
          pkg === exactGame ? substitute : pkg
        )
      })
    ).toThrow("Missing exact package");
  });

  test("rejects contradictory pinned definitions even when their claimed identity matches", async () => {
    const { environment, rules } = await fixture("disk-flipping");
    const rulesManifest = rules.manifest;
    if (!isNmeshRulesManifest(rulesManifest))
      throw new Error("Expected rules manifest");
    const defaultsPath = rulesManifest.rules.defaults;
    const contradictoryRules: InstalledNmeshPackage = {
      ...rules,
      payloads: {
        ...rules.payloads,
        [defaultsPath]: {
          schemaVersion: 1,
          boardSize: 7,
          startingPlayer: "dark"
        }
      }
    };
    const hostileEnvironment = {
      ...environment,
      packages: environment.packages.map(pkg =>
        pkg === rules ? contradictoryRules : pkg
      )
    };
    const expected = oneTransition("disk-flipping", 73, environment);
    expect(() =>
      createSessionRecord({
        id: "contradictory-definitions",
        title: "contradictory",
        kind: "replay",
        gameId: "disk-flipping",
        initialSeed: 73,
        transcript: expected.transcript,
        environment: hostileEnvironment
      })
    ).toThrow("definitions are not supported");
  });

  test("recorded resource skin remains authoritative across current skin selection", async () => {
    const plain = await fixture("disk-flipping", "@meshwork/resources-plain");
    const contrast = await fixture(
      "disk-flipping",
      "@meshwork/resources-contrast"
    );
    const expected = oneTransition("disk-flipping", 89, plain.environment);
    const record = createSessionRecord({
      id: "cross-skin",
      title: "cross skin",
      kind: "replay",
      gameId: "disk-flipping",
      initialSeed: 89,
      transcript: expected.transcript,
      environment: plain.environment
    });
    expectSameJson(
      verifySessionRecord(record, contrast.environment).session.snapshot(),
      expected.snapshot
    );
  });

  test("accepts zero and sparse checkpoints but rejects invalid checkpoint indices", async () => {
    const { environment } = await fixture("falling-blocks");
    const session = trustedSession("falling-blocks", 101, environment);
    for (let sequence = 0; sequence < 300; sequence += 1)
      session.transition({
        kind: "tick",
        sequence,
        tick: sequence + 1
      });
    const record = createSessionRecord({
      id: "checkpoint-claims",
      title: "checkpoints",
      kind: "replay",
      gameId: "falling-blocks",
      initialSeed: 101,
      transcript: session.transcript(),
      environment
    });
    const zero = redigest(record, { claimedCheckpoints: [] });
    expect(verifySessionRecord(zero, environment).session.snapshot()).toEqual(
      session.snapshot()
    );
    const sparse = redigest(record, {
      claimedCheckpoints: [record.claimedCheckpoints.at(-1)!]
    });
    expect(verifySessionRecord(sparse, environment).session.snapshot()).toEqual(
      session.snapshot()
    );
    for (const claimedCheckpoints of [
      [{ ...record.claimedCheckpoints[0]!, recordIndex: 0 }],
      [record.claimedCheckpoints[0]!, { ...record.claimedCheckpoints[0]! }],
      [
        {
          ...record.claimedCheckpoints[0]!,
          recordIndex: record.transcript.records.length + 1
        }
      ]
    ])
      expect(() =>
        verifySessionRecord(
          redigest(record, { claimedCheckpoints }),
          environment
        )
      ).toThrow("strictly increasing");
    const divergent = redigest(record, {
      claimedCheckpoints: [
        {
          ...record.claimedCheckpoints[0]!,
          snapshot: record.transcript.initialSnapshot
        }
      ]
    });
    expect(() => verifySessionRecord(divergent, environment)).toThrow(
      "Checkpoint 0 diverged"
    );
  });

  test("verifies a long deterministic transcript with bounded retained snapshots", async () => {
    const { environment } = await fixture("disk-flipping");
    const session = trustedSession("disk-flipping", 211, environment);
    for (let sequence = 0; sequence < 4_096; sequence += 1)
      session.transition({
        kind: "command",
        sequence,
        command: createPlacementCommand("dark", 0, 0)
      });
    const record = createSessionRecord({
      id: "bounded-work",
      title: "bounded work",
      kind: "replay",
      gameId: "disk-flipping",
      initialSeed: 211,
      transcript: session.transcript(),
      environment
    });
    expect(record.claimedCheckpoints.length).toBeLessThanOrEqual(17);
    expect(verifySessionRecord(record, environment).session.snapshot()).toEqual(
      session.snapshot()
    );
  }, 10_000);
});
