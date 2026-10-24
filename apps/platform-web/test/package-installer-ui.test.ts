import { describe, expect, test } from "bun:test";
import type { Sha256Digest } from "@meshwork/package-format";
import { PackageError } from "../src/platform/packages/errors";
import type {
  PackageInstallReview,
  PackageInstallerFailure,
  PackageInstallerSummary
} from "../src/platform/packages/installer";
import type { PackageServiceSummary } from "../src/platform/packages/service";
import {
  MAX_LOCAL_ARCHIVE_FILE_BYTES,
  createPackageInstallerController,
  readLocalArchiveFile,
  type LocalArchiveFile,
  type PackageInstallerPort,
  type PackageInstallerServicePort
} from "../src/features/installer/usePackageInstaller";

function digest(character: string): Sha256Digest {
  return `sha256:${character.repeat(64)}` as Sha256Digest;
}

const review = Object.freeze({
  sourceLabel: "fixture.nmesh",
  kind: "game",
  id: "@meshwork/game-fixture",
  version: "1.2.3",
  packageDigest: digest("a"),
  archiveDigest: digest("b"),
  files: {
    "game/config.json": {
      sha256: digest("c"),
      bytes: 3,
      mediaType: "application/json"
    }
  },
  dependencies: [
    { id: "@meshwork/rules-fixture", range: "^1.0.0", role: "rules" }
  ],
  compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
  trust: "local-untrusted-declarative"
} satisfies PackageInstallReview);

function summary(
  state: PackageInstallerSummary["state"],
  options: {
    review?: PackageInstallReview | null;
    failure?: PackageInstallerFailure | null;
    generation?: number;
  } = {}
): PackageInstallerSummary {
  return Object.freeze({
    state,
    generation: options.generation ?? 1,
    review: options.review ?? null,
    failure: options.failure ?? null
  });
}

class FakeInstaller implements PackageInstallerPort {
  current = summary("empty", { generation: 0 });
  readonly listeners = new Set<(value: PackageInstallerSummary) => void>();
  stageCalls: { bytes: Uint8Array; sourceLabel: string }[] = [];
  confirmCalls = 0;
  retryCalls = 0;
  cancelCalls = 0;
  removeCalls = 0;
  unsubscribeCalls = 0;
  failValidation = false;
  failCommit = false;
  private stagedBytes: Uint8Array | null = null;
  private stagedLabel = "";

  getSummary(): PackageInstallerSummary {
    return this.current;
  }

  subscribe(listener: (value: PackageInstallerSummary) => void): () => void {
    this.listeners.add(listener);
    listener(this.current);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      this.unsubscribeCalls += 1;
      this.listeners.delete(listener);
    };
  }

  private publish(value: PackageInstallerSummary): void {
    this.current = value;
    for (const listener of this.listeners) listener(value);
  }

  async stageLocalArchive(
    bytes: Uint8Array,
    sourceLabel: string
  ): Promise<PackageInstallReview> {
    this.stageCalls.push({ bytes: bytes.slice(), sourceLabel });
    this.stagedBytes = bytes.slice();
    this.stagedLabel = sourceLabel;
    this.publish(summary("staging"));
    this.publish(summary("validating"));
    if (this.failValidation) {
      const failure = {
        code: "ARCHIVE_INVALID",
        phase: "archive",
        message: "Fixture archive validation failed",
        recovery: { canRetry: true, canRemove: true }
      } satisfies PackageInstallerFailure;
      this.publish(summary("failed", { failure }));
      throw new PackageError("ARCHIVE_INVALID", "archive", failure.message);
    }
    const nextReview = Object.freeze({ ...review, sourceLabel });
    this.publish(summary("review", { review: nextReview }));
    return nextReview;
  }

  async confirmStagedInstall(): Promise<void> {
    this.confirmCalls += 1;
    const currentReview = this.current.review ?? review;
    this.publish(summary("activating", { review: currentReview }));
    if (this.failCommit) {
      const failure = {
        code: "REPOSITORY_CONFLICT",
        phase: "repository",
        message: "Fixture local commit conflicted",
        recovery: { canRetry: true, canRemove: true }
      } satisfies PackageInstallerFailure;
      this.publish(summary("failed", { review: currentReview, failure }));
      throw new PackageError(
        "REPOSITORY_CONFLICT",
        "repository",
        failure.message
      );
    }
    this.publish(summary("succeeded", { review: currentReview }));
  }

  async retryStagedInstall(): Promise<PackageInstallReview> {
    this.retryCalls += 1;
    if (!this.stagedBytes)
      throw new PackageError(
        "REPOSITORY_NOT_FOUND",
        "repository",
        "No staged fixture"
      );
    return this.stageLocalArchive(this.stagedBytes, this.stagedLabel);
  }

  cancel(): void {
    this.cancelCalls += 1;
    this.stagedBytes = null;
    this.stagedLabel = "";
    this.publish(summary("empty", { generation: this.current.generation + 1 }));
  }

  removeStagedPackage(): void {
    this.removeCalls += 1;
    this.cancel();
  }
}

class FakeInstallerService implements PackageInstallerServicePort {
  readonly installer: FakeInstaller;
  summary: PackageServiceSummary;
  readonly listeners = new Set<(value: PackageServiceSummary) => void>();
  initializeCalls = 0;
  unsubscribeCalls = 0;
  failInitialize = false;

  constructor(installer = new FakeInstaller(), active = false) {
    this.installer = installer;
    this.summary = Object.freeze({
      initialized: true,
      activeGameId: active ? "disk-flipping" : null,
      activeLockDigest: active ? digest("d") : null,
      installedCount: 3
    });
  }

  async initialize(): Promise<void> {
    this.initializeCalls += 1;
    if (this.failInitialize)
      throw new PackageError(
        "REPOSITORY_CORRUPT",
        "repository",
        "Fixture storage failed"
      );
  }

  getSummary(): PackageServiceSummary {
    return this.summary;
  }

  subscribe(listener: (value: PackageServiceSummary) => void): () => void {
    this.listeners.add(listener);
    listener(this.summary);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      this.unsubscribeCalls += 1;
      this.listeners.delete(listener);
    };
  }
}

function localFile(
  name: string,
  chunks: readonly Uint8Array[],
  declaredSize = chunks.reduce((total, chunk) => total + chunk.byteLength, 0)
): LocalArchiveFile {
  return {
    name,
    size: declaredSize,
    stream: () =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(chunk);
          controller.close();
        }
      })
  };
}

function suspendedFile(name = "slow.nmesh"): LocalArchiveFile {
  return {
    name,
    size: 1,
    stream: () => new ReadableStream<Uint8Array>()
  };
}

describe("package installer composable", () => {
  test("stages, exposes review, and requires explicit confirmation before commit", async () => {
    const service = new FakeInstallerService();
    const controller = createPackageInstallerController(async () => service);
    await controller.start();

    await controller.stageFile(
      localFile("fixture.nmesh", [new Uint8Array([1, 2, 3])])
    );

    expect(service.installer.confirmCalls).toBe(0);
    expect(service.installer.stageCalls).toEqual([
      {
        bytes: new Uint8Array([1, 2, 3]),
        sourceLabel: "fixture.nmesh"
      }
    ]);
    expect(controller.installerSummary.value.review).toMatchObject({
      id: "@meshwork/game-fixture",
      version: "1.2.3",
      kind: "game",
      trust: "local-untrusted-declarative"
    });
    expect(controller.operationStatus.value?.code).toBe("INSTALL_REVIEW_READY");

    await controller.confirm();
    expect(service.installer.confirmCalls).toBe(1);
    expect(controller.installerSummary.value.state).toBe("succeeded");
    expect(controller.operationStatus.value).toMatchObject({
      stage: "installation",
      code: "INSTALL_SUCCEEDED",
      priorActivationRemains: false
    });
  });

  test("recovers from validation and storage commit failures while preserving prior activation", async () => {
    const service = new FakeInstallerService(new FakeInstaller(), true);
    const controller = createPackageInstallerController(async () => service);
    await controller.start();

    service.installer.failValidation = true;
    await controller.stageFile(
      localFile("fixture.nmesh", [new Uint8Array([1, 2, 3])])
    );
    expect(controller.operationStatus.value).toMatchObject({
      stage: "archive",
      code: "ARCHIVE_INVALID",
      priorActivationRemains: true
    });
    expect(controller.installerSummary.value.failure?.recovery).toEqual({
      canRetry: true,
      canRemove: true
    });

    service.installer.failValidation = false;
    await controller.retry();
    expect(service.installer.retryCalls).toBe(1);
    expect(controller.operationStatus.value?.code).toBe("INSTALL_REVIEW_READY");

    service.installer.failCommit = true;
    await controller.confirm();
    expect(controller.operationStatus.value).toMatchObject({
      stage: "repository",
      code: "REPOSITORY_CONFLICT",
      priorActivationRemains: true
    });

    service.installer.failCommit = false;
    await controller.confirm();
    expect(controller.operationStatus.value).toMatchObject({
      code: "INSTALL_SUCCEEDED",
      priorActivationRemains: false
    });
  });

  test("recovers after installer initialization failure", async () => {
    const service = new FakeInstallerService();
    service.failInitialize = true;
    const controller = createPackageInstallerController(async () => service);

    await controller.start();
    expect(controller.operationStatus.value).toMatchObject({
      stage: "repository",
      code: "REPOSITORY_CORRUPT"
    });

    service.failInitialize = false;
    await controller.start();
    expect(controller.operationStatus.value?.code).toBe("INSTALLER_READY");
  });

  test("rejects an oversized file before stream allocation or installer staging", async () => {
    const service = new FakeInstallerService();
    const controller = createPackageInstallerController(async () => service);
    await controller.start();
    let streamOpened = false;
    const oversized: LocalArchiveFile = {
      name: "oversized.nmesh",
      size: MAX_LOCAL_ARCHIVE_FILE_BYTES + 1,
      stream() {
        streamOpened = true;
        return new ReadableStream<Uint8Array>();
      }
    };

    await controller.stageFile(oversized);

    expect(streamOpened).toBe(false);
    expect(service.installer.stageCalls).toHaveLength(0);
    expect(controller.operationStatus.value).toMatchObject({
      stage: "archive",
      code: "ARCHIVE_LIMIT"
    });
  });

  test("aborts a bounded read and ignores its stale result after cleanup", async () => {
    const service = new FakeInstallerService();
    const controller = createPackageInstallerController(async () => service);
    await controller.start();

    const staging = controller.stageFile(suspendedFile());
    await Promise.resolve();
    controller.stop();
    await staging;

    expect(service.installer.stageCalls).toHaveLength(0);
    expect(service.unsubscribeCalls).toBe(1);
    expect(service.installer.unsubscribeCalls).toBe(1);
    expect(controller.operationStatus.value).toBeNull();
    expect(controller.installerSummary.value.state).toBe("empty");

    controller.stop();
    expect(service.unsubscribeCalls).toBe(1);
    expect(service.installer.unsubscribeCalls).toBe(1);
  });

  test("supersedes a slow file generation with the newest selected archive", async () => {
    const service = new FakeInstallerService();
    const controller = createPackageInstallerController(async () => service);
    await controller.start();

    const stale = controller.stageFile(suspendedFile("stale.nmesh"));
    await Promise.resolve();
    const current = controller.stageFile(
      localFile("current.nmesh", [new Uint8Array([7, 8, 9])])
    );
    await Promise.all([stale, current]);

    expect(service.installer.stageCalls).toEqual([
      {
        bytes: new Uint8Array([7, 8, 9]),
        sourceLabel: "current.nmesh"
      }
    ]);
    expect(controller.selectedFileName.value).toBe("current.nmesh");
    expect(controller.operationStatus.value?.code).toBe("INSTALL_REVIEW_READY");
  });
});

describe("bounded local file reader", () => {
  test("rejects a stream that exceeds its declared size", async () => {
    const controller = new AbortController();
    const file = localFile("mismatch.nmesh", [new Uint8Array([1, 2])], 1);

    expect(readLocalArchiveFile(file, controller.signal)).rejects.toMatchObject(
      {
        code: "ARCHIVE_INVALID",
        phase: "archive"
      }
    );
  });
});
