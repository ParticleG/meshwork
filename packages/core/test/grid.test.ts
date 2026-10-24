import { describe, expect, test } from "bun:test";
import {
  canPlaceGridCells,
  findFirstPlaceableGridTransform,
  transformGridCells,
  type GridBounds,
  type GridCell,
  type GridTransform
} from "../src/index";

const bounds: GridBounds = { width: 10, height: 20 };
const noTranslation = (
  quarterTurns: GridTransform["quarterTurns"]
): GridTransform => ({
  quarterTurns,
  translation: { x: 0, y: 0 }
});

describe("grid transforms", () => {
  test("applies all four clockwise rotations in screen coordinates", () => {
    const cells = [{ x: 2, y: 1 }];
    expect(transformGridCells(cells, noTranslation(0))).toEqual([
      { x: 2, y: 1 }
    ]);
    expect(transformGridCells(cells, noTranslation(1))).toEqual([
      { x: -1, y: 2 }
    ]);
    expect(transformGridCells(cells, noTranslation(2))).toEqual([
      { x: -2, y: -1 }
    ]);
    expect(transformGridCells(cells, noTranslation(3))).toEqual([
      { x: 1, y: -2 }
    ]);
  });

  test("applies translation after rotation and preserves cell order", () => {
    expect(
      transformGridCells(
        [
          { x: 2, y: 1 },
          { x: 0, y: -1 }
        ],
        { quarterTurns: 1, translation: { x: 4, y: 3 } }
      )
    ).toEqual([
      { x: 3, y: 5 },
      { x: 5, y: 3 }
    ]);
  });

  test("does not mutate or freeze input values and returns deeply frozen cells", () => {
    const cells: GridCell[] = [{ x: 1, y: 2 }];
    const transform: GridTransform = {
      quarterTurns: 1,
      translation: { x: 4, y: 5 }
    };
    const before = JSON.stringify({ cells, transform });

    const result = transformGridCells(cells, transform);

    expect(JSON.stringify({ cells, transform })).toBe(before);
    expect(Object.isFrozen(cells)).toBe(false);
    expect(Object.isFrozen(cells[0])).toBe(false);
    expect(Object.isFrozen(transform)).toBe(false);
    expect(Object.isFrozen(transform.translation)).toBe(false);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result[0])).toBe(true);
    expect(result[0]).not.toBe(cells[0]);
  });

  test("rejects duplicate cells and unsafe transform results", () => {
    expect(() =>
      transformGridCells(
        [
          { x: 1, y: 1 },
          { x: 1, y: 1 }
        ],
        noTranslation(0)
      )
    ).toThrow("duplicate cells");
    expect(() =>
      transformGridCells([{ x: Number.MAX_SAFE_INTEGER, y: 0 }], {
        quarterTurns: 0,
        translation: { x: 1, y: 0 }
      })
    ).toThrow("safe integer range");
  });
});

describe("grid collision", () => {
  test("accepts in-bounds cells and rejects every boundary overflow", () => {
    expect(
      canPlaceGridCells(
        [
          { x: 0, y: 0 },
          { x: 9, y: 19 }
        ],
        bounds,
        []
      )
    ).toBe(true);
    expect(canPlaceGridCells([{ x: -1, y: 0 }], bounds, [])).toBe(false);
    expect(canPlaceGridCells([{ x: 0, y: -1 }], bounds, [])).toBe(false);
    expect(canPlaceGridCells([{ x: 10, y: 0 }], bounds, [])).toBe(false);
    expect(canPlaceGridCells([{ x: 0, y: 20 }], bounds, [])).toBe(false);
  });

  test("detects occupied collisions without mutating inputs", () => {
    const cells: GridCell[] = [
      { x: 2, y: 3 },
      { x: 3, y: 3 }
    ];
    const occupied: GridCell[] = [{ x: 3, y: 3 }];
    const before = JSON.stringify({ cells, bounds, occupied });

    expect(canPlaceGridCells(cells, bounds, occupied)).toBe(false);
    expect(JSON.stringify({ cells, bounds, occupied })).toBe(before);
  });

  test("rejects duplicate and out-of-bounds occupied cells", () => {
    expect(() =>
      canPlaceGridCells([{ x: 0, y: 0 }], bounds, [
        { x: 2, y: 2 },
        { x: 2, y: 2 }
      ])
    ).toThrow("duplicate cells");
    expect(() =>
      canPlaceGridCells([{ x: 0, y: 0 }], bounds, [{ x: 10, y: 0 }])
    ).toThrow("inside bounds");
  });
});

describe("ordered grid transform candidates", () => {
  const cells: readonly GridCell[] = [
    { x: 0, y: 0 },
    { x: 1, y: 0 }
  ];

  test("returns an isolated frozen copy of the first successful candidate", () => {
    const candidates: GridTransform[] = [
      { quarterTurns: 0, translation: { x: 3, y: 4 } },
      { quarterTurns: 1, translation: { x: 5, y: 6 } }
    ];
    const before = JSON.stringify(candidates);

    const selected = findFirstPlaceableGridTransform(
      cells,
      candidates,
      bounds,
      []
    );

    expect(selected).toEqual(candidates[0]!);
    expect(selected).not.toBe(candidates[0]!);
    expect(selected?.translation).not.toBe(candidates[0]!.translation);
    expect(Object.isFrozen(selected)).toBe(true);
    expect(Object.isFrozen(selected?.translation)).toBe(true);
    expect(JSON.stringify(candidates)).toBe(before);
    expect(Object.isFrozen(candidates[0])).toBe(false);
  });

  test("skips blocked candidates and selects a later success", () => {
    const selected = findFirstPlaceableGridTransform(
      cells,
      [
        { quarterTurns: 0, translation: { x: -2, y: 0 } },
        { quarterTurns: 0, translation: { x: 2, y: 2 } },
        { quarterTurns: 1, translation: { x: 5, y: 5 } }
      ],
      bounds,
      [{ x: 2, y: 2 }]
    );
    expect(selected).toEqual({
      quarterTurns: 1,
      translation: { x: 5, y: 5 }
    });
  });

  test("returns null when every candidate fails", () => {
    expect(
      findFirstPlaceableGridTransform(
        cells,
        [
          { quarterTurns: 0, translation: { x: -2, y: 0 } },
          { quarterTurns: 0, translation: { x: 9, y: 0 } }
        ],
        bounds,
        []
      )
    ).toBeNull();
  });

  test("validates malformed prefix, middle, and suffix candidates before searching", () => {
    const valid = (): GridTransform => ({
      quarterTurns: 0,
      translation: { x: 2, y: 2 }
    });
    const invalid = (): GridTransform =>
      ({
        quarterTurns: 0,
        translation: { x: 4, y: 4 },
        extra: true
      }) as unknown as GridTransform;
    const cases: readonly (readonly GridTransform[])[] = [
      [invalid(), valid()],
      [valid(), invalid(), valid()],
      [valid(), invalid()]
    ];

    for (const candidates of cases) {
      const before = JSON.stringify(candidates);

      expect(() =>
        findFirstPlaceableGridTransform(cells, candidates, bounds, [])
      ).toThrow("unknown or missing");
      expect(JSON.stringify(candidates)).toBe(before);
      expect(Object.isFrozen(candidates)).toBe(false);
      for (const candidate of candidates) {
        expect(Object.isFrozen(candidate)).toBe(false);
        expect(Object.isFrozen(candidate.translation)).toBe(false);
      }
    }
  });
});

describe("grid input validation", () => {
  test("rejects noncanonical integers and malformed shapes", () => {
    const invalidCells: unknown[] = [
      [{ x: 0.5, y: 0 }],
      [{ x: -0, y: 0 }],
      [{ x: Number.NaN, y: 0 }],
      [{ x: Number.MAX_SAFE_INTEGER + 1, y: 0 }],
      [{ x: 0, y: 0, z: 0 }],
      [
        new (class Cell {
          x = 0;
          y = 0;
        })()
      ]
    ];
    for (const cells of invalidCells) {
      expect(() =>
        transformGridCells(cells as readonly GridCell[], noTranslation(0))
      ).toThrow();
    }

    expect(() =>
      transformGridCells([{ x: 0, y: 0 }], {
        quarterTurns: 4,
        translation: { x: 0, y: 0 }
      } as unknown as GridTransform)
    ).toThrow("quarterTurns");
    expect(() =>
      canPlaceGridCells([{ x: 0, y: 0 }], { width: 0, height: 20 }, [])
    ).toThrow("positive");
    expect(() =>
      canPlaceGridCells(
        [{ x: 0, y: 0 }],
        { width: 10, height: 20, depth: 1 } as unknown as GridBounds,
        []
      )
    ).toThrow("unknown or missing");
  });

  test("rejects JSON accessors, sparse arrays, and malformed candidates", () => {
    const accessor = Object.defineProperty({}, "x", {
      enumerable: true,
      get: () => 0
    });
    Object.defineProperty(accessor, "y", { enumerable: true, value: 0 });
    expect(() =>
      transformGridCells([accessor as GridCell], noTranslation(0))
    ).toThrow("accessor");

    const sparse: GridCell[] = [];
    sparse.length = 1;
    expect(() => transformGridCells(sparse, noTranslation(0))).toThrow(
      "sparse"
    );
    expect(() =>
      findFirstPlaceableGridTransform(
        [{ x: 0, y: 0 }],
        [
          {
            quarterTurns: 0,
            translation: { x: 0, y: 0 },
            extra: true
          } as unknown as GridTransform
        ],
        bounds,
        []
      )
    ).toThrow("unknown or missing");
  });
});
