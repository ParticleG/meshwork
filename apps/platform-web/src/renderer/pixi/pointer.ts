import type { BoardCoordinate, CanvasBounds, CanvasPoint } from "./types";

const BOARD_SIZE = 8;

export function mapCanvasPointToCell(
  point: CanvasPoint,
  bounds: CanvasBounds
): BoardCoordinate | null {
  if (
    !Number.isFinite(point.clientX) ||
    !Number.isFinite(point.clientY) ||
    !Number.isFinite(bounds.left) ||
    !Number.isFinite(bounds.top) ||
    !Number.isFinite(bounds.width) ||
    !Number.isFinite(bounds.height) ||
    bounds.width <= 0 ||
    bounds.height <= 0
  ) {
    return null;
  }

  const localX = point.clientX - bounds.left;
  const localY = point.clientY - bounds.top;
  if (
    localX < 0 ||
    localY < 0 ||
    localX >= bounds.width ||
    localY >= bounds.height
  ) {
    return null;
  }

  return {
    x: Math.floor((localX / bounds.width) * BOARD_SIZE),
    y: Math.floor((localY / bounds.height) * BOARD_SIZE)
  };
}
