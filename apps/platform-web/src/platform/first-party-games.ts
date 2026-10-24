import {
  canonicalSerialize,
  createHexTopology,
  createRngState,
  createSession,
  freezeJson,
  hexLocationId,
  topologyLocations,
  type JsonArray,
  type JsonObject,
  type JsonValue,
  type ReferenceSession
} from "@meshwork/core";
import {
  DISK_FLIPPING_APPROVAL,
  createInitialDiskFlippingState,
  resolveDiskFlippingRules
} from "../rulesets/disk-flipping";
import {
  FALLING_BLOCKS_APPROVAL,
  createInitialFallingBlocksScheduler,
  createInitialFallingBlocksState,
  resolveFallingBlocksRules
} from "../rulesets/falling-blocks";
import {
  FALLING_BLOCKS_APPROVAL as FALLING_BLOCKS_V2_APPROVAL,
  FALLING_BLOCKS_DEFAULT_CONFIG as FALLING_BLOCKS_V2_DEFAULT_CONFIG,
  FALLING_BLOCKS_RULES_CONTRACT as FALLING_BLOCKS_V2_RULES_CONTRACT,
  createInitialFallingBlocksScheduler as createInitialFallingBlocksV2Scheduler,
  createInitialFallingBlocksState as createInitialFallingBlocksV2State,
  isFallingBlocksCommand as isFallingBlocksV2Command,
  resolveFallingBlocksRules as resolveFallingBlocksV2Rules
} from "../rulesets/falling-blocks-v2";
import {
  MICRO_TACTICS_APPROVAL,
  MICRO_TACTICS_RULES_CONTRACT,
  createInitialMicroTacticsState,
  resolveApprovedMicroTacticsRules,
  validateMicroTacticsCommand,
  validateMicroTacticsConfig,
  type MicroTacticsConfig
} from "../rulesets/micro-tactics";
import {
  MATCH_THREE_APPROVAL,
  MATCH_THREE_DEFAULT_CONFIG,
  MATCH_THREE_RULES_CONTRACT,
  createInitialMatchThreeState,
  resolveApprovedMatchThreeRules,
  validateMatchThreeCommand,
  validateMatchThreeConfig,
  type MatchThreeConfig
} from "../rulesets/match-three";
import {
  CAPSULE_VIRUS_APPROVAL,
  CAPSULE_VIRUS_DEFAULT_CONFIG,
  CAPSULE_VIRUS_RULES_CONTRACT,
  createInitialCapsuleVirusScheduler,
  createInitialCapsuleVirusState,
  resolveApprovedCapsuleVirusRules,
  validateCapsuleVirusCommand,
  validateCapsuleVirusConfig,
  type CapsuleVirusConfig
} from "../rulesets/capsule-virus";
import {
  parseMeshworkResourceTheme,
  requireCapsuleVirusTheme,
  requireMatchThreeTheme,
  requireMicroTacticsTheme
} from "../renderer/pixi/resource-theme";
import type { Sha256Digest } from "@meshwork/package-format";
import type { RulesApprovalEntry } from "./packages/types";

export type FirstPartyGameId = string;
export type TrustedFirstPartySession = ReferenceSession<
  JsonValue,
  JsonValue,
  JsonValue,
  JsonValue
>;

export interface TrustedGameDefinitions {
  readonly gameConfig: JsonValue;
  readonly rulesDefaults: JsonValue;
}

export type FirstPartyApprovalMetadata = Readonly<
  Omit<RulesApprovalEntry, "rulesPackageDigest">
>;

export interface FirstPartyGameEntry {
  readonly gameId: FirstPartyGameId;
  readonly rulesContract: string;
  readonly configSchema: string;
  readonly topology: "square" | "hex" | "graph";
  readonly approval: FirstPartyApprovalMetadata;
  validateApproval(approval: RulesApprovalEntry): void;
  validateDefinitions(definitions: TrustedGameDefinitions): void;
  validateResourceTheme(value: JsonValue | null): void;
  validateCommand(value: JsonValue): void;
  createTrustedSession(
    initialSeed: number,
    definitions: TrustedGameDefinitions
  ): TrustedFirstPartySession;
}

export class FirstPartyGameValidationError extends Error {
  constructor(
    readonly kind: "approval" | "definitions" | "command" | "resource",

    message: string
  ) {
    super(message);
    this.name = "FirstPartyGameValidationError";
  }
}
const MICRO_TACTICS_TOPOLOGY = createHexTopology(
  Array.from({ length: 5 }, (_, qIndex) => qIndex - 2).flatMap(q =>
    Array.from({ length: 5 }, (_, rIndex) => rIndex - 2)
      .filter(r => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= 2)
      .map(r => ({ q, r }))
  )
);

export const MICRO_TACTICS_RULES_DEFAULTS: MicroTacticsConfig = freezeJson({
  schemaVersion: 1,
  topology: MICRO_TACTICS_TOPOLOGY,
  terrain: topologyLocations(MICRO_TACTICS_TOPOLOGY).map(locationId => {
    const rough =
      locationId === hexLocationId({ q: -1, r: 0 }) ||
      locationId === hexLocationId({ q: 0, r: -1 });
    return {
      locationId,
      kind: rough ? "rough" : "plain",
      moveCost: rough ? 2 : 1,
      blocked: false
    };
  }),
  units: [
    {
      id: "alpha-scout",
      playerId: "alpha",
      locationId: hexLocationId({ q: -2, r: 0 }),
      maxHp: 5,
      movement: 4,
      effectIds: ["strike"]
    },
    {
      id: "beta-guard",
      playerId: "beta",
      locationId: hexLocationId({ q: 2, r: 0 }),
      maxHp: 5,
      movement: 3,
      effectIds: ["strike"]
    }
  ],
  effects: [
    {
      id: "strike",
      range: 4,
      area: 0,
      targetRelation: "enemy",
      steps: [{ kind: "damage", amount: 2 }]
    }
  ],
  turnOrder: ["alpha", "beta"]
});

const GAME_ID_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const MAX_GAME_ID_CHARACTERS = 64;

export function validateGameId(
  value: unknown,
  field = "gameId"
): FirstPartyGameId {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_GAME_ID_CHARACTERS ||
    !GAME_ID_PATTERN.test(value)
  )
    throw new TypeError(
      `${field} must be lowercase kebab-case and at most ${MAX_GAME_ID_CHARACTERS} characters`
    );
  return value;
}

function exact(value: object, keys: readonly string[]): boolean {
  const actual = Object.keys(value);
  return (
    actual.length === keys.length && keys.every(key => actual.includes(key))
  );
}

function snapshotExactDataObject(
  value: unknown,
  keys: readonly string[]
): Readonly<Record<string, unknown>> | null {
  try {
    if (value === null || typeof value !== "object" || Array.isArray(value))
      return null;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return null;
    const actual = Reflect.ownKeys(value);
    if (
      actual.length !== keys.length ||
      actual.some(key => typeof key !== "string") ||
      keys.some(key => !actual.includes(key))
    )
      return null;
    const snapshot: Record<string, unknown> = Object.create(null);
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (
        descriptor === undefined ||
        !descriptor.enumerable ||
        !("value" in descriptor)
      )
        return null;
      snapshot[key] = descriptor.value;
    }
    return snapshot;
  } catch {
    return null;
  }
}

function snapshotExactArray(
  value: unknown,
  length: number
): readonly unknown[] | null {
  try {
    if (
      !Array.isArray(value) ||
      Object.getPrototypeOf(value) !== Array.prototype
    )
      return null;
    const keys = Reflect.ownKeys(value);
    if (
      keys.length !== length + 1 ||
      !keys.includes("length") ||
      Array.from({ length }, (_, index) => String(index)).some(
        key => !keys.includes(key)
      )
    )
      return null;
    const lengthDescriptor = Object.getOwnPropertyDescriptor(value, "length");
    if (
      lengthDescriptor === undefined ||
      !("value" in lengthDescriptor) ||
      lengthDescriptor.value !== length
    )
      return null;
    const snapshot: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (
        descriptor === undefined ||
        !descriptor.enumerable ||
        !("value" in descriptor)
      )
        return null;
      snapshot.push(descriptor.value);
    }
    return snapshot;
  } catch {
    return null;
  }
}

function isJsonArray(value: JsonValue): value is JsonArray {
  return Array.isArray(value);
}

function isJsonObject(value: JsonValue): value is JsonObject {
  return value !== null && typeof value === "object" && !isJsonArray(value);
}
function approvalMatches(
  approval: RulesApprovalEntry,
  expected: FirstPartyApprovalMetadata
): boolean {
  const schemaKeys = Object.keys(
    expected.schemas
  ) as readonly (keyof RulesApprovalEntry["schemas"])[];
  return (
    approval.rulesContract === expected.rulesContract &&
    approval.apiVersion === expected.apiVersion &&
    approval.coreSemanticsVersion === expected.coreSemanticsVersion &&
    approval.implementationId === expected.implementationId &&
    approval.implementationDigest === expected.implementationDigest &&
    exact(approval.schemas, schemaKeys) &&
    schemaKeys.every(key => approval.schemas[key] === expected.schemas[key])
  );
}

function validateApproval(
  gameId: string,
  approval: RulesApprovalEntry,
  expected: FirstPartyApprovalMetadata
): void {
  if (!approvalMatches(approval, expected))
    throw new FirstPartyGameValidationError(
      "approval",
      `Record approval does not match the pinned ${gameId} implementation`
    );
}

function verifiedImplementationDigest(value: string): Sha256Digest {
  if (!/^sha256:[0-9a-f]{64}$/.test(value)) {
    throw new TypeError("First-party implementation digest is malformed");
  }
  const digest = value as Sha256Digest;
  return digest;
}
function definitionFailure(gameId: string): never {
  throw new FirstPartyGameValidationError(
    "definitions",
    `Pinned ${gameId} definitions are not supported by the approved implementation`
  );
}

const diskApproval: FirstPartyApprovalMetadata = Object.freeze({
  rulesContract: "@meshwork/rules-disk-flipping/v1",
  apiVersion: 1,
  coreSemanticsVersion: 2,
  implementationId: DISK_FLIPPING_APPROVAL.implementationId,
  implementationDigest: verifiedImplementationDigest(
    DISK_FLIPPING_APPROVAL.implementationDigest
  ),
  schemas: Object.freeze({
    command: DISK_FLIPPING_APPROVAL.schemas.command,
    config: "schema:meshwork.rules.disk-flipping.config:v1",
    state: DISK_FLIPPING_APPROVAL.schemas.state,
    event: DISK_FLIPPING_APPROVAL.schemas.event
  })
});

const fallingApproval: FirstPartyApprovalMetadata = Object.freeze({
  rulesContract: "@meshwork/rules-falling-blocks/v1",
  apiVersion: 1,
  coreSemanticsVersion: 2,
  implementationId: FALLING_BLOCKS_APPROVAL.implementationId,
  implementationDigest: verifiedImplementationDigest(
    FALLING_BLOCKS_APPROVAL.implementationDigest
  ),
  schemas: Object.freeze({
    command: FALLING_BLOCKS_APPROVAL.schemas.command,
    config: "schema:meshwork.rules.falling-blocks.config:v1",
    state: FALLING_BLOCKS_APPROVAL.schemas.state,
    event: FALLING_BLOCKS_APPROVAL.schemas.event,
    schedulerPayload: FALLING_BLOCKS_APPROVAL.schemas.schedulerPayload
  })
});
const fallingV2Approval: FirstPartyApprovalMetadata = Object.freeze({
  rulesContract: FALLING_BLOCKS_V2_RULES_CONTRACT,
  apiVersion: 1,
  coreSemanticsVersion: 2,
  implementationId: FALLING_BLOCKS_V2_APPROVAL.implementationId,
  implementationDigest: verifiedImplementationDigest(
    FALLING_BLOCKS_V2_APPROVAL.implementationDigest
  ),
  schemas: Object.freeze({
    command: FALLING_BLOCKS_V2_APPROVAL.schemas.command,
    config: "schema:meshwork.rules.falling-blocks.config:v2",
    state: FALLING_BLOCKS_V2_APPROVAL.schemas.state,
    event: FALLING_BLOCKS_V2_APPROVAL.schemas.event,
    schedulerPayload: FALLING_BLOCKS_V2_APPROVAL.schemas.schedulerPayload
  })
});
const microApproval: FirstPartyApprovalMetadata = Object.freeze({
  rulesContract: MICRO_TACTICS_RULES_CONTRACT,
  apiVersion: 1,
  coreSemanticsVersion: 2,
  implementationId: MICRO_TACTICS_APPROVAL.implementationId,
  implementationDigest: verifiedImplementationDigest(
    MICRO_TACTICS_APPROVAL.implementationDigest
  ),
  schemas: Object.freeze({
    command: MICRO_TACTICS_APPROVAL.schemas.command,
    config: "schema:meshwork.rules.micro-tactics.config:v1",
    state: MICRO_TACTICS_APPROVAL.schemas.state,
    event: MICRO_TACTICS_APPROVAL.schemas.event
  })
});
const matchThreeApproval: FirstPartyApprovalMetadata = Object.freeze({
  rulesContract: MATCH_THREE_RULES_CONTRACT,
  apiVersion: 1,
  coreSemanticsVersion: 2,
  implementationId: MATCH_THREE_APPROVAL.implementationId,
  implementationDigest: verifiedImplementationDigest(
    MATCH_THREE_APPROVAL.implementationDigest
  ),
  schemas: Object.freeze({
    command: MATCH_THREE_APPROVAL.schemas.command,
    config: "schema:meshwork.rules.match-three.config:v1",
    state: MATCH_THREE_APPROVAL.schemas.state,
    event: MATCH_THREE_APPROVAL.schemas.event
  })
});
const capsuleVirusApproval: FirstPartyApprovalMetadata = Object.freeze({
  rulesContract: CAPSULE_VIRUS_RULES_CONTRACT,
  apiVersion: 1,
  coreSemanticsVersion: 2,
  implementationId: CAPSULE_VIRUS_APPROVAL.implementationId,
  implementationDigest: verifiedImplementationDigest(
    CAPSULE_VIRUS_APPROVAL.implementationDigest
  ),
  schemas: Object.freeze({
    command: CAPSULE_VIRUS_APPROVAL.schemas.command,
    config: "schema:meshwork.rules.capsule-virus.config:v1",
    state: CAPSULE_VIRUS_APPROVAL.schemas.state,
    event: CAPSULE_VIRUS_APPROVAL.schemas.event,
    schedulerPayload: CAPSULE_VIRUS_APPROVAL.schemas.schedulerPayload
  })
});

const diskFlipping: FirstPartyGameEntry = Object.freeze({
  gameId: "disk-flipping",
  rulesContract: diskApproval.rulesContract,
  configSchema: diskApproval.schemas.config,
  topology: "square",
  approval: diskApproval,
  validateApproval(approval: RulesApprovalEntry): void {
    validateApproval("disk-flipping", approval, diskApproval);
  },
  validateDefinitions(definitions: TrustedGameDefinitions): void {
    const config = isJsonObject(definitions.gameConfig)
      ? definitions.gameConfig
      : null;
    const defaults = isJsonObject(definitions.rulesDefaults)
      ? definitions.rulesDefaults
      : null;
    const configKeys = ["schemaVersion", "mode", "players"];
    if (config?.defaultResourcePackage !== undefined)
      configKeys.push("defaultResourcePackage");
    const configValid =
      config !== null &&
      exact(config, configKeys) &&
      config.schemaVersion === 1 &&
      (config.defaultResourcePackage === undefined ||
        typeof config.defaultResourcePackage === "string") &&
      config.mode === "local-two-player" &&
      Array.isArray(config.players) &&
      config.players.length === 2 &&
      config.players[0] === "dark" &&
      config.players[1] === "light";
    const defaultsValid =
      defaults !== null &&
      exact(defaults, ["schemaVersion", "boardSize", "startingPlayer"]) &&
      defaults.schemaVersion === 1 &&
      defaults.boardSize === 8 &&
      defaults.startingPlayer === "dark";
    if (!configValid || !defaultsValid) definitionFailure("disk-flipping");
  },
  validateResourceTheme(value: JsonValue | null): void {
    if (value === null) return;
    try {
      parseMeshworkResourceTheme(value);
    } catch {
      throw new FirstPartyGameValidationError(
        "resource",
        "Invalid disk-flipping resource theme"
      );
    }
  },
  validateCommand(value: JsonValue): void {
    const command = isJsonObject(value) ? value : null;
    const valid =
      command?.schemaVersion === 1 &&
      command.kind === "place" &&
      exact(command, ["schemaVersion", "kind", "player", "x", "y"]) &&
      (command.player === "dark" || command.player === "light") &&
      typeof command.x === "number" &&
      Number.isInteger(command.x) &&
      command.x >= 0 &&
      command.x < 8 &&
      typeof command.y === "number" &&
      Number.isInteger(command.y) &&
      command.y >= 0 &&
      command.y < 8;
    if (!valid)
      throw new FirstPartyGameValidationError(
        "command",
        "Invalid disk-flipping command payload"
      );
  },
  createTrustedSession(
    initialSeed: number,
    _definitions: TrustedGameDefinitions
  ): TrustedFirstPartySession {
    return createSession({
      initialState: createInitialDiskFlippingState(),
      rng: createRngState(initialSeed),
      rules: resolveDiskFlippingRules(DISK_FLIPPING_APPROVAL)
    }) as unknown as TrustedFirstPartySession;
  }
});

const fallingBlocksLegacy: FirstPartyGameEntry = Object.freeze({
  gameId: "falling-blocks",
  rulesContract: fallingApproval.rulesContract,
  configSchema: fallingApproval.schemas.config,
  topology: "square",
  approval: fallingApproval,
  validateApproval(approval: RulesApprovalEntry): void {
    validateApproval("falling-blocks", approval, fallingApproval);
  },
  validateDefinitions(definitions: TrustedGameDefinitions): void {
    const config = isJsonObject(definitions.gameConfig)
      ? definitions.gameConfig
      : null;
    const defaults = isJsonObject(definitions.rulesDefaults)
      ? definitions.rulesDefaults
      : null;
    const configKeys = ["schemaVersion", "mode", "players"];
    if (config?.defaultResourcePackage !== undefined)
      configKeys.push("defaultResourcePackage");
    const boardCandidate = defaults?.board ?? null;
    const board = isJsonObject(boardCandidate) ? boardCandidate : null;
    const pieces = defaults?.pieces;
    const configValid =
      config !== null &&
      exact(config, configKeys) &&
      config.schemaVersion === 1 &&
      (config.defaultResourcePackage === undefined ||
        typeof config.defaultResourcePackage === "string") &&
      config.mode === "local-single-player" &&
      Array.isArray(config.players) &&
      config.players.length === 1 &&
      config.players[0] === "player";
    const defaultsValid =
      defaults !== null &&
      exact(defaults, [
        "schemaVersion",
        "board",
        "gravityIntervalTicks",
        "lockDelayTicks",
        "pieces"
      ]) &&
      defaults.schemaVersion === 1 &&
      board !== null &&
      exact(board, ["width", "height"]) &&
      board.width === 10 &&
      board.height === 20 &&
      defaults.gravityIntervalTicks === 1 &&
      defaults.lockDelayTicks === 2 &&
      Array.isArray(pieces) &&
      pieces.length === 7 &&
      ["i", "j", "l", "o", "s", "t", "z"].every(
        (piece, index) => pieces[index] === piece
      );
    if (!configValid || !defaultsValid) definitionFailure("falling-blocks");
  },
  validateResourceTheme(value: JsonValue | null): void {
    if (value === null) return;
    try {
      parseMeshworkResourceTheme(value);
    } catch {
      throw new FirstPartyGameValidationError(
        "resource",
        "Invalid falling-blocks resource theme"
      );
    }
  },
  validateCommand(value: JsonValue): void {
    const command = isJsonObject(value) ? value : null;
    let valid = false;
    if (command?.schemaVersion === 1) {
      if (command.kind === "move")
        valid =
          exact(command, ["schemaVersion", "kind", "deltaX"]) &&
          (command.deltaX === -1 || command.deltaX === 1);
      else if (command.kind === "rotate")
        valid =
          exact(command, ["schemaVersion", "kind", "direction"]) &&
          (command.direction === "clockwise" ||
            command.direction === "counterclockwise");
      else if (command.kind === "soft-drop" || command.kind === "hard-drop")
        valid = exact(command, ["schemaVersion", "kind"]);
    }
    if (!valid)
      throw new FirstPartyGameValidationError(
        "command",
        "Invalid falling-blocks command payload"
      );
  },
  createTrustedSession(
    initialSeed: number,
    _definitions: TrustedGameDefinitions
  ): TrustedFirstPartySession {
    return createSession({
      initialState: createInitialFallingBlocksState(),
      rng: createRngState(initialSeed),
      scheduler: createInitialFallingBlocksScheduler(),
      rules: resolveFallingBlocksRules(FALLING_BLOCKS_APPROVAL)
    }) as unknown as TrustedFirstPartySession;
  }
});
const fallingBlocks: FirstPartyGameEntry = Object.freeze({
  ...fallingBlocksLegacy,
  rulesContract: fallingV2Approval.rulesContract,
  configSchema: fallingV2Approval.schemas.config,
  approval: fallingV2Approval,
  validateApproval(approval: RulesApprovalEntry): void {
    validateApproval("falling-blocks", approval, fallingV2Approval);
  },
  validateDefinitions(definitions: TrustedGameDefinitions): void {
    const config = isJsonObject(definitions.gameConfig)
      ? definitions.gameConfig
      : null;
    const configKeys = [
      "schemaVersion",
      "mode",
      "players",
      "defaultResourcePackage"
    ];
    if (
      config === null ||
      !exact(config, configKeys) ||
      config.schemaVersion !== 2 ||
      config.mode !== "local-single-player" ||
      !Array.isArray(config.players) ||
      config.players.length !== 1 ||
      config.players[0] !== "player" ||
      config.defaultResourcePackage !== "@meshwork/resources-plain" ||
      canonicalSerialize(definitions.rulesDefaults) !==
        canonicalSerialize(FALLING_BLOCKS_V2_DEFAULT_CONFIG)
    )
      definitionFailure("falling-blocks");
  },
  validateCommand(value: JsonValue): void {
    if (!isFallingBlocksV2Command(value))
      throw new FirstPartyGameValidationError(
        "command",
        "Invalid falling-blocks v2 command payload"
      );
  },
  createTrustedSession(
    initialSeed: number,
    definitions: TrustedGameDefinitions
  ): TrustedFirstPartySession {
    this.validateDefinitions(definitions);
    return createSession({
      initialState: createInitialFallingBlocksV2State(),
      rng: createRngState(initialSeed),
      scheduler: createInitialFallingBlocksV2Scheduler(),
      rules: resolveFallingBlocksV2Rules(FALLING_BLOCKS_V2_APPROVAL)
    }) as unknown as TrustedFirstPartySession;
  }
});
const microTactics: FirstPartyGameEntry = Object.freeze({
  gameId: "micro-tactics",
  rulesContract: microApproval.rulesContract,
  configSchema: microApproval.schemas.config,
  topology: "hex",
  approval: microApproval,
  validateApproval(approval: RulesApprovalEntry): void {
    validateApproval("micro-tactics", approval, microApproval);
  },
  validateDefinitions(definitions: TrustedGameDefinitions): void {
    const config = isJsonObject(definitions.gameConfig)
      ? definitions.gameConfig
      : null;
    const configValid =
      config !== null &&
      exact(config, [
        "schemaVersion",
        "mode",
        "players",
        "defaultResourcePackage"
      ]) &&
      config.schemaVersion === 1 &&
      config.mode === "local-two-player" &&
      Array.isArray(config.players) &&
      config.players.length === 2 &&
      config.players[0] === "alpha" &&
      config.players[1] === "beta" &&
      config.defaultResourcePackage === "@meshwork/resources-plain";
    try {
      validateMicroTacticsConfig(
        definitions.rulesDefaults as MicroTacticsConfig
      );
      if (
        canonicalSerialize(definitions.rulesDefaults) !==
        canonicalSerialize(MICRO_TACTICS_RULES_DEFAULTS)
      )
        definitionFailure("micro-tactics");
    } catch {
      definitionFailure("micro-tactics");
    }
    if (!configValid) definitionFailure("micro-tactics");
  },
  validateResourceTheme(value: JsonValue | null): void {
    try {
      requireMicroTacticsTheme(parseMeshworkResourceTheme(value as JsonValue));
    } catch {
      throw new FirstPartyGameValidationError(
        "resource",
        "Invalid micro-tactics resource theme"
      );
    }
  },
  validateCommand(value: JsonValue): void {
    try {
      validateMicroTacticsCommand(value);
    } catch {
      throw new FirstPartyGameValidationError(
        "command",
        "Invalid micro-tactics command payload"
      );
    }
  },
  createTrustedSession(
    initialSeed: number,
    definitions: TrustedGameDefinitions
  ): TrustedFirstPartySession {
    this.validateDefinitions(definitions);
    const config = definitions.rulesDefaults as MicroTacticsConfig;
    return createSession({
      initialState: createInitialMicroTacticsState(config),
      rng: createRngState(initialSeed),
      rules: resolveApprovedMicroTacticsRules(MICRO_TACTICS_APPROVAL)
    }) as unknown as TrustedFirstPartySession;
  }
});
const matchThree: FirstPartyGameEntry = Object.freeze({
  gameId: "match-three",
  rulesContract: matchThreeApproval.rulesContract,
  configSchema: matchThreeApproval.schemas.config,
  topology: "square",
  approval: matchThreeApproval,
  validateApproval(approval: RulesApprovalEntry): void {
    validateApproval("match-three", approval, matchThreeApproval);
  },
  validateDefinitions(definitions: TrustedGameDefinitions): void {
    const config = snapshotExactDataObject(definitions.gameConfig, [
      "schemaVersion",
      "mode",
      "players",
      "defaultResourcePackage"
    ]);
    const players = snapshotExactArray(config?.players, 1);
    const configValid =
      config !== null &&
      config.schemaVersion === 1 &&
      config.mode === "local-single-player" &&
      players !== null &&
      players[0] === "player" &&
      config.defaultResourcePackage === "@meshwork/resources-plain";
    try {
      validateMatchThreeConfig(definitions.rulesDefaults);
      if (
        canonicalSerialize(definitions.rulesDefaults) !==
        canonicalSerialize(MATCH_THREE_DEFAULT_CONFIG)
      )
        definitionFailure("match-three");
    } catch {
      definitionFailure("match-three");
    }
    if (!configValid) definitionFailure("match-three");
  },
  validateResourceTheme(value: JsonValue | null): void {
    try {
      requireMatchThreeTheme(parseMeshworkResourceTheme(value as JsonValue));
    } catch {
      throw new FirstPartyGameValidationError(
        "resource",
        "Invalid match-three resource theme"
      );
    }
  },
  validateCommand(value: JsonValue): void {
    try {
      validateMatchThreeCommand(value);
    } catch {
      throw new FirstPartyGameValidationError(
        "command",
        "Invalid match-three command payload"
      );
    }
  },
  createTrustedSession(
    initialSeed: number,
    definitions: TrustedGameDefinitions
  ): TrustedFirstPartySession {
    this.validateDefinitions(definitions);
    const config = definitions.rulesDefaults as MatchThreeConfig;
    return createSession({
      initialState: createInitialMatchThreeState(config),
      rng: createRngState(initialSeed),
      rules: resolveApprovedMatchThreeRules(MATCH_THREE_APPROVAL)
    }) as unknown as TrustedFirstPartySession;
  }
});
const capsuleVirus: FirstPartyGameEntry = Object.freeze({
  gameId: "capsule-virus",
  rulesContract: capsuleVirusApproval.rulesContract,
  configSchema: capsuleVirusApproval.schemas.config,
  topology: "square",
  approval: capsuleVirusApproval,
  validateApproval(approval: RulesApprovalEntry): void {
    validateApproval("capsule-virus", approval, capsuleVirusApproval);
  },
  validateDefinitions(definitions: TrustedGameDefinitions): void {
    const config = snapshotExactDataObject(definitions.gameConfig, [
      "schemaVersion",
      "mode",
      "players",
      "defaultResourcePackage"
    ]);
    const players = snapshotExactArray(config?.players, 1);
    const configValid =
      config !== null &&
      config.schemaVersion === 1 &&
      config.mode === "local-single-player" &&
      players !== null &&
      players[0] === "player" &&
      config.defaultResourcePackage === "@meshwork/resources-plain";
    try {
      validateCapsuleVirusConfig(definitions.rulesDefaults);
      if (
        canonicalSerialize(definitions.rulesDefaults) !==
        canonicalSerialize(CAPSULE_VIRUS_DEFAULT_CONFIG)
      )
        definitionFailure("capsule-virus");
    } catch {
      definitionFailure("capsule-virus");
    }
    if (!configValid) definitionFailure("capsule-virus");
  },
  validateResourceTheme(value: JsonValue | null): void {
    try {
      requireCapsuleVirusTheme(parseMeshworkResourceTheme(value as JsonValue));
    } catch {
      throw new FirstPartyGameValidationError(
        "resource",
        "Invalid capsule-virus resource theme"
      );
    }
  },
  validateCommand(value: JsonValue): void {
    try {
      validateCapsuleVirusCommand(value);
    } catch {
      throw new FirstPartyGameValidationError(
        "command",
        "Invalid capsule-virus command payload"
      );
    }
  },
  createTrustedSession(
    initialSeed: number,
    definitions: TrustedGameDefinitions
  ): TrustedFirstPartySession {
    this.validateDefinitions(definitions);
    const config = definitions.rulesDefaults as CapsuleVirusConfig;
    return createSession({
      initialState: createInitialCapsuleVirusState(config),
      rng: createRngState(initialSeed),
      scheduler: createInitialCapsuleVirusScheduler(),
      rules: resolveApprovedCapsuleVirusRules(CAPSULE_VIRUS_APPROVAL)
    }) as unknown as TrustedFirstPartySession;
  }
});

export const FIRST_PARTY_GAMES: readonly FirstPartyGameEntry[] = Object.freeze([
  diskFlipping,
  fallingBlocks,
  microTactics,
  matchThree,
  capsuleVirus
]);

export const FIRST_PARTY_GAME_IMPLEMENTATIONS: readonly FirstPartyGameEntry[] =
  Object.freeze([...FIRST_PARTY_GAMES, fallingBlocksLegacy]);

export function findFirstPartyGame(
  gameId: string
): FirstPartyGameEntry | undefined {
  return FIRST_PARTY_GAMES.find(entry => entry.gameId === gameId);
}

export function findFirstPartyGameByImplementation(
  rulesContract: string,
  implementationId: string
): FirstPartyGameEntry | undefined {
  return FIRST_PARTY_GAME_IMPLEMENTATIONS.find(
    entry =>
      entry.rulesContract === rulesContract &&
      entry.approval.implementationId === implementationId
  );
}

export function findFirstPartyGameImplementation(
  gameId: string,
  rulesContract: string,
  implementationId: string
): FirstPartyGameEntry | undefined {
  return FIRST_PARTY_GAME_IMPLEMENTATIONS.find(
    entry =>
      entry.gameId === gameId &&
      entry.rulesContract === rulesContract &&
      entry.approval.implementationId === implementationId
  );
}
