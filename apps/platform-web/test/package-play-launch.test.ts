import { describe, expect, test } from "bun:test";
import {
  command,
  createRngState,
  createSession,
  type JsonValue,
  type ReferenceSession
} from "@meshwork/core";
import type { Sha256Digest } from "@meshwork/package-format";
import {
  DEFAULT_MESHWORK_RESOURCE_THEME,
  type MeshworkResourceTheme
} from "../src/renderer/pixi";
import {
  createPackageLaunchController,
  parsePlayRecordRouteQuery,
  type PackageLaunchService
} from "../src/features/play/usePackageLaunch";
import { sessionRecordPlayRoute } from "../src/features/records/useSessionRecordLibrary";
import type {
  PackageGameId,
  PackageLaunchDescriptor
} from "../src/platform/packages/launch-descriptor";
import type {
  InstalledPackageDetails,
  InstalledPackageSummary
} from "../src/platform/packages/service";
import type { PackageActivationOptions } from "../src/platform/packages/repository";
import type { PackageReference } from "../src/platform/packages/types";
import {
  ReplayPlayback,
  type ReplayPlaybackController
} from "../src/features/records/replay-playback";
import { ManualReplayClock } from "./replay-clock";

const digest = (value: string) =>
  `sha256:${value.padEnd(64, "0")}` as Sha256Digest;
const GAME = digest("game");
const RULES = digest("rules");
const PLAIN = digest("plain");
const CONTRAST = digest("contrast");
const ALTERNATE = digest("alternate");
const LOCK = digest("lock");
const APPROVAL = digest("approval");
const ARCHIVE = digest("archive");
const MICRO_THEME = {
  schemaVersion: 2,
  palettes: {
    diskFlipping: DEFAULT_MESHWORK_RESOURCE_THEME.palettes.diskFlipping,
    fallingBlocks: DEFAULT_MESHWORK_RESOURCE_THEME.palettes.fallingBlocks,
    microTactics: {
      background: "#101722",
      grid: "#445066",
      plainTerrain: "#587a55",
      roughTerrain: "#8c6b43",
      wallTerrain: "#343b48",
      playerOneUnit: "#59a5ff",
      playerTwoUnit: "#ff6b6b",
      selection: "#ffe66d",
      movement: "#4ecdc4",
      attack: "#ff9f1c",
      defeated: "#70798c"
    }
  }
} as const satisfies MeshworkResourceTheme;
const MATCH_THEME = {
  schemaVersion: 3,
  palettes: {
    ...MICRO_THEME.palettes,
    matchThree: {
      background: "#1f2430",
      grid: "#3c4658",
      focus: "#f4d35e",
      selection: "#f4d35e",
      clear: "#ffffff",
      shuffle: "#69d66f",
      pieces: {
        red: "#c95c5c",
        orange: "#d98b4b",
        yellow: "#d5bd4c",
        green: "#5fa66d",
        blue: "#5688b8",
        purple: "#8a68a6"
      }
    }
  }
} as const satisfies MeshworkResourceTheme;
const CAPSULE_THEME = {
  schemaVersion: 4,
  palettes: {
    ...MATCH_THEME.palettes,
    capsuleVirus: {
      background: "#1f2430",
      grid: "#3c4658",
      focus: "#f4d35e",
      link: "#d9dee8",
      virus: "#8a68a6",
      clear: "#ffffff",
      gravity: "#69d66f",
      pieces: {
        red: "#c95c5c",
        yellow: "#d5bd4c",
        blue: "#5688b8"
      }
    }
  }
} as const satisfies MeshworkResourceTheme;
const reference = (packageDigest: Sha256Digest): PackageReference =>
  Object.freeze({ packageDigest, archiveDigest: ARCHIVE });

function descriptor(
  gameId: PackageGameId,
  resourceDigest: Sha256Digest = PLAIN,
  gameDigest: Sha256Digest = GAME
): PackageLaunchDescriptor {
  const gamePackage = {
    packageDigest: gameDigest,
    archiveDigest: ARCHIVE,
    archiveBytes: new Uint8Array(),
    entries: {},
    payloads: {},
    images: {},
    manifest: {
      formatVersion: 1,
      apiVersion: 1,
      coreSemanticsVersion: 2,
      package: { id: `meshwork.${gameId}`, version: "1.0.0", kind: "game" },
      compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
      dependencies: [],
      files: {},
      game: {
        gameId,
        rules: "rules",
        config: "config.json",
        topology: "square",
        defaultResources: []
      }
    }
  } as const;
  const rulesPackage = {
    packageDigest: RULES,
    archiveDigest: ARCHIVE,
    archiveBytes: new Uint8Array(),
    entries: {},
    payloads: {},
    images: {},
    manifest: {
      formatVersion: 1,
      apiVersion: 1,
      coreSemanticsVersion: 2,
      package: { id: "meshwork.rules", version: "1.0.0", kind: "rules" },
      compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
      dependencies: [],
      files: {},
      rules: {
        contract: "meshwork.rules",
        topologies: ["square"],
        defaults: "defaults.json"
      }
    }
  } as const;
  const resourcePackage = {
    packageDigest: resourceDigest,
    archiveDigest: ARCHIVE,
    archiveBytes: new Uint8Array(),
    entries: {},
    payloads: {},
    images: {},
    manifest: {
      formatVersion: 1,
      apiVersion: 1,
      coreSemanticsVersion: 2,
      package: {
        id: resourceDigest === PLAIN ? "meshwork.plain" : "meshwork.contrast",
        version: "1.0.0",
        kind: "resource"
      },
      compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
      dependencies: [],
      files: {},
      resource: { contracts: ["meshwork.rules"], assets: {}, locales: {} }
    }
  } as const;
  const rulesApproval = {
    rulesPackageDigest: RULES,
    rulesContract: "meshwork.rules",
    apiVersion: 1,
    coreSemanticsVersion: 2,
    implementationId: "reviewed",
    implementationDigest: APPROVAL,
    schemas: { command: "c", config: "cfg", state: "s", event: "e" }
  } as const;
  const nodes = [
    {
      id: "game",
      version: "1.0.0",
      kind: "game",
      packageDigest: gameDigest,
      archiveDigest: ARCHIVE,
      dependencies: []
    },
    {
      id: "rules",
      version: "1.0.0",
      kind: "rules",
      packageDigest: RULES,
      archiveDigest: ARCHIVE,
      dependencies: []
    },
    {
      id: "plain",
      version: "1.0.0",
      kind: "resource",
      packageDigest: PLAIN,
      archiveDigest: ARCHIVE,
      dependencies: []
    },
    {
      id: "contrast",
      version: "1.0.0",
      kind: "resource",
      packageDigest: CONTRAST,
      archiveDigest: ARCHIVE,
      dependencies: []
    },
    {
      id: "alternate",
      version: "1.0.0",
      kind: "resource",
      packageDigest: ALTERNATE,
      archiveDigest: ARCHIVE,
      dependencies: []
    }
  ] as const;
  return {
    gameId,
    activation: {
      lock: {
        lockVersion: 1,
        rootPackageDigest: gameDigest,
        platformApiVersion: 1,
        coreSemanticsVersion: 2,
        nodes,
        rulesApproval
      },
      lockDigest: LOCK,
      selectedResourcePackageDigest: resourceDigest
    },
    packages: [gamePackage, rulesPackage, resourcePackage],
    gamePackage,
    rulesPackage,
    resourcePackage,
    rulesApproval,
    gameConfig: {},
    rulesDefaults: {},
    resourceTheme: (gameId === "capsule-virus"
      ? CAPSULE_THEME
      : gameId === "match-three"
        ? MATCH_THEME
        : gameId === "micro-tactics"
          ? MICRO_THEME
          : DEFAULT_MESHWORK_RESOURCE_THEME) as unknown as JsonValue,
    trustedInitialDefinitionDigest: digest("definition")
  } as PackageLaunchDescriptor;
}

function zeroResourceDescriptor(
  gameId: PackageGameId
): PackageLaunchDescriptor {
  const base = descriptor(gameId);
  return {
    ...base,
    activation: {
      ...base.activation,
      lock: {
        ...base.activation.lock,
        nodes: base.activation.lock.nodes.filter(
          node => node.kind !== "resource"
        )
      },
      selectedResourcePackageDigest: null
    },
    packages: [base.gamePackage, base.rulesPackage],
    resourcePackage: null,
    resourceTheme: null
  };
}

function resourceDetails(value: Sha256Digest): InstalledPackageDetails {
  const id = value === PLAIN ? "meshwork.plain" : "meshwork.contrast";
  return {
    id,
    version: "1.0.0",
    kind: "resource",
    title: id,
    packageDigest: value,
    archiveDigest: ARCHIVE,
    active: value === PLAIN,
    source: "bundled",
    trust: "bundled-reviewed",
    compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
    manifest: descriptor("disk-flipping", value).resourcePackage!.manifest,
    payloadPaths: ["theme.json"],
    imagePaths: []
  };
}

class FakeService implements PackageLaunchService {
  readonly calls: string[];
  current: PackageLaunchDescriptor;
  failInitialize = false;
  substitute = false;
  failSelection = false;
  constructor(gameId: PackageGameId, calls: string[] = []) {
    this.calls = calls;
    this.current = descriptor(gameId);
  }
  async initialize(): Promise<void> {
    this.calls.push("initialize");
    if (this.failInitialize) throw new Error("offline bootstrap failed");
  }
  async listInstalledPackages(): Promise<readonly InstalledPackageSummary[]> {
    return [resourceDetails(PLAIN), resourceDetails(CONTRAST)];
  }
  async getPackageDetails(
    value: PackageReference
  ): Promise<InstalledPackageDetails> {
    if (value.archiveDigest !== ARCHIVE)
      throw new Error("wrong archive variant");
    return resourceDetails(value.packageDigest);
  }
  async selectResource(
    gameId: PackageGameId,
    value: PackageReference,
    _options?: PackageActivationOptions
  ): Promise<unknown> {
    this.calls.push(`select:${value.packageDigest}:${value.archiveDigest}`);
    if (this.failSelection && value.packageDigest === CONTRAST)
      throw new Error("resource decode failed");
    this.current = descriptor(
      gameId,
      value.packageDigest,
      this.substitute && value.packageDigest === CONTRAST
        ? digest("evil")
        : GAME
    );
    return this.current.activation;
  }
  async getLaunchDescriptor(
    gameId: PackageGameId
  ): Promise<PackageLaunchDescriptor> {
    this.calls.push(`descriptor:${gameId}`);
    return this.current;
  }
}

interface FakeRenderer {
  readonly theme: MeshworkResourceTheme;
}
class FakeHost {
  currentSnapshot: unknown = {
    revision: 4,
    rng: { state: 7 },
    scheduler: { tick: 12 }
  };
  currentTranscript: unknown = { records: [{ revisionHash: "same" }] };
  replayPlayback: ReplayPlaybackController | null = null;
  readonly calls: string[];
  renderers = 0;
  disposed = 0;
  restarts = 0;
  failReplacement = false;
  failStart = false;
  mutateAuthority = false;
  constructor(calls: string[]) {
    this.calls = calls;
  }
  async start(): Promise<void> {
    this.calls.push("host:start");
    if (this.failStart) throw new Error("host mount failed");
    this.renderers = 1;
  }
  async restart(): Promise<void> {
    this.restarts += 1;
  }
  async replaceRendererFactory(factory: () => FakeRenderer): Promise<void> {
    this.calls.push("host:replace");
    factory();
    if (this.failReplacement) throw new Error("renderer mount failed");
    this.renderers = 1;
    if (this.mutateAuthority) this.currentSnapshot = { revision: 5 };
  }
  dispose(): void {
    this.replayPlayback?.dispose();
    this.disposed += 1;
    this.renderers = 0;
  }
}

function setup(
  gameId: PackageGameId,
  service = new FakeService(gameId),
  configureHost?: (host: FakeHost, index: number) => void
) {
  let host: FakeHost | null = null;
  const hosts: FakeHost[] = [];
  const launcher = createPackageLaunchController({
    gameId,
    service: async () => service,
    createHost: () => {
      const created = new FakeHost(service.calls);
      configureHost?.(created, hosts.length);
      hosts.push(created);
      host = created;
      return created;
    },
    createRenderer: theme => ({ theme }),
    disposeHost: value => value.dispose()
  });
  return {
    launcher,
    service,
    hosts,
    get host() {
      return host;
    }
  };
}

describe("fixed play-record route query", () => {
  test("treats an absent pair as a new game", () => {
    expect(parsePlayRecordRouteQuery({})).toEqual({
      identity: null,
      error: null
    });
  });

  test("accepts every complete repository-compatible save or replay identity", () => {
    for (const [kind, id] of [
      ["save", "local record/01"],
      ["replay", "棋局 / 回放"],
      ["replay", "a".repeat(128)],
      ["save", "界".repeat(42) + "ab"]
    ] as const) {
      const route = sessionRecordPlayRoute({
        gameId: "capsule-virus",
        kind,
        id
      });
      if (route === null) throw new Error("Expected a first-party play route");
      const generatedQuery = Object.fromEntries(
        new URL(route, "https://meshwork.invalid").searchParams
      );
      expect(parsePlayRecordRouteQuery(generatedQuery)).toEqual({
        identity: { kind, id },
        error: null
      });
    }
  });

  test("rejects partial, repeated, invalid-kind, empty, and oversized identities", () => {
    for (const query of [
      { recordKind: "save" },
      { recordId: "record-1" },
      { recordKind: "snapshot", recordId: "record-1" },
      { recordKind: ["save"], recordId: "record-1" },
      { recordKind: "replay", recordId: ["record-1"] },
      { recordKind: "save", recordId: "" },
      { recordKind: "save", recordId: 17 },
      { recordKind: "save", recordId: "a".repeat(129) },
      { recordKind: "save", recordId: "界".repeat(43) }
    ])
      expect(parsePlayRecordRouteQuery(query).error).toContain(
        "Invalid record link"
      );
  });
});

for (const gameId of [
  "disk-flipping",
  "falling-blocks",
  "micro-tactics",
  "match-three",
  "capsule-virus"
] as const) {
  test(`${gameId} launches, switches resources, and restarts through the generic controller`, async () => {
    const subject = setup(gameId);
    await subject.launcher.launch({} as HTMLElement);
    expect(subject.service.calls.slice(0, 3)).toEqual([
      "initialize",
      `descriptor:${gameId}`,
      "host:start"
    ]);
    expect(subject.launcher.status.value).toBe("ready");
    expect(
      subject.launcher.resources.value.map(item => item.reference)
    ).toEqual([reference(PLAIN), reference(CONTRAST)]);
    await subject.launcher.selectResource(reference(CONTRAST));
    expect(
      subject.launcher.descriptor.value?.resourcePackage?.packageDigest
    ).toBe(CONTRAST);
    expect(subject.launcher.status.value).toBe("ready");
    expect(subject.host?.renderers).toBe(1);
    await subject.launcher.restart();
    expect(subject.host?.restarts).toBe(1);
    expect(subject.launcher.identity.value?.gamePackage).toContain(
      `archive ${ARCHIVE}`
    );
  });

  test(`${gameId} rejects activation drift after record verification before host construction`, async () => {
    const subject = setup(gameId);
    const verified = descriptor(gameId, PLAIN);
    subject.service.current = descriptor(gameId, CONTRAST);
    await subject.launcher.launch({} as HTMLElement, verified);
    expect(subject.launcher.status.value).toBe("error");
    expect(subject.launcher.error.value).toContain(
      "changed after the record was verified"
    );
    expect(subject.host).toBeNull();
  });
}

test("passes the exact activated Micro Tactics descriptor into host construction", async () => {
  const service = new FakeService("micro-tactics");
  const expected = service.current;
  let received: PackageLaunchDescriptor | null = null;
  const launcher = createPackageLaunchController({
    gameId: "micro-tactics",
    service: async () => service,
    createHost: (_theme, launchDescriptor) => {
      received = launchDescriptor;
      return new FakeHost(service.calls);
    },
    createRenderer: theme => ({ theme }),
    disposeHost: host => host.dispose()
  });

  await launcher.launch({} as HTMLElement);

  expect(received as PackageLaunchDescriptor | null).toBe(expected);
  expect(launcher.status.value).toBe("ready");
});
describe("package launch failure recovery", () => {
  test("loading and initialization failure construct no host, then retry bootstraps offline", async () => {
    const service = new FakeService("disk-flipping");
    service.failInitialize = true;
    const subject = setup("disk-flipping", service);
    await subject.launcher.launch({} as HTMLElement);
    expect(subject.launcher.status.value).toBe("error");
    expect(subject.host).toBeNull();
    service.failInitialize = false;
    await subject.launcher.retry({} as HTMLElement);
    expect(subject.launcher.status.value).toBe("ready");
    expect(subject.host?.renderers).toBe(1);
  });

  test("successful retry atomically replaces and disposes the incumbent once", async () => {
    const subject = setup("disk-flipping");
    await subject.launcher.launch({} as HTMLElement);
    const incumbent = subject.launcher.host.value;
    if (!incumbent) throw new Error("missing incumbent host");

    await subject.launcher.retry({} as HTMLElement);

    expect(subject.hosts).toHaveLength(2);
    expect(subject.launcher.host.value).toBe(subject.hosts[1]);
    expect(subject.launcher.host.value).not.toBe(incumbent);
    expect(incumbent.disposed).toBe(1);
    expect(incumbent.renderers).toBe(0);
    expect(subject.hosts[1]?.disposed).toBe(0);
    expect(subject.hosts[1]?.renderers).toBe(1);
    expect(subject.hosts.filter(host => host.renderers === 1)).toHaveLength(1);
  });

  test("failed retry disposes only the candidate and preserves the incumbent", async () => {
    const subject = setup(
      "disk-flipping",
      new FakeService("disk-flipping"),
      (host, index) => {
        if (index === 1) host.failStart = true;
      }
    );
    await subject.launcher.launch({} as HTMLElement);
    const incumbent = subject.launcher.host.value;
    const priorDescriptor = subject.launcher.descriptor.value;
    if (!incumbent) throw new Error("missing incumbent host");

    await subject.launcher.retry({} as HTMLElement);

    expect(subject.hosts).toHaveLength(2);
    expect(subject.launcher.host.value).toBe(incumbent);
    expect(subject.launcher.descriptor.value).toBe(priorDescriptor);
    expect(incumbent.disposed).toBe(0);
    expect(incumbent.renderers).toBe(1);
    expect(subject.hosts[1]?.disposed).toBe(1);
    expect(subject.hosts[1]?.renderers).toBe(0);
    expect(subject.launcher.status.value).toBe("error");
    expect(subject.launcher.error.value).toContain("host mount failed");
  });

  test("a zero-resource descriptor launches with the built-in theme and no fake identity", async () => {
    const service = new FakeService("disk-flipping");
    service.current = zeroResourceDescriptor("disk-flipping");
    const subject = setup("disk-flipping", service);
    await subject.launcher.launch({} as HTMLElement);
    expect(subject.launcher.status.value).toBe("ready");
    expect(subject.launcher.identity.value?.resourcePackage).toBe("None");
    expect(subject.launcher.resources.value).toEqual([]);
    expect(subject.host?.renderers).toBe(1);
  });

  test("rejects package substitution and rolls service selection back", async () => {
    const subject = setup("disk-flipping");
    await subject.launcher.launch({} as HTMLElement);
    subject.service.substitute = true;
    await subject.launcher.selectResource(reference(CONTRAST));
    expect(subject.launcher.status.value).toBe("error");
    expect(subject.launcher.error.value).toContain("package substitution");
    expect(
      subject.service.current.activation.selectedResourcePackageDigest
    ).toBe(PLAIN);
  });

  test("rejects a selected archive variant that differs from the exact descriptor", async () => {
    const subject = setup("disk-flipping");
    await subject.launcher.launch({} as HTMLElement);
    await subject.launcher.selectResource({
      packageDigest: CONTRAST,
      archiveDigest: digest("other-archive")
    });
    expect(subject.launcher.error.value).toContain("different exact package");
    expect(
      subject.service.current.activation.selectedResourcePackageDigest
    ).toBe(PLAIN);
  });
});

describe("presentation-only resource switching", () => {
  test("switches plain to contrast with byte-identical authority and one renderer", async () => {
    const subject = setup("falling-blocks");
    await subject.launcher.launch({} as HTMLElement);
    const snapshot = JSON.stringify(subject.host?.currentSnapshot);
    const transcript = JSON.stringify(subject.host?.currentTranscript);
    await subject.launcher.selectResource(reference(CONTRAST));
    expect(
      subject.launcher.descriptor.value?.resourcePackage?.packageDigest
    ).toBe(CONTRAST);
    expect(JSON.stringify(subject.host?.currentSnapshot)).toBe(snapshot);
    expect(JSON.stringify(subject.host?.currentTranscript)).toBe(transcript);
    expect(subject.host?.renderers).toBe(1);
  });

  test("failed renderer replacement restores the prior service activation", async () => {
    const subject = setup("falling-blocks");
    await subject.launcher.launch({} as HTMLElement);
    if (!subject.host) throw new Error("missing fake host");
    subject.host.failReplacement = true;
    await subject.launcher.selectResource(reference(CONTRAST));
    expect(subject.launcher.status.value).toBe("ready");
    expect(subject.launcher.error.value).toContain("renderer mount failed");
    expect(
      subject.service.current.activation.selectedResourcePackageDigest
    ).toBe(PLAIN);
    expect(
      subject.launcher.descriptor.value?.resourcePackage?.packageDigest
    ).toBe(PLAIN);
  });

  test("authority mutation fails closed and restores the selected package", async () => {
    const subject = setup("falling-blocks");
    await subject.launcher.launch({} as HTMLElement);
    if (!subject.host) throw new Error("missing fake host");
    subject.host.mutateAuthority = true;
    await subject.launcher.selectResource(reference(CONTRAST));
    expect(subject.launcher.status.value).toBe("error");
    expect(subject.launcher.error.value).toContain("authoritative state");
    expect(
      subject.service.current.activation.selectedResourcePackageDigest
    ).toBe(PLAIN);
  });

  test("disposing owns host cleanup and blocks later restart/input authority", async () => {
    const subject = setup("disk-flipping");
    await subject.launcher.launch({} as HTMLElement);
    const host = subject.host!;
    subject.launcher.dispose();
    await subject.launcher.restart();
    expect(host.disposed).toBe(1);
    expect(host.restarts).toBe(0);
    expect(subject.launcher.status.value).toBe("idle");
  });
});

describe("superseded resource ownership", () => {
  test("a newer same-game selection aborts the older selection without stale rollback or UI mutation", async () => {
    const service = new FakeService("falling-blocks");
    let selectionStarted!: () => void;
    const started = new Promise<void>(resolve => {
      selectionStarted = resolve;
    });
    let abortedSelectionReleased!: () => void;
    const released = new Promise<void>(resolve => {
      abortedSelectionReleased = resolve;
    });
    const selectedReferences: PackageReference[] = [];
    service.selectResource = async (gameId, value, options) => {
      service.calls.push(
        `select:${value.packageDigest}:${value.archiveDigest}`
      );
      selectedReferences.push(value);
      if (value.packageDigest === CONTRAST) {
        const signal = options?.signal;
        if (!signal) throw new Error("missing activation abort signal");
        selectionStarted();
        await new Promise<never>((_resolve, reject) => {
          signal.addEventListener(
            "abort",
            () => {
              abortedSelectionReleased();
              reject(signal.reason);
            },
            { once: true }
          );
        });
      }
      service.current = descriptor(gameId, value.packageDigest);
      return service.current.activation;
    };
    const subject = setup("falling-blocks", service);
    await subject.launcher.launch({} as HTMLElement);
    const activeHost = subject.host;
    const snapshot = JSON.stringify(activeHost?.currentSnapshot);
    const transcript = JSON.stringify(activeHost?.currentTranscript);
    const hostCallsBefore = activeHost?.calls.length;

    const selectingA = subject.launcher.selectResource(reference(CONTRAST));
    await started;
    const selectingB = subject.launcher.selectResource(reference(ALTERNATE));
    await released;
    await Promise.all([selectingA, selectingB]);

    expect(selectedReferences).toEqual([
      reference(CONTRAST),
      reference(ALTERNATE)
    ]);
    expect(service.current.resourcePackage?.packageDigest).toBe(ALTERNATE);
    expect(
      subject.launcher.descriptor.value?.resourcePackage?.packageDigest
    ).toBe(ALTERNATE);
    expect(subject.launcher.host.value).toBe(activeHost);
    expect(subject.launcher.status.value).toBe("ready");
    expect(subject.launcher.error.value).toBeNull();
    expect(subject.launcher.switching.value).toBe(false);
    expect(
      activeHost?.calls
        .slice(hostCallsBefore)
        .filter(call => call.startsWith("host:"))
    ).toEqual(["host:replace"]);
    expect(JSON.stringify(activeHost?.currentSnapshot)).toBe(snapshot);
    expect(JSON.stringify(activeHost?.currentTranscript)).toBe(transcript);
  });

  test("same-resource successor reconciles a stale controller against the service", async () => {
    const service = new FakeService("falling-blocks");
    let committed!: () => void;
    const committedSelection = new Promise<void>(resolve => {
      committed = resolve;
    });
    let abortedSelectionReleased!: () => void;
    const released = new Promise<void>(resolve => {
      abortedSelectionReleased = resolve;
    });
    const selectedReferences: PackageReference[] = [];
    service.selectResource = async (gameId, value, options) => {
      service.calls.push(
        `select:${value.packageDigest}:${value.archiveDigest}`
      );
      selectedReferences.push(value);
      service.current = descriptor(gameId, value.packageDigest);
      if (value.packageDigest === CONTRAST) {
        const signal = options?.signal;
        if (!signal) throw new Error("missing activation abort signal");
        committed();
        await new Promise<never>((_resolve, reject) => {
          signal.addEventListener(
            "abort",
            () => {
              abortedSelectionReleased();
              reject(signal.reason);
            },
            { once: true }
          );
        });
      }
      return service.current.activation;
    };
    const subject = setup("falling-blocks", service);
    await subject.launcher.launch({} as HTMLElement);
    const incumbent = subject.launcher.host.value;

    const selectingContrast = subject.launcher.selectResource(
      reference(CONTRAST)
    );
    await committedSelection;
    expect(subject.launcher.switching.value).toBe(true);
    const restoringPlain = subject.launcher.selectResource(reference(PLAIN));
    await released;
    await Promise.all([selectingContrast, restoringPlain]);

    expect(selectedReferences).toEqual([reference(CONTRAST), reference(PLAIN)]);
    expect(service.current.resourcePackage?.packageDigest).toBe(PLAIN);
    expect(
      subject.launcher.descriptor.value?.resourcePackage?.packageDigest
    ).toBe(PLAIN);
    expect(subject.launcher.host.value).toBe(incumbent);
    expect(subject.launcher.switching.value).toBe(false);
    expect(subject.launcher.error.value).toBeNull();
  });

  test("dispose and relaunch abort in-flight resource work without stale rollback", async () => {
    const service = new FakeService("disk-flipping");
    let selectionStarted!: () => void;
    const started = new Promise<void>(resolve => {
      selectionStarted = resolve;
    });
    let abortedSelectionReleased!: () => void;
    const released = new Promise<void>(resolve => {
      abortedSelectionReleased = resolve;
    });
    const selectedReferences: PackageReference[] = [];
    service.selectResource = async (_gameId, value, options) => {
      service.calls.push(
        `select:${value.packageDigest}:${value.archiveDigest}`
      );
      selectedReferences.push(value);
      const signal = options?.signal;
      if (!signal) throw new Error("missing activation abort signal");
      selectionStarted();
      await new Promise<never>((_resolve, reject) => {
        signal.addEventListener(
          "abort",
          () => {
            abortedSelectionReleased();
            reject(signal.reason);
          },
          { once: true }
        );
      });
    };
    const subject = setup("disk-flipping", service);
    await subject.launcher.launch({} as HTMLElement);

    const selecting = subject.launcher.selectResource(reference(CONTRAST));
    await started;
    subject.launcher.dispose();
    const relaunching = subject.launcher.launch({} as HTMLElement);
    await released;
    await Promise.all([selecting, relaunching]);

    expect(selectedReferences).toEqual([reference(CONTRAST)]);
    expect(service.current.resourcePackage?.packageDigest).toBe(PLAIN);
    expect(
      subject.launcher.descriptor.value?.resourcePackage?.packageDigest
    ).toBe(PLAIN);
    expect(subject.launcher.status.value).toBe("ready");
    expect(subject.launcher.error.value).toBeNull();
    expect(subject.launcher.switching.value).toBe(false);
  });
});

test("stale initialization and mount completions cannot retain a host", async () => {
  let releaseInitialize!: () => void;
  const initializeGate = new Promise<void>(resolve => {
    releaseInitialize = resolve;
  });
  const service = new FakeService("disk-flipping");
  service.initialize = async () => {
    service.calls.push("initialize");
    await initializeGate;
  };
  const beforeHost = setup("disk-flipping", service);
  const initializing = beforeHost.launcher.launch({} as HTMLElement);
  expect(beforeHost.launcher.status.value).toBe("loading");
  expect(beforeHost.host).toBeNull();
  beforeHost.launcher.dispose();
  releaseInitialize();
  await initializing;
  expect(beforeHost.host).toBeNull();
  expect(beforeHost.launcher.status.value).toBe("idle");

  let releaseMount!: () => void;
  const mountGate = new Promise<void>(resolve => {
    releaseMount = resolve;
  });
  let markHostCreated!: (host: FakeHost) => void;
  const hostCreated = new Promise<FakeHost>(resolve => {
    markHostCreated = resolve;
  });
  const duringMount = createPackageLaunchController({
    gameId: "disk-flipping",
    service: async () => new FakeService("disk-flipping"),
    createHost: () => {
      const createdHost = new FakeHost([]);
      createdHost.start = async () => {
        await mountGate;
        createdHost.renderers = 1;
      };
      markHostCreated(createdHost);
      return createdHost;
    },
    createRenderer: theme => ({ theme }),
    disposeHost: host => host.dispose()
  });
  const mounting = duringMount.launch({} as HTMLElement);
  const mountedHost = await hostCreated;
  duringMount.dispose();
  releaseMount();
  await mounting;
  expect(duringMount.host.value).toBeNull();
  expect(mountedHost.disposed).toBeGreaterThanOrEqual(1);
});

test("resource transactions freeze replay inputs until completion and preserve play/pause intention on failure", async () => {
  const clock = new ManualReplayClock();
  const createInitialSession = () =>
    createSession<number, number, number>({
      initialState: 0,
      rng: createRngState(17),
      rules: {
        transition: ({ state, input }) => ({
          accepted: true,
          state: state + (input.kind === "command" ? input.command : 0),
          events: []
        })
      }
    });
  const recorded = createInitialSession();
  recorded.transition(command(0, 1));
  recorded.transition(command(1, 2));
  const transcript = recorded.transcript();
  let liveSession: ReferenceSession<number, number, number> | null = null;
  const service = new FakeService("disk-flipping");
  const subject = setup("disk-flipping", service, host => {
    host.replayPlayback = new ReplayPlayback({
      source: { createSession: createInitialSession, transcript },
      scheduling: clock.scheduling,
      onReset: session => {
        liveSession = session;
        host.currentSnapshot = session.snapshot();
        host.currentTranscript = session.transcript();
      },
      onTransition: (_result, snapshot) => {
        host.currentSnapshot = snapshot;
        host.currentTranscript = liveSession!.transcript();
      }
    });
  });
  await subject.launcher.launch({} as HTMLElement);
  const host = subject.host!;
  const playback = host.replayPlayback!;
  playback.start();
  const stale = clock.callbacks[0]!;
  let releaseSelection!: () => void;
  const selectionGate = new Promise<void>(resolve => {
    releaseSelection = resolve;
  });
  let announceSelection!: () => void;
  const selectionStarted = new Promise<void>(resolve => {
    announceSelection = resolve;
  });
  const selectResource = service.selectResource.bind(service);
  service.selectResource = async (...args) => {
    announceSelection();
    await selectionGate;
    return selectResource(...args);
  };
  try {
    const switching = subject.launcher.selectResource(reference(CONTRAST));
    await selectionStarted;
    stale();
    expect(playback.view.index).toBe(0);
    expect(host.currentSnapshot).toEqual(transcript.initialSnapshot);
    expect(clock.pending.size).toBe(0);
    releaseSelection();
    await switching;
    expect(subject.launcher.error.value).toBeNull();
    expect(
      subject.launcher.descriptor.value?.resourcePackage?.packageDigest
    ).toBe(CONTRAST);
    expect(clock.pending.size).toBe(1);
    clock.fire();
    expect(playback.view.index).toBe(1);
    const intermediate = host.currentSnapshot;

    playback.pause();
    await subject.launcher.selectResource(reference(PLAIN));
    expect(host.currentSnapshot).toEqual(intermediate);
    expect(playback.view.status).toBe("paused");
    expect(clock.pending.size).toBe(0);
    service.failSelection = true;
    playback.play();
    await subject.launcher.selectResource(reference(CONTRAST));
    expect(subject.launcher.error.value).toContain("resource decode failed");
    expect(
      subject.launcher.descriptor.value?.resourcePackage?.packageDigest
    ).toBe(PLAIN);
    expect(host.currentSnapshot).toEqual(intermediate);
    expect(clock.pending.size).toBe(1);
    clock.fire();
    expect(host.currentSnapshot).toEqual(transcript.finalSnapshot);
    expect(host.currentTranscript).toEqual(transcript);
  } finally {
    releaseSelection();
    subject.launcher.dispose();
  }
  expect(clock.pending.size).toBe(0);
});
