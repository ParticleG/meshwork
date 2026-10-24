import { freezeJson } from "@meshwork/core";
import {
  boardFromRowMajor,
  findMatchUnion,
  hasLegalSwap,
  MATCH_THREE_HEIGHT,
  MATCH_THREE_WIDTH
} from "./mechanics";
import {
  MATCH_THREE_COLORS,
  type MatchThreeBoard,
  type MatchThreeColoredCell,
  type MatchThreeCommand,
  type MatchThreeConfig,
  type MatchThreeCoordinate,
  type MatchThreeEvent,
  type MatchThreeMovement,
  type MatchThreeState
} from "./types";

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
  length: number | readonly [number, number],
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
  const minimum = typeof length === "number" ? length : length[0];
  const maximum = typeof length === "number" ? length : length[1];
  if (size < minimum || size > maximum)
    fail(name, `must contain ${minimum} to ${maximum} entries`);
  const keys = hostile(name, () => Reflect.ownKeys(value as object));
  if (keys.length !== size + 1 || !keys.includes("length"))
    fail(name, "must be dense and contain no extra fields");
  const result: unknown[] = [];
  for (let index = 0; index < size; index += 1) {
    const item = hostile(`${name}[${index}]`, () =>
      Object.getOwnPropertyDescriptor(value, String(index))
    );
    if (item === undefined || !item.enumerable || !("value" in item))
      fail(`${name}[${index}]`, "must be an enumerable data field");
    result.push(item.value);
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
function color(value: unknown, name: string) {
  if (!MATCH_THREE_COLORS.includes(value as never))
    fail(name, "must be a canonical match-three color");
  return value as (typeof MATCH_THREE_COLORS)[number];
}
function coordinate(value: unknown, name: string): MatchThreeCoordinate {
  const source = record(value, ["x", "y"], name);
  return {
    x: integer(source.x, 0, MATCH_THREE_WIDTH - 1, `${name}.x`),
    y: integer(source.y, 0, MATCH_THREE_HEIGHT - 1, `${name}.y`)
  };
}
function board(value: unknown, nullable: boolean, name: string) {
  return array(value, MATCH_THREE_HEIGHT, name).map((row, y) =>
    array(row, MATCH_THREE_WIDTH, `${name}[${y}]`).map((cell, x) =>
      cell === null && nullable ? null : color(cell, `${name}[${y}][${x}]`)
    )
  );
}
function coloredCell(value: unknown, name: string): MatchThreeColoredCell {
  const source = record(value, ["x", "y", "color"], name);
  return {
    ...coordinate({ x: source.x, y: source.y }, name),
    color: color(source.color, `${name}.color`)
  };
}
function movement(value: unknown, name: string): MatchThreeMovement {
  const source = record(value, ["color", "from", "to"], name);
  return {
    color: color(source.color, `${name}.color`),
    from: coordinate(source.from, `${name}.from`),
    to: coordinate(source.to, `${name}.to`)
  };
}
function coordinateIndex(value: MatchThreeCoordinate): number {
  return value.y * MATCH_THREE_WIDTH + value.x;
}
function canonicalColoredCells(
  value: unknown,
  length: number | readonly [number, number],
  name: string,
  requireFullBoard = false
): readonly MatchThreeColoredCell[] {
  const cells = array(value, length, name).map((cell, index) =>
    coloredCell(cell, `${name}[${index}]`)
  );
  let previous = -1;
  for (let index = 0; index < cells.length; index += 1) {
    const current = coordinateIndex(cells[index]!);
    if (current <= previous || (requireFullBoard && current !== index))
      fail(name, "must contain unique coordinates in row-major order");
    previous = current;
  }
  return cells;
}
function assertClearedGeometry(
  cells: readonly MatchThreeColoredCell[],
  name: string
): void {
  const colors = new Map<number, MatchThreeColoredCell["color"]>();
  for (const cell of cells) colors.set(coordinateIndex(cell), cell.color);
  for (const cell of cells) {
    const same = (x: number, y: number): boolean =>
      x >= 0 &&
      x < MATCH_THREE_WIDTH &&
      y >= 0 &&
      y < MATCH_THREE_HEIGHT &&
      colors.get(y * MATCH_THREE_WIDTH + x) === cell.color;
    let horizontal = 1;
    for (let x = cell.x - 1; same(x, cell.y); x -= 1) horizontal += 1;
    for (let x = cell.x + 1; same(x, cell.y); x += 1) horizontal += 1;
    let vertical = 1;
    for (let y = cell.y - 1; same(cell.x, y); y -= 1) vertical += 1;
    for (let y = cell.y + 1; same(cell.x, y); y += 1) vertical += 1;
    if (horizontal < 3 && vertical < 3)
      fail(name, "must contain only complete same-color match runs");
  }
}
function assertRefillGeometry(
  cells: readonly MatchThreeColoredCell[],
  name: string
): void {
  const nextRow = new Uint8Array(MATCH_THREE_WIDTH);
  for (const cell of cells) {
    const expectedRow = nextRow[cell.x];
    if (expectedRow === undefined || cell.y !== expectedRow)
      fail(name, "must fill top-contiguous rows in each column");
    nextRow[cell.x] = expectedRow + 1;
  }
}

function canonicalMovements(
  value: unknown,
  name: string
): readonly MatchThreeMovement[] {
  const movements = array(value, [0, 64], name).map((item, index) =>
    movement(item, `${name}[${index}]`)
  );
  const from = new Set<number>();
  const to = new Set<number>();
  let previous: readonly [number, number, number] | null = null;
  const previousSourceByColumn = new Int16Array(MATCH_THREE_WIDTH);
  previousSourceByColumn.fill(-1);
  for (const item of movements) {
    const fromIndex = coordinateIndex(item.from);
    const toIndex = coordinateIndex(item.to);
    if (
      item.from.x !== item.to.x ||
      item.to.y <= item.from.y ||
      from.has(fromIndex) ||
      to.has(toIndex)
    )
      fail(name, "must contain unique downward movements");
    const previousSource = previousSourceByColumn[item.from.x];
    if (previousSource === undefined || item.from.y <= previousSource)
      fail(name, "must preserve vertical source order");
    const order = [item.to.y, item.to.x, item.from.y] as const;
    if (
      previous !== null &&
      (order[0] < previous[0] ||
        (order[0] === previous[0] && order[1] < previous[1]) ||
        (order[0] === previous[0] &&
          order[1] === previous[1] &&
          order[2] <= previous[2]))
    )
      fail(name, "must use canonical destination-row-major order");
    from.add(fromIndex);
    to.add(toIndex);
    previousSourceByColumn[item.from.x] = item.from.y;
    previous = order;
  }
  return movements;
}
function assertStablePlayable(value: MatchThreeBoard, name: string): void {
  if (findMatchUnion(value).length !== 0) fail(name, "must be stable");
  if (!hasLegalSwap(value)) fail(name, "must contain a legal swap");
}

export function snapshotMatchThreeConfig(value: unknown): MatchThreeConfig {
  const source = record(
    value,
    ["schemaVersion", "initialBoard", "moveLimit", "targetScore"],
    "Match-three config"
  );
  if (source.schemaVersion !== 1)
    fail("Match-three config.schemaVersion", "must be 1");
  const initialBoard = board(
    source.initialBoard,
    false,
    "Match-three config.initialBoard"
  ) as MatchThreeBoard;
  assertStablePlayable(initialBoard, "Match-three config.initialBoard");
  return freezeJson({
    schemaVersion: 1,
    initialBoard,
    moveLimit: integer(
      source.moveLimit,
      1,
      Number.MAX_SAFE_INTEGER,
      "Match-three config.moveLimit"
    ),
    targetScore: integer(
      source.targetScore,
      1,
      Number.MAX_SAFE_INTEGER,
      "Match-three config.targetScore"
    )
  });
}
export function validateMatchThreeConfig(
  value: unknown
): asserts value is MatchThreeConfig {
  snapshotMatchThreeConfig(value);
}
export function isMatchThreeConfig(value: unknown): value is MatchThreeConfig {
  try {
    snapshotMatchThreeConfig(value);
    return true;
  } catch {
    return false;
  }
}

export function snapshotMatchThreeCommand(value: unknown): MatchThreeCommand {
  const source = record(
    value,
    ["schemaVersion", "kind", "from", "to"],
    "Match-three command"
  );
  if (source.schemaVersion !== 1 || source.kind !== "swap")
    fail("Match-three command", "must be a version 1 swap");
  const from = coordinate(source.from, "Match-three command.from");
  const to = coordinate(source.to, "Match-three command.to");
  return freezeJson({ schemaVersion: 1, kind: "swap", from, to });
}
export function validateMatchThreeCommand(
  value: unknown
): asserts value is MatchThreeCommand {
  snapshotMatchThreeCommand(value);
}
export function isMatchThreeCommand(
  value: unknown
): value is MatchThreeCommand {
  try {
    snapshotMatchThreeCommand(value);
    return true;
  } catch {
    return false;
  }
}

export function snapshotMatchThreeState(value: unknown): MatchThreeState {
  const source = record(
    value,
    [
      "schemaVersion",
      "board",
      "score",
      "movesRemaining",
      "targetScore",
      "status",
      "result"
    ],
    "Match-three state"
  );
  if (source.schemaVersion !== 1)
    fail("Match-three state.schemaVersion", "must be 1");
  const capturedBoard = board(
    source.board,
    false,
    "Match-three state.board"
  ) as MatchThreeBoard;
  const score = integer(
    source.score,
    0,
    Number.MAX_SAFE_INTEGER,
    "Match-three state.score"
  );
  const movesRemaining = integer(
    source.movesRemaining,
    0,
    Number.MAX_SAFE_INTEGER,
    "Match-three state.movesRemaining"
  );
  const targetScore = integer(
    source.targetScore,
    1,
    Number.MAX_SAFE_INTEGER,
    "Match-three state.targetScore"
  );
  if (findMatchUnion(capturedBoard).length !== 0)
    fail("Match-three state.board", "must be stable");
  if (source.status === "playing") {
    if (
      source.result !== null ||
      movesRemaining === 0 ||
      score >= targetScore ||
      !hasLegalSwap(capturedBoard)
    )
      fail("Match-three state", "has inconsistent playing fields");
  } else if (source.status === "finished") {
    if (
      (source.result !== "won" && source.result !== "lost") ||
      (source.result === "won") !== score >= targetScore ||
      (source.result === "lost" && movesRemaining !== 0)
    )
      fail("Match-three state", "has inconsistent terminal fields");
  } else fail("Match-three state.status", "must be playing or finished");
  return freezeJson({
    schemaVersion: 1,
    board: capturedBoard,
    score,
    movesRemaining,
    targetScore,
    status: source.status,
    result: source.result
  } as MatchThreeState);
}
export function validateMatchThreeState(
  value: unknown
): asserts value is MatchThreeState {
  snapshotMatchThreeState(value);
}
export function isMatchThreeState(value: unknown): value is MatchThreeState {
  try {
    snapshotMatchThreeState(value);
    return true;
  } catch {
    return false;
  }
}

function eventDepth(value: unknown, name: string): number {
  return integer(value, 1, 64, name);
}
export function snapshotMatchThreeEvent(value: unknown): MatchThreeEvent {
  const kind = dataField(value, "kind", "Match-three event");
  if (kind === undefined || typeof kind !== "string")
    fail("Match-three event", "must contain a kind");
  if (dataField(value, "schemaVersion", "Match-three event") !== 1)
    fail("Match-three event.schemaVersion", "must be 1");
  let result: object;
  const base = { kind };
  switch (base.kind) {
    case "swap-committed": {
      const s = record(
        value,
        ["schemaVersion", "kind", "from", "to"],
        "Match-three event"
      );
      const from = coloredCell(s.from, "Match-three event.from");
      const to = coloredCell(s.to, "Match-three event.to");
      const horizontal = from.x >= to.x ? from.x - to.x : to.x - from.x;
      const vertical = from.y >= to.y ? from.y - to.y : to.y - from.y;
      if (horizontal + vertical !== 1 || from.color === to.color)
        fail(
          "Match-three event",
          "must describe an adjacent unequal-color swap"
        );
      result = { schemaVersion: 1, kind: base.kind, from, to };
      break;
    }
    case "cascade-started": {
      const s = record(
        value,
        ["schemaVersion", "kind", "depth"],
        "Match-three event"
      );
      result = {
        schemaVersion: 1,
        kind: base.kind,
        depth: eventDepth(s.depth, "Match-three event.depth")
      };
      break;
    }
    case "cells-cleared": {
      const s = record(
        value,
        ["schemaVersion", "kind", "depth", "cells"],
        "Match-three event"
      );
      const cells = canonicalColoredCells(
        s.cells,
        [3, 64],
        "Match-three event.cells"
      );
      assertClearedGeometry(cells, "Match-three event.cells");
      result = {
        schemaVersion: 1,
        kind: base.kind,
        depth: eventDepth(s.depth, "Match-three event.depth"),
        cells
      };
      break;
    }
    case "pieces-refilled": {
      const s = record(
        value,
        ["schemaVersion", "kind", "depth", "cells"],
        "Match-three event"
      );
      const cells = canonicalColoredCells(
        s.cells,
        [3, 64],
        "Match-three event.cells"
      );
      assertRefillGeometry(cells, "Match-three event.cells");
      result = {
        schemaVersion: 1,
        kind: base.kind,
        depth: eventDepth(s.depth, "Match-three event.depth"),
        cells
      };
      break;
    }
    case "pieces-fallen": {
      const s = record(
        value,
        ["schemaVersion", "kind", "depth", "movements"],
        "Match-three event"
      );
      result = {
        schemaVersion: 1,
        kind: base.kind,
        depth: eventDepth(s.depth, "Match-three event.depth"),
        movements: canonicalMovements(
          s.movements,
          "Match-three event.movements"
        )
      };
      break;
    }
    case "score-changed": {
      const s = record(
        value,
        ["schemaVersion", "kind", "depth", "delta", "total"],
        "Match-three event"
      );
      const depth = eventDepth(s.depth, "Match-three event.depth");
      const delta = integer(
        s.delta,
        1,
        Number.MAX_SAFE_INTEGER,
        "Match-three event.delta"
      );
      const total = integer(
        s.total,
        1,
        Number.MAX_SAFE_INTEGER,
        "Match-three event.total"
      );
      if (total < delta)
        fail("Match-three event.total", "must include the score delta");
      const pointsPerCell = 10 * depth;
      const clearedCount = delta / pointsPerCell;
      if (
        !Number.isInteger(clearedCount) ||
        clearedCount < 3 ||
        clearedCount > 64
      )
        fail("Match-three event.delta", "does not match its cascade depth");
      result = {
        schemaVersion: 1,
        kind: base.kind,
        depth,
        delta,
        total
      };
      break;
    }
    case "cascade-completed": {
      const s = record(
        value,
        ["schemaVersion", "kind", "depth", "board"],
        "Match-three event"
      );
      result = {
        schemaVersion: 1,
        kind: base.kind,
        depth: eventDepth(s.depth, "Match-three event.depth"),
        board: board(s.board, false, "Match-three event.board")
      };
      break;
    }
    case "board-shuffled": {
      const s = record(
        value,
        ["schemaVersion", "kind", "attempts", "cells"],
        "Match-three event"
      );
      const cells = canonicalColoredCells(
        s.cells,
        64,
        "Match-three event.cells",
        true
      );
      assertStablePlayable(
        boardFromRowMajor(cells.map(cell => cell.color)),
        "Match-three event.cells"
      );
      result = {
        schemaVersion: 1,
        kind: base.kind,
        attempts: integer(s.attempts, 1, 64, "Match-three event.attempts"),
        cells
      };
      break;
    }
    case "board-stabilized": {
      const s = record(
        value,
        ["schemaVersion", "kind", "board", "score", "movesRemaining"],
        "Match-three event"
      );
      const stableBoard = board(
        s.board,
        false,
        "Match-three event.board"
      ) as MatchThreeBoard;
      if (findMatchUnion(stableBoard).length !== 0)
        fail("Match-three event.board", "must be stable");
      result = {
        schemaVersion: 1,
        kind: base.kind,
        board: stableBoard,
        score: integer(
          s.score,
          0,
          Number.MAX_SAFE_INTEGER,
          "Match-three event.score"
        ),
        movesRemaining: integer(
          s.movesRemaining,
          0,
          Number.MAX_SAFE_INTEGER,
          "Match-three event.movesRemaining"
        )
      };
      break;
    }
    case "game-finished": {
      const s = record(
        value,
        ["schemaVersion", "kind", "result", "score"],
        "Match-three event"
      );
      if (s.result !== "won" && s.result !== "lost")
        fail("Match-three event.result", "must be won or lost");
      result = {
        schemaVersion: 1,
        kind: base.kind,
        result: s.result,
        score: integer(
          s.score,
          0,
          Number.MAX_SAFE_INTEGER,
          "Match-three event.score"
        )
      };
      break;
    }
    default:
      fail("Match-three event.kind", "is unknown");
  }
  return freezeJson(result as MatchThreeEvent);
}
export function validateMatchThreeEvent(
  value: unknown
): asserts value is MatchThreeEvent {
  snapshotMatchThreeEvent(value);
}
export function isMatchThreeEvent(value: unknown): value is MatchThreeEvent {
  try {
    snapshotMatchThreeEvent(value);
    return true;
  } catch {
    return false;
  }
}
export function freezeMatchThreeEvents(
  events: MatchThreeEvent[]
): readonly MatchThreeEvent[] {
  return freezeJson(events);
}
