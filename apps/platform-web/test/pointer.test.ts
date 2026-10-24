import { describe, expect, test } from "bun:test";
import { mapCanvasPointToCell } from "../src/renderer/pixi/pointer";

const BOUNDS = { left: 100, top: 50, width: 800, height: 400 } as const;

describe("mapCanvasPointToCell", () => {
  test("maps canvas-relative positions independently on both axes", () => {
    expect(mapCanvasPointToCell({ clientX: 100, clientY: 50 }, BOUNDS)).toEqual(
      {
        x: 0,
        y: 0
      }
    );
    expect(
      mapCanvasPointToCell({ clientX: 899.9, clientY: 449.9 }, BOUNDS)
    ).toEqual({
      x: 7,
      y: 7
    });
    expect(
      mapCanvasPointToCell({ clientX: 450, clientY: 225 }, BOUNDS)
    ).toEqual({
      x: 3,
      y: 3
    });
  });

  test("rejects every outside edge and unusable bounds", () => {
    expect(
      mapCanvasPointToCell({ clientX: 99.9, clientY: 100 }, BOUNDS)
    ).toBeNull();
    expect(
      mapCanvasPointToCell({ clientX: 900, clientY: 100 }, BOUNDS)
    ).toBeNull();
    expect(
      mapCanvasPointToCell({ clientX: 200, clientY: 49.9 }, BOUNDS)
    ).toBeNull();
    expect(
      mapCanvasPointToCell({ clientX: 200, clientY: 450 }, BOUNDS)
    ).toBeNull();
    expect(
      mapCanvasPointToCell(
        { clientX: 100, clientY: 50 },
        { left: 100, top: 50, width: 0, height: 400 }
      )
    ).toBeNull();
  });
});
