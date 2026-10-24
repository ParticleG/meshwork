import type { JsonValue } from "@meshwork/core";

const PIECE_KEYS = [
  "bar",
  "square",
  "tee",
  "skew-left",
  "skew-right",
  "hook-left",
  "hook-right"
] as const;
const MICRO_TACTICS_KEYS = [
  "background",
  "grid",
  "plainTerrain",
  "roughTerrain",
  "wallTerrain",
  "playerOneUnit",
  "playerTwoUnit",
  "selection",
  "movement",
  "attack",
  "defeated"
] as const;
const MATCH_THREE_KEYS = [
  "background",
  "grid",
  "focus",
  "selection",
  "clear",
  "shuffle",
  "pieces"
] as const;
const MATCH_THREE_PIECE_KEYS = [
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple"
] as const;
const CAPSULE_VIRUS_KEYS = [
  "background",
  "grid",
  "focus",
  "link",
  "virus",
  "clear",
  "gravity",
  "pieces"
] as const;
const CAPSULE_VIRUS_PIECE_KEYS = ["red", "yellow", "blue"] as const;

export type MeshworkResourceColor = `#${string}`;

type DiskFlippingPalette = Readonly<{
  board: MeshworkResourceColor;
  grid: MeshworkResourceColor;
  darkDisk: MeshworkResourceColor;
  lightDisk: MeshworkResourceColor;
  legalMove: MeshworkResourceColor;
}>;
type FallingBlocksPalette = Readonly<{
  background: MeshworkResourceColor;
  grid: MeshworkResourceColor;
  ghost: MeshworkResourceColor;
  pieces: Readonly<Record<(typeof PIECE_KEYS)[number], MeshworkResourceColor>>;
}>;
type MicroTacticsPalette = Readonly<
  Record<(typeof MICRO_TACTICS_KEYS)[number], MeshworkResourceColor>
>;
export type MatchThreePalette = Readonly<{
  background: MeshworkResourceColor;
  grid: MeshworkResourceColor;
  focus: MeshworkResourceColor;
  selection: MeshworkResourceColor;
  clear: MeshworkResourceColor;
  shuffle: MeshworkResourceColor;
  pieces: Readonly<
    Record<(typeof MATCH_THREE_PIECE_KEYS)[number], MeshworkResourceColor>
  >;
}>;
export type CapsuleVirusPalette = Readonly<{
  background: MeshworkResourceColor;
  grid: MeshworkResourceColor;
  focus: MeshworkResourceColor;
  link: MeshworkResourceColor;
  virus: MeshworkResourceColor;
  clear: MeshworkResourceColor;
  gravity: MeshworkResourceColor;
  pieces: Readonly<
    Record<(typeof CAPSULE_VIRUS_PIECE_KEYS)[number], MeshworkResourceColor>
  >;
}>;

interface MeshworkSharedPalettes {
  readonly diskFlipping: DiskFlippingPalette;
  readonly fallingBlocks: FallingBlocksPalette;
}
export interface MeshworkResourceThemeV1 {
  readonly schemaVersion: 1;
  readonly palettes: MeshworkSharedPalettes;
}
export interface MeshworkResourceThemeV2 {
  readonly schemaVersion: 2;
  readonly palettes: MeshworkSharedPalettes & {
    readonly microTactics: MicroTacticsPalette;
  };
}
export interface MeshworkResourceThemeV3 {
  readonly schemaVersion: 3;
  readonly palettes: MeshworkSharedPalettes & {
    readonly microTactics: MicroTacticsPalette;
    readonly matchThree: MatchThreePalette;
  };
}
export interface MeshworkResourceThemeV4 {
  readonly schemaVersion: 4;
  readonly palettes: MeshworkResourceThemeV3["palettes"] & {
    readonly capsuleVirus: CapsuleVirusPalette;
  };
}
export type MeshworkResourceTheme =
  | MeshworkResourceThemeV1
  | MeshworkResourceThemeV2
  | MeshworkResourceThemeV3
  | MeshworkResourceThemeV4;
export type MeshworkResourceThemeWithMicro =
  | MeshworkResourceThemeV2
  | MeshworkResourceThemeV3
  | MeshworkResourceThemeV4;
export type MeshworkResourceThemeWithMatch =
  | MeshworkResourceThemeV3
  | MeshworkResourceThemeV4;

const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

type DataSnapshot = Readonly<Record<string, unknown>>;
function exactSnapshot(
  value: unknown,
  expected: readonly string[]
): DataSnapshot | null {
  try {
    if (value === null || typeof value !== "object" || Array.isArray(value))
      return null;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return null;
    const keys = Reflect.ownKeys(value);
    if (
      keys.length !== expected.length ||
      keys.some(key => typeof key !== "string") ||
      expected.some(key => !keys.includes(key))
    )
      return null;
    const snapshot: Record<string, unknown> = Object.create(null);
    for (const key of expected) {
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
function color(value: unknown): MeshworkResourceColor | null {
  return typeof value === "string" && COLOR_PATTERN.test(value)
    ? (value as MeshworkResourceColor)
    : null;
}
function colorRecord(
  value: unknown,
  keys: readonly string[]
): Readonly<Record<string, MeshworkResourceColor>> | null {
  const source = exactSnapshot(value, keys);
  if (!source) return null;
  const result: Record<string, MeshworkResourceColor> = {};
  for (const key of keys) {
    const parsed = color(source[key]);
    if (!parsed) return null;
    result[key] = parsed;
  }
  return Object.freeze(result);
}
function sharedPalettes(value: DataSnapshot): MeshworkSharedPalettes | null {
  const disk = colorRecord(value.diskFlipping, [
    "board",
    "grid",
    "darkDisk",
    "lightDisk",
    "legalMove"
  ]) as DiskFlippingPalette | null;
  const fallingSource = exactSnapshot(value.fallingBlocks, [
    "background",
    "grid",
    "ghost",
    "pieces"
  ]);
  if (!disk || !fallingSource) return null;
  const background = color(fallingSource.background);
  const grid = color(fallingSource.grid);
  const ghost = color(fallingSource.ghost);
  const pieces = colorRecord(fallingSource.pieces, PIECE_KEYS) as
    | FallingBlocksPalette["pieces"]
    | null;
  if (!background || !grid || !ghost || !pieces) return null;
  return Object.freeze({
    diskFlipping: disk,
    fallingBlocks: Object.freeze({ background, grid, ghost, pieces })
  });
}
function parseSnapshot(value: unknown): MeshworkResourceTheme | null {
  const root = exactSnapshot(value, ["schemaVersion", "palettes"]);
  if (!root) return null;
  if (root.schemaVersion === 1) {
    const palettes = exactSnapshot(root.palettes, [
      "diskFlipping",
      "fallingBlocks"
    ]);
    const shared = palettes ? sharedPalettes(palettes) : null;
    return shared
      ? Object.freeze({ schemaVersion: 1, palettes: shared })
      : null;
  }
  if (root.schemaVersion === 2) {
    const palettes = exactSnapshot(root.palettes, [
      "diskFlipping",
      "fallingBlocks",
      "microTactics"
    ]);
    const shared = palettes ? sharedPalettes(palettes) : null;
    const microTactics = palettes
      ? (colorRecord(
          palettes.microTactics,
          MICRO_TACTICS_KEYS
        ) as MicroTacticsPalette | null)
      : null;
    return shared && microTactics
      ? Object.freeze({
          schemaVersion: 2,
          palettes: Object.freeze({ ...shared, microTactics })
        })
      : null;
  }
  if (root.schemaVersion !== 3 && root.schemaVersion !== 4) return null;
  const paletteKeys = [
    "diskFlipping",
    "fallingBlocks",
    "microTactics",
    "matchThree",
    ...(root.schemaVersion === 4 ? ["capsuleVirus"] : [])
  ];
  const palettes = exactSnapshot(root.palettes, paletteKeys);
  const shared = palettes ? sharedPalettes(palettes) : null;
  const microTactics = palettes
    ? (colorRecord(
        palettes.microTactics,
        MICRO_TACTICS_KEYS
      ) as MicroTacticsPalette | null)
    : null;
  const matchSource = palettes
    ? exactSnapshot(palettes.matchThree, MATCH_THREE_KEYS)
    : null;
  const matchPieces = matchSource
    ? (colorRecord(matchSource.pieces, MATCH_THREE_PIECE_KEYS) as
        | MatchThreePalette["pieces"]
        | null)
    : null;
  const matchBackground = color(matchSource?.background);
  const matchGrid = color(matchSource?.grid);
  const matchFocus = color(matchSource?.focus);
  const matchSelection = color(matchSource?.selection);
  const matchClear = color(matchSource?.clear);
  const matchShuffle = color(matchSource?.shuffle);
  if (
    !shared ||
    !microTactics ||
    !matchPieces ||
    !matchBackground ||
    !matchGrid ||
    !matchFocus ||
    !matchSelection ||
    !matchClear ||
    !matchShuffle
  )
    return null;
  const matchThree: MatchThreePalette = Object.freeze({
    background: matchBackground,
    grid: matchGrid,
    focus: matchFocus,
    selection: matchSelection,
    clear: matchClear,
    shuffle: matchShuffle,
    pieces: matchPieces
  });
  const inherited = Object.freeze({ ...shared, microTactics, matchThree });
  if (root.schemaVersion === 3)
    return Object.freeze({ schemaVersion: 3, palettes: inherited });
  const capsuleSource = exactSnapshot(
    palettes?.capsuleVirus,
    CAPSULE_VIRUS_KEYS
  );
  const capsulePieces = capsuleSource
    ? (colorRecord(capsuleSource.pieces, CAPSULE_VIRUS_PIECE_KEYS) as
        | CapsuleVirusPalette["pieces"]
        | null)
    : null;
  const capsuleBackground = color(capsuleSource?.background);
  const capsuleGrid = color(capsuleSource?.grid);
  const capsuleFocus = color(capsuleSource?.focus);
  const link = color(capsuleSource?.link);
  const virus = color(capsuleSource?.virus);
  const capsuleClear = color(capsuleSource?.clear);
  const gravity = color(capsuleSource?.gravity);
  if (
    !capsulePieces ||
    !capsuleBackground ||
    !capsuleGrid ||
    !capsuleFocus ||
    !link ||
    !virus ||
    !capsuleClear ||
    !gravity
  )
    return null;
  const capsuleVirus: CapsuleVirusPalette = Object.freeze({
    background: capsuleBackground,
    grid: capsuleGrid,
    focus: capsuleFocus,
    link,
    virus,
    clear: capsuleClear,
    gravity,
    pieces: capsulePieces
  });
  return Object.freeze({
    schemaVersion: 4,
    palettes: Object.freeze({ ...inherited, capsuleVirus })
  });
}

export function isMeshworkResourceTheme(
  value: JsonValue
): value is JsonValue & MeshworkResourceTheme {
  return parseSnapshot(value) !== null;
}
export function parseMeshworkResourceTheme(
  value: JsonValue
): MeshworkResourceTheme {
  const parsed = parseSnapshot(value);
  if (!parsed) throw new TypeError("Invalid Meshwork resource theme");
  return parsed;
}
export function requireMicroTacticsTheme(
  theme: MeshworkResourceTheme
): MeshworkResourceThemeWithMicro {
  if (
    theme.schemaVersion !== 2 &&
    theme.schemaVersion !== 3 &&
    theme.schemaVersion !== 4
  )
    throw new TypeError(
      "Micro-tactics requires resource theme schema v2 or later"
    );
  return theme;
}
export function requireMatchThreeTheme(
  theme: MeshworkResourceTheme
): MeshworkResourceThemeWithMatch {
  if (theme.schemaVersion !== 3 && theme.schemaVersion !== 4)
    throw new TypeError(
      "Match-three requires resource theme schema v3 or later"
    );
  return theme;
}
export function requireCapsuleVirusTheme(
  theme: MeshworkResourceTheme
): MeshworkResourceThemeV4 {
  if (theme.schemaVersion !== 4)
    throw new TypeError("Capsule/Virus requires resource theme schema v4");
  return theme;
}

export const DEFAULT_MESHWORK_RESOURCE_THEME: MeshworkResourceTheme =
  parseMeshworkResourceTheme({
    schemaVersion: 1,
    palettes: {
      diskFlipping: {
        board: "#176b48",
        grid: "#0b3323",
        darkDisk: "#15191d",
        lightDisk: "#f3efe2",
        legalMove: "#ffd166"
      },
      fallingBlocks: {
        background: "#111726",
        grid: "#283148",
        ghost: "#ffffff",
        pieces: {
          bar: "#54d7e8",
          square: "#f5cf45",
          tee: "#b978e8",
          "skew-left": "#69d66f",
          "skew-right": "#ef6461",
          "hook-left": "#5f83e8",
          "hook-right": "#ee9848"
        }
      }
    }
  });
