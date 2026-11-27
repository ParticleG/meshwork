type Rotation = 0 | 1 | 2 | 3;
type Point = Readonly<{ x: number; y: number }>;
type Transition = "0>1" | "1>0" | "1>2" | "2>1" | "2>3" | "3>2" | "3>0" | "0>3";
type KickTable = Readonly<Record<Transition, readonly Point[]>>;

const k = (x: number, y: number): Point => Object.freeze({ x, y });
const kicks = (...offsets: Point[]): readonly Point[] => Object.freeze(offsets);
const noKicks = kicks();

// Guideline test order, converted from reference Y-up to board Y-down.
const jlstz: KickTable = {
  "0>1": kicks(k(0, 0), k(-1, 0), k(-1, -1), k(0, 2), k(-1, 2)),
  "1>0": kicks(k(0, 0), k(1, 0), k(1, 1), k(0, -2), k(1, -2)),
  "1>2": kicks(k(0, 0), k(1, 0), k(1, 1), k(0, -2), k(1, -2)),
  "2>1": kicks(k(0, 0), k(-1, 0), k(-1, -1), k(0, 2), k(-1, 2)),
  "2>3": kicks(k(0, 0), k(1, 0), k(1, -1), k(0, 2), k(1, 2)),
  "3>2": kicks(k(0, 0), k(-1, 0), k(-1, 1), k(0, -2), k(-1, -2)),
  "3>0": kicks(k(0, 0), k(-1, 0), k(-1, 1), k(0, -2), k(-1, -2)),
  "0>3": kicks(k(0, 0), k(1, 0), k(1, -1), k(0, 2), k(1, 2))
};
const bar: KickTable = {
  "0>1": kicks(k(0, 0), k(-2, 0), k(1, 0), k(-2, 1), k(1, -2)),
  "1>0": kicks(k(0, 0), k(2, 0), k(-1, 0), k(2, -1), k(-1, 2)),
  "1>2": kicks(k(0, 0), k(-1, 0), k(2, 0), k(-1, -2), k(2, 1)),
  "2>1": kicks(k(0, 0), k(1, 0), k(-2, 0), k(1, 2), k(-2, -1)),
  "2>3": kicks(k(0, 0), k(2, 0), k(-1, 0), k(2, -1), k(-1, 2)),
  "3>2": kicks(k(0, 0), k(-2, 0), k(1, 0), k(-2, 1), k(1, -2)),
  "3>0": kicks(k(0, 0), k(1, 0), k(-2, 0), k(1, 2), k(-2, -1)),
  "0>3": kicks(k(0, 0), k(-1, 0), k(2, 0), k(-1, -2), k(2, 1))
};

export function rotationKicks(
  piece: string,
  from: Rotation,
  to: Rotation
): readonly Point[] {
  const transition = `${from}>${to}` as Transition;
  return (piece === "bar" ? bar : jlstz)[transition] ?? noKicks;
}
