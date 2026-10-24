import type { ReplayTranscript } from "@meshwork/core";
import { PackageError } from "../packages/errors";
import { getBrowserPackageService } from "../packages/browser-service";
import type { PackageLaunchDescriptor } from "../packages/launch-descriptor";
import type {
  PackageActivationOptions,
  PackagePin,
  PackageRepository
} from "../packages/repository";
import type { PackagePlatformService } from "../packages/service";
import type { Sha256Digest } from "@meshwork/package-format";
import type { ActivationRecord } from "../packages/types";
import {
  createBrowserSessionRecordAdapter,
  IndexedDbSessionRecordRepository
} from "./indexeddb-repository";
import {
  computeSessionRecordDigest,
  decodeSessionRecord,
  recordBody
} from "./schema";
import { snapshotSessionRecordIdentity } from "./repository";
import { SessionRecordService } from "./service";
import {
  SessionRecordError,
  type SessionRecord,
  type SessionRecordEnvironment,
  type SessionGameId,
  type SessionRecordIdentity,
  type SessionRecordKind,
  type SessionRecordRepository,
  type StoredSessionRecord,
  type VerifiedSessionRecord
} from "./types";

export interface CreateBrowserSessionRecordOptions {
  readonly id: string;
  readonly title: string;
  readonly kind: SessionRecordKind;
  readonly gameId: SessionGameId;
  readonly descriptor: Pick<PackageLaunchDescriptor, "gameId" | "activation">;
  readonly initialSeed: number;
  readonly transcript: ReplayTranscript;
}

export interface BrowserSessionRecordSummary {
  readonly identity: SessionRecordIdentity;
  readonly kind: SessionRecordKind;
  readonly id: string;
  readonly title: string | null;
  readonly gameId: SessionGameId | null;
  readonly quarantined: boolean;
  readonly error: StoredSessionRecord["error"];
  readonly recordDigest: Sha256Digest | null;
  readonly lockDigest: Sha256Digest | null;
}

export interface OpenedBrowserSessionRecord extends VerifiedSessionRecord {
  readonly descriptor: PackageLaunchDescriptor;
}

export interface BrowserRecordPlatformDependencies {
  readonly packageService: PackagePlatformService;
  readonly recordRepository: SessionRecordRepository;
  readonly packageRepository?: PackageRepository;
}

const RECORD_MUTATION_LOCK = "meshwork:session-record-mutation";
let recordMutationFallbackTail: Promise<void> = Promise.resolve();

function withRecordMutationOwnership<T>(
  signal: AbortSignal | undefined,
  operation: () => Promise<T>
): Promise<T> {
  const locks = globalThis.navigator?.locks;
  if (locks !== undefined) {
    const options: LockOptions = { mode: "exclusive" };
    if (signal !== undefined) options.signal = signal;
    return locks.request(RECORD_MUTATION_LOCK, options, async () => {
      signal?.throwIfAborted();
      return operation();
    });
  }

  const previous = recordMutationFallbackTail;
  const result = previous.then(async () => {
    signal?.throwIfAborted();
    return operation();
  });
  recordMutationFallbackTail = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}

function sameStoredRecord(
  current: StoredSessionRecord | null,
  expected: StoredSessionRecord
): boolean {
  if (
    current === null ||
    current.id !== expected.id ||
    current.kind !== expected.kind ||
    current.bytes.byteLength !== expected.bytes.byteLength
  )
    return false;
  for (let index = 0; index < current.bytes.byteLength; index += 1)
    if (current.bytes[index] !== expected.bytes[index]) return false;
  return true;
}

function environmentFromDescriptor(
  descriptor: PackageLaunchDescriptor
): SessionRecordEnvironment {
  return Object.freeze({
    activation: descriptor.activation,
    packages: descriptor.packages,
    gameConfig: descriptor.gameConfig,
    rulesDefaults: descriptor.rulesDefaults
  });
}

function activationFromRecord(record: SessionRecord): ActivationRecord {
  return Object.freeze({
    lock: record.lock,
    lockDigest: record.lockDigest,
    selectedResourcePackageDigest: record.selectedResourcePackageDigest
  });
}
function cloneStoredRecord(record: StoredSessionRecord): StoredSessionRecord {
  return Object.freeze({
    ...record,
    bytes: record.bytes.slice(),
    error: record.error === null ? null : Object.freeze({ ...record.error })
  });
}

class SnapshotSessionRecordRepository implements SessionRecordRepository {
  readonly #identity: SessionRecordIdentity;
  #record: StoredSessionRecord | null;

  constructor(identity: SessionRecordIdentity, record: StoredSessionRecord) {
    this.#identity = Object.freeze({ ...identity });
    this.#record = cloneStoredRecord(record);
  }

  async list(): Promise<readonly StoredSessionRecord[]> {
    return this.#record === null
      ? Object.freeze([])
      : Object.freeze([cloneStoredRecord(this.#record)]);
  }

  async get(
    identity: SessionRecordIdentity
  ): Promise<StoredSessionRecord | null> {
    if (
      identity.kind !== this.#identity.kind ||
      identity.id !== this.#identity.id ||
      this.#record === null
    )
      return null;
    return cloneStoredRecord(this.#record);
  }

  async put(record: StoredSessionRecord): Promise<void> {
    if (record.kind !== this.#identity.kind || record.id !== this.#identity.id)
      throw new SessionRecordError(
        "identity-mismatch",
        "repository",
        "Snapshot repository identity mismatch"
      );
    this.#record = cloneStoredRecord(record);
  }

  async delete(identity: SessionRecordIdentity): Promise<void> {
    if (
      identity.kind === this.#identity.kind &&
      identity.id === this.#identity.id
    )
      this.#record = null;
  }

  async quarantine(
    identity: SessionRecordIdentity,
    code: string,
    message: string
  ): Promise<void> {
    const record = await this.get(identity);
    if (record === null)
      throw new SessionRecordError(
        "repository-failure",
        "repository",
        "Cannot quarantine a missing snapshot record"
      );
    this.#record = cloneStoredRecord({
      ...record,
      quarantined: true,
      error: { code, message }
    });
  }
}

function isDeterministicRecordFailure(
  cause: unknown
): cause is SessionRecordError | PackageError {
  if (cause instanceof SessionRecordError)
    return cause.code !== "repository-failure" && cause.code !== "pin-failure";
  if (cause instanceof PackageError)
    return (
      cause.code !== "REPOSITORY_CONFLICT" && cause.code !== "REPOSITORY_PINNED"
    );
  return false;
}

function failureMetadata(cause: SessionRecordError | PackageError): {
  readonly code: string;
  readonly message: string;
} {
  if (cause instanceof SessionRecordError)
    return { code: cause.code, message: cause.message };
  return {
    code:
      cause.code === "REPOSITORY_NOT_FOUND" ? "missing-package" : cause.code,
    message: cause.message
  };
}

/**
 * Offline composition boundary for hostile persisted saves and replays.
 * Package selection always starts from the record's exact activation.
 */
export class BrowserRecordPlatformService {
  readonly #packageService: PackagePlatformService;
  readonly #recordRepository: SessionRecordRepository;
  readonly #packageRepository: PackageRepository;
  readonly #recordService: SessionRecordService;
  #initializePromise: Promise<void> | null = null;
  #initialized = false;

  constructor(dependencies: BrowserRecordPlatformDependencies) {
    this.#packageService = dependencies.packageService;
    this.#recordRepository = dependencies.recordRepository;
    this.#packageRepository =
      dependencies.packageRepository ?? dependencies.packageService.repository;
    if (this.#packageRepository !== dependencies.packageService.repository)
      throw new Error(
        "Browser record and package services must share one package repository"
      );
    this.#recordService = new SessionRecordService(this.#recordRepository, {
      commit: (identity, references) =>
        this.#packageRepository.setPinnedReferences(
          identity.kind,
          identity.id,
          references
        ),
      remove: identity =>
        this.#packageRepository.setPinnedReferences(
          identity.kind,
          identity.id,
          []
        )
    });
  }

  async initialize(): Promise<void> {
    if (this.#initialized) return;
    this.#initializePromise ??= this.#packageService
      .initialize()
      .then(() =>
        withRecordMutationOwnership(undefined, () => this.#initialize())
      )
      .catch(cause => {
        this.#initializePromise = null;
        throw cause;
      });
    return this.#initializePromise;
  }

  async #initialize(): Promise<void> {
    const storedRecords = await this.#recordRepository.list();
    const expectedPins: PackagePin[] = [];
    const recovered: {
      readonly identity: SessionRecordIdentity;
      readonly recordDigest: Sha256Digest;
    }[] = [];
    for (const stored of storedRecords) {
      if (stored.kind === null)
        throw new SessionRecordError(
          "repository-failure",
          "repository",
          `Stored record ${stored.id} has no composite identity`
        );
      const identity = Object.freeze({ kind: stored.kind, id: stored.id });
      try {
        const opened = await this.#open(identity, false, false);
        if (opened === null) continue;
        for (const reference of opened.packageReferences)
          expectedPins.push(
            Object.freeze({
              ownerKind: identity.kind,
              ownerId: identity.id,
              reference
            })
          );
        if (stored.quarantined)
          recovered.push({
            identity,
            recordDigest: opened.record.recordDigest
          });
      } catch (cause) {
        if (!isDeterministicRecordFailure(cause)) throw cause;
      }
    }
    await this.#packageRepository.replacePinnedReferences(
      Object.freeze(expectedPins)
    );
    for (const candidate of recovered)
      await this.#clearPersistedQuarantine(
        candidate.identity,
        candidate.recordDigest
      );
    this.#initialized = true;
  }

  async listRecords(): Promise<readonly BrowserSessionRecordSummary[]> {
    const storedRecords = await this.#recordService.listStored();
    return Object.freeze(
      storedRecords.map(stored => {
        if (stored.kind === null)
          throw new SessionRecordError(
            "repository-failure",
            "repository",
            `Stored record ${stored.id} has no composite identity`
          );
        let decoded: SessionRecord | null = null;
        try {
          const candidate = decodeSessionRecord(stored.bytes.slice());
          if (
            candidate.id === stored.id &&
            candidate.kind === stored.kind &&
            candidate.recordDigest ===
              computeSessionRecordDigest(recordBody(candidate))
          )
            decoded = candidate;
        } catch {
          // Quarantined hostile rows remain visible without trusting their body.
        }
        const identity = Object.freeze({
          kind: stored.kind,
          id: stored.id
        });
        return Object.freeze({
          identity,
          kind: stored.kind,
          id: stored.id,
          title: decoded?.title ?? null,
          gameId: decoded?.gameId ?? null,
          quarantined: stored.quarantined,
          error: stored.error,
          recordDigest: decoded?.recordDigest ?? null,
          lockDigest: decoded?.lockDigest ?? null
        });
      })
    );
  }

  async createRecord(
    options: CreateBrowserSessionRecordOptions
  ): Promise<OpenedBrowserSessionRecord> {
    return withRecordMutationOwnership(undefined, async () => {
      if (options.gameId !== options.descriptor.gameId)
        throw new SessionRecordError(
          "identity-mismatch",
          "identity",
          "Requested game disagrees with the launch descriptor"
        );
      const descriptor =
        await this.#packageService.getLaunchDescriptorForActivation(
          options.gameId,
          options.descriptor.activation
        );
      const environment = environmentFromDescriptor(descriptor);
      const record = this.#recordService.create({
        id: options.id,
        title: options.title,
        kind: options.kind,
        gameId: descriptor.gameId,
        initialSeed: options.initialSeed,
        transcript: options.transcript,
        environment
      });
      const verified = await this.#recordService.write(record, environment);
      return Object.freeze({ ...verified, descriptor });
    });
  }

  async open(
    identity: SessionRecordIdentity,
    options: PackageActivationOptions & { readonly activate?: boolean } = {}
  ): Promise<OpenedBrowserSessionRecord | null> {
    return withRecordMutationOwnership(options.signal, async () => {
      options.signal?.throwIfAborted();
      const opened = await this.#open(identity, true, true, options.signal);
      options.signal?.throwIfAborted();
      if (opened === null || options.activate !== true) return opened;
      if (
        !(await this.#recordDigestIsCurrent(
          identity,
          opened.record.recordDigest
        ))
      )
        throw new SessionRecordError(
          "repository-failure",
          "repository",
          "Record ownership changed before exact activation"
        );
      options.signal?.throwIfAborted();
      const descriptor = await this.#packageService.activateExact(
        opened.record.gameId,
        opened.descriptor.activation,
        options
      );
      return Object.freeze({ ...opened, descriptor });
    });
  }

  async #open(
    identity: SessionRecordIdentity,
    repairPins = true,
    repairQuarantine = true,
    signal?: AbortSignal
  ): Promise<OpenedBrowserSessionRecord | null> {
    const requestedIdentity = snapshotSessionRecordIdentity(identity);
    const stored = await this.#recordRepository.get(requestedIdentity);
    if (stored === null) return null;
    try {
      const immutableBytes = stored.bytes.slice();
      const decoded = decodeSessionRecord(immutableBytes);
      if (
        decoded.recordDigest !== computeSessionRecordDigest(recordBody(decoded))
      )
        throw new SessionRecordError(
          "invalid-record-digest",
          "identity",
          "Record digest mismatch"
        );
      if (
        decoded.id !== requestedIdentity.id ||
        decoded.kind !== requestedIdentity.kind ||
        stored.id !== requestedIdentity.id ||
        stored.kind !== requestedIdentity.kind
      )
        throw new SessionRecordError(
          "identity-mismatch",
          "identity",
          "Repository key metadata disagrees with encoded record"
        );
      const descriptor =
        await this.#packageService.getLaunchDescriptorForActivation(
          decoded.gameId,
          activationFromRecord(decoded)
        );
      const snapshotService = new SessionRecordService(
        new SnapshotSessionRecordRepository(requestedIdentity, {
          ...stored,
          bytes: immutableBytes
        })
      );
      const verified = await snapshotService.read(
        requestedIdentity,
        environmentFromDescriptor(descriptor)
      );
      if (verified === null) return null;
      if (verified.record.recordDigest !== decoded.recordDigest)
        throw new SessionRecordError(
          "identity-mismatch",
          "identity",
          "Record changed while it was being verified"
        );
      const ownsSnapshot =
        !repairPins && !(stored.quarantined && repairQuarantine)
          ? true
          : sameStoredRecord(
              await this.#recordRepository.get(requestedIdentity),
              stored
            );
      if (repairPins && ownsSnapshot) {
        signal?.throwIfAborted();
        try {
          await this.#packageRepository.setPinnedReferences(
            requestedIdentity.kind,
            requestedIdentity.id,
            verified.packageReferences
          );
        } catch (cause) {
          throw new SessionRecordError(
            "pin-failure",
            "pin",
            "Exact package pin repair failed",
            { cause }
          );
        }
      }
      if (stored.quarantined && repairQuarantine && ownsSnapshot) {
        signal?.throwIfAborted();
        await this.#clearPersistedQuarantine(
          requestedIdentity,
          verified.record.recordDigest
        );
      }
      return Object.freeze({ ...verified, descriptor });
    } catch (cause) {
      if (!isDeterministicRecordFailure(cause)) throw cause;
      const current = await this.#recordRepository.get(requestedIdentity);
      if (sameStoredRecord(current, stored)) {
        const metadata = failureMetadata(cause);
        signal?.throwIfAborted();
        await this.#recordRepository.quarantine(
          requestedIdentity,
          metadata.code,
          metadata.message
        );
      }
      throw cause;
    }
  }

  async #recordDigestIsCurrent(
    identity: SessionRecordIdentity,
    expectedRecordDigest: Sha256Digest
  ): Promise<boolean> {
    const requestedIdentity = snapshotSessionRecordIdentity(identity);
    const current = await this.#recordRepository.get(requestedIdentity);
    if (current === null || current.kind !== requestedIdentity.kind)
      return false;
    try {
      const decoded = decodeSessionRecord(current.bytes.slice());
      return (
        decoded.kind === requestedIdentity.kind &&
        decoded.id === requestedIdentity.id &&
        decoded.recordDigest === expectedRecordDigest &&
        decoded.recordDigest === computeSessionRecordDigest(recordBody(decoded))
      );
    } catch {
      return false;
    }
  }

  async #clearPersistedQuarantine(
    identity: SessionRecordIdentity,
    recordDigest: Sha256Digest
  ): Promise<void> {
    if (this.#recordRepository.clearQuarantine === undefined)
      throw new SessionRecordError(
        "repository-failure",
        "repository",
        "Record repository cannot compare and clear quarantine"
      );
    await this.#recordRepository.clearQuarantine(identity, recordDigest);
  }

  activateAndOpen(
    identity: SessionRecordIdentity,
    options: PackageActivationOptions = {}
  ): Promise<OpenedBrowserSessionRecord | null> {
    return this.open(identity, { ...options, activate: true });
  }

  delete(identity: SessionRecordIdentity): Promise<void> {
    const requestedIdentity = snapshotSessionRecordIdentity(identity);
    return withRecordMutationOwnership(undefined, () =>
      this.#recordService.delete(requestedIdentity)
    );
  }
}

export function createBrowserRecordPlatformService(
  dependencies: BrowserRecordPlatformDependencies
): BrowserRecordPlatformService {
  return new BrowserRecordPlatformService(dependencies);
}

let browserRecordServicePromise: Promise<BrowserRecordPlatformService> | null =
  null;

export function getBrowserRecordPlatformService(): Promise<BrowserRecordPlatformService> {
  browserRecordServicePromise ??= (async () => {
    const packageService = await getBrowserPackageService();
    const service = createBrowserRecordPlatformService({
      packageService,
      packageRepository: packageService.repository,
      recordRepository: new IndexedDbSessionRecordRepository(
        createBrowserSessionRecordAdapter()
      )
    });
    await service.initialize();
    return service;
  })().catch(cause => {
    browserRecordServicePromise = null;
    throw cause;
  });
  return browserRecordServicePromise;
}
