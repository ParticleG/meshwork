import { createRngState, shuffle } from "@meshwork/core/rng";
import { PIECES, type Piece } from "@meshwork/falling-rotation-centers";
import { takeNext } from "@meshwork/falling-preview";
import { canHold, exchangeHold } from "@meshwork/hold";
import {
  HEIGHT,
  WIDTH,
  canPlaceActive,
  dropDistance,
  rotated,
  settle,
  translated
} from "./mechanics";
import type { Active, Cell, Input, State } from "./types";

const SPAWN_ORIGIN = { x: 3, y: 0 } as const;
const CLEAR_SCORES = [0, 100, 300, 500, 800];
const LOCK_DELAY_TICKS = 2;

export function initial(seed: number): State {
  return {
    schemaVersion: 2,
    board: Array.from({ length: HEIGHT }, () => Array<Cell>(WIDTH).fill(null)),
    active: null,
    bag: { remaining: [], generation: 0 },
    next: [],
    held: null,
    holdUsed: false,
    score: 0,
    lines: 0,
    tick: 0,
    groundedSinceTick: null,
    status: "playing",
    rng: createRngState(seed),
    spawnCount: 0,
    lastLock: null
  };
}

function spawnPiece(state: State, piece: Piece): State | null {
  const active: Active = { piece, rotation: 0, origin: SPAWN_ORIGIN };
  if (!canPlaceActive(active, state.board)) {
    return {
      ...state,
      active: null,
      groundedSinceTick: null,
      status: "game-over"
    };
  }
  if (state.spawnCount === Number.MAX_SAFE_INTEGER) return null;
  return {
    ...state,
    active,
    groundedSinceTick: null,
    spawnCount: state.spawnCount + 1
  };
}

function spawnFromPreview(state: State): State | null {
  let rng = state.rng;
  const drawn = takeNext(state.next, state.bag, () => {
    const bag = shuffle(rng, PIECES);
    rng = bag.state;
    return bag.value;
  });
  if (!drawn) return null;
  return spawnPiece(
    { ...state, bag: drawn.bag, next: drawn.next, rng },
    drawn.piece
  );
}

function adjust(state: State, active: Active): State {
  const grounded = !canPlaceActive(active, state.board, 0, 1);
  return {
    ...state,
    active,
    groundedSinceTick: grounded ? state.tick : null,
    lastLock: null
  };
}

function moveDown(state: State, active: Active, soft: boolean): State {
  const lastLock = soft ? null : state.lastLock;
  if (!canPlaceActive(active, state.board, 0, 1)) {
    return state.groundedSinceTick === null
      ? { ...state, groundedSinceTick: state.tick, lastLock }
      : state;
  }
  const score = state.score + (soft ? 1 : 0);
  if (!Number.isSafeInteger(score)) return state;
  return {
    ...state,
    active: translated(active, 0, 1),
    groundedSinceTick: null,
    score,
    lastLock
  };
}

function lockAndSpawn(state: State, landed: Active, dropScore: number) {
  const { board, rows } = settle(state.board, landed);
  const score = state.score + dropScore + (CLEAR_SCORES[rows.length] ?? 0);
  const lines = state.lines + rows.length;
  if (!Number.isSafeInteger(score) || !Number.isSafeInteger(lines)) return null;
  return spawnFromPreview({
    ...state,
    board,
    score,
    lines,
    holdUsed: false,
    lastLock: { landed, rows }
  });
}

function tick(state: State): State {
  if (state.tick === Number.MAX_SAFE_INTEGER) return state;
  const next: State = { ...state, tick: state.tick + 1, lastLock: null };
  const active = next.active;
  if (active === null) return spawnFromPreview(next) ?? state;

  // Lock wins a tie with gravity. A successful replacement gets that tick's
  // gravity too, while a blocked spawn ends the schedule immediately.
  if (
    next.groundedSinceTick !== null &&
    next.tick - next.groundedSinceTick >= LOCK_DELAY_TICKS &&
    !canPlaceActive(active, next.board, 0, 1)
  ) {
    const locked = lockAndSpawn(next, active, 0);
    if (locked === null) return state;
    return locked.active === null
      ? locked
      : moveDown(locked, locked.active, false);
  }
  return moveDown(next, active, false);
}

export function update(state: State, input: Input): State {
  if (state.status === "game-over") return state;
  if (input.type === "tick") return tick(state);
  const active = state.active;
  if (input.type !== "action" || active === null) return state;

  switch (input.id) {
    case "move-left":
    case "move-right": {
      const dx = input.id === "move-left" ? -1 : 1;
      return canPlaceActive(active, state.board, dx)
        ? adjust(state, translated(active, dx, 0))
        : state;
    }
    case "rotate-clockwise":
    case "rotate-counterclockwise": {
      const turn = input.id === "rotate-clockwise" ? 1 : 3;
      const rotation = rotated(active, turn, state.board);
      return rotation === null ? state : adjust(state, rotation);
    }
    case "soft-drop":
      return moveDown(state, active, true);
    case "hard-drop": {
      const distance = dropDistance(active, state.board);
      const landed = distance === 0 ? active : translated(active, 0, distance);
      return lockAndSpawn(state, landed, distance * 2) ?? state;
    }
    case "hold": {
      if (!canHold(state.holdUsed)) return state;
      const { held, incoming } = exchangeHold(active.piece, state.held);
      const holding = { ...state, held, holdUsed: true, lastLock: null };
      const next =
        incoming === null
          ? spawnFromPreview(holding)
          : spawnPiece(holding, incoming);
      return next ?? state;
    }
    default:
      return state;
  }
}
