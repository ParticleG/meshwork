import type { CSSProperties } from "vue";
import type { Cell, ImageRef, Scene } from "../../runtime/platform";

const SAFE_COLOR =
  /^(?:#[a-f\d]{3,4}|#[a-f\d]{6}(?:[a-f\d]{2})?|[a-z]{1,32})$/i;

export function boardArea(scene: Pick<Scene, "width" | "height">): number {
  const { width, height } = scene;
  return Number.isInteger(width) &&
    Number.isInteger(height) &&
    width >= 1 &&
    height >= 1 &&
    width <= 128 &&
    height <= 128 &&
    width * height <= 4096
    ? width * height
    : 0;
}

/** Whether the board plays the scene's frames; a scene without a valid board has none to show. */
export function sceneAnimates(
  scene: Pick<Scene, "width" | "height" | "frames">
): boolean {
  return boardArea(scene) > 0 && (scene.frames?.length ?? 0) > 0;
}

interface Tile {
  id: string;
  text: string | undefined;
  label: string | undefined;
  src: string | undefined;
  entering: boolean;
  style: CSSProperties;
}

interface DrawnCells {
  tiles: Tile[];
  labels: ReadonlyMap<number, string>;
  counts: ReadonlyMap<string, number>;
}

export function drawCells(
  cells: readonly Cell[],
  width: number,
  height: number,
  resolveAsset: (image: ImageRef) => string | undefined,
  previous?: DrawnCells
): DrawnCells {
  const counts = new Map<string, number>();
  const labels = new Map<number, string>();
  const tiles: Tile[] = [];
  for (const cell of cells) {
    const { x, y, key, fromX, fromY, text, label, color, image } = cell;
    if (!Number.isInteger(x) || !Number.isInteger(y)) continue;
    const base = key === undefined ? `cell:${x}:${y}` : `item:${key}`;
    const occurrence = counts.get(base) ?? 0;
    counts.set(base, occurrence + 1);
    const id = `${base}:${occurrence}`;
    const source = image === undefined ? undefined : resolveAsset(image);
    const description = label || text;
    if (description && x >= 0 && y >= 0 && x < width && y < height) {
      labels.set(y * width + x, description);
    }
    const enterX = Number.isInteger(fromX) ? fromX : x;
    const enterY = Number.isInteger(fromY) ? fromY : y;
    tiles.push({
      id,
      text,
      label,
      src: source?.startsWith("blob:") ? source : undefined,
      entering:
        occurrence >= (previous?.counts.get(base) ?? 0) &&
        (enterX !== x || enterY !== y),
      style: {
        "--tile-x": x,
        "--tile-y": y,
        "--tile-entry-x": enterX,
        "--tile-entry-y": enterY,
        "--tile-color":
          color !== undefined && SAFE_COLOR.test(color) ? color : undefined
      }
    });
  }
  return { tiles, labels, counts };
}
