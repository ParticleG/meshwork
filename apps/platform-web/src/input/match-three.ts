import type { MatchThreeCoordinate } from "../rulesets/match-three";

export const MATCH_THREE_BOARD_SIZE = 8;

export interface MatchThreeInputState {
  readonly focused: MatchThreeCoordinate;
  readonly selected: MatchThreeCoordinate | null;
}

export type MatchThreeInputAction =
  | Readonly<{ kind: "focus"; coordinate: MatchThreeCoordinate }>
  | Readonly<{ kind: "activate"; coordinate: MatchThreeCoordinate }>
  | Readonly<{ kind: "cancel" }>;

export interface MatchThreeInputResult {
  readonly state: MatchThreeInputState;
  readonly swap: Readonly<{
    from: MatchThreeCoordinate;
    to: MatchThreeCoordinate;
  }> | null;
}

const freezeCoordinate = (
  coordinate: MatchThreeCoordinate
): MatchThreeCoordinate => Object.freeze({ x: coordinate.x, y: coordinate.y });

export function isMatchThreeCoordinate(value: MatchThreeCoordinate): boolean {
  return (
    Number.isInteger(value.x) &&
    Number.isInteger(value.y) &&
    value.x >= 0 &&
    value.x < MATCH_THREE_BOARD_SIZE &&
    value.y >= 0 &&
    value.y < MATCH_THREE_BOARD_SIZE
  );
}

export function areMatchThreeCellsAdjacent(
  from: MatchThreeCoordinate,
  to: MatchThreeCoordinate
): boolean {
  return (
    isMatchThreeCoordinate(from) &&
    isMatchThreeCoordinate(to) &&
    Math.abs(from.x - to.x) + Math.abs(from.y - to.y) === 1
  );
}

export function createMatchThreeInputState(
  focused: MatchThreeCoordinate = { x: 0, y: 0 }
): MatchThreeInputState {
  const safe = isMatchThreeCoordinate(focused) ? focused : { x: 0, y: 0 };
  return Object.freeze({ focused: freezeCoordinate(safe), selected: null });
}

export function reduceMatchThreeInput(
  current: MatchThreeInputState,
  action: MatchThreeInputAction
): MatchThreeInputResult {
  if (action.kind === "cancel") {
    return Object.freeze({
      state: Object.freeze({
        focused: freezeCoordinate(current.focused),
        selected: null
      }),
      swap: null
    });
  }
  if (!isMatchThreeCoordinate(action.coordinate)) {
    return Object.freeze({ state: current, swap: null });
  }
  const coordinate = freezeCoordinate(action.coordinate);
  if (action.kind === "focus") {
    return Object.freeze({
      state: Object.freeze({
        focused: coordinate,
        selected: current.selected ? freezeCoordinate(current.selected) : null
      }),
      swap: null
    });
  }
  if (current.selected === null) {
    return Object.freeze({
      state: Object.freeze({ focused: coordinate, selected: coordinate }),
      swap: null
    });
  }
  if (!areMatchThreeCellsAdjacent(current.selected, coordinate)) {
    return Object.freeze({
      state: Object.freeze({ focused: coordinate, selected: coordinate }),
      swap: null
    });
  }
  const swap = Object.freeze({
    from: freezeCoordinate(current.selected),
    to: coordinate
  });
  return Object.freeze({
    state: Object.freeze({ focused: coordinate, selected: null }),
    swap
  });
}

export function moveMatchThreeFocus(
  coordinate: MatchThreeCoordinate,
  key: string
): MatchThreeCoordinate | null {
  const delta =
    key === "ArrowLeft"
      ? { x: -1, y: 0 }
      : key === "ArrowRight"
        ? { x: 1, y: 0 }
        : key === "ArrowUp"
          ? { x: 0, y: -1 }
          : key === "ArrowDown"
            ? { x: 0, y: 1 }
            : null;
  if (delta === null) return null;
  return freezeCoordinate({
    x: Math.max(
      0,
      Math.min(MATCH_THREE_BOARD_SIZE - 1, coordinate.x + delta.x)
    ),
    y: Math.max(0, Math.min(MATCH_THREE_BOARD_SIZE - 1, coordinate.y + delta.y))
  });
}
