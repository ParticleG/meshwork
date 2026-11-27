import graphics from "@meshwork/match-three-assets";
import {
  MATCH_THREE_HEIGHT,
  MATCH_THREE_WIDTH,
  type MatchThreeBoard,
  type MatchThreeColor,
  type MatchThreeCoordinate,
  type MatchThreeEvent
} from "@meshwork/match-three-rules";

// Bound the board snapshots well below the guest JSON and scene limits.
const MAX_ANIMATION_FRAMES = 48;

interface MatchThreeViewCell {
  readonly x: number;
  readonly y: number;
  readonly key: string;
  readonly color: string;
  readonly text: string;
  readonly label?: string;
  readonly fromX?: number;
  readonly fromY?: number;
}

export interface MatchThreeFrame {
  readonly duration: number;
  readonly cells: readonly MatchThreeViewCell[];
}

interface Piece {
  readonly key: number;
  readonly color: MatchThreeColor;
}

function index({ x, y }: MatchThreeCoordinate) {
  return y * MATCH_THREE_WIDTH + x;
}

export function describeMatchThreeBoard(
  board: MatchThreeBoard,
  keys: readonly number[],
  selection: MatchThreeCoordinate | null
): MatchThreeViewCell[] {
  const cells: MatchThreeViewCell[] = [];
  for (let y = 0; y < MATCH_THREE_HEIGHT; y++) {
    for (let x = 0; x < MATCH_THREE_WIDTH; x++) {
      const color = board[y]![x]!;
      const appearance = graphics.pieces[color];
      const selected = selection?.x === x && selection.y === y;
      cells.push({
        x,
        y,
        key: `piece:${keys[y * MATCH_THREE_WIDTH + x]}`,
        color: selected ? graphics.selection : appearance.color,
        text: appearance.glyph,
        label: selected ? `${color}, selected` : color
      });
    }
  }
  return cells;
}

export function buildMatchThreeFrames(
  board: MatchThreeBoard,
  keys: readonly number[],
  nextKey: number,
  events: readonly MatchThreeEvent[]
) {
  const pieces: (Piece | null)[] = board.flat().map((color, i) => ({
    color,
    key: keys[i]!
  }));
  const frames: MatchThreeFrame[] = [];
  let animate = true;

  function frame(duration: number, entryRows?: ReadonlyMap<number, number>) {
    if (!animate) return;
    if (frames.length === MAX_ANIMATION_FRAMES) {
      // The final board still needs the pieces' identities after every cascade.
      frames.length = 0;
      animate = false;
      return;
    }
    const cells: MatchThreeViewCell[] = [];
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i];
      if (!piece) continue;
      const x = i % MATCH_THREE_WIDTH;
      const y = Math.floor(i / MATCH_THREE_WIDTH);
      const appearance = graphics.pieces[piece.color];
      const fromY = entryRows?.get(i);
      cells.push({
        x,
        y,
        key: `piece:${piece.key}`,
        color: appearance.color,
        text: appearance.glyph,
        ...(fromY === undefined ? {} : { fromX: x, fromY })
      });
    }
    frames.push({ duration, cells });
  }

  for (const event of events) {
    switch (event.kind) {
      case "swap-committed": {
        const from = index(event.from);
        const to = index(event.to);
        const piece = pieces[from]!;
        pieces[from] = pieces[to]!;
        pieces[to] = piece;
        frame(140);
        break;
      }
      case "cells-cleared":
        for (const cell of event.cells) pieces[index(cell)] = null;
        frame(180);
        break;
      case "pieces-fallen": {
        if (event.movements.length === 0) break;
        const falling = event.movements.map(({ from }) => {
          const position = index(from);
          const piece = pieces[position]!;
          pieces[position] = null;
          return piece;
        });
        for (const [i, { to }] of event.movements.entries())
          pieces[index(to)] = falling[i]!;
        frame(180);
        break;
      }
      case "pieces-refilled": {
        const counts = animate ? new Uint8Array(MATCH_THREE_WIDTH) : null;
        if (counts) for (const { x } of event.cells) counts[x]!++;
        const entryRows = counts ? new Map<number, number>() : undefined;
        for (const cell of event.cells) {
          const position = index(cell);
          pieces[position] = { color: cell.color, key: nextKey++ };
          if (counts) entryRows!.set(position, cell.y - counts[cell.x]!);
        }
        frame(160, entryRows);
        break;
      }
      case "board-shuffled":
        for (const cell of event.cells)
          pieces[index(cell)] = { color: cell.color, key: nextKey++ };
        frame(260);
        break;
    }
  }

  return { frames, keys: pieces.map(piece => piece!.key), nextKey };
}
