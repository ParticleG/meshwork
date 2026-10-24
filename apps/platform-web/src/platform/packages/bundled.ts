import {
  CORE_SEMANTICS_VERSION,
  NMESH_FORMAT_VERSION,
  PLATFORM_API_VERSION,
  isNmeshGameManifest,
  packNmesh,
  validateNmeshArchive,
  type NmeshAuthorManifest,
  type NmeshGameManifest,
  type ValidatedNmeshPackage
} from "@meshwork/package-format";
import {
  FIRST_PARTY_GAME_IMPLEMENTATIONS,
  MICRO_TACTICS_RULES_DEFAULTS,
  findFirstPartyGame,
  type FirstPartyGameEntry
} from "../first-party-games";
import { MATCH_THREE_DEFAULT_CONFIG } from "../../rulesets/match-three";
import { CAPSULE_VIRUS_DEFAULT_CONFIG } from "../../rulesets/capsule-virus";
import { FALLING_BLOCKS_DEFAULT_CONFIG } from "../../rulesets/falling-blocks-v2";
import { compareSemver, resolveExactLock } from "./resolver";
import type { ResolvedExactLock, RulesApprovalEntry } from "./types";

export type InstalledPackageRecord = ValidatedNmeshPackage & {
  readonly archiveBytes: Uint8Array;
};
export type RulesApprovalTable = readonly RulesApprovalEntry[];
type InstalledGamePackageRecord = InstalledPackageRecord & {
  readonly manifest: NmeshGameManifest;
};
export type ExactPackageLock = ResolvedExactLock;

export interface BundledPackageCatalog {
  readonly packages: readonly InstalledPackageRecord[];
  readonly approvals: RulesApprovalTable;
  readonly defaultGameId: string;
  readonly gameLocks: Readonly<Record<string, ExactPackageLock>>;
  readonly archiveBytesByDigest: Readonly<Record<string, Uint8Array>>;
}

type JsonObject = Readonly<Record<string, unknown>>;
type PackageKind = "game" | "rules" | "resource";
function requiredFirstPartyGame(
  gameId: string,
  rulesContract?: string
): FirstPartyGameEntry {
  const game = rulesContract
    ? FIRST_PARTY_GAME_IMPLEMENTATIONS.find(
        entry =>
          entry.gameId === gameId && entry.rulesContract === rulesContract
      )
    : findFirstPartyGame(gameId);
  if (!game)
    throw new Error(`Missing first-party game registry entry ${gameId}`);
  return game;
}

interface PackageSource {
  readonly id: string;
  readonly version: string;
  readonly kind: PackageKind;
  readonly title: string;
  readonly description: string;
  readonly payloadPath: string;
  readonly payload: JsonObject;
  readonly dependencies: readonly {
    readonly id: string;
    readonly range: string;
    readonly role: "rules" | "resource";
  }[];
  readonly kindData: JsonObject;
}

const VERSION = "0.1.0" as const;
const PLAIN_RESOURCES = "@meshwork/resources-plain";
const CONTRAST_RESOURCES = "@meshwork/resources-contrast";
const DISK_RULES = "@meshwork/rules-disk-flipping";
const FALLING_RULES = "@meshwork/rules-falling-blocks";
const MICRO_RULES = "@meshwork/rules-micro-tactics";
const MATCH_THREE_RULES = "@meshwork/rules-match-three";
const CAPSULE_VIRUS_RULES = "@meshwork/rules-capsule-virus";
const textEncoder = new TextEncoder();

const plainPalette = {
  schemaVersion: 1,
  palettes: {
    diskFlipping: {
      board: "#477a55",
      grid: "#31583d",
      darkDisk: "#263238",
      lightDisk: "#f4f1e8",
      legalMove: "#a8c7ae"
    },
    fallingBlocks: {
      background: "#20252b",
      grid: "#343b43",
      ghost: "#8b949e",
      pieces: {
        bar: "#4ea5b9",
        "hook-left": "#5876a3",
        "hook-right": "#c78945",
        square: "#c7b84d",
        "skew-right": "#5d9f68",
        tee: "#8a68a6",
        "skew-left": "#b85d62"
      }
    }
  }
} as const;

const contrastPalette = {
  schemaVersion: 1,
  palettes: {
    diskFlipping: {
      board: "#005a46",
      grid: "#ffffff",
      darkDisk: "#000000",
      lightDisk: "#ffffff",
      legalMove: "#ffe600"
    },
    fallingBlocks: {
      background: "#000000",
      grid: "#ffffff",
      ghost: "#ffe600",
      pieces: {
        bar: "#00ffff",
        "hook-left": "#0066ff",
        "hook-right": "#ff7a00",
        square: "#ffff00",
        "skew-right": "#00d84a",
        tee: "#d400ff",
        "skew-left": "#ff0033"
      }
    }
  }
} as const;

const plainPaletteV2 = {
  schemaVersion: 2,
  palettes: {
    diskFlipping: plainPalette.palettes.diskFlipping,
    fallingBlocks: plainPalette.palettes.fallingBlocks,
    microTactics: {
      background: "#18212b",
      grid: "#526170",
      plainTerrain: "#607d58",
      roughTerrain: "#8a7048",
      wallTerrain: "#38424a",
      playerOneUnit: "#4ea5b9",
      playerTwoUnit: "#c78945",
      selection: "#f5cf45",
      movement: "#69d66f",
      attack: "#ef6461",
      defeated: "#6f7780"
    }
  }
} as const;

const contrastPaletteV2 = {
  schemaVersion: 2,
  palettes: {
    diskFlipping: contrastPalette.palettes.diskFlipping,
    fallingBlocks: contrastPalette.palettes.fallingBlocks,
    microTactics: {
      background: "#000000",
      grid: "#ffffff",
      plainTerrain: "#005a46",
      roughTerrain: "#8a4f00",
      wallTerrain: "#333333",
      playerOneUnit: "#00ffff",
      playerTwoUnit: "#ff7a00",
      selection: "#ffff00",
      movement: "#00ff66",
      attack: "#ff0033",
      defeated: "#999999"
    }
  }
} as const;
const plainPaletteV3 = {
  schemaVersion: 3,
  palettes: {
    diskFlipping: plainPalette.palettes.diskFlipping,
    fallingBlocks: plainPalette.palettes.fallingBlocks,
    microTactics: plainPaletteV2.palettes.microTactics,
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
} as const;

const contrastPaletteV3 = {
  schemaVersion: 3,
  palettes: {
    diskFlipping: contrastPalette.palettes.diskFlipping,
    fallingBlocks: contrastPalette.palettes.fallingBlocks,
    microTactics: contrastPaletteV2.palettes.microTactics,
    matchThree: {
      background: "#000000",
      grid: "#ffffff",
      focus: "#00ffff",
      selection: "#ffe600",
      clear: "#ffffff",
      shuffle: "#d400ff",
      pieces: {
        red: "#ff0033",
        orange: "#ff7a00",
        yellow: "#ffff00",
        green: "#00d84a",
        blue: "#00aaff",
        purple: "#d400ff"
      }
    }
  }
} as const;
const plainPaletteV4 = {
  schemaVersion: 4,
  palettes: {
    diskFlipping: plainPalette.palettes.diskFlipping,
    fallingBlocks: plainPalette.palettes.fallingBlocks,
    microTactics: plainPaletteV2.palettes.microTactics,
    matchThree: plainPaletteV3.palettes.matchThree,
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
} as const;

const contrastPaletteV4 = {
  schemaVersion: 4,
  palettes: {
    diskFlipping: contrastPalette.palettes.diskFlipping,
    fallingBlocks: contrastPalette.palettes.fallingBlocks,
    microTactics: contrastPaletteV2.palettes.microTactics,
    matchThree: contrastPaletteV3.palettes.matchThree,
    capsuleVirus: {
      background: "#000000",
      grid: "#ffffff",
      focus: "#00ffff",
      link: "#ffffff",
      virus: "#ff7a00",
      clear: "#ffffff",
      gravity: "#00ff66",
      pieces: {
        red: "#ff0033",
        yellow: "#ffff00",
        blue: "#00aaff"
      }
    }
  }
} as const;

function encodeJson(value: unknown): Uint8Array {
  return textEncoder.encode(JSON.stringify(value));
}

function freezeMetadata<T>(value: T): T {
  if (
    value instanceof Uint8Array ||
    value === null ||
    typeof value !== "object"
  )
    return value;
  for (const child of Object.values(value)) freezeMetadata(child);
  Object.freeze(value);
  return value;
}

function commonDependencies(rulesId: string) {
  return Object.freeze([
    Object.freeze({
      id: rulesId,
      range: "^0.1.0" as const,
      role: "rules" as const
    }),
    Object.freeze({
      id: PLAIN_RESOURCES,
      range: "^0.1.0" as const,
      role: "resource" as const
    }),
    Object.freeze({
      id: CONTRAST_RESOURCES,
      range: "^0.1.0" as const,
      role: "resource" as const
    })
  ]);
}

function packageSources(): readonly PackageSource[] {
  const diskFlipping = requiredFirstPartyGame("disk-flipping");
  const fallingBlocks = requiredFirstPartyGame(
    "falling-blocks",
    "@meshwork/rules-falling-blocks/v1"
  );
  const fallingBlocksV2 = requiredFirstPartyGame("falling-blocks");
  const microTactics = requiredFirstPartyGame("micro-tactics");
  const matchThree = requiredFirstPartyGame("match-three");
  const capsuleVirus = requiredFirstPartyGame("capsule-virus");
  const resourceContracts = Object.freeze([
    "@meshwork/rules-disk-flipping/v1",
    "@meshwork/rules-falling-blocks/v1"
  ]);
  const resourceContractsV2 = Object.freeze([
    "@meshwork/rules-disk-flipping/v1",
    "@meshwork/rules-falling-blocks/v1",
    "@meshwork/rules-micro-tactics/v1"
  ]);
  const resourceContractsV3 = Object.freeze([
    "@meshwork/rules-disk-flipping/v1",
    "@meshwork/rules-falling-blocks/v1",
    "@meshwork/rules-micro-tactics/v1",
    "@meshwork/rules-match-three/v1"
  ]);
  const resourceContractsV4 = Object.freeze([
    "@meshwork/rules-disk-flipping/v1",
    "@meshwork/rules-falling-blocks/v1",
    "@meshwork/rules-micro-tactics/v1",
    "@meshwork/rules-match-three/v1",
    "@meshwork/rules-capsule-virus/v1"
  ]);
  const resourceContractsV5 = Object.freeze([
    ...resourceContractsV4,
    fallingBlocksV2.rulesContract
  ]);
  return Object.freeze([
    Object.freeze({
      id: "@meshwork/game-disk-flipping",
      version: VERSION,
      kind: "game",
      title: "Disk Flipping",
      description: "A deterministic local two-player disk-flipping game.",
      payloadPath: "game/config.json",
      payload: Object.freeze({
        schemaVersion: 1,
        mode: "local-two-player",
        players: Object.freeze(["dark", "light"]),
        defaultResourcePackage: PLAIN_RESOURCES
      }),
      dependencies: commonDependencies(DISK_RULES),
      kindData: Object.freeze({
        gameId: "disk-flipping",
        rules: DISK_RULES,
        config: "game/config.json",
        topology: "square",
        defaultResources: Object.freeze([PLAIN_RESOURCES, CONTRAST_RESOURCES])
      })
    }),
    Object.freeze({
      id: DISK_RULES,
      version: VERSION,
      kind: "rules",
      title: "Disk Flipping Rules",
      description:
        "Declarative defaults for the reviewed disk-flipping rules contract.",
      payloadPath: "rules/defaults.json",
      payload: Object.freeze({
        schemaVersion: 1,
        boardSize: 8,
        startingPlayer: "dark"
      }),
      dependencies: Object.freeze([]),
      kindData: Object.freeze({
        contract: diskFlipping.rulesContract,
        topologies: Object.freeze(["square"]),
        defaults: "rules/defaults.json"
      })
    }),
    Object.freeze({
      id: "@meshwork/game-falling-blocks",
      version: VERSION,
      kind: "game",
      title: "Falling Blocks",
      description: "A deterministic single-player falling-blocks game.",
      payloadPath: "game/config.json",
      payload: Object.freeze({
        schemaVersion: 1,
        mode: "local-single-player",
        players: Object.freeze(["player"]),
        defaultResourcePackage: PLAIN_RESOURCES
      }),
      dependencies: commonDependencies(FALLING_RULES),
      kindData: Object.freeze({
        gameId: "falling-blocks",
        rules: FALLING_RULES,
        config: "game/config.json",
        topology: "square",
        defaultResources: Object.freeze([PLAIN_RESOURCES, CONTRAST_RESOURCES])
      })
    }),
    Object.freeze({
      id: FALLING_RULES,
      version: VERSION,
      kind: "rules",
      title: "Falling Blocks Rules",
      description:
        "Declarative defaults for the reviewed falling-blocks rules contract.",
      payloadPath: "rules/defaults.json",
      payload: Object.freeze({
        schemaVersion: 1,
        board: Object.freeze({ width: 10, height: 20 }),
        gravityIntervalTicks: 1,
        lockDelayTicks: 2,
        pieces: Object.freeze(["i", "j", "l", "o", "s", "t", "z"])
      }),
      dependencies: Object.freeze([]),
      kindData: Object.freeze({
        contract: fallingBlocks.rulesContract,
        topologies: Object.freeze(["square"]),
        defaults: "rules/defaults.json"
      })
    }),
    Object.freeze({
      id: PLAIN_RESOURCES,
      version: VERSION,
      kind: "resource",
      title: "Plain Resources",
      description: "A restrained generic palette for both bundled games.",
      payloadPath: "resources/palette.json",
      payload: plainPalette,
      dependencies: Object.freeze([]),
      kindData: Object.freeze({
        contracts: resourceContracts,
        assets: Object.freeze({}),
        locales: Object.freeze({ palette: "resources/palette.json" })
      })
    }),
    Object.freeze({
      id: CONTRAST_RESOURCES,
      version: VERSION,
      kind: "resource",
      title: "Contrast Resources",
      description: "A high-contrast generic palette for both bundled games.",
      payloadPath: "resources/palette.json",
      payload: contrastPalette,
      dependencies: Object.freeze([]),
      kindData: Object.freeze({
        contracts: resourceContracts,
        assets: Object.freeze({}),
        locales: Object.freeze({ palette: "resources/palette.json" })
      })
    }),
    Object.freeze({
      id: "@meshwork/game-micro-tactics",
      version: VERSION,
      kind: "game",
      title: "Micro Tactics",
      description: "A deterministic local two-player tactics game.",
      payloadPath: "game/config.json",
      payload: Object.freeze({
        schemaVersion: 1,
        mode: "local-two-player",
        players: Object.freeze(["alpha", "beta"]),
        defaultResourcePackage: PLAIN_RESOURCES
      }),
      dependencies: Object.freeze([
        Object.freeze({
          id: MICRO_RULES,
          range: "^0.1.0",
          role: "rules"
        }),
        Object.freeze({
          id: PLAIN_RESOURCES,
          range: "^0.2.0",
          role: "resource"
        }),
        Object.freeze({
          id: CONTRAST_RESOURCES,
          range: "^0.2.0",
          role: "resource"
        })
      ]),
      kindData: Object.freeze({
        gameId: "micro-tactics",
        rules: MICRO_RULES,
        config: "game/config.json",
        topology: "hex",
        defaultResources: Object.freeze([PLAIN_RESOURCES, CONTRAST_RESOURCES])
      })
    }),
    Object.freeze({
      id: MICRO_RULES,
      version: VERSION,
      kind: "rules",
      title: "Micro Tactics Rules",
      description:
        "Declarative defaults for the reviewed micro-tactics rules contract.",
      payloadPath: "rules/defaults.json",
      payload: MICRO_TACTICS_RULES_DEFAULTS,
      dependencies: Object.freeze([]),
      kindData: Object.freeze({
        contract: microTactics.rulesContract,
        topologies: Object.freeze(["square", "hex", "graph"]),
        defaults: "rules/defaults.json"
      })
    }),
    Object.freeze({
      id: PLAIN_RESOURCES,
      version: "0.2.0",
      kind: "resource",
      title: "Plain Resources",
      description:
        "A restrained generic palette for all bundled first-party games.",
      payloadPath: "resources/palette.json",
      payload: plainPaletteV2,
      dependencies: Object.freeze([]),
      kindData: Object.freeze({
        contracts: resourceContractsV2,
        assets: Object.freeze({}),
        locales: Object.freeze({ palette: "resources/palette.json" })
      })
    }),
    Object.freeze({
      id: CONTRAST_RESOURCES,
      version: "0.2.0",
      kind: "resource",
      title: "Contrast Resources",
      description:
        "A high-contrast generic palette for all bundled first-party games.",
      payloadPath: "resources/palette.json",
      payload: contrastPaletteV2,
      dependencies: Object.freeze([]),
      kindData: Object.freeze({
        contracts: resourceContractsV2,
        assets: Object.freeze({}),
        locales: Object.freeze({ palette: "resources/palette.json" })
      })
    }),
    Object.freeze({
      id: "@meshwork/game-match-three",
      version: VERSION,
      kind: "game",
      title: "Match Three",
      description: "A deterministic local single-player match-three game.",
      payloadPath: "game/config.json",
      payload: Object.freeze({
        schemaVersion: 1,
        mode: "local-single-player",
        players: Object.freeze(["player"]),
        defaultResourcePackage: PLAIN_RESOURCES
      }),
      dependencies: Object.freeze([
        Object.freeze({
          id: MATCH_THREE_RULES,
          range: "^0.1.0",
          role: "rules"
        }),
        Object.freeze({
          id: PLAIN_RESOURCES,
          range: "^0.3.0",
          role: "resource"
        }),
        Object.freeze({
          id: CONTRAST_RESOURCES,
          range: "^0.3.0",
          role: "resource"
        })
      ]),
      kindData: Object.freeze({
        gameId: "match-three",
        rules: MATCH_THREE_RULES,
        config: "game/config.json",
        topology: "square",
        defaultResources: Object.freeze([PLAIN_RESOURCES, CONTRAST_RESOURCES])
      })
    }),
    Object.freeze({
      id: MATCH_THREE_RULES,
      version: VERSION,
      kind: "rules",
      title: "Match Three Rules",
      description:
        "Declarative defaults for the reviewed match-three rules contract.",
      payloadPath: "rules/defaults.json",
      payload: MATCH_THREE_DEFAULT_CONFIG,
      dependencies: Object.freeze([]),
      kindData: Object.freeze({
        contract: matchThree.rulesContract,
        topologies: Object.freeze(["square"]),
        defaults: "rules/defaults.json"
      })
    }),
    Object.freeze({
      id: PLAIN_RESOURCES,
      version: "0.3.0",
      kind: "resource",
      title: "Plain Resources",
      description:
        "A restrained generic palette for all bundled first-party games.",
      payloadPath: "resources/palette.json",
      payload: plainPaletteV3,
      dependencies: Object.freeze([]),
      kindData: Object.freeze({
        contracts: resourceContractsV3,
        assets: Object.freeze({}),
        locales: Object.freeze({ palette: "resources/palette.json" })
      })
    }),
    Object.freeze({
      id: CONTRAST_RESOURCES,
      version: "0.3.0",
      kind: "resource",
      title: "Contrast Resources",
      description:
        "A high-contrast generic palette for all bundled first-party games.",
      payloadPath: "resources/palette.json",
      payload: contrastPaletteV3,
      dependencies: Object.freeze([]),
      kindData: Object.freeze({
        contracts: resourceContractsV3,
        assets: Object.freeze({}),
        locales: Object.freeze({ palette: "resources/palette.json" })
      })
    }),
    Object.freeze({
      id: "@meshwork/game-capsule-virus",
      version: VERSION,
      kind: "game",
      title: "Capsule Virus",
      description: "A deterministic single-player capsule-and-virus puzzle.",
      payloadPath: "game/config.json",
      payload: Object.freeze({
        schemaVersion: 1,
        mode: "local-single-player",
        players: Object.freeze(["player"]),
        defaultResourcePackage: PLAIN_RESOURCES
      }),
      dependencies: Object.freeze([
        Object.freeze({
          id: CAPSULE_VIRUS_RULES,
          range: "^0.1.0",
          role: "rules"
        }),
        Object.freeze({
          id: PLAIN_RESOURCES,
          range: "^0.4.0",
          role: "resource"
        }),
        Object.freeze({
          id: CONTRAST_RESOURCES,
          range: "^0.4.0",
          role: "resource"
        })
      ]),
      kindData: Object.freeze({
        gameId: "capsule-virus",
        rules: CAPSULE_VIRUS_RULES,
        config: "game/config.json",
        topology: "square",
        defaultResources: Object.freeze([PLAIN_RESOURCES, CONTRAST_RESOURCES])
      })
    }),
    Object.freeze({
      id: CAPSULE_VIRUS_RULES,
      version: VERSION,
      kind: "rules",
      title: "Capsule Virus Rules",
      description:
        "Declarative defaults for the reviewed capsule-virus rules contract.",
      payloadPath: "rules/defaults.json",
      payload: CAPSULE_VIRUS_DEFAULT_CONFIG,
      dependencies: Object.freeze([]),
      kindData: Object.freeze({
        contract: capsuleVirus.rulesContract,
        topologies: Object.freeze(["square"]),
        defaults: "rules/defaults.json"
      })
    }),
    Object.freeze({
      id: PLAIN_RESOURCES,
      version: "0.4.0",
      kind: "resource",
      title: "Plain Resources",
      description:
        "A restrained generic palette for all bundled first-party games.",
      payloadPath: "resources/palette.json",
      payload: plainPaletteV4,
      dependencies: Object.freeze([]),
      kindData: Object.freeze({
        contracts: resourceContractsV4,
        assets: Object.freeze({}),
        locales: Object.freeze({ palette: "resources/palette.json" })
      })
    }),
    Object.freeze({
      id: CONTRAST_RESOURCES,
      version: "0.4.0",
      kind: "resource",
      title: "Contrast Resources",
      description:
        "A high-contrast generic palette for all bundled first-party games.",
      payloadPath: "resources/palette.json",
      payload: contrastPaletteV4,
      dependencies: Object.freeze([]),
      kindData: Object.freeze({
        contracts: resourceContractsV4,
        assets: Object.freeze({}),
        locales: Object.freeze({ palette: "resources/palette.json" })
      })
    }),
    Object.freeze({
      id: "@meshwork/game-falling-blocks",
      version: "0.2.0",
      kind: "game",
      title: "Falling Blocks",
      description:
        "Deterministic Falling Blocks with five-piece preview, Hold, and Guideline SRS.",
      payloadPath: "game/config.json",
      payload: Object.freeze({
        schemaVersion: 2,
        mode: "local-single-player",
        players: Object.freeze(["player"]),
        defaultResourcePackage: PLAIN_RESOURCES
      }),
      dependencies: Object.freeze([
        Object.freeze({ id: FALLING_RULES, range: "0.2.0", role: "rules" }),
        Object.freeze({
          id: PLAIN_RESOURCES,
          range: "0.5.0",
          role: "resource"
        }),
        Object.freeze({
          id: CONTRAST_RESOURCES,
          range: "0.5.0",
          role: "resource"
        })
      ]),
      kindData: Object.freeze({
        gameId: "falling-blocks",
        rules: FALLING_RULES,
        config: "game/config.json",
        topology: "square",
        defaultResources: Object.freeze([PLAIN_RESOURCES, CONTRAST_RESOURCES])
      })
    }),
    Object.freeze({
      id: FALLING_RULES,
      version: "0.2.0",
      kind: "rules",
      title: "Falling Blocks Rules",
      description:
        "Declarative defaults for approved Falling Blocks v2 with Hold, preview, and Guideline SRS.",
      payloadPath: "rules/defaults.json",
      payload: FALLING_BLOCKS_DEFAULT_CONFIG,
      dependencies: Object.freeze([]),
      kindData: Object.freeze({
        contract: fallingBlocksV2.rulesContract,
        topologies: Object.freeze(["square"]),
        defaults: "rules/defaults.json"
      })
    }),
    Object.freeze({
      id: PLAIN_RESOURCES,
      version: "0.5.0",
      kind: "resource",
      title: "Plain Resources",
      description:
        "A restrained generic palette supporting Falling Blocks v2 and all prior bundled games.",
      payloadPath: "resources/palette.json",
      payload: plainPaletteV4,
      dependencies: Object.freeze([]),
      kindData: Object.freeze({
        contracts: resourceContractsV5,
        assets: Object.freeze({}),
        locales: Object.freeze({ palette: "resources/palette.json" })
      })
    }),
    Object.freeze({
      id: CONTRAST_RESOURCES,
      version: "0.5.0",
      kind: "resource",
      title: "Contrast Resources",
      description:
        "A high-contrast generic palette supporting Falling Blocks v2 and all prior bundled games.",
      payloadPath: "resources/palette.json",
      payload: contrastPaletteV4,
      dependencies: Object.freeze([]),
      kindData: Object.freeze({
        contracts: resourceContractsV5,
        assets: Object.freeze({}),
        locales: Object.freeze({ palette: "resources/palette.json" })
      })
    })
  ] as const);
}

async function buildPackage(
  source: PackageSource
): Promise<InstalledPackageRecord> {
  const payloadBytes = encodeJson(source.payload);
  const authorManifest = {
    formatVersion: NMESH_FORMAT_VERSION,
    apiVersion: PLATFORM_API_VERSION,
    coreSemanticsVersion: CORE_SEMANTICS_VERSION,
    package: {
      id: source.id,
      version: source.version,
      kind: source.kind,
      title: source.title,
      description: source.description
    },
    compatibility: {
      platformApi: ">=1 <2",
      coreSemantics: [CORE_SEMANTICS_VERSION]
    },
    dependencies: source.dependencies,
    [source.kind]: source.kindData
  } as unknown as NmeshAuthorManifest;
  const packed = await packNmesh({
    manifest: authorManifest,
    files: { [source.payloadPath]: payloadBytes }
  });
  const validated = await validateNmeshArchive(packed.bytes);
  return freezeMetadata({
    ...validated,
    archiveBytes: packed.bytes.slice()
  });
}

export async function createBundledPackageCatalog(): Promise<BundledPackageCatalog> {
  const packages = Object.freeze(
    await Promise.all(packageSources().map(buildPackage))
  );
  const rulesPackages = packages.filter(record => "rules" in record.manifest);
  const gamePackages = packages.filter(
    (record): record is InstalledGamePackageRecord =>
      isNmeshGameManifest(record.manifest)
  );
  const approvals: RulesApprovalTable = Object.freeze(
    rulesPackages.map(record => {
      if (!("rules" in record.manifest))
        throw new Error("Expected a bundled rules package");
      const contract = record.manifest.rules.contract;
      const implementation = FIRST_PARTY_GAME_IMPLEMENTATIONS.find(
        game => game.rulesContract === contract
      );
      if (!implementation)
        throw new Error(`Missing reviewed implementation for ${contract}`);
      return freezeMetadata({
        rulesPackageDigest: record.packageDigest,
        ...implementation.approval,
        schemas: { ...implementation.approval.schemas }
      });
    })
  );
  const gameLocksById: Record<string, ExactPackageLock> = Object.create(
    null
  ) as Record<string, ExactPackageLock>;
  for (const gamePackage of gamePackages.sort((left, right) =>
    compareSemver(left.manifest.package.version, right.manifest.package.version)
  )) {
    gameLocksById[gamePackage.manifest.game.gameId] = resolveExactLock(
      gamePackage.packageDigest,
      packages,
      approvals
    );
  }
  const gameLocks = Object.freeze(gameLocksById);
  const archiveBytesByDigest: Record<string, Uint8Array> = Object.create(
    null
  ) as Record<string, Uint8Array>;
  for (const record of packages)
    archiveBytesByDigest[record.archiveDigest] = record.archiveBytes.slice();
  return Object.freeze({
    packages,
    approvals,
    defaultGameId: "disk-flipping",
    gameLocks,
    archiveBytesByDigest: Object.freeze(archiveBytesByDigest)
  });
}
