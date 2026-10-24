import type { SquareCoordinate } from "@meshwork/core";

export type SquareProjectionKind = "orthographic" | "isometric";

export interface Point2 {
  readonly x: number;
  readonly y: number;
}

export interface ProjectedSquareCell {
  readonly anchor: Point2;
  readonly polygon: readonly Point2[];
  readonly depth: number;
}

export interface SquareProjection {
  readonly kind: SquareProjectionKind;
  projectCell(coordinate: SquareCoordinate): ProjectedSquareCell;
  pickCell(point: Point2): SquareCoordinate | null;
}

export interface SquareProjectionOptions {
  readonly kind: SquareProjectionKind;
  readonly width: number;
  readonly height: number;
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly origin: Point2;
}

const OPTION_KEYS = [
  "height",
  "kind",
  "origin",
  "tileHeight",
  "tileWidth",
  "width"
] as const;
const POINT_KEYS = ["x", "y"] as const;
const PICK_EPSILON = 32 * Number.EPSILON;
export const MAX_SQUARE_PROJECTION_CELLS = 4096;

function assertPlainObject(
  value: unknown,
  name: string
): asserts value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${name} must be a plain object`);
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError(`${name} must be a plain object`);
  }
  const descriptors = Object.values(Object.getOwnPropertyDescriptors(value));
  if (
    descriptors.some(
      descriptor => !("value" in descriptor) || !descriptor.enumerable
    )
  ) {
    throw new TypeError(`${name} must contain enumerable data properties`);
  }
}

function assertExactKeys(
  value: Record<string, unknown>,
  expected: readonly string[],
  name: string
): void {
  const ownKeys = Reflect.ownKeys(value);
  const actual = ownKeys
    .filter((key): key is string => typeof key === "string")
    .sort();
  if (
    ownKeys.length !== expected.length ||
    actual.length !== expected.length ||
    actual.some((key, index) => key !== expected[index])
  ) {
    throw new TypeError(`${name} must contain exactly ${expected.join(", ")}`);
  }
}

function assertFiniteCanonicalNumber(value: unknown, name: string): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    Object.is(value, -0)
  ) {
    throw new TypeError(`${name} must be a finite number other than -0`);
  }
  return value;
}

function assertPositiveSafeInteger(value: unknown, name: string): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value <= 0 ||
    Object.is(value, -0)
  ) {
    throw new TypeError(`${name} must be a positive safe integer`);
  }
  return value;
}

function validatePoint(value: unknown, name: string): Point2 {
  assertPlainObject(value, name);
  assertExactKeys(value, POINT_KEYS, name);
  return {
    x: assertFiniteCanonicalNumber(value.x, `${name}.x`),
    y: assertFiniteCanonicalNumber(value.y, `${name}.y`)
  };
}

function frozenPoint(x: number, y: number): Point2 {
  return Object.freeze({ x, y });
}

function frozenCoordinate(x: number, y: number): SquareCoordinate {
  return Object.freeze({ x, y });
}

export function createSquareProjection(
  options: SquareProjectionOptions
): SquareProjection {
  assertPlainObject(options, "options");
  assertExactKeys(options, OPTION_KEYS, "options");
  if (options.kind !== "orthographic" && options.kind !== "isometric") {
    throw new TypeError("options.kind must be orthographic or isometric");
  }
  const kind = options.kind;
  const width = assertPositiveSafeInteger(options.width, "options.width");
  const height = assertPositiveSafeInteger(options.height, "options.height");
  if (width * height > MAX_SQUARE_PROJECTION_CELLS) {
    throw new RangeError(
      `projection exceeds ${MAX_SQUARE_PROJECTION_CELLS} cells`
    );
  }
  const tileWidth = assertFiniteCanonicalNumber(
    options.tileWidth,
    "options.tileWidth"
  );
  const tileHeight = assertFiniteCanonicalNumber(
    options.tileHeight,
    "options.tileHeight"
  );
  if (tileWidth <= 0 || tileHeight <= 0) {
    throw new RangeError("tile dimensions must be positive");
  }
  const originValue = validatePoint(options.origin, "options.origin");
  const origin = frozenPoint(originValue.x, originValue.y);
  const halfWidth = tileWidth / 2;
  const halfHeight = tileHeight / 2;
  if (halfWidth <= 0 || halfHeight <= 0) {
    throw new RangeError("tile dimensions are too small to represent");
  }
  const horizontalNegativeSpan =
    kind === "orthographic" ? halfWidth : (height - 1) * halfWidth + halfWidth;
  const horizontalPositiveSpan =
    kind === "orthographic"
      ? (width - 1) * tileWidth + halfWidth
      : (width - 1) * halfWidth + halfWidth;
  const verticalSpan =
    kind === "orthographic"
      ? (height - 1) * tileHeight + halfHeight
      : (width + height - 1) * halfHeight;
  if (
    !Number.isFinite(horizontalNegativeSpan) ||
    !Number.isFinite(horizontalPositiveSpan) ||
    !Number.isFinite(verticalSpan) ||
    !Number.isFinite(origin.x - horizontalNegativeSpan) ||
    !Number.isFinite(origin.x + horizontalPositiveSpan) ||
    !Number.isFinite(origin.y - halfHeight) ||
    !Number.isFinite(origin.y + verticalSpan)
  ) {
    throw new RangeError("projected board geometry must remain finite");
  }

  function validateCoordinate(value: unknown): SquareCoordinate {
    assertPlainObject(value, "coordinate");
    assertExactKeys(value, POINT_KEYS, "coordinate");
    const x = value.x;
    const y = value.y;
    if (
      typeof x !== "number" ||
      typeof y !== "number" ||
      !Number.isSafeInteger(x) ||
      !Number.isSafeInteger(y) ||
      Object.is(x, -0) ||
      Object.is(y, -0)
    ) {
      throw new TypeError(
        "coordinate x and y must be safe integers other than -0"
      );
    }
    if (x < 0 || x >= width || y < 0 || y >= height) {
      throw new RangeError("coordinate is outside the projection bounds");
    }
    return { x, y };
  }

  function projectCell(coordinate: SquareCoordinate): ProjectedSquareCell {
    const { x, y } = validateCoordinate(coordinate);
    const anchor =
      kind === "orthographic"
        ? frozenPoint(origin.x + x * tileWidth, origin.y + y * tileHeight)
        : frozenPoint(
            origin.x + (x - y) * halfWidth,
            origin.y + (x + y) * halfHeight
          );
    const polygon =
      kind === "orthographic"
        ? Object.freeze([
            frozenPoint(anchor.x - halfWidth, anchor.y - halfHeight),
            frozenPoint(anchor.x + halfWidth, anchor.y - halfHeight),
            frozenPoint(anchor.x + halfWidth, anchor.y + halfHeight),
            frozenPoint(anchor.x - halfWidth, anchor.y + halfHeight)
          ])
        : Object.freeze([
            frozenPoint(anchor.x, anchor.y - halfHeight),
            frozenPoint(anchor.x + halfWidth, anchor.y),
            frozenPoint(anchor.x, anchor.y + halfHeight),
            frozenPoint(anchor.x - halfWidth, anchor.y)
          ]);
    const depth = kind === "orthographic" ? y * width + x : (x + y) * width + x;
    return Object.freeze({ anchor, polygon, depth });
  }

  function pickCell(pointValue: Point2): SquareCoordinate | null {
    const point = validatePoint(pointValue, "point");
    const screenX = point.x - origin.x;
    const screenY = point.y - origin.y;
    const inverseX =
      kind === "orthographic"
        ? screenX / tileWidth
        : (screenX / halfWidth + screenY / halfHeight) / 2;
    const inverseY =
      kind === "orthographic"
        ? screenY / tileHeight
        : (screenY / halfHeight - screenX / halfWidth) / 2;

    if (!Number.isFinite(inverseX) || !Number.isFinite(inverseY)) {
      return null;
    }

    // Only the 3x3 neighborhood around the inverse transform can contain the
    // point. Closed geometric boundaries are canonicalized by choosing the
    // lowest logical rank (y, then x), equivalent to half-open ownership by
    // the lower-ranked cell; the board's outer boundary remains included.
    const baseX = Math.floor(inverseX);
    const baseY = Math.floor(inverseY);
    let selectedX = -1;
    let selectedY = -1;
    for (
      let y = Math.max(0, baseY - 1);
      y <= Math.min(height - 1, baseY + 1);
      y += 1
    ) {
      for (
        let x = Math.max(0, baseX - 1);
        x <= Math.min(width - 1, baseX + 1);
        x += 1
      ) {
        const contains =
          kind === "orthographic"
            ? Math.abs(inverseX - x) <= 0.5 + PICK_EPSILON &&
              Math.abs(inverseY - y) <= 0.5 + PICK_EPSILON
            : Math.abs(point.x - (origin.x + (x - y) * halfWidth)) / halfWidth +
                Math.abs(point.y - (origin.y + (x + y) * halfHeight)) /
                  halfHeight <=
              1 + PICK_EPSILON;
        if (
          contains &&
          (selectedY < 0 || y < selectedY || (y === selectedY && x < selectedX))
        ) {
          selectedX = x;
          selectedY = y;
        }
      }
    }
    return selectedY < 0 ? null : frozenCoordinate(selectedX, selectedY);
  }

  return Object.freeze({ kind, projectCell, pickCell });
}
