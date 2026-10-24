import { canonicalHash, type JsonValue } from "@meshwork/core";
import { ref, shallowReadonly, shallowRef, type Ref } from "vue";
import { getBrowserPackageService } from "../../platform/packages/browser-service";
import type {
  PackageGameId,
  PackageLaunchDescriptor
} from "../../platform/packages/launch-descriptor";
import type {
  InstalledPackageDetails,
  InstalledPackageSummary
} from "../../platform/packages/service";
import type { PackageActivationOptions } from "../../platform/packages/repository";
import type {
  NmeshGameManifest,
  NmeshResourceManifest,
  NmeshRulesManifest
} from "@meshwork/package-format";
import type {
  InstalledNmeshPackage,
  PackageReference
} from "../../platform/packages/types";
import { MAX_RECORD_TEXT_BYTES } from "../../platform/records/types";
import type { ReplayPlaybackController } from "../records/replay-playback";
import {
  DEFAULT_MESHWORK_RESOURCE_THEME,
  parseMeshworkResourceTheme,
  requireMicroTacticsTheme,
  type MeshworkResourceTheme
} from "../../renderer/pixi";

export type PlayRecordKind = "save" | "replay";

export type PlayRecordRouteSelection =
  | { readonly identity: null; readonly error: null }
  | {
      readonly identity: {
        readonly kind: PlayRecordKind;
        readonly id: string;
      };
      readonly error: null;
    }
  | { readonly identity: null; readonly error: string };

const PLAY_RECORD_ID_ENCODER = new TextEncoder();

export function parsePlayRecordRouteQuery(
  query: Readonly<Record<string, unknown>>
): PlayRecordRouteSelection {
  const kind = query.recordKind;
  const id = query.recordId;
  if (kind === undefined && id === undefined)
    return Object.freeze({ identity: null, error: null });
  if (
    (kind !== "save" && kind !== "replay") ||
    typeof id !== "string" ||
    id.length === 0 ||
    PLAY_RECORD_ID_ENCODER.encode(id).byteLength > MAX_RECORD_TEXT_BYTES
  )
    return Object.freeze({
      identity: null,
      error:
        "Invalid record link. recordKind must be save or replay and recordId must be a nonempty string of at most 128 UTF-8 bytes."
    });
  return Object.freeze({
    identity: Object.freeze({ kind, id }),
    error: null
  });
}

const MAX_IDENTITY_TEXT = 256;

export interface PackageLaunchService {
  initialize(): Promise<void>;
  listInstalledPackages(): Promise<readonly InstalledPackageSummary[]>;
  getPackageDetails(
    reference: PackageReference
  ): Promise<InstalledPackageDetails>;
  selectResource(
    gameId: PackageGameId,
    reference: PackageReference,
    options?: PackageActivationOptions
  ): Promise<unknown>;
  getLaunchDescriptor(gameId: PackageGameId): Promise<PackageLaunchDescriptor>;
}

export interface PackageLaunchHost<Renderer> {
  readonly currentSnapshot?: unknown;
  readonly currentTranscript?: unknown;
  readonly replayPlayback?: ReplayPlaybackController | null;
  start(target: HTMLElement): Promise<void>;
  restart(): Promise<void>;
  replaceRendererFactory(factory: () => Renderer): Promise<void>;
}

export interface ResourceChoice {
  readonly reference: PackageReference;
  readonly label: string;
  readonly id: string;
  readonly version: string;
}

export interface PackageIdentity {
  readonly gamePackage: string;
  readonly rulesPackage: string;
  readonly rulesApproval: string;
  readonly lockDigest: string;
  readonly resourcePackage: string;
}

export interface PackageLaunchController<
  Renderer,
  Host extends PackageLaunchHost<Renderer>
> {
  readonly status: Readonly<Ref<"idle" | "loading" | "ready" | "error">>;
  readonly error: Readonly<Ref<string | null>>;
  readonly switching: Readonly<Ref<boolean>>;
  readonly descriptor: Readonly<Ref<PackageLaunchDescriptor | null>>;
  readonly host: Readonly<Ref<Host | null>>;
  readonly resources: Readonly<Ref<readonly ResourceChoice[]>>;
  readonly identity: Readonly<Ref<PackageIdentity | null>>;
  launch(
    target: HTMLElement,
    expectedDescriptor?: PackageLaunchDescriptor
  ): Promise<Host | null>;
  retry(
    target: HTMLElement,
    expectedDescriptor?: PackageLaunchDescriptor
  ): Promise<Host | null>;
  dispose(): void;
  restart(): Promise<void>;
  selectResource(reference: PackageReference): Promise<void>;
}

export interface PackageLaunchOptions<
  Renderer,
  Host extends PackageLaunchHost<Renderer>
> {
  readonly gameId: PackageGameId;
  readonly service?: () => Promise<PackageLaunchService>;
  readonly createHost: (
    theme: MeshworkResourceTheme,
    descriptor: PackageLaunchDescriptor
  ) => Host;
  readonly createRenderer: (theme: MeshworkResourceTheme) => Renderer;
  readonly disposeHost: (host: Host) => void;
}

type InstalledGamePackage = InstalledNmeshPackage & {
  readonly manifest: NmeshGameManifest;
};

type InstalledRulesPackage = InstalledNmeshPackage & {
  readonly manifest: NmeshRulesManifest;
};

type InstalledResourcePackage = InstalledNmeshPackage & {
  readonly manifest: NmeshResourceManifest;
};

function isGamePackage(
  value: InstalledNmeshPackage
): value is InstalledGamePackage {
  return value.manifest.package.kind === "game";
}

function isRulesPackage(
  value: InstalledNmeshPackage
): value is InstalledRulesPackage {
  return value.manifest.package.kind === "rules";
}

function isResourcePackage(
  value: InstalledNmeshPackage
): value is InstalledResourcePackage {
  return value.manifest.package.kind === "resource";
}

function text(value: string): string {
  return value.length <= MAX_IDENTITY_TEXT
    ? value
    : `${value.slice(0, MAX_IDENTITY_TEXT - 1)}…`;
}

function packageText(pkg: PackageLaunchDescriptor["gamePackage"]): string {
  return text(
    `package ${pkg.packageDigest} · archive ${pkg.archiveDigest} · ${pkg.manifest.package.id}@${pkg.manifest.package.version}`
  );
}

function approvalText(descriptor: PackageLaunchDescriptor): string {
  const approval = descriptor.rulesApproval;
  return text(
    `implementation ${approval.implementationDigest} · rules package ${approval.rulesPackageDigest} · ${approval.implementationId}`
  );
}

function identityOf(descriptor: PackageLaunchDescriptor): PackageIdentity {
  return Object.freeze({
    gamePackage: packageText(descriptor.gamePackage),
    rulesPackage: packageText(descriptor.rulesPackage),
    rulesApproval: approvalText(descriptor),
    lockDigest: text(descriptor.activation.lockDigest),
    resourcePackage: descriptor.resourcePackage
      ? packageText(descriptor.resourcePackage)
      : "None"
  });
}

function exactNodeCount(
  descriptor: PackageLaunchDescriptor,
  pkg: PackageLaunchDescriptor["gamePackage"],
  kind: "game" | "rules" | "resource"
): number {
  return descriptor.activation.lock.nodes.filter(
    node =>
      node.kind === kind &&
      node.packageDigest === pkg.packageDigest &&
      node.archiveDigest === pkg.archiveDigest
  ).length;
}

function validateDescriptor(
  descriptor: PackageLaunchDescriptor,
  gameId: PackageGameId
): MeshworkResourceTheme {
  const gamePackage = descriptor.gamePackage;
  const rulesPackage = descriptor.rulesPackage;
  if (
    descriptor.gameId !== gameId ||
    !isGamePackage(gamePackage) ||
    gamePackage.manifest.game.gameId !== gameId ||
    gamePackage.packageDigest !==
      descriptor.activation.lock.rootPackageDigest ||
    exactNodeCount(descriptor, gamePackage, "game") !== 1 ||
    !isRulesPackage(rulesPackage) ||
    exactNodeCount(descriptor, rulesPackage, "rules") !== 1 ||
    descriptor.rulesApproval.rulesPackageDigest !==
      rulesPackage.packageDigest ||
    canonicalHash(
      descriptor.activation.lock.rulesApproval as unknown as JsonValue
    ) !== canonicalHash(descriptor.rulesApproval as unknown as JsonValue)
  ) {
    throw new Error("Package launch descriptor identity mismatch");
  }
  const selected = descriptor.activation.selectedResourcePackageDigest;
  if (selected === null) {
    if (
      descriptor.resourcePackage !== null ||
      descriptor.resourceTheme !== null
    )
      throw new Error("Package launch descriptor resource mismatch");
    if (gameId === "micro-tactics")
      throw new Error("Micro-tactics requires a selected resource theme");
    return DEFAULT_MESHWORK_RESOURCE_THEME;
  }
  const resourcePackage = descriptor.resourcePackage;
  if (
    !resourcePackage ||
    !isResourcePackage(resourcePackage) ||
    resourcePackage.packageDigest !== selected ||
    exactNodeCount(descriptor, resourcePackage, "resource") !== 1 ||
    descriptor.resourceTheme === null
  ) {
    throw new Error("Package launch descriptor resource mismatch");
  }
  const theme = parseMeshworkResourceTheme(descriptor.resourceTheme);
  return gameId === "micro-tactics" ? requireMicroTacticsTheme(theme) : theme;
}
function sameAuthority(
  before: PackageLaunchDescriptor,
  after: PackageLaunchDescriptor
): boolean {
  return (
    before.gameId === after.gameId &&
    before.gamePackage.packageDigest === after.gamePackage.packageDigest &&
    before.gamePackage.archiveDigest === after.gamePackage.archiveDigest &&
    before.rulesPackage.packageDigest === after.rulesPackage.packageDigest &&
    before.rulesPackage.archiveDigest === after.rulesPackage.archiveDigest &&
    before.activation.lockDigest === after.activation.lockDigest &&
    canonicalHash(before.rulesApproval as unknown as JsonValue) ===
      canonicalHash(after.rulesApproval as unknown as JsonValue)
  );
}

function sameExactLaunch(
  expected: PackageLaunchDescriptor,
  actual: PackageLaunchDescriptor
): boolean {
  return (
    sameAuthority(expected, actual) &&
    expected.trustedInitialDefinitionDigest ===
      actual.trustedInitialDefinitionDigest &&
    expected.activation.selectedResourcePackageDigest ===
      actual.activation.selectedResourcePackageDigest &&
    expected.resourcePackage?.packageDigest ===
      actual.resourcePackage?.packageDigest &&
    expected.resourcePackage?.archiveDigest ===
      actual.resourcePackage?.archiveDigest &&
    canonicalHash(expected.gameConfig) === canonicalHash(actual.gameConfig) &&
    canonicalHash(expected.rulesDefaults) ===
      canonicalHash(actual.rulesDefaults)
  );
}

function authorityHashes(host: {
  readonly currentSnapshot?: unknown;
  readonly currentTranscript?: unknown;
}): readonly [string | null, string | null] {
  return [
    host.currentSnapshot === undefined
      ? null
      : canonicalHash(host.currentSnapshot as JsonValue),
    host.currentTranscript === undefined
      ? null
      : canonicalHash(host.currentTranscript as JsonValue)
  ];
}

function sameHashes(
  left: readonly [string | null, string | null],
  right: readonly [string | null, string | null]
): boolean {
  return left[0] === right[0] && left[1] === right[1];
}

async function defaultService(): Promise<PackageLaunchService> {
  return getBrowserPackageService();
}

function errorMessage(value: unknown): string {
  return value instanceof Error ? value.message : "Package launch failed";
}

export function createPackageLaunchController<
  Renderer,
  Host extends PackageLaunchHost<Renderer>
>(
  options: PackageLaunchOptions<Renderer, Host>
): PackageLaunchController<Renderer, Host> {
  const status = ref<"idle" | "loading" | "ready" | "error">("idle");
  const error = ref<string | null>(null);
  const switching = ref(false);
  const descriptor = shallowRef<PackageLaunchDescriptor | null>(null);
  const host = shallowRef<Host | null>(null);
  const exposedStatus: Readonly<Ref<"idle" | "loading" | "ready" | "error">> =
    shallowReadonly(status);
  const exposedError: Readonly<Ref<string | null>> = shallowReadonly(error);
  const exposedSwitching: Readonly<Ref<boolean>> = shallowReadonly(switching);
  const exposedDescriptor: Readonly<Ref<PackageLaunchDescriptor | null>> =
    shallowReadonly(descriptor);
  const exposedHost: Readonly<Ref<Host | null>> = shallowReadonly(host);
  const resources = ref<readonly ResourceChoice[]>([]);
  const identity = shallowRef<PackageIdentity | null>(null);
  const exposedResources: Readonly<Ref<readonly ResourceChoice[]>> =
    shallowReadonly(resources);
  const exposedIdentity: Readonly<Ref<PackageIdentity | null>> =
    shallowReadonly(identity);
  let activeService: PackageLaunchService | null = null;
  let generation = 0;
  let operationTail: Promise<void> = Promise.resolve();
  let resourceOperationGeneration = 0;
  let resourceOperationController: AbortController | null = null;

  function abortResourceOperation(): void {
    ++resourceOperationGeneration;
    resourceOperationController?.abort();
    resourceOperationController = null;
  }

  function serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = operationTail.then(operation, operation);
    operationTail = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }

  async function loadResources(
    service: PackageLaunchService,
    value: PackageLaunchDescriptor,
    owns: () => boolean
  ): Promise<void> {
    const locked = new Set(
      value.activation.lock.nodes
        .filter(node => node.kind === "resource")
        .map(node => `${node.packageDigest}\u0000${node.archiveDigest}`)
    );
    const summaries = (await service.listInstalledPackages()).filter(
      item =>
        item.kind === "resource" &&
        locked.has(`${item.packageDigest}\u0000${item.archiveDigest}`)
    );
    const details = await Promise.all(
      summaries.map(item =>
        service.getPackageDetails({
          packageDigest: item.packageDigest,
          archiveDigest: item.archiveDigest
        })
      )
    );
    if (!owns()) return;
    resources.value = Object.freeze(
      details.map(item =>
        Object.freeze({
          reference: Object.freeze({
            packageDigest: item.packageDigest,
            archiveDigest: item.archiveDigest
          }),
          label: text(
            `package ${item.packageDigest} · archive ${item.archiveDigest} · ${item.title ?? item.id} ${item.version}`
          ),
          id: text(item.id),
          version: text(item.version)
        })
      )
    );
  }

  function launch(
    target: HTMLElement,
    expectedDescriptor?: PackageLaunchDescriptor
  ): Promise<Host | null> {
    abortResourceOperation();
    const mine = ++generation;
    const incumbent = host.value;
    status.value = "loading";
    error.value = null;
    switching.value = false;
    return serialize(async () => {
      let candidate: Host | null = null;
      let candidatePublished = false;
      let candidateDisposed = false;
      const ownsGeneration = () => mine === generation;
      const disposeCandidate = () => {
        if (!candidate || candidatePublished || candidateDisposed) return;
        candidateDisposed = true;
        options.disposeHost(candidate);
      };
      try {
        if (!ownsGeneration()) return null;
        const service = await (options.service ?? defaultService)();
        await service.initialize();
        if (!ownsGeneration()) return null;
        const nextDescriptor = await service.getLaunchDescriptor(
          options.gameId
        );
        const theme = validateDescriptor(nextDescriptor, options.gameId);
        if (
          expectedDescriptor &&
          !sameExactLaunch(expectedDescriptor, nextDescriptor)
        )
          throw new Error(
            "Activated packages changed after the record was verified"
          );
        if (!ownsGeneration()) return null;
        candidate = options.createHost(theme, nextDescriptor);
        await candidate.start(target);
        candidate.replayPlayback?.suspend("launch");
        if (!ownsGeneration()) {
          disposeCandidate();
          return null;
        }
        await loadResources(service, nextDescriptor, ownsGeneration);
        if (!ownsGeneration()) {
          disposeCandidate();
          return null;
        }
        const nextHost = candidate;
        host.value = nextHost;
        activeService = service;
        descriptor.value = nextDescriptor;
        identity.value = identityOf(nextDescriptor);
        status.value = "ready";
        candidatePublished = true;
        nextHost.replayPlayback?.resume("launch");
        if (incumbent && incumbent !== nextHost) options.disposeHost(incumbent);
        return nextHost;
      } catch (cause) {
        disposeCandidate();
        if (!ownsGeneration()) return null;
        status.value = "error";
        error.value = errorMessage(cause);
        return null;
      }
    });
  }

  async function restart(): Promise<void> {
    if (
      status.value !== "ready" ||
      switching.value ||
      !host.value ||
      !descriptor.value
    )
      return;
    await host.value.restart();
  }

  function selectResource(reference: PackageReference): Promise<void> {
    resourceOperationController?.abort();
    const controller = new AbortController();
    resourceOperationController = controller;
    const operation = ++resourceOperationGeneration;
    const launchGeneration = generation;
    return serialize(async () => {
      const service = activeService;
      const activeHost = host.value;
      const prior = descriptor.value;
      const owns = () =>
        launchGeneration === generation &&
        operation === resourceOperationGeneration &&
        resourceOperationController === controller &&
        !controller.signal.aborted &&
        activeHost === host.value;
      if (!service || !activeHost || !prior || !owns()) {
        if (resourceOperationController === controller)
          resourceOperationController = null;
        return;
      }
      const priorPackage = prior.resourcePackage;
      if (!priorPackage) {
        resourceOperationController = null;
        throw new Error("Active descriptor has no rollback resource");
      }
      const priorReference = Object.freeze({
        packageDigest: priorPackage.packageDigest,
        archiveDigest: priorPackage.archiveDigest
      });
      const priorTheme = validateDescriptor(prior, options.gameId);
      const playback = activeHost.replayPlayback;
      playback?.suspend("resource");
      let serviceChanged = false;
      let rendererChanged = false;
      let integrityFailure = false;
      switching.value = true;
      error.value = null;
      try {
        const before = authorityHashes(activeHost);
        const persisted = await service.getLaunchDescriptor(options.gameId);
        controller.signal.throwIfAborted();
        validateDescriptor(persisted, options.gameId);
        if (!sameAuthority(prior, persisted)) {
          integrityFailure = true;
          throw new Error("Active package descriptor changed authority");
        }
        if (
          priorPackage.packageDigest === reference.packageDigest &&
          priorPackage.archiveDigest === reference.archiveDigest &&
          persisted.resourcePackage?.packageDigest ===
            reference.packageDigest &&
          persisted.resourcePackage.archiveDigest === reference.archiveDigest
        ) {
          if (
            !sameExactLaunch(prior, persisted) ||
            canonicalHash(prior.resourceTheme as JsonValue) !==
              canonicalHash(persisted.resourceTheme as JsonValue)
          ) {
            integrityFailure = true;
            throw new Error(
              "Active package descriptor diverged from the live host"
            );
          }
          if (!owns()) return;
          descriptor.value = persisted;
          identity.value = identityOf(persisted);
          return;
        }
        await service.selectResource(options.gameId, reference, {
          signal: controller.signal
        });
        serviceChanged = true;
        controller.signal.throwIfAborted();
        const next = await service.getLaunchDescriptor(options.gameId);
        controller.signal.throwIfAborted();
        const nextTheme = validateDescriptor(next, options.gameId);
        if (
          next.resourcePackage?.packageDigest !== reference.packageDigest ||
          next.resourcePackage.archiveDigest !== reference.archiveDigest
        )
          throw new Error(
            "Resource selection resolved a different exact package"
          );
        if (!sameAuthority(prior, next)) {
          integrityFailure = true;
          throw new Error("Resource selection attempted package substitution");
        }
        if (!owns()) return;
        await activeHost.replaceRendererFactory(() =>
          options.createRenderer(nextTheme)
        );
        rendererChanged = true;
        if (!owns()) return;
        if (!sameHashes(before, authorityHashes(activeHost))) {
          integrityFailure = true;
          throw new Error("Resource selection changed authoritative state");
        }
        descriptor.value = next;
        identity.value = identityOf(next);
      } catch (cause) {
        if (controller.signal.aborted || !owns()) return;
        try {
          if (rendererChanged) {
            await activeHost.replaceRendererFactory(() =>
              options.createRenderer(priorTheme)
            );
            if (!owns()) return;
          }
          if (serviceChanged) {
            await service.selectResource(options.gameId, priorReference, {
              signal: controller.signal
            });
            if (!owns()) return;
            const rolledBack = await service.getLaunchDescriptor(
              options.gameId
            );
            if (!owns()) return;
            validateDescriptor(rolledBack, options.gameId);
            if (!sameExactLaunch(prior, rolledBack))
              throw new Error(
                "Resource rollback did not restore the exact prior launch"
              );
          }
        } catch (rollbackCause) {
          if (controller.signal.aborted || !owns()) return;
          error.value = `${errorMessage(cause)}; rollback failed: ${errorMessage(rollbackCause)}`;
          status.value = "error";
          switching.value = false;
          return;
        }
        if (owns()) {
          error.value = errorMessage(cause);
          if (integrityFailure) status.value = "error";
        }
      } finally {
        playback?.resume("resource");
        if (owns()) {
          switching.value = false;
          resourceOperationController = null;
        }
      }
    });
  }

  function dispose(): void {
    abortResourceOperation();
    ++generation;
    const active = host.value;
    host.value = null;
    activeService = null;
    switching.value = false;
    status.value = "idle";
    if (active) options.disposeHost(active);
  }

  return {
    status: exposedStatus,
    error: exposedError,
    switching: exposedSwitching,
    descriptor: exposedDescriptor,
    host: exposedHost,
    resources: exposedResources,
    identity: exposedIdentity,
    launch,
    retry: launch,
    restart,
    selectResource,
    dispose
  };
}
