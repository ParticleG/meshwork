import { assertJsonValue, cloneJson, freezeJson, type JsonValue } from "./json";

export const MAX_SCHEDULER_ID_LENGTH = 256 as const;

function cloneSchedulerStructure<T>(value: T): T {
  assertJsonValue(value);
  return cloneJson(value);
}

function freezeSchedulerStructure<T>(value: T): T {
  assertJsonValue(value);
  return freezeJson(value);
}

export interface SchedulerItem<P extends JsonValue = JsonValue> {
  readonly id: string;
  readonly dueTick: number;
  readonly priority: number;
  readonly sequence: number;
  readonly payload: P;
}

export interface SchedulerState<P extends JsonValue = JsonValue> {
  readonly nextSequence: number;
  readonly items: readonly SchedulerItem<P>[];
}

export interface SchedulerSchedule<P extends JsonValue = JsonValue> {
  readonly id: string;
  readonly dueTick: number;
  readonly priority: number;
  readonly payload: P;
}

export interface SchedulerExtraction<P extends JsonValue = JsonValue> {
  readonly state: SchedulerState<P>;
  readonly due: readonly SchedulerItem<P>[];
}

export interface SchedulerCursor<P extends JsonValue = JsonValue> {
  readonly due: readonly SchedulerItem<P>[];
  readonly state: SchedulerState<P>;
  schedule(item: SchedulerSchedule<P>): SchedulerItem<P>;
  schedule(
    id: string,
    dueTick: number,
    priority: number,
    payload: P
  ): SchedulerItem<P>;
  cancel(id: string): boolean;
  has(id: string): boolean;
}

function assertExactKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  name: string
): void {
  const keys = Object.keys(value);
  if (
    keys.length !== required.length ||
    required.some(key => !keys.includes(key))
  ) {
    throw new TypeError(`${name} contains unknown or missing fields`);
  }
}

function assertSafeNonNegative(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new RangeError(`${name} must be a non-negative safe integer`);
}

function assertPriority(value: number): void {
  if (!Number.isSafeInteger(value))
    throw new RangeError("scheduler priority must be a safe integer");
}

function assertSchedulerId(id: string): void {
  if (
    typeof id !== "string" ||
    id.length === 0 ||
    id.length > MAX_SCHEDULER_ID_LENGTH
  ) {
    throw new RangeError(
      `scheduler id must contain 1 to ${MAX_SCHEDULER_ID_LENGTH} UTF-16 code units`
    );
  }
}

function compareUtf16(left: string, right: string): number {
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const difference = left.charCodeAt(index) - right.charCodeAt(index);
    if (difference !== 0) return difference;
  }
  return left.length - right.length;
}

export function compareSchedulerItems(
  left: SchedulerItem,
  right: SchedulerItem
): number {
  return (
    left.dueTick - right.dueTick ||
    left.priority - right.priority ||
    left.sequence - right.sequence ||
    compareUtf16(left.id, right.id)
  );
}

function assertItem(
  value: unknown,
  index: number
): asserts value is SchedulerItem {
  if (value === null || Array.isArray(value) || typeof value !== "object")
    throw new TypeError(`scheduler item ${index} must be an object`);
  const item = value as unknown as Record<string, unknown>;
  assertExactKeys(
    item,
    ["id", "dueTick", "priority", "sequence", "payload"],
    `scheduler item ${index}`
  );
  assertSchedulerId(item.id as string);
  assertSafeNonNegative(item.dueTick as number, "scheduler due tick");
  assertPriority(item.priority as number);
  assertSafeNonNegative(item.sequence as number, "scheduler item sequence");
  assertJsonValue(item.payload, `$.items[${index}].payload`);
}

export function validateSchedulerState(
  value: unknown
): asserts value is SchedulerState {
  assertJsonValue(value);
  if (value === null || Array.isArray(value) || typeof value !== "object")
    throw new TypeError("Scheduler state must be an object");
  const state = value as unknown as Record<string, unknown>;
  assertExactKeys(state, ["nextSequence", "items"], "Scheduler state");
  assertSafeNonNegative(
    state.nextSequence as number,
    "scheduler next sequence"
  );
  if (!Array.isArray(state.items))
    throw new TypeError("Scheduler items must be an array");

  const ids = new Set<string>();
  const sequences = new Set<number>();
  let previous: SchedulerItem | undefined;
  for (let index = 0; index < state.items.length; index += 1) {
    const candidate: unknown = state.items[index];
    assertItem(candidate, index);
    const item = candidate;
    if (ids.has(item.id)) throw new Error(`Duplicate scheduler id: ${item.id}`);
    if (sequences.has(item.sequence))
      throw new Error(`Duplicate scheduler sequence: ${item.sequence}`);
    if (item.sequence >= (state.nextSequence as number))
      throw new RangeError("Scheduler item sequence must precede nextSequence");
    if (previous !== undefined && compareSchedulerItems(previous, item) > 0)
      throw new Error("Scheduler items are not in canonical order");
    ids.add(item.id);
    sequences.add(item.sequence);
    previous = item;
  }
}

export function createSchedulerState<P extends JsonValue = JsonValue>(
  value: SchedulerState<P> = { nextSequence: 0, items: [] }
): SchedulerState<P> {
  validateSchedulerState(value);
  return freezeSchedulerStructure(cloneSchedulerStructure(value));
}

export function extractSchedulerDue<P extends JsonValue>(
  state: SchedulerState<P>,
  tick: number
): SchedulerExtraction<P> {
  validateSchedulerState(state);
  assertSafeNonNegative(tick, "scheduler extraction tick");
  let boundary = 0;
  while (
    boundary < state.items.length &&
    (state.items[boundary] as SchedulerItem<P>).dueTick <= tick
  ) {
    boundary += 1;
  }
  const extraction = {
    state: {
      nextSequence: state.nextSequence,
      items: state.items
        .slice(boundary)
        .map(item => cloneSchedulerStructure(item))
    },
    due: state.items
      .slice(0, boundary)
      .map(item => cloneSchedulerStructure(item))
  };
  return freezeSchedulerStructure(extraction);
}

export function createSchedulerCursor<P extends JsonValue>(
  state: SchedulerState<P>,
  currentTick: number,
  due: readonly SchedulerItem<P>[] = []
): SchedulerCursor<P> {
  assertSafeNonNegative(currentTick, "scheduler current tick");
  validateSchedulerState(state);
  validateSchedulerState({
    nextSequence: state.nextSequence,
    items: due
  });
  const activeIds = new Set<string>();
  const activeSequences = new Set<number>();
  for (const item of state.items) {
    if (item.dueTick <= currentTick)
      throw new RangeError(
        "Active scheduler item due tick must be after the current tick"
      );
    activeIds.add(item.id);
    activeSequences.add(item.sequence);
  }
  for (const item of due) {
    if (item.dueTick > currentTick)
      throw new RangeError(
        "Due scheduler item due tick must not be after the current tick"
      );
    if (activeIds.has(item.id))
      throw new Error(`Duplicate scheduler id: ${item.id}`);
    if (activeSequences.has(item.sequence))
      throw new Error(`Duplicate scheduler sequence: ${item.sequence}`);
  }
  const stableDue = freezeSchedulerStructure(cloneSchedulerStructure(due));
  const items = state.items.map(item => cloneSchedulerStructure(item));
  const ids = new Set(items.map(item => item.id));
  let nextSequence = state.nextSequence;

  function schedule(
    itemOrId: SchedulerSchedule<P> | string,
    dueTick?: number,
    priority?: number,
    payload?: P
  ): SchedulerItem<P> {
    const request: SchedulerSchedule<P> =
      typeof itemOrId === "string"
        ? {
            id: itemOrId,
            dueTick: dueTick as number,
            priority: priority as number,
            payload: payload as P
          }
        : itemOrId;
    assertJsonValue(request);
    if (
      request === null ||
      Array.isArray(request) ||
      typeof request !== "object"
    )
      throw new TypeError("Scheduler request must be an object");
    assertExactKeys(
      request as unknown as Record<string, unknown>,
      ["id", "dueTick", "priority", "payload"],
      "Scheduler request"
    );
    assertSchedulerId(request.id);
    assertSafeNonNegative(request.dueTick, "scheduler due tick");
    if (request.dueTick <= currentTick)
      throw new RangeError("Scheduled due tick must be after the current tick");
    assertPriority(request.priority);
    if (ids.has(request.id))
      throw new Error(`Duplicate scheduler id: ${request.id}`);
    if (nextSequence === Number.MAX_SAFE_INTEGER)
      throw new RangeError("scheduler sequence overflow");

    const item = freezeSchedulerStructure({
      id: request.id,
      dueTick: request.dueTick,
      priority: request.priority,
      sequence: nextSequence,
      payload: cloneJson(request.payload)
    }) as SchedulerItem<P>;
    nextSequence += 1;
    ids.add(item.id);
    items.push(item);
    items.sort(compareSchedulerItems);
    return item;
  }

  return Object.freeze({
    due: stableDue,
    get state(): SchedulerState<P> {
      return createSchedulerState({
        nextSequence,
        items: items.map(item => cloneSchedulerStructure(item))
      });
    },
    schedule,
    cancel(id: string): boolean {
      assertSchedulerId(id);
      const index = items.findIndex(item => item.id === id);
      if (index < 0) return false;
      items.splice(index, 1);
      ids.delete(id);
      return true;
    },
    has(id: string): boolean {
      assertSchedulerId(id);
      return ids.has(id);
    }
  });
}
