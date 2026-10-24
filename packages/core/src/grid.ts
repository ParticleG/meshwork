import { assertJsonValue, freezeJson, type JsonObject } from "./json";

export interface GridCell extends JsonObject {
  readonly x: number;
  readonly y: number;
}

export interface GridBounds extends JsonObject {
  readonly width: number;
  readonly height: number;
}

export interface GridTransform extends JsonObject {
  readonly quarterTurns: 0 | 1 | 2 | 3;
  readonly translation: GridCell;
}

function assertExactKeys(
  value: Record<string, unknown>,
  expected: readonly string[],
  name: string
): void {
  const keys = Object.keys(value);
  if (
    keys.length !== expected.length ||
    expected.some(key => !Object.prototype.hasOwnProperty.call(value, key))
  ) {
    throw new TypeError(`${name} contains unknown or missing fields`);
  }
}

function assertCanonicalInteger(
  value: unknown,
  name: string
): asserts value is number {
  if (!Number.isSafeInteger(value) || Object.is(value, -0))
    throw new TypeError(`${name} must be a canonical safe integer`);
}

function validateGridCell(
  value: unknown,
  name: string
): asserts value is GridCell {
  assertJsonValue(value, name);
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(`${name} must be a plain JSON object`);

  const cell = value as unknown as Record<string, unknown>;
  assertExactKeys(cell, ["x", "y"], name);
  assertCanonicalInteger(cell.x, `${name}.x`);
  assertCanonicalInteger(cell.y, `${name}.y`);
}

function validateGridCells(
  value: unknown,
  name: string
): asserts value is readonly GridCell[] {
  assertJsonValue(value, name);
  if (!Array.isArray(value)) throw new TypeError(`${name} must be an array`);

  const seen = new Set<string>();
  for (let index = 0; index < value.length; index += 1) {
    const cell = value[index];
    validateGridCell(cell, `${name}[${index}]`);
    const key = `${cell.x},${cell.y}`;
    if (seen.has(key))
      throw new TypeError(`${name} must not contain duplicate cells`);
    seen.add(key);
  }
}

function validateGridBounds(value: unknown): asserts value is GridBounds {
  assertJsonValue(value, "bounds");
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError("bounds must be a plain JSON object");

  const bounds = value as unknown as Record<string, unknown>;
  assertExactKeys(bounds, ["width", "height"], "bounds");
  assertCanonicalInteger(bounds.width, "bounds.width");
  assertCanonicalInteger(bounds.height, "bounds.height");
  if (bounds.width <= 0 || bounds.height <= 0)
    throw new RangeError("Grid bounds must be positive");
}

function validateGridTransform(
  value: unknown,
  name: string
): asserts value is GridTransform {
  assertJsonValue(value, name);
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(`${name} must be a plain JSON object`);

  const transform = value as unknown as Record<string, unknown>;
  assertExactKeys(transform, ["quarterTurns", "translation"], name);
  if (
    transform.quarterTurns !== 0 &&
    transform.quarterTurns !== 1 &&
    transform.quarterTurns !== 2 &&
    transform.quarterTurns !== 3
  ) {
    throw new TypeError(`${name}.quarterTurns must be 0, 1, 2, or 3`);
  }
  validateGridCell(transform.translation, `${name}.translation`);
}

function rotateCell(
  cell: GridCell,
  quarterTurns: GridTransform["quarterTurns"]
): GridCell {
  switch (quarterTurns) {
    case 0:
      return { x: cell.x, y: cell.y };
    case 1:
      return { x: -cell.y, y: cell.x };
    case 2:
      return { x: -cell.x, y: -cell.y };
    case 3:
      return { x: cell.y, y: -cell.x };
  }
}

function applyGridTransform(
  cells: readonly GridCell[],
  transform: GridTransform
): readonly GridCell[] | null {
  const result: GridCell[] = [];
  for (const cell of cells) {
    const rotated = rotateCell(cell, transform.quarterTurns);
    const x = rotated.x + transform.translation.x;
    const y = rotated.y + transform.translation.y;
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) return null;
    result.push({ x, y });
  }
  return result;
}

function occupiedKeys(
  occupied: readonly GridCell[],
  bounds: GridBounds
): Set<string> {
  const keys = new Set<string>();
  for (const cell of occupied) {
    if (
      cell.x < 0 ||
      cell.x >= bounds.width ||
      cell.y < 0 ||
      cell.y >= bounds.height
    )
      throw new RangeError("occupied cells must be inside bounds");
    keys.add(`${cell.x},${cell.y}`);
  }
  return keys;
}

function isPlaceable(
  cells: readonly GridCell[],
  bounds: GridBounds,
  occupied: ReadonlySet<string>
): boolean {
  for (const cell of cells) {
    if (
      cell.x < 0 ||
      cell.x >= bounds.width ||
      cell.y < 0 ||
      cell.y >= bounds.height ||
      occupied.has(`${cell.x},${cell.y}`)
    ) {
      return false;
    }
  }
  return true;
}

export function transformGridCells(
  cells: readonly GridCell[],
  transform: GridTransform
): readonly GridCell[] {
  validateGridCells(cells, "cells");
  validateGridTransform(transform, "transform");
  const transformed = applyGridTransform(cells, transform);
  if (transformed === null)
    throw new RangeError(
      "Grid transform coordinates exceed the safe integer range"
    );
  return freezeJson(transformed);
}

export function canPlaceGridCells(
  cells: readonly GridCell[],
  bounds: GridBounds,
  occupied: readonly GridCell[]
): boolean {
  validateGridCells(cells, "cells");
  validateGridBounds(bounds);
  validateGridCells(occupied, "occupied");
  return isPlaceable(cells, bounds, occupiedKeys(occupied, bounds));
}

export function findFirstPlaceableGridTransform(
  cells: readonly GridCell[],
  candidates: readonly GridTransform[],
  bounds: GridBounds,
  occupied: readonly GridCell[]
): GridTransform | null {
  validateGridCells(cells, "cells");
  validateGridBounds(bounds);
  validateGridCells(occupied, "occupied");
  assertJsonValue(candidates, "candidates");
  if (!Array.isArray(candidates))
    throw new TypeError("candidates must be an array");

  for (let index = 0; index < candidates.length; index += 1) {
    validateGridTransform(candidates[index], `candidates[${index}]`);
  }

  const occupiedSet = occupiedKeys(occupied, bounds);
  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index]!;
    const transformed = applyGridTransform(cells, candidate);
    if (transformed !== null && isPlaceable(transformed, bounds, occupiedSet)) {
      return freezeJson({
        quarterTurns: candidate.quarterTurns,
        translation: {
          x: candidate.translation.x,
          y: candidate.translation.y
        }
      });
    }
  }
  return null;
}
