import { describe, expect, test } from "bun:test";
import {
  createSquareProjection,
  type Point2,
  type SquareProjectionKind,
  type SquareProjectionOptions
} from "../src/renderer/pixi/square-projection";

function options(
  kind: SquareProjectionKind,
  overrides: Partial<SquareProjectionOptions> = {}
): SquareProjectionOptions {
  return {
    kind,
    width: 3,
    height: 3,
    tileWidth: 100,
    tileHeight: 50,
    origin: { x: 10, y: 20 },
    ...overrides
  };
}

describe("square projection geometry", () => {
  test("projects exact orthographic anchors, rectangles, and stable depth", () => {
    const projection = createSquareProjection(options("orthographic"));

    expect(projection.projectCell({ x: 2, y: 1 })).toEqual({
      anchor: { x: 210, y: 70 },
      polygon: [
        { x: 160, y: 45 },
        { x: 260, y: 45 },
        { x: 260, y: 95 },
        { x: 160, y: 95 }
      ],
      depth: 5
    });
    expect(projection.projectCell({ x: 2, y: 1 })).toEqual(
      projection.projectCell({ x: 2, y: 1 })
    );
  });

  test("projects exact isometric anchors, diamonds, and diagonal depth", () => {
    const projection = createSquareProjection(options("isometric"));

    expect(projection.projectCell({ x: 2, y: 1 })).toEqual({
      anchor: { x: 60, y: 95 },
      polygon: [
        { x: 60, y: 70 },
        { x: 110, y: 95 },
        { x: 60, y: 120 },
        { x: 10, y: 95 }
      ],
      depth: 11
    });
    expect(projection.projectCell({ x: 2, y: 1 })).toEqual(
      projection.projectCell({ x: 2, y: 1 })
    );
  });

  for (const kind of ["orthographic", "isometric"] as const) {
    test(`${kind} round-trips every cell center`, () => {
      const projection = createSquareProjection(options(kind));
      for (let y = 0; y < 3; y += 1) {
        for (let x = 0; x < 3; x += 1) {
          const projected = projection.projectCell({ x, y });
          expect(projection.pickCell(projected.anchor)).toEqual({ x, y });
        }
      }
    });
  }
});

describe("square projection picking", () => {
  test("uses canonical lower-rank ownership on orthographic edges and corners", () => {
    const projection = createSquareProjection(
      options("orthographic", { origin: { x: 0, y: 0 } })
    );

    expect(projection.pickCell({ x: 20, y: 10 })).toEqual({ x: 0, y: 0 });
    expect(projection.pickCell({ x: 49.999, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(projection.pickCell({ x: 50, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(projection.pickCell({ x: 50.001, y: 0 })).toEqual({ x: 1, y: 0 });
    expect(projection.pickCell({ x: 50, y: 25 })).toEqual({ x: 0, y: 0 });
    expect(projection.pickCell({ x: -50, y: -25 })).toEqual({ x: 0, y: 0 });
    expect(projection.pickCell({ x: 250, y: 125 })).toEqual({ x: 2, y: 2 });
    expect(projection.pickCell({ x: -50.001, y: 0 })).toBeNull();
    expect(projection.pickCell({ x: 250.001, y: 0 })).toBeNull();
  });

  test("picks isometric interiors and canonicalizes shared edges and vertices", () => {
    const projection = createSquareProjection(
      options("isometric", { origin: { x: 0, y: 0 } })
    );

    expect(projection.pickCell({ x: 5, y: 2 })).toEqual({ x: 0, y: 0 });
    expect(projection.pickCell({ x: 25, y: 12.499 })).toEqual({ x: 0, y: 0 });
    expect(projection.pickCell({ x: 25, y: 12.5 })).toEqual({ x: 0, y: 0 });
    expect(projection.pickCell({ x: 25, y: 12.501 })).toEqual({ x: 1, y: 0 });
    expect(projection.pickCell({ x: 0, y: 25 })).toEqual({ x: 0, y: 0 });
    expect(projection.pickCell({ x: -25, y: 12.5 })).toEqual({ x: 0, y: 0 });
    expect(projection.pickCell({ x: -25, y: 12.501 })).toEqual({ x: 0, y: 1 });
    expect(projection.pickCell({ x: 0, y: -25 })).toEqual({ x: 0, y: 0 });
    expect(projection.pickCell({ x: 0, y: -25.001 })).toBeNull();
    expect(projection.pickCell({ x: 0, y: 125 })).toEqual({ x: 2, y: 2 });
    expect(projection.pickCell({ x: 0, y: 125.001 })).toBeNull();
  });

  test("returns equal frozen results for repeated picks", () => {
    const projection = createSquareProjection(options("isometric"));
    const first = projection.pickCell({ x: 60, y: 95 });
    const second = projection.pickCell({ x: 60, y: 95 });

    expect(first).toEqual({ x: 2, y: 1 });
    expect(second).toEqual(first);
    expect(first).not.toBe(second);
    expect(Object.isFrozen(first)).toBe(true);
  });
});

describe("square projection validation and isolation", () => {
  test("strictly validates constructor input", () => {
    let accessorReads = 0;
    const accessorOptions = { ...options("orthographic") };
    Object.defineProperty(accessorOptions, "width", {
      enumerable: true,
      get() {
        accessorReads += 1;
        return 3;
      }
    });
    const invalidOptions: unknown[] = [
      null,
      [],
      accessorOptions,
      { ...options("orthographic"), kind: "hexagonal" },
      { ...options("orthographic"), width: 0 },
      { ...options("orthographic"), width: -0 },
      { ...options("orthographic"), width: 1.5 },
      { ...options("orthographic"), width: Number.MAX_SAFE_INTEGER + 1 },
      { ...options("orthographic"), height: Number.NaN },
      { ...options("orthographic"), width: 65, height: 65 },
      { ...options("orthographic"), tileWidth: 0 },
      { ...options("orthographic"), tileWidth: Number.POSITIVE_INFINITY },
      { ...options("orthographic"), tileWidth: Number.MIN_VALUE },
      { ...options("orthographic"), tileWidth: Number.MAX_VALUE },
      { ...options("orthographic"), tileHeight: Number.NaN },
      { ...options("orthographic"), tileHeight: -0 },
      { ...options("orthographic"), origin: { x: -0, y: 0 } },
      {
        ...options("orthographic"),
        origin: { x: 0, y: Number.NEGATIVE_INFINITY }
      },
      { ...options("orthographic"), origin: { x: 0, y: 0, z: 0 } },
      { ...options("orthographic"), extra: true },
      (({ origin: _origin, ...rest }) => rest)(options("orthographic"))
    ];

    for (const invalid of invalidOptions) {
      expect(() =>
        createSquareProjection(invalid as SquareProjectionOptions)
      ).toThrow();
    }
    expect(accessorReads).toBe(0);
  });

  test("strictly validates projected coordinates and picked points", () => {
    const projection = createSquareProjection(options("orthographic"));
    const invalidCoordinates: unknown[] = [
      null,
      [],
      { x: -0, y: 0 },
      { x: 0.5, y: 0 },
      { x: Number.NaN, y: 0 },
      { x: Number.POSITIVE_INFINITY, y: 0 },
      { x: -1, y: 0 },
      { x: 3, y: 0 },
      { x: 0, y: 3 },
      { x: 0, y: 0, z: 0 }
    ];
    const invalidPoints: unknown[] = [
      null,
      [],
      { x: -0, y: 0 },
      { x: Number.NaN, y: 0 },
      { x: 0, y: Number.POSITIVE_INFINITY },
      { x: 0, y: 0, z: 0 }
    ];

    for (const coordinate of invalidCoordinates) {
      expect(() =>
        projection.projectCell(coordinate as { x: number; y: number })
      ).toThrow();
    }
    for (const point of invalidPoints) {
      expect(() => projection.pickCell(point as Point2)).toThrow();
    }
  });

  test("deep-freezes projected values without mutating inputs", () => {
    const projection = createSquareProjection(options("isometric"));
    const coordinate = { x: 1, y: 2 };
    const coordinateBefore = structuredClone(coordinate);
    const projected = projection.projectCell(coordinate);

    expect(coordinate).toEqual(coordinateBefore);
    expect(Object.isFrozen(coordinate)).toBe(false);
    expect(Object.isFrozen(projection)).toBe(true);
    expect(Object.isFrozen(projected)).toBe(true);
    expect(Object.isFrozen(projected.anchor)).toBe(true);
    expect(Object.isFrozen(projected.polygon)).toBe(true);
    expect(projected.polygon.every(Object.isFrozen)).toBe(true);
  });

  test("does not alter topology-shaped input or unrelated canonical state", () => {
    const topology = {
      kind: "square",
      width: 3,
      height: 3,
      neighborhood: "orthogonal",
      offsets: [
        { dx: 0, dy: -1 },
        { dx: -1, dy: 0 },
        { dx: 1, dy: 0 },
        { dx: 0, dy: 1 }
      ]
    };
    const canonicalState = {
      revision: 7,
      topology,
      entities: { unitA: { location: "square:1,1", health: 3 } },
      commandCount: 4
    };
    const before = structuredClone(canonicalState);
    const projection = createSquareProjection(options("isometric"));

    const projected = projection.projectCell({ x: 1, y: 1 });
    expect(projection.pickCell(projected.anchor)).toEqual({ x: 1, y: 1 });
    expect(canonicalState).toEqual(before);
    expect(topology).toEqual(before.topology);
    expect("projection" in canonicalState).toBe(false);
    expect("projection" in topology).toBe(false);
  });
});
