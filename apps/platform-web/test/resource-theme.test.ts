import { describe, expect, test } from "bun:test";
import type { JsonValue } from "@meshwork/core";
import {
  isMeshworkResourceTheme,
  parseMeshworkResourceTheme,
  requireCapsuleVirusTheme,
  requireMatchThreeTheme,
  requireMicroTacticsTheme
} from "../src/renderer/pixi";

const plainTheme = {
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

const contrastTheme = {
  schemaVersion: 1,
  palettes: {
    diskFlipping: {
      board: "#005a46",
      grid: "#FFFFFF",
      darkDisk: "#000000",
      lightDisk: "#ffffff",
      legalMove: "#FFE600"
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

const microTheme = {
  schemaVersion: 2,
  palettes: {
    ...plainTheme.palettes,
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

const matchTheme = {
  schemaVersion: 3,
  palettes: {
    ...microTheme.palettes,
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

const capsuleVirusTheme = {
  schemaVersion: 4,
  palettes: {
    ...matchTheme.palettes,
    capsuleVirus: {
      background: "#111827",
      grid: "#374151",
      focus: "#f9fafb",
      link: "#d1d5db",
      virus: "#111111",
      clear: "#ffffff",
      gravity: "#60a5fa",
      pieces: {
        red: "#ef4444",
        yellow: "#facc15",
        blue: "#3b82f6"
      }
    }
  }
} as const;

function json(value: unknown): JsonValue {
  return value as JsonValue;
}

describe("Meshwork resource themes", () => {
  test.each([plainTheme, contrastTheme])(
    "accepts, copies, and deeply freezes a bundled-shape theme",
    source => {
      expect(isMeshworkResourceTheme(json(source))).toBe(true);
      const parsed = parseMeshworkResourceTheme(json(source));
      expect(parsed).toEqual(source);
      expect(parsed).not.toBe(source);
      expect(Object.isFrozen(parsed)).toBe(true);
      expect(Object.isFrozen(parsed.palettes)).toBe(true);
      expect(Object.isFrozen(parsed.palettes.diskFlipping)).toBe(true);
      expect(Object.isFrozen(parsed.palettes.fallingBlocks.pieces)).toBe(true);
    }
  );

  test("accepts and strictly narrows schema v2 Micro themes", () => {
    const parsed = parseMeshworkResourceTheme(json(microTheme));
    expect(parsed).toEqual(microTheme);
    const required = requireMicroTacticsTheme(parsed);
    expect(required.schemaVersion).toBe(2);
    expect(Object.isFrozen(required.palettes.microTactics)).toBe(true);
    expect(() =>
      requireMicroTacticsTheme(parseMeshworkResourceTheme(json(plainTheme)))
    ).toThrow("requires resource theme schema v2");
  });

  test("accepts, copies, and deeply freezes strict schema v3 Match themes", () => {
    const parsed = parseMeshworkResourceTheme(json(matchTheme));
    expect(parsed).toEqual(matchTheme);
    const required = requireMatchThreeTheme(parsed);
    expect(required.schemaVersion).toBe(3);
    expect(Object.isFrozen(required.palettes.matchThree)).toBe(true);
    expect(Object.isFrozen(required.palettes.matchThree.pieces)).toBe(true);
    expect(requireMicroTacticsTheme(required)).toBe(required);
    expect(() =>
      requireMatchThreeTheme(parseMeshworkResourceTheme(json(microTheme)))
    ).toThrow("requires resource theme schema v3");
  });

  test("accepts and deeply freezes strict schema v4 Capsule/Virus themes", () => {
    const parsed = parseMeshworkResourceTheme(json(capsuleVirusTheme));
    expect(parsed).toEqual(capsuleVirusTheme);
    const required = requireCapsuleVirusTheme(parsed);
    expect(required.schemaVersion).toBe(4);
    expect(Object.isFrozen(required.palettes.capsuleVirus)).toBe(true);
    expect(Object.isFrozen(required.palettes.capsuleVirus.pieces)).toBe(true);
    expect(requireMatchThreeTheme(required)).toBe(required);
    expect(requireMicroTacticsTheme(required)).toBe(required);
    expect(() =>
      requireCapsuleVirusTheme(parseMeshworkResourceTheme(json(matchTheme)))
    ).toThrow("requires resource theme schema v4");
  });

  test.each([
    {
      ...capsuleVirusTheme,
      palettes: {
        ...capsuleVirusTheme.palettes,
        capsuleVirus: {
          ...capsuleVirusTheme.palettes.capsuleVirus,
          gravity: undefined
        }
      }
    },
    {
      ...capsuleVirusTheme,
      palettes: {
        ...capsuleVirusTheme.palettes,
        capsuleVirus: {
          ...capsuleVirusTheme.palettes.capsuleVirus,
          extra: "#ffffff"
        }
      }
    },
    {
      ...capsuleVirusTheme,
      palettes: {
        ...capsuleVirusTheme.palettes,
        capsuleVirus: {
          ...capsuleVirusTheme.palettes.capsuleVirus,
          pieces: {
            ...capsuleVirusTheme.palettes.capsuleVirus.pieces,
            purple: "#800080"
          }
        }
      }
    },
    {
      ...capsuleVirusTheme,
      palettes: {
        ...capsuleVirusTheme.palettes,
        capsuleVirus: {
          ...capsuleVirusTheme.palettes.capsuleVirus,
          virus: "#fffff"
        }
      }
    }
  ])("rejects hostile schema v4 Capsule/Virus shape %#", hostile => {
    expect(isMeshworkResourceTheme(json(hostile))).toBe(false);
    expect(() => parseMeshworkResourceTheme(json(hostile))).toThrow(
      "Invalid Meshwork resource theme"
    );
  });

  test.each(
    [
      null,
      [],
      { ...plainTheme, schemaVersion: 2 },
      { ...plainTheme, unexpected: true },
      {
        ...plainTheme,
        palettes: {
          ...plainTheme.palettes,
          diskFlipping: {
            ...plainTheme.palettes.diskFlipping,
            board: "red"
          }
        }
      },
      {
        ...plainTheme,
        palettes: {
          ...plainTheme.palettes,
          fallingBlocks: {
            ...plainTheme.palettes.fallingBlocks,
            pieces: {
              ...plainTheme.palettes.fallingBlocks.pieces,
              bar: "#12345g"
            }
          }
        }
      },
      Object.assign(Object.create({ inherited: true }), plainTheme)
    ].map(hostile => [hostile] as const)
  )("rejects hostile shape %#", hostile => {
    expect(isMeshworkResourceTheme(json(hostile))).toBe(false);
    expect(() => parseMeshworkResourceTheme(json(hostile))).toThrow(
      "Invalid Meshwork resource theme"
    );
  });

  test("rejects accessor-backed resource data without invoking it", () => {
    let reads = 0;
    const hostile = Object.create(null) as Record<string, unknown>;
    Object.defineProperty(hostile, "schemaVersion", {
      enumerable: true,
      get: () => {
        reads += 1;
        return 1;
      }
    });
    hostile.palettes = plainTheme.palettes;
    expect(isMeshworkResourceTheme(json(hostile))).toBe(false);
    expect(reads).toBe(0);
  });

  test.each(["getPrototypeOf", "ownKeys", "getOwnPropertyDescriptor"] as const)(
    "deterministically rejects a Proxy whose %s trap throws",
    trapName => {
      const traps = {
        [trapName]: () => {
          throw new Error(`leaked ${trapName} trap`);
        }
      };
      const hostile = new Proxy({ ...matchTheme }, traps);
      expect(isMeshworkResourceTheme(json(hostile))).toBe(false);
      expect(() => parseMeshworkResourceTheme(json(hostile))).toThrow(
        "Invalid Meshwork resource theme"
      );
    }
  );
});
