import { freezeJson } from "@meshwork/core";
import type {
  CapsuleVirusActiveCapsule,
  CapsuleVirusActiveCell,
  CapsuleVirusBoard,
  CapsuleVirusCell,
  CapsuleVirusCellSnapshot,
  CapsuleVirusCoordinate,
  CapsuleVirusGravityWave,
  CapsuleVirusMovement,
  CapsuleVirusOrientation,
  CapsuleVirusSeverResult,
  CapsuleVirusSettledCell
} from "./types";

export const CAPSULE_VIRUS_WIDTH = 8 as const;
export const CAPSULE_VIRUS_HEIGHT = 16 as const;
export const CAPSULE_VIRUS_MATCH_LENGTH = 4 as const;
export const CAPSULE_VIRUS_CHAIN_DEPTH_CAP = 32 as const;
export const CAPSULE_VIRUS_GRAVITY_WAVE_CAP = 15 as const;
export const CAPSULE_VIRUS_EVENT_CAP = 1024 as const;
export const CAPSULE_VIRUS_GRAVITY_INTERVAL = 1 as const;
export const CAPSULE_VIRUS_LOCK_DELAY = 2 as const;
export const CAPSULE_VIRUS_MAX_BAG_GENERATION = 1_000_799_917_193_443 as const;
export const CAPSULE_VIRUS_GRAVITY_ID = "capsule-virus:gravity" as const;
export const CAPSULE_VIRUS_LOCK_ID = "capsule-virus:lock" as const;
export const CAPSULE_VIRUS_SPAWN_ORIGIN: CapsuleVirusCoordinate = Object.freeze(
  {
    x: 3,
    y: 0
  }
);
export const CAPSULE_VIRUS_ORIENTATION_OFFSETS: Readonly<
  Record<CapsuleVirusOrientation, CapsuleVirusCoordinate>
> = Object.freeze({
  0: Object.freeze({ x: 1, y: 0 }),
  1: Object.freeze({ x: 0, y: 1 }),
  2: Object.freeze({ x: -1, y: 0 }),
  3: Object.freeze({ x: 0, y: -1 })
});
export const CAPSULE_VIRUS_ROTATION_KICKS: readonly CapsuleVirusCoordinate[] =
  Object.freeze([
    Object.freeze({ x: 0, y: 0 }),
    Object.freeze({ x: -1, y: 0 }),
    Object.freeze({ x: 1, y: 0 }),
    Object.freeze({ x: 0, y: -1 }),
    Object.freeze({ x: 0, y: 1 }),
    Object.freeze({ x: -2, y: 0 }),
    Object.freeze({ x: 2, y: 0 })
  ]);

export function createEmptyCapsuleVirusBoard(): CapsuleVirusCell[][] {
  return Array.from({ length: CAPSULE_VIRUS_HEIGHT }, () =>
    Array<CapsuleVirusCell>(CAPSULE_VIRUS_WIDTH).fill(null)
  );
}

export function capsuleVirusHalfId(
  capsuleIndex: number,
  slot: "a" | "b"
): string {
  return `capsule:${capsuleIndex}:${slot}`;
}

export function cellsForCapsuleVirusActive(
  active: CapsuleVirusActiveCapsule
): readonly [CapsuleVirusActiveCell, CapsuleVirusActiveCell] {
  const offset = CAPSULE_VIRUS_ORIENTATION_OFFSETS[active.orientation];
  return [
    {
      id: capsuleVirusHalfId(active.capsuleIndex, "a"),
      slot: "a",
      color: active.colors[0],
      x: active.origin.x,
      y: active.origin.y
    },
    {
      id: capsuleVirusHalfId(active.capsuleIndex, "b"),
      slot: "b",
      color: active.colors[1],
      x: active.origin.x + offset.x,
      y: active.origin.y + offset.y
    }
  ];
}

export function canPlaceCapsuleVirusActive(
  active: CapsuleVirusActiveCapsule,
  board: CapsuleVirusBoard
): boolean {
  return cellsForCapsuleVirusActive(active).every(
    cell =>
      cell.x >= 0 &&
      cell.x < CAPSULE_VIRUS_WIDTH &&
      cell.y >= 0 &&
      cell.y < CAPSULE_VIRUS_HEIGHT &&
      board[cell.y]?.[cell.x] === null
  );
}

export function translateCapsuleVirusActive(
  active: CapsuleVirusActiveCapsule,
  deltaX: number,
  deltaY: number
): CapsuleVirusActiveCapsule {
  return {
    ...active,
    origin: {
      x: active.origin.x + deltaX,
      y: active.origin.y + deltaY
    }
  };
}

export type CapsuleVirusRotationResult = {
  readonly active: CapsuleVirusActiveCapsule;
  readonly kick: CapsuleVirusCoordinate;
};

export function findCapsuleVirusRotation(
  active: CapsuleVirusActiveCapsule,
  direction: "clockwise" | "counterclockwise",
  board: CapsuleVirusBoard
): CapsuleVirusRotationResult | null {
  const orientation = ((active.orientation +
    (direction === "clockwise" ? 1 : 3)) %
    4) as CapsuleVirusOrientation;
  for (const kick of CAPSULE_VIRUS_ROTATION_KICKS) {
    const candidate: CapsuleVirusActiveCapsule = {
      ...active,
      orientation,
      origin: {
        x: active.origin.x + kick.x,
        y: active.origin.y + kick.y
      }
    };
    if (canPlaceCapsuleVirusActive(candidate, board))
      return { active: candidate, kick: { ...kick } };
  }
  return null;
}

export function getCapsuleVirusDropDistance(
  active: CapsuleVirusActiveCapsule,
  board: CapsuleVirusBoard
): number {
  let distance = 0;
  while (
    canPlaceCapsuleVirusActive(
      translateCapsuleVirusActive(active, 0, distance + 1),
      board
    )
  )
    distance += 1;
  return distance;
}

export function capsuleVirusCellSnapshot(
  cell: CapsuleVirusSettledCell,
  x: number,
  y: number
): CapsuleVirusCellSnapshot {
  return { ...cell, x, y };
}

function coordinateKey(x: number, y: number): number {
  return y * CAPSULE_VIRUS_WIDTH + x;
}

export function findCapsuleVirusMatchUnion(
  board: CapsuleVirusBoard
): readonly CapsuleVirusCellSnapshot[] {
  const matched = new Set<number>();
  for (let y = 0; y < CAPSULE_VIRUS_HEIGHT; y += 1) {
    let start = 0;
    while (start < CAPSULE_VIRUS_WIDTH) {
      const cell = board[y]?.[start] ?? null;
      let end = start + 1;
      while (
        cell !== null &&
        end < CAPSULE_VIRUS_WIDTH &&
        board[y]![end]?.color === cell.color
      )
        end += 1;
      if (cell !== null && end - start >= CAPSULE_VIRUS_MATCH_LENGTH)
        for (let x = start; x < end; x += 1) matched.add(coordinateKey(x, y));
      start = end;
    }
  }
  for (let x = 0; x < CAPSULE_VIRUS_WIDTH; x += 1) {
    let start = 0;
    while (start < CAPSULE_VIRUS_HEIGHT) {
      const cell = board[start]?.[x] ?? null;
      let end = start + 1;
      while (
        cell !== null &&
        end < CAPSULE_VIRUS_HEIGHT &&
        board[end]![x]?.color === cell.color
      )
        end += 1;
      if (cell !== null && end - start >= CAPSULE_VIRUS_MATCH_LENGTH)
        for (let y = start; y < end; y += 1) matched.add(coordinateKey(x, y));
      start = end;
    }
  }
  return [...matched]
    .sort((left, right) => left - right)
    .map(index => {
      const x = index % CAPSULE_VIRUS_WIDTH;
      const y = (index - (index % CAPSULE_VIRUS_WIDTH)) / CAPSULE_VIRUS_WIDTH;
      return capsuleVirusCellSnapshot(board[y]![x]!, x, y);
    });
}

export function severCapsuleVirusLinks(
  board: CapsuleVirusBoard,
  cleared: readonly CapsuleVirusCellSnapshot[]
): CapsuleVirusSeverResult {
  const result = board.map(row => [...row]);
  const clearedIds = new Set(cleared.map(cell => cell.id));
  const links: CapsuleVirusSeverResult["links"][number][] = [];
  for (let y = 0; y < CAPSULE_VIRUS_HEIGHT; y += 1)
    for (let x = 0; x < CAPSULE_VIRUS_WIDTH; x += 1) {
      const cell = result[y]![x];
      if (
        cell?.kind !== "capsule" ||
        cell.partnerId === null ||
        clearedIds.has(cell.id) ||
        !clearedIds.has(cell.partnerId)
      )
        continue;
      const clearedId = cell.partnerId;
      const survivor: CapsuleVirusSettledCell = { ...cell, partnerId: null };
      result[y]![x] = survivor;
      links.push({
        survivor: capsuleVirusCellSnapshot(survivor, x, y),
        clearedId
      });
    }
  return freezeJson({ board: result, links });
}

type LocatedCapsule = {
  readonly x: number;
  readonly y: number;
  readonly cell: CapsuleVirusSettledCell;
};
type Component = {
  readonly cells: readonly LocatedCapsule[];
  readonly ids: ReadonlySet<string>;
};
function compareEntityIds(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function componentBottom(cells: readonly LocatedCapsule[]): number {
  let bottom = cells[0]!.y;
  for (let index = 1; index < cells.length; index += 1)
    if (cells[index]!.y > bottom) bottom = cells[index]!.y;
  return bottom;
}

function componentLeft(cells: readonly LocatedCapsule[]): number {
  let left = cells[0]!.x;
  for (let index = 1; index < cells.length; index += 1)
    if (cells[index]!.x < left) left = cells[index]!.x;
  return left;
}

function capsuleComponents(board: CapsuleVirusBoard): Component[] {
  const located = new Map<string, LocatedCapsule>();
  for (let y = 0; y < CAPSULE_VIRUS_HEIGHT; y += 1)
    for (let x = 0; x < CAPSULE_VIRUS_WIDTH; x += 1) {
      const cell = board[y]![x];
      if (cell?.kind === "capsule") located.set(cell.id, { x, y, cell });
    }
  const visited = new Set<string>();
  const components: Component[] = [];
  for (const current of located.values()) {
    if (visited.has(current.cell.id)) continue;
    const cells = [current];
    visited.add(current.cell.id);
    if (current.cell.partnerId !== null) {
      const partner = located.get(current.cell.partnerId);
      if (partner !== undefined && !visited.has(partner.cell.id)) {
        cells.push(partner);
        visited.add(partner.cell.id);
      }
    }
    const canonical = cells.sort(
      (left, right) =>
        left.y - right.y ||
        left.x - right.x ||
        compareEntityIds(left.cell.id, right.cell.id)
    );
    components.push({
      cells: canonical,
      ids: new Set(canonical.map(entry => entry.cell.id))
    });
  }
  components.sort((left, right) => {
    const leftBottom = componentBottom(left.cells);
    const rightBottom = componentBottom(right.cells);
    const leftX = componentLeft(left.cells);
    const rightX = componentLeft(right.cells);
    return (
      rightBottom - leftBottom ||
      leftX - rightX ||
      compareEntityIds(left.cells[0]!.cell.id, right.cells[0]!.cell.id)
    );
  });
  return components;
}

export function applyCapsuleVirusGravityWave(
  board: CapsuleVirusBoard
): CapsuleVirusGravityWave {
  const eligible = capsuleComponents(board).filter(component =>
    component.cells.every(entry => {
      const destinationY = entry.y + 1;
      if (destinationY >= CAPSULE_VIRUS_HEIGHT) return false;
      const destination = board[destinationY]?.[entry.x] ?? null;
      return destination === null || component.ids.has(destination.id);
    })
  );
  if (eligible.length === 0)
    return freezeJson({ board: board.map(row => [...row]), movements: [] });
  const result = board.map(row => [...row]);
  const movements: CapsuleVirusMovement[] = [];
  for (const component of eligible)
    for (const entry of component.cells) result[entry.y]![entry.x] = null;
  for (const component of eligible)
    for (const entry of component.cells) {
      result[entry.y + 1]![entry.x] = entry.cell;
      movements.push({
        id: entry.cell.id,
        color: entry.cell.color,
        partnerId: entry.cell.partnerId,
        from: { x: entry.x, y: entry.y },
        to: { x: entry.x, y: entry.y + 1 }
      });
    }
  movements.sort(
    (left, right) =>
      left.from.y - right.from.y ||
      left.from.x - right.from.x ||
      compareEntityIds(left.id, right.id)
  );
  return freezeJson({ board: result, movements });
}

export function clearCapsuleVirusCells(
  board: CapsuleVirusBoard,
  cells: readonly CapsuleVirusCellSnapshot[]
): CapsuleVirusBoard {
  const result = board.map(row => [...row]);
  for (const cell of cells) result[cell.y]![cell.x] = null;
  return freezeJson(result);
}
