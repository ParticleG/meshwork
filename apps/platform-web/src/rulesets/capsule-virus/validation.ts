import { createSchedulerState, freezeJson } from "@meshwork/core";
import {
  CAPSULE_VIRUS_GRAVITY_ID,
  CAPSULE_VIRUS_HEIGHT,
  CAPSULE_VIRUS_LOCK_ID,
  CAPSULE_VIRUS_MAX_BAG_GENERATION,
  CAPSULE_VIRUS_MATCH_LENGTH,
  CAPSULE_VIRUS_ORIENTATION_OFFSETS,
  CAPSULE_VIRUS_ROTATION_KICKS,
  CAPSULE_VIRUS_SPAWN_ORIGIN,
  CAPSULE_VIRUS_WIDTH,
  canPlaceCapsuleVirusActive,
  findCapsuleVirusMatchUnion,
  translateCapsuleVirusActive
} from "./mechanics";
import {
  CAPSULE_VIRUS_COLORS,
  type CapsuleVirusActiveCapsule,
  type CapsuleVirusActiveCell,
  type CapsuleVirusBoard,
  type CapsuleVirusCellSnapshot,
  type CapsuleVirusColor,
  type CapsuleVirusCommand,
  type CapsuleVirusConfig,
  type CapsuleVirusEvent,
  type CapsuleVirusInitialVirus,
  type CapsuleVirusMovement,
  type CapsuleVirusPair,
  type CapsuleVirusSchedulerPayload,
  type CapsuleVirusSchedulerState,
  type CapsuleVirusSettledCell,
  type CapsuleVirusState
} from "./types";

function absolute(value: number): number {
  return value < 0 ? -value : value;
}

function fail(name: string, message: string): never {
  throw new TypeError(`${name} ${message}`);
}
function hostile<T>(name: string, operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    throw new TypeError(`${name} is not hostile-safe JSON`, { cause: error });
  }
}
function record(
  value: unknown,
  keys: readonly string[],
  name: string
): Record<string, unknown> {
  const isArray = hostile(name, () => Array.isArray(value));
  if (value === null || typeof value !== "object" || isArray)
    fail(name, "must be a plain JSON object");
  const prototype = hostile(name, () => Object.getPrototypeOf(value));
  if (prototype !== Object.prototype && prototype !== null)
    fail(name, "must be a plain JSON object");
  const actual = hostile(name, () => Reflect.ownKeys(value));
  if (
    actual.length !== keys.length ||
    actual.some(key => typeof key !== "string") ||
    keys.some(key => !actual.includes(key))
  )
    fail(name, "contains unknown or missing fields");
  const result: Record<string, unknown> = Object.create(null);
  for (const key of keys) {
    const descriptor = hostile(`${name}.${key}`, () =>
      Object.getOwnPropertyDescriptor(value, key)
    );
    if (
      descriptor === undefined ||
      !descriptor.enumerable ||
      !("value" in descriptor)
    )
      fail(`${name}.${key}`, "must be an enumerable data field");
    result[key] = descriptor.value;
  }
  return result;
}
function dataField(value: unknown, key: string, name: string): unknown {
  const isArray = hostile(name, () => Array.isArray(value));
  if (value === null || typeof value !== "object" || isArray)
    fail(name, "must be a plain JSON object");
  const descriptor = hostile(`${name}.${key}`, () =>
    Object.getOwnPropertyDescriptor(value, key)
  );
  if (
    descriptor === undefined ||
    !descriptor.enumerable ||
    !("value" in descriptor)
  )
    fail(`${name}.${key}`, "must be an enumerable data field");
  return descriptor.value;
}
function array(
  value: unknown,
  bounds: number | readonly [number, number],
  name: string
): unknown[] {
  if (!hostile(name, () => Array.isArray(value)))
    fail(name, "must be an array");
  const descriptor = hostile(`${name}.length`, () =>
    Object.getOwnPropertyDescriptor(value, "length")
  );
  if (
    descriptor === undefined ||
    !("value" in descriptor) ||
    !Number.isSafeInteger(descriptor.value)
  )
    fail(`${name}.length`, "must be a safe integer data field");
  const size = descriptor.value as number;
  const minimum = typeof bounds === "number" ? bounds : bounds[0];
  const maximum = typeof bounds === "number" ? bounds : bounds[1];
  if (size < minimum || size > maximum)
    fail(name, `must contain ${minimum} to ${maximum} entries`);
  const keys = hostile(name, () => Reflect.ownKeys(value as object));
  if (keys.length !== size + 1 || !keys.includes("length"))
    fail(name, "must be dense and contain no extra fields");
  const result: unknown[] = [];
  for (let index = 0; index < size; index += 1) {
    const descriptor = hostile(`${name}[${index}]`, () =>
      Object.getOwnPropertyDescriptor(value, String(index))
    );
    if (
      descriptor === undefined ||
      !descriptor.enumerable ||
      !("value" in descriptor)
    )
      fail(`${name}[${index}]`, "must be an enumerable data field");
    result.push(descriptor.value);
  }
  return result;
}
function integer(
  value: unknown,
  minimum: number,
  maximum: number,
  name: string
): number {
  if (
    !Number.isSafeInteger(value) ||
    Object.is(value, -0) ||
    (value as number) < minimum ||
    (value as number) > maximum
  )
    fail(name, `must be an integer from ${minimum} to ${maximum}`);
  return value as number;
}
function text(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length < 1 || value.length > 128)
    fail(name, "must contain 1 to 128 UTF-16 code units");
  return value;
}
function color(value: unknown, name: string): CapsuleVirusColor {
  if (!CAPSULE_VIRUS_COLORS.includes(value as never))
    fail(name, "must be red, yellow, or blue");
  return value as CapsuleVirusColor;
}
function pair(value: unknown, name: string): CapsuleVirusPair {
  const source = array(value, 2, name);
  return [color(source[0], `${name}[0]`), color(source[1], `${name}[1]`)];
}
function coordinate(
  value: unknown,
  name: string,
  bounded = true
): { x: number; y: number } {
  const source = record(value, ["x", "y"], name);
  return {
    x: integer(
      source.x,
      bounded ? 0 : -CAPSULE_VIRUS_WIDTH,
      bounded ? CAPSULE_VIRUS_WIDTH - 1 : CAPSULE_VIRUS_WIDTH,
      `${name}.x`
    ),
    y: integer(
      source.y,
      bounded ? 0 : -CAPSULE_VIRUS_HEIGHT,
      bounded ? CAPSULE_VIRUS_HEIGHT - 1 : CAPSULE_VIRUS_HEIGHT,
      `${name}.y`
    )
  };
}
function orientation(value: unknown, name: string): 0 | 1 | 2 | 3 {
  if (value !== 0 && value !== 1 && value !== 2 && value !== 3)
    fail(name, "must be an orientation from 0 to 3");
  return value;
}
function initialVirus(value: unknown, name: string): CapsuleVirusInitialVirus {
  const source = record(value, ["id", "color", "x", "y"], name);
  const id = text(source.id, `${name}.id`);
  if (!/^virus:(0|[1-9]\d*)$/.test(id))
    fail(`${name}.id`, "must be a canonical virus ID");
  const position = coordinate({ x: source.x, y: source.y }, name);
  return {
    id,
    color: color(source.color, `${name}.color`),
    ...position
  };
}
function settledCell(value: unknown, name: string): CapsuleVirusSettledCell {
  const source = record(value, ["id", "kind", "color", "partnerId"], name);
  const id = text(source.id, `${name}.id`);
  if (source.kind !== "virus" && source.kind !== "capsule")
    fail(`${name}.kind`, "must be virus or capsule");
  const partnerId =
    source.partnerId === null
      ? null
      : text(source.partnerId, `${name}.partnerId`);
  if (source.kind === "virus") {
    if (!/^virus:(0|[1-9]\d*)$/.test(id) || partnerId !== null)
      fail(name, "must contain a canonical unlinked virus");
  } else {
    if (!/^capsule:(0|[1-9]\d*):[ab]$/.test(id))
      fail(`${name}.id`, "must be a canonical capsule-half ID");
    if (
      partnerId !== null &&
      partnerId !== `${id.slice(0, -1)}${id.endsWith(":a") ? "b" : "a"}`
    )
      fail(
        `${name}.partnerId`,
        "must be the canonical opposite slot of the same capsule"
      );
  }
  return {
    id,
    kind: source.kind,
    color: color(source.color, `${name}.color`),
    partnerId
  };
}
function activeCapsule(
  value: unknown,
  name: string
): CapsuleVirusActiveCapsule {
  const source = record(
    value,
    ["capsuleIndex", "orientation", "origin", "colors"],
    name
  );
  return {
    capsuleIndex: integer(
      source.capsuleIndex,
      0,
      Number.MAX_SAFE_INTEGER,
      `${name}.capsuleIndex`
    ),
    orientation: orientation(source.orientation, `${name}.orientation`),
    origin: coordinate(source.origin, `${name}.origin`),
    colors: pair(source.colors, `${name}.colors`)
  };
}
function activeCell(value: unknown, name: string): CapsuleVirusActiveCell {
  const source = record(value, ["id", "slot", "color", "x", "y"], name);
  if (source.slot !== "a" && source.slot !== "b")
    fail(`${name}.slot`, "must be a or b");
  const id = text(source.id, `${name}.id`);
  if (
    !/^capsule:(0|[1-9]\d*):[ab]$/.test(id) ||
    !id.endsWith(`:${source.slot}`)
  )
    fail(`${name}.id`, "must agree with the capsule slot");
  const position = coordinate({ x: source.x, y: source.y }, name);
  return {
    id,
    slot: source.slot,
    color: color(source.color, `${name}.color`),
    ...position
  };
}
function cellSnapshot(value: unknown, name: string): CapsuleVirusCellSnapshot {
  const source = record(
    value,
    ["id", "kind", "color", "partnerId", "x", "y"],
    name
  );
  const cell = settledCell(
    {
      id: source.id,
      kind: source.kind,
      color: source.color,
      partnerId: source.partnerId
    },
    name
  );
  return {
    ...cell,
    ...coordinate({ x: source.x, y: source.y }, name)
  };
}
function activeCells(
  value: unknown,
  name: string
): readonly [CapsuleVirusActiveCell, CapsuleVirusActiveCell] {
  const source = array(value, 2, name);
  const cells = [
    activeCell(source[0], `${name}[0]`),
    activeCell(source[1], `${name}[1]`)
  ] as const;
  if (
    cells[0].slot !== "a" ||
    cells[1].slot !== "b" ||
    cells[0].id.slice(0, -1) !== cells[1].id.slice(0, -1) ||
    absolute(cells[0].x - cells[1].x) + absolute(cells[0].y - cells[1].y) !== 1
  )
    fail(name, "must describe one ordered adjacent capsule");
  return cells;
}
function assertActiveCellGeometry(
  cells: readonly [CapsuleVirusActiveCell, CapsuleVirusActiveCell],
  index: number,
  activeOrientation: 0 | 1 | 2 | 3,
  origin: { readonly x: number; readonly y: number },
  colors: CapsuleVirusPair,
  name: string
): void {
  const offset = CAPSULE_VIRUS_ORIENTATION_OFFSETS[activeOrientation];
  if (
    cells[0].id !== `capsule:${index}:a` ||
    cells[1].id !== `capsule:${index}:b` ||
    cells[0].color !== colors[0] ||
    cells[1].color !== colors[1] ||
    cells[0].x !== origin.x ||
    cells[0].y !== origin.y ||
    cells[1].x !== origin.x + offset.x ||
    cells[1].y !== origin.y + offset.y
  )
    fail(
      name,
      "contradicts its capsule identity, colors, origin, or orientation"
    );
}
function orientationFromActiveCells(
  cells: readonly [CapsuleVirusActiveCell, CapsuleVirusActiveCell],
  name: string
): 0 | 1 | 2 | 3 {
  const deltaX = cells[1].x - cells[0].x;
  const deltaY = cells[1].y - cells[0].y;
  if (deltaX === 1 && deltaY === 0) return 0;
  if (deltaX === 0 && deltaY === 1) return 1;
  if (deltaX === -1 && deltaY === 0) return 2;
  if (deltaX === 0 && deltaY === -1) return 3;
  fail(name, "does not have a canonical orientation");
}
function assertClearedMatchGeometry(
  cells: readonly CapsuleVirusCellSnapshot[],
  name: string
): void {
  const byCoordinate = new Map(
    cells.map(cell => [`${cell.x}:${cell.y}`, cell] as const)
  );
  for (const cell of cells) {
    const sameColor = (x: number, y: number): boolean =>
      byCoordinate.get(`${x}:${y}`)?.color === cell.color;
    let horizontal = 1;
    for (let x = cell.x - 1; sameColor(x, cell.y); x -= 1) horizontal += 1;
    for (let x = cell.x + 1; sameColor(x, cell.y); x += 1) horizontal += 1;
    let vertical = 1;
    for (let y = cell.y - 1; sameColor(cell.x, y); y -= 1) vertical += 1;
    for (let y = cell.y + 1; sameColor(cell.x, y); y += 1) vertical += 1;
    if (
      horizontal < CAPSULE_VIRUS_MATCH_LENGTH &&
      vertical < CAPSULE_VIRUS_MATCH_LENGTH
    )
      fail(name, "must contain only complete same-color match runs");
  }
}

function canonicalSnapshots(
  value: unknown,
  bounds: readonly [number, number],
  name: string
): readonly CapsuleVirusCellSnapshot[] {
  const cells = array(value, bounds, name).map((item, index) =>
    cellSnapshot(item, `${name}[${index}]`)
  );
  let previous = -1;
  const ids = new Set<string>();
  for (const cell of cells) {
    const current = cell.y * CAPSULE_VIRUS_WIDTH + cell.x;
    if (current <= previous || ids.has(cell.id))
      fail(name, "must use unique row-major cells and IDs");
    previous = current;
    ids.add(cell.id);
  }
  return cells;
}
function pairSnapshots(
  value: unknown,
  name: string,
  index: number
): readonly [CapsuleVirusCellSnapshot, CapsuleVirusCellSnapshot] {
  const cells = array(value, 2, name).map((item, cellIndex) =>
    cellSnapshot(item, `${name}[${cellIndex}]`)
  ) as [CapsuleVirusCellSnapshot, CapsuleVirusCellSnapshot];
  if (
    cells.some(cell => cell.kind !== "capsule") ||
    cells[0].id !== `capsule:${index}:a` ||
    cells[1].id !== `capsule:${index}:b` ||
    cells[0].partnerId !== cells[1].id ||
    cells[1].partnerId !== cells[0].id ||
    absolute(cells[0].x - cells[1].x) + absolute(cells[0].y - cells[1].y) !== 1
  )
    fail(name, "must describe the indexed reciprocal adjacent capsule");
  return cells;
}

export function snapshotCapsuleVirusConfig(value: unknown): CapsuleVirusConfig {
  const source = record(
    value,
    ["schemaVersion", "initialViruses"],
    "Capsule-virus config"
  );
  if (source.schemaVersion !== 1)
    fail("Capsule-virus config.schemaVersion", "must be 1");
  const viruses = array(
    source.initialViruses,
    [1, CAPSULE_VIRUS_WIDTH * CAPSULE_VIRUS_HEIGHT],
    "Capsule-virus config.initialViruses"
  ).map((item, index) =>
    initialVirus(item, `Capsule-virus config.initialViruses[${index}]`)
  );
  const ids = new Set<string>();
  const positions = new Set<number>();
  let previous = -1;
  for (const virus of viruses) {
    const position = virus.y * CAPSULE_VIRUS_WIDTH + virus.x;
    if (ids.has(virus.id) || positions.has(position) || position <= previous)
      fail(
        "Capsule-virus config.initialViruses",
        "must contain unique IDs in row-major coordinate order"
      );
    ids.add(virus.id);
    positions.add(position);
    previous = position;
  }
  const board = Array.from({ length: CAPSULE_VIRUS_HEIGHT }, () =>
    Array<CapsuleVirusSettledCell | null>(CAPSULE_VIRUS_WIDTH).fill(null)
  );
  for (const virus of viruses)
    board[virus.y]![virus.x] = {
      id: virus.id,
      kind: "virus",
      color: virus.color,
      partnerId: null
    };
  if (findCapsuleVirusMatchUnion(board).length !== 0)
    fail("Capsule-virus config.initialViruses", "must be initially stable");
  return freezeJson({ schemaVersion: 1, initialViruses: viruses });
}
export function validateCapsuleVirusConfig(
  value: unknown
): asserts value is CapsuleVirusConfig {
  snapshotCapsuleVirusConfig(value);
}
export function isCapsuleVirusConfig(
  value: unknown
): value is CapsuleVirusConfig {
  try {
    snapshotCapsuleVirusConfig(value);
    return true;
  } catch {
    return false;
  }
}

function captureBoard(value: unknown, name: string): CapsuleVirusBoard {
  return array(value, CAPSULE_VIRUS_HEIGHT, name).map((row, y) =>
    array(row, CAPSULE_VIRUS_WIDTH, `${name}[${y}]`).map((cell, x) =>
      cell === null ? null : settledCell(cell, `${name}[${y}][${x}]`)
    )
  );
}
function assertBoardLinks(
  board: CapsuleVirusBoard,
  nextCapsuleIndex: number,
  name: string
): number {
  const locations = new Map<
    string,
    { x: number; y: number; cell: CapsuleVirusSettledCell }
  >();
  const halves = new Map<number, Map<string, CapsuleVirusSettledCell>>();
  let viruses = 0;
  for (let y = 0; y < CAPSULE_VIRUS_HEIGHT; y += 1)
    for (let x = 0; x < CAPSULE_VIRUS_WIDTH; x += 1) {
      const cell = board[y]?.[x] ?? null;
      if (cell === null) continue;
      if (locations.has(cell.id)) fail(name, "contains duplicate entity IDs");
      locations.set(cell.id, { x, y, cell });
      if (cell.kind === "virus") {
        viruses += 1;
        continue;
      }
      const match = /^capsule:(0|[1-9]\d*):([ab])$/.exec(cell.id)!;
      const index = Number(match[1]);
      if (!Number.isSafeInteger(index) || index >= nextCapsuleIndex)
        fail(name, "contains a capsule index outside its consumed range");
      let slots = halves.get(index);
      if (slots === undefined) {
        slots = new Map();
        halves.set(index, slots);
      }
      if (slots.has(match[2]!)) fail(name, "contains a duplicate capsule slot");
      slots.set(match[2]!, cell);
    }
  for (const location of locations.values()) {
    if (location.cell.kind !== "capsule" || location.cell.partnerId === null)
      continue;
    const partner = locations.get(location.cell.partnerId);
    if (
      partner?.cell.kind !== "capsule" ||
      partner.cell.partnerId !== location.cell.id ||
      absolute(partner.x - location.x) + absolute(partner.y - location.y) !== 1
    )
      fail(name, "contains a dangling, asymmetric, or non-adjacent link");
  }
  for (const slots of halves.values()) {
    const a = slots.get("a");
    const b = slots.get("b");
    if (a !== undefined && b !== undefined) {
      if (a.partnerId !== b.id || b.partnerId !== a.id)
        fail(name, "contains two surviving halves without a reciprocal link");
    } else if ((a ?? b)!.partnerId !== null)
      fail(name, "contains a single surviving half with a link");
  }
  return viruses;
}

export function snapshotCapsuleVirusState(value: unknown): CapsuleVirusState {
  const source = record(
    value,
    [
      "schemaVersion",
      "board",
      "active",
      "bag",
      "nextCapsuleIndex",
      "virusCount",
      "groundedSinceTick",
      "status"
    ],
    "Capsule-virus state"
  );
  if (source.schemaVersion !== 1)
    fail("Capsule-virus state.schemaVersion", "must be 1");
  const board = captureBoard(source.board, "Capsule-virus state.board");
  const nextCapsuleIndex = integer(
    source.nextCapsuleIndex,
    0,
    Number.MAX_SAFE_INTEGER,
    "Capsule-virus state.nextCapsuleIndex"
  );
  const virusCount = integer(
    source.virusCount,
    0,
    CAPSULE_VIRUS_WIDTH * CAPSULE_VIRUS_HEIGHT,
    "Capsule-virus state.virusCount"
  );
  if (
    assertBoardLinks(board, nextCapsuleIndex, "Capsule-virus state.board") !==
    virusCount
  )
    fail(
      "Capsule-virus state.virusCount",
      "must equal the settled virus count"
    );
  if (findCapsuleVirusMatchUnion(board).length !== 0)
    fail("Capsule-virus state.board", "must be stable");
  const bagSource = record(
    source.bag,
    ["generation", "remaining"],
    "Capsule-virus state.bag"
  );
  const generation = integer(
    bagSource.generation,
    0,
    CAPSULE_VIRUS_MAX_BAG_GENERATION,
    "Capsule-virus state.bag.generation"
  );
  const remaining = array(
    bagSource.remaining,
    [0, 8],
    "Capsule-virus state.bag.remaining"
  ).map((item, index) =>
    pair(item, `Capsule-virus state.bag.remaining[${index}]`)
  );
  const pairKeys = remaining.map(item => `${item[0]}:${item[1]}`);
  const expectedCapsuleIndex = generation * 9 - remaining.length;
  if (
    new Set(pairKeys).size !== pairKeys.length ||
    (generation === 0 && remaining.length !== 0) ||
    nextCapsuleIndex !== expectedCapsuleIndex
  )
    fail(
      "Capsule-virus state.bag",
      "must match its exact nine-pair consumption history"
    );
  const active =
    source.active === null
      ? null
      : activeCapsule(source.active, "Capsule-virus state.active");
  if (
    active !== null &&
    (active.capsuleIndex !== nextCapsuleIndex - 1 ||
      !canPlaceCapsuleVirusActive(active, board))
  )
    fail("Capsule-virus state.active", "must be the latest placeable capsule");
  if (active !== null) {
    const activeA = `capsule:${active.capsuleIndex}:a`;
    const activeB = `capsule:${active.capsuleIndex}:b`;
    for (const row of board)
      for (const cell of row)
        if (cell?.id === activeA || cell?.id === activeB)
          fail(
            "Capsule-virus state.active",
            "duplicates an active capsule half on the settled board"
          );
  }
  const groundedSinceTick =
    source.groundedSinceTick === null
      ? null
      : integer(
          source.groundedSinceTick,
          0,
          Number.MAX_SAFE_INTEGER,
          "Capsule-virus state.groundedSinceTick"
        );
  if (
    groundedSinceTick !== null &&
    (active === null ||
      canPlaceCapsuleVirusActive(
        translateCapsuleVirusActive(active, 0, 1),
        board
      ))
  )
    fail(
      "Capsule-virus state.groundedSinceTick",
      "requires a grounded capsule"
    );
  if (source.status === "playing") {
    if (
      virusCount === 0 ||
      (active === null &&
        (nextCapsuleIndex !== 0 || generation !== 0 || remaining.length !== 0))
    )
      fail("Capsule-virus state", "has inconsistent playing fields");
  } else if (source.status === "won") {
    if (virusCount !== 0 || active !== null || groundedSinceTick !== null)
      fail("Capsule-virus state", "has inconsistent won fields");
  } else if (source.status === "lost") {
    if (virusCount === 0 || active !== null || groundedSinceTick !== null)
      fail("Capsule-virus state", "has inconsistent lost fields");
  } else fail("Capsule-virus state.status", "must be playing, won, or lost");
  return freezeJson({
    schemaVersion: 1,
    board,
    active,
    bag: { generation, remaining },
    nextCapsuleIndex,
    virusCount,
    groundedSinceTick,
    status: source.status
  } as CapsuleVirusState);
}
export function validateCapsuleVirusState(
  value: unknown
): asserts value is CapsuleVirusState {
  snapshotCapsuleVirusState(value);
}
export function isCapsuleVirusState(
  value: unknown
): value is CapsuleVirusState {
  try {
    snapshotCapsuleVirusState(value);
    return true;
  } catch {
    return false;
  }
}

export function snapshotCapsuleVirusCommand(
  value: unknown
): CapsuleVirusCommand {
  const kind = dataField(value, "kind", "Capsule-virus command");
  if (dataField(value, "schemaVersion", "Capsule-virus command") !== 1)
    fail("Capsule-virus command.schemaVersion", "must be 1");
  if (kind === "move") {
    const source = record(
      value,
      ["schemaVersion", "kind", "deltaX"],
      "Capsule-virus command"
    );
    if (source.deltaX !== -1 && source.deltaX !== 1)
      fail("Capsule-virus command.deltaX", "must be -1 or 1");
    return freezeJson({ schemaVersion: 1, kind, deltaX: source.deltaX });
  }
  if (kind === "rotate") {
    const source = record(
      value,
      ["schemaVersion", "kind", "direction"],
      "Capsule-virus command"
    );
    if (
      source.direction !== "clockwise" &&
      source.direction !== "counterclockwise"
    )
      fail("Capsule-virus command.direction", "is unknown");
    return freezeJson({ schemaVersion: 1, kind, direction: source.direction });
  }
  if (kind === "soft-drop" || kind === "hard-drop") {
    record(value, ["schemaVersion", "kind"], "Capsule-virus command");
    return freezeJson({ schemaVersion: 1, kind });
  }
  fail("Capsule-virus command.kind", "is unknown");
}
export function validateCapsuleVirusCommand(
  value: unknown
): asserts value is CapsuleVirusCommand {
  snapshotCapsuleVirusCommand(value);
}
export function isCapsuleVirusCommand(
  value: unknown
): value is CapsuleVirusCommand {
  try {
    snapshotCapsuleVirusCommand(value);
    return true;
  } catch {
    return false;
  }
}

function eventDepth(value: unknown, name: string): number {
  return integer(value, 1, 32, name);
}
function capsuleIndex(value: unknown, name: string): number {
  return integer(value, 0, Number.MAX_SAFE_INTEGER, name);
}
function movement(value: unknown, name: string): CapsuleVirusMovement {
  const source = record(
    value,
    ["id", "color", "partnerId", "from", "to"],
    name
  );
  const from = coordinate(source.from, `${name}.from`);
  const to = coordinate(source.to, `${name}.to`);
  const id = text(source.id, `${name}.id`);
  if (
    to.x !== from.x ||
    to.y !== from.y + 1 ||
    !/^capsule:(0|[1-9]\d*):[ab]$/.test(id)
  )
    fail(name, "must describe one canonical capsule-half downward step");
  const partnerId =
    source.partnerId === null
      ? null
      : text(source.partnerId, `${name}.partnerId`);
  if (
    partnerId !== null &&
    partnerId !== `${id.slice(0, -1)}${id.endsWith(":a") ? "b" : "a"}`
  )
    fail(name, "contains a non-reciprocal capsule partner identity");
  return {
    id,
    color: color(source.color, `${name}.color`),
    partnerId,
    from,
    to
  };
}
type MovementCause = "move" | "gravity" | "soft-drop" | "hard-drop";

export function snapshotCapsuleVirusEvent(value: unknown): CapsuleVirusEvent {
  const kind = dataField(value, "kind", "Capsule-virus event");
  if (dataField(value, "schemaVersion", "Capsule-virus event") !== 1)
    fail("Capsule-virus event.schemaVersion", "must be 1");
  let result: CapsuleVirusEvent;
  switch (kind) {
    case "capsule-spawned": {
      const s = record(
        value,
        [
          "schemaVersion",
          "kind",
          "capsuleIndex",
          "orientation",
          "origin",
          "colors",
          "cells"
        ],
        "Capsule-virus event"
      );
      const index = capsuleIndex(
        s.capsuleIndex,
        "Capsule-virus event.capsuleIndex"
      );
      if (s.orientation !== 0)
        fail("Capsule-virus event.orientation", "must be zero at spawn");
      const origin = coordinate(s.origin, "Capsule-virus event.origin");
      const colors = pair(s.colors, "Capsule-virus event.colors");
      const cells = activeCells(s.cells, "Capsule-virus event.cells");
      if (
        origin.x !== CAPSULE_VIRUS_SPAWN_ORIGIN.x ||
        origin.y !== CAPSULE_VIRUS_SPAWN_ORIGIN.y
      )
        fail(
          "Capsule-virus event.origin",
          "must be the canonical spawn origin"
        );
      assertActiveCellGeometry(
        cells,
        index,
        0,
        origin,
        colors,
        "Capsule-virus event.cells"
      );
      result = {
        schemaVersion: 1,
        kind,
        capsuleIndex: index,
        orientation: 0,
        origin,
        colors,
        cells
      };
      break;
    }
    case "capsule-moved": {
      const s = record(
        value,
        [
          "schemaVersion",
          "kind",
          "capsuleIndex",
          "cause",
          "fromOrigin",
          "toOrigin",
          "fromCells",
          "toCells"
        ],
        "Capsule-virus event"
      );
      if (
        !(["move", "gravity", "soft-drop", "hard-drop"] as const).includes(
          s.cause as never
        )
      )
        fail("Capsule-virus event.cause", "is unknown");
      const index = capsuleIndex(
        s.capsuleIndex,
        "Capsule-virus event.capsuleIndex"
      );
      const fromOrigin = coordinate(
        s.fromOrigin,
        "Capsule-virus event.fromOrigin"
      );
      const toOrigin = coordinate(s.toOrigin, "Capsule-virus event.toOrigin");
      const horizontal = absolute(fromOrigin.x - toOrigin.x);
      const vertical = toOrigin.y - fromOrigin.y;
      if (
        (s.cause === "move" && (horizontal !== 1 || vertical !== 0)) ||
        ((s.cause === "gravity" || s.cause === "soft-drop") &&
          (horizontal !== 0 || vertical !== 1)) ||
        (s.cause === "hard-drop" && (horizontal !== 0 || vertical < 1))
      )
        fail(
          "Capsule-virus event",
          "contains an invalid movement displacement"
        );
      const fromCells = activeCells(
        s.fromCells,
        "Capsule-virus event.fromCells"
      );
      const toCells = activeCells(s.toCells, "Capsule-virus event.toCells");
      const activeOrientation = orientationFromActiveCells(
        fromCells,
        "Capsule-virus event.fromCells"
      );
      const colors: CapsuleVirusPair = [fromCells[0].color, fromCells[1].color];
      assertActiveCellGeometry(
        fromCells,
        index,
        activeOrientation,
        fromOrigin,
        colors,
        "Capsule-virus event.fromCells"
      );
      assertActiveCellGeometry(
        toCells,
        index,
        activeOrientation,
        toOrigin,
        colors,
        "Capsule-virus event.toCells"
      );
      result = {
        schemaVersion: 1,
        kind,
        capsuleIndex: index,
        cause: s.cause as MovementCause,
        fromOrigin,
        toOrigin,
        fromCells,
        toCells
      };
      break;
    }
    case "capsule-rotated": {
      const s = record(
        value,
        [
          "schemaVersion",
          "kind",
          "capsuleIndex",
          "direction",
          "fromOrientation",
          "toOrientation",
          "fromOrigin",
          "toOrigin",
          "kick",
          "fromCells",
          "toCells"
        ],
        "Capsule-virus event"
      );
      if (s.direction !== "clockwise" && s.direction !== "counterclockwise")
        fail("Capsule-virus event.direction", "is unknown");
      const index = capsuleIndex(
        s.capsuleIndex,
        "Capsule-virus event.capsuleIndex"
      );
      const fromOrientation = orientation(
        s.fromOrientation,
        "Capsule-virus event.fromOrientation"
      );
      const toOrientation = orientation(
        s.toOrientation,
        "Capsule-virus event.toOrientation"
      );
      const expected =
        (fromOrientation + (s.direction === "clockwise" ? 1 : 3)) % 4;
      if (toOrientation !== expected)
        fail("Capsule-virus event", "contains an invalid rotation");
      const fromOrigin = coordinate(
        s.fromOrigin,
        "Capsule-virus event.fromOrigin"
      );
      const toOrigin = coordinate(s.toOrigin, "Capsule-virus event.toOrigin");
      const kick = coordinate(s.kick, "Capsule-virus event.kick", false);
      if (
        toOrigin.x - fromOrigin.x !== kick.x ||
        toOrigin.y - fromOrigin.y !== kick.y ||
        !CAPSULE_VIRUS_ROTATION_KICKS.some(
          candidate => candidate.x === kick.x && candidate.y === kick.y
        )
      )
        fail("Capsule-virus event.kick", "must be the applied canonical kick");
      const fromCells = activeCells(
        s.fromCells,
        "Capsule-virus event.fromCells"
      );
      const toCells = activeCells(s.toCells, "Capsule-virus event.toCells");
      const colors: CapsuleVirusPair = [fromCells[0].color, fromCells[1].color];
      assertActiveCellGeometry(
        fromCells,
        index,
        fromOrientation,
        fromOrigin,
        colors,
        "Capsule-virus event.fromCells"
      );
      assertActiveCellGeometry(
        toCells,
        index,
        toOrientation,
        toOrigin,
        colors,
        "Capsule-virus event.toCells"
      );
      result = {
        schemaVersion: 1,
        kind,
        capsuleIndex: index,
        direction: s.direction,
        fromOrientation,
        toOrientation,
        fromOrigin,
        toOrigin,
        kick,
        fromCells,
        toCells
      };
      break;
    }
    case "capsule-grounded": {
      const s = record(
        value,
        ["schemaVersion", "kind", "capsuleIndex", "tick", "cells"],
        "Capsule-virus event"
      );
      const index = capsuleIndex(
        s.capsuleIndex,
        "Capsule-virus event.capsuleIndex"
      );
      const cells = activeCells(s.cells, "Capsule-virus event.cells");
      if (
        cells[0].id !== `capsule:${index}:a` ||
        cells[1].id !== `capsule:${index}:b`
      )
        fail("Capsule-virus event.cells", "must agree with its capsule index");
      result = {
        schemaVersion: 1,
        kind,
        capsuleIndex: index,
        tick: integer(
          s.tick,
          0,
          Number.MAX_SAFE_INTEGER,
          "Capsule-virus event.tick"
        ),
        cells
      };
      break;
    }
    case "capsule-locked": {
      const s = record(
        value,
        ["schemaVersion", "kind", "capsuleIndex", "cells"],
        "Capsule-virus event"
      );
      const index = capsuleIndex(
        s.capsuleIndex,
        "Capsule-virus event.capsuleIndex"
      );
      result = {
        schemaVersion: 1,
        kind,
        capsuleIndex: index,
        cells: pairSnapshots(s.cells, "Capsule-virus event.cells", index)
      };
      break;
    }
    case "resolution-started": {
      const s = record(
        value,
        ["schemaVersion", "kind", "depth"],
        "Capsule-virus event"
      );
      result = {
        schemaVersion: 1,
        kind,
        depth: eventDepth(s.depth, "Capsule-virus event.depth")
      };
      break;
    }
    case "links-severed": {
      const s = record(
        value,
        ["schemaVersion", "kind", "depth", "links"],
        "Capsule-virus event"
      );
      const links = array(s.links, [1, 64], "Capsule-virus event.links").map(
        (item, index) => {
          const link = record(
            item,
            ["survivor", "clearedId"],
            `Capsule-virus event.links[${index}]`
          );
          const survivor = cellSnapshot(
            link.survivor,
            `Capsule-virus event.links[${index}].survivor`
          );
          const clearedId = text(
            link.clearedId,
            `Capsule-virus event.links[${index}].clearedId`
          );
          if (
            survivor.kind !== "capsule" ||
            survivor.partnerId !== null ||
            survivor.id === clearedId
          )
            fail(
              `Capsule-virus event.links[${index}]`,
              "must describe a severed survivor"
            );
          return { survivor, clearedId };
        }
      );
      let previous = -1;
      const survivors = new Set<string>();
      const cleared = new Set<string>();
      for (const link of links) {
        const position =
          link.survivor.y * CAPSULE_VIRUS_WIDTH + link.survivor.x;
        const expectedClearedId =
          `${link.survivor.id.slice(0, -1)}` +
          (link.survivor.id.endsWith(":a") ? "b" : "a");
        if (
          position <= previous ||
          survivors.has(link.survivor.id) ||
          cleared.has(link.clearedId) ||
          link.clearedId !== expectedClearedId
        )
          fail(
            "Capsule-virus event.links",
            "must be unique, reciprocal, and survivor-row-major"
          );
        previous = position;
        survivors.add(link.survivor.id);
        cleared.add(link.clearedId);
      }
      result = {
        schemaVersion: 1,
        kind,
        depth: eventDepth(s.depth, "Capsule-virus event.depth"),
        links
      };
      break;
    }
    case "cells-cleared": {
      const s = record(
        value,
        [
          "schemaVersion",
          "kind",
          "depth",
          "cells",
          "virusesCleared",
          "virusesRemaining"
        ],
        "Capsule-virus event"
      );
      const cells = canonicalSnapshots(
        s.cells,
        [
          CAPSULE_VIRUS_MATCH_LENGTH,
          CAPSULE_VIRUS_WIDTH * CAPSULE_VIRUS_HEIGHT
        ],
        "Capsule-virus event.cells"
      );
      assertClearedMatchGeometry(cells, "Capsule-virus event.cells");
      const virusesCleared = integer(
        s.virusesCleared,
        0,
        cells.length,
        "Capsule-virus event.virusesCleared"
      );
      if (cells.filter(cell => cell.kind === "virus").length !== virusesCleared)
        fail(
          "Capsule-virus event.virusesCleared",
          "must equal cleared virus cells"
        );
      result = {
        schemaVersion: 1,
        kind,
        depth: eventDepth(s.depth, "Capsule-virus event.depth"),
        cells,
        virusesCleared,
        virusesRemaining: integer(
          s.virusesRemaining,
          0,
          CAPSULE_VIRUS_WIDTH * CAPSULE_VIRUS_HEIGHT,
          "Capsule-virus event.virusesRemaining"
        )
      };
      break;
    }
    case "gravity-applied": {
      const s = record(
        value,
        ["schemaVersion", "kind", "depth", "wave", "movements"],
        "Capsule-virus event"
      );
      const movements = array(
        s.movements,
        [1, CAPSULE_VIRUS_WIDTH * CAPSULE_VIRUS_HEIGHT],
        "Capsule-virus event.movements"
      ).map((item, index) =>
        movement(item, `Capsule-virus event.movements[${index}]`)
      );
      const ids = new Set(movements.map(item => item.id));
      const destinations = new Set(
        movements.map(item => `${item.to.x}:${item.to.y}`)
      );
      const byId = new Map(movements.map(item => [item.id, item] as const));
      let previous = -1;
      for (const item of movements) {
        const source = item.from.y * CAPSULE_VIRUS_WIDTH + item.from.x;
        if (source <= previous)
          fail(
            "Capsule-virus event.movements",
            "must use canonical source-row-major order"
          );
        previous = source;
        if (item.partnerId === null) continue;
        const partner = byId.get(item.partnerId);
        if (
          partner === undefined ||
          partner.partnerId !== item.id ||
          absolute(partner.from.x - item.from.x) +
            absolute(partner.from.y - item.from.y) !==
            1 ||
          partner.to.x - partner.from.x !== item.to.x - item.from.x ||
          partner.to.y - partner.from.y !== item.to.y - item.from.y
        )
          fail(
            "Capsule-virus event.movements",
            "must move every reciprocal pair as one component"
          );
      }
      if (
        ids.size !== movements.length ||
        destinations.size !== movements.length
      )
        fail(
          "Capsule-virus event.movements",
          "must contain unique entities and destinations"
        );
      result = {
        schemaVersion: 1,
        kind,
        depth: eventDepth(s.depth, "Capsule-virus event.depth"),
        wave: integer(s.wave, 1, 15, "Capsule-virus event.wave"),
        movements
      };
      break;
    }
    case "chain-completed": {
      const s = record(
        value,
        ["schemaVersion", "kind", "depth", "virusCount"],
        "Capsule-virus event"
      );
      result = {
        schemaVersion: 1,
        kind,
        depth: eventDepth(s.depth, "Capsule-virus event.depth"),
        virusCount: integer(
          s.virusCount,
          0,
          CAPSULE_VIRUS_WIDTH * CAPSULE_VIRUS_HEIGHT,
          "Capsule-virus event.virusCount"
        )
      };
      break;
    }
    case "board-stabilized": {
      const s = record(
        value,
        ["schemaVersion", "kind", "virusCount"],
        "Capsule-virus event"
      );
      result = {
        schemaVersion: 1,
        kind,
        virusCount: integer(
          s.virusCount,
          0,
          CAPSULE_VIRUS_WIDTH * CAPSULE_VIRUS_HEIGHT,
          "Capsule-virus event.virusCount"
        )
      };
      break;
    }
    case "game-won": {
      const s = record(
        value,
        ["schemaVersion", "kind", "virusCount"],
        "Capsule-virus event"
      );
      if (s.virusCount !== 0)
        fail("Capsule-virus event.virusCount", "must be zero");
      result = { schemaVersion: 1, kind, virusCount: 0 };
      break;
    }
    case "game-lost": {
      const s = record(
        value,
        ["schemaVersion", "kind", "reason", "virusCount"],
        "Capsule-virus event"
      );
      if (s.reason !== "blocked-spawn")
        fail("Capsule-virus event.reason", "is unknown");
      result = {
        schemaVersion: 1,
        kind,
        reason: "blocked-spawn",
        virusCount: integer(
          s.virusCount,
          1,
          CAPSULE_VIRUS_WIDTH * CAPSULE_VIRUS_HEIGHT,
          "Capsule-virus event.virusCount"
        )
      };
      break;
    }
    default:
      fail("Capsule-virus event.kind", "is unknown");
  }
  return freezeJson(result);
}
export function validateCapsuleVirusEvent(
  value: unknown
): asserts value is CapsuleVirusEvent {
  snapshotCapsuleVirusEvent(value);
}
export function isCapsuleVirusEvent(
  value: unknown
): value is CapsuleVirusEvent {
  try {
    snapshotCapsuleVirusEvent(value);
    return true;
  } catch {
    return false;
  }
}

export function snapshotCapsuleVirusSchedulerPayload(
  value: unknown
): CapsuleVirusSchedulerPayload {
  const source = record(
    value,
    ["schemaVersion", "kind"],
    "Capsule-virus scheduler payload"
  );
  if (
    source.schemaVersion !== 1 ||
    (source.kind !== "gravity" && source.kind !== "lock")
  )
    fail(
      "Capsule-virus scheduler payload",
      "must be version 1 gravity or lock"
    );
  return freezeJson({ schemaVersion: 1, kind: source.kind });
}
export function validateCapsuleVirusSchedulerPayload(
  value: unknown
): asserts value is CapsuleVirusSchedulerPayload {
  snapshotCapsuleVirusSchedulerPayload(value);
}
export function isCapsuleVirusSchedulerPayload(
  value: unknown
): value is CapsuleVirusSchedulerPayload {
  try {
    snapshotCapsuleVirusSchedulerPayload(value);
    return true;
  } catch {
    return false;
  }
}

export function snapshotCapsuleVirusSchedulerState(
  value: unknown
): CapsuleVirusSchedulerState {
  const source = record(
    value,
    ["nextSequence", "items"],
    "Capsule-virus scheduler"
  );
  const nextSequence = integer(
    source.nextSequence,
    0,
    Number.MAX_SAFE_INTEGER,
    "Capsule-virus scheduler.nextSequence"
  );
  const items = array(
    source.items,
    [0, 2],
    "Capsule-virus scheduler.items"
  ).map((item, index) => {
    const captured = record(
      item,
      ["id", "dueTick", "priority", "sequence", "payload"],
      `Capsule-virus scheduler.items[${index}]`
    );
    const payload = snapshotCapsuleVirusSchedulerPayload(captured.payload);
    const expectedId =
      payload.kind === "gravity"
        ? CAPSULE_VIRUS_GRAVITY_ID
        : CAPSULE_VIRUS_LOCK_ID;
    const expectedPriority = payload.kind === "gravity" ? 10 : 0;
    if (captured.id !== expectedId || captured.priority !== expectedPriority)
      fail(
        `Capsule-virus scheduler.items[${index}]`,
        "has inconsistent ID or priority"
      );
    return {
      id: expectedId,
      dueTick: integer(
        captured.dueTick,
        1,
        Number.MAX_SAFE_INTEGER,
        `Capsule-virus scheduler.items[${index}].dueTick`
      ),
      priority: expectedPriority,
      sequence: integer(
        captured.sequence,
        0,
        Number.MAX_SAFE_INTEGER,
        `Capsule-virus scheduler.items[${index}].sequence`
      ),
      payload
    };
  });
  try {
    return createSchedulerState({ nextSequence, items });
  } catch (error) {
    throw new TypeError("Capsule-virus scheduler is invalid", { cause: error });
  }
}
export function validateCapsuleVirusSchedulerState(
  value: unknown
): asserts value is CapsuleVirusSchedulerState {
  snapshotCapsuleVirusSchedulerState(value);
}
export function isCapsuleVirusSchedulerState(
  value: unknown
): value is CapsuleVirusSchedulerState {
  try {
    snapshotCapsuleVirusSchedulerState(value);
    return true;
  } catch {
    return false;
  }
}

export function freezeCapsuleVirusEvents(
  events: CapsuleVirusEvent[]
): readonly CapsuleVirusEvent[] {
  for (const event of events) validateCapsuleVirusEvent(event);
  return freezeJson(events);
}
