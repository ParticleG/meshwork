export type Bag<T> = Readonly<{
  remaining: readonly T[];
  generation: number;
}>;

type Draw<T> = Readonly<{
  piece: T;
  next: readonly T[];
  bag: Bag<T>;
}>;

const PREVIEW_COUNT = 5;

/** Draw one piece while keeping the next five in authoritative state. */
export function takeNext<T>(
  next: readonly T[],
  bag: Bag<T>,
  refill: () => readonly T[]
): Draw<T> | null {
  const queue = [...next];
  let { remaining, generation } = bag;
  let consumed = 0;
  while (queue.length <= PREVIEW_COUNT) {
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
