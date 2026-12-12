import { get } from "meshwork:settings";

export type Bag<T> = Readonly<{
  remaining: readonly T[];
  generation: number;
}>;

type Draw<T> = Readonly<{
  piece: T;
  next: readonly T[];
  bag: Bag<T>;
}>;

const DEFAULT_PREVIEW_COUNT = 5;
const MAX_PREVIEW_COUNT = 6;

/**
 * Draw one piece while keeping the configured number of upcoming pieces
 * (this package's launch-only `previewCount` setting) in authoritative state.
 */
export function takeNext<T>(
  next: readonly T[],
  bag: Bag<T>,
  refill: () => readonly T[]
): Draw<T> | null {
  const configured = get().previewCount;
  const count =
    typeof configured === "number" &&
    Number.isInteger(configured) &&
    configured >= 1 &&
    configured <= MAX_PREVIEW_COUNT
      ? configured
      : DEFAULT_PREVIEW_COUNT;
  const queue = [...next];
  let { remaining, generation } = bag;
  let consumed = 0;
  while (queue.length <= count) {
    if (consumed === remaining.length) {
      if (generation === Number.MAX_SAFE_INTEGER) return null;
      remaining = refill();
      generation += 1;
      consumed = 0;
    }
    queue.push(remaining[consumed++]!);
  }
  const piece = queue.shift()!;
  return {
    piece,
    next: queue,
    bag: { remaining: remaining.slice(consumed), generation }
  };
}
