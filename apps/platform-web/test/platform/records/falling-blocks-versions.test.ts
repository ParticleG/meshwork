import { describe, expect, test } from "bun:test";
import { command, logicalTick } from "@meshwork/core";
import { createBundledPackageCatalog } from "../../../src/platform/packages/bundled";
import { resolveExactLock } from "../../../src/platform/packages/resolver";
import { MemoryPackageRepository } from "../../../src/platform/packages/memory-repository";
import { PackagePlatformService } from "../../../src/platform/packages/service";
import { createTrustedGameSession } from "../../../src/platform/records/game-adapters";
import {
  createSessionRecord,
  verifySessionRecord
} from "../../../src/platform/records/verification";
import type { SessionRecordEnvironment } from "../../../src/platform/records/types";
import * as legacy from "../../../src/rulesets/falling-blocks";
import * as enhanced from "../../../src/rulesets/falling-blocks-v2";

describe("Falling Blocks exact native version records", () => {
  test("opens actual v1 and v2 save/replay identities with their own supported implementations", async () => {
    const catalog = await createBundledPackageCatalog();
    const packages = new PackagePlatformService(new MemoryPackageRepository());
    await packages.initialize();
    const original = catalog.packages.find(
      item =>
        item.manifest.package.id === "@meshwork/game-falling-blocks" &&
        item.manifest.package.version === "0.1.0"
    );
    if (!original) throw new Error("Missing original Falling package");
    const originalLock = resolveExactLock(
      original.packageDigest,
      catalog.packages,
      catalog.approvals
    );
    const originalResource = originalLock.lock.nodes.find(
      node => node.id === "@meshwork/resources-plain"
    );
    if (!originalResource) throw new Error("Missing original Falling resource");
    const originalDescriptor = await packages.activateExact("falling-blocks", {
      lock: originalLock.lock,
      lockDigest: originalLock.lockDigest,
      selectedResourcePackageDigest: originalResource.packageDigest
    });
    await packages.activateGame("falling-blocks");
    const currentDescriptor =
      await packages.getLaunchDescriptor("falling-blocks");

    for (const descriptor of [originalDescriptor, currentDescriptor]) {
      const version =
        descriptor.rulesApproval.implementationId ===
        legacy.FALLING_BLOCKS_APPROVAL.implementationId
          ? 1
          : 2;
      const seed = 0x5a18;
      const environment: SessionRecordEnvironment = {
        activation: descriptor.activation,
        packages: descriptor.packages,
        gameConfig: descriptor.gameConfig,
        rulesDefaults: descriptor.rulesDefaults
      };
      const session = createTrustedGameSession(
        "falling-blocks",
        seed,
        environment,
        descriptor.rulesApproval
      );
      session.transition(logicalTick(0, 1));
      session.transition(
        command(
          1,
          version === 1
            ? legacy.createRotateCommand("clockwise")
            : enhanced.createHoldCommand()
        )
      );
      session.transition(
        command(
          2,
          version === 1
            ? legacy.createHardDropCommand()
            : enhanced.createHardDropCommand()
        )
      );
      expect(session.snapshot().state).toMatchObject({
        schemaVersion: version
      });
      for (const kind of ["save", "replay"] as const) {
        const record = createSessionRecord({
          id: `falling-v${version}-${kind}`,
          title: `Falling v${version}`,
          kind,
          gameId: "falling-blocks",
          initialSeed: seed,
          transcript: session.transcript(),
          environment
        });
        const opened = verifySessionRecord(record, environment);
        expect(opened.record.rulesApproval).toEqual(descriptor.rulesApproval);
        expect(opened.session.snapshot()).toEqual(session.snapshot());
        expect(opened.createReplaySession().snapshot()).toEqual(
          session.transcript().initialSnapshot
        );
      }
    }
    expect(originalDescriptor.rulesApproval.implementationId).toBe(
      legacy.FALLING_BLOCKS_APPROVAL.implementationId
    );
    expect(currentDescriptor.rulesApproval.implementationId).toBe(
      enhanced.FALLING_BLOCKS_APPROVAL.implementationId
    );
    expect(originalDescriptor.rulesApproval.implementationDigest).not.toBe(
      currentDescriptor.rulesApproval.implementationDigest
    );
  });
});
