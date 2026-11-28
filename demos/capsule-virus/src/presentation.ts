import graphics from "@meshwork/capsule-virus-assets";
import {
  cellsForCapsuleVirusActive,
  type CapsuleVirusActiveCell,
  type CapsuleVirusCellSnapshot,
  type CapsuleVirusEvent,
  type CapsuleVirusState
} from "@meshwork/capsule-virus-rules";

// Keep even a full 8×16 board comfortably inside the guest JSON budget.
const MAX_ANIMATION_FRAMES = 48;

interface CapsuleVirusViewCell {
  readonly x: number;
  readonly y: number;
  readonly key: string;
  readonly color: string;
  readonly text: string;
  readonly label?: string;
  readonly fromX?: number;
  readonly fromY?: number;
}

export interface CapsuleVirusFrame {
  readonly duration: number;
  readonly cells: readonly CapsuleVirusViewCell[];
}

interface Piece extends CapsuleVirusCellSnapshot {
  readonly active?: true;
}

function addActivePair(
  pieces: Map<string, Piece>,
  [a, b]: readonly [CapsuleVirusActiveCell, CapsuleVirusActiveCell]
) {
  pieces.set(a.id, { ...a, kind: "capsule", partnerId: b.id, active: true });
  pieces.set(b.id, { ...b, kind: "capsule", partnerId: a.id, active: true });
}

function collectPieces(state: CapsuleVirusState) {
  const pieces = new Map<string, Piece>();
  for (const [y, row] of state.board.entries())
    for (const [x, cell] of row.entries())
      if (cell) pieces.set(cell.id, { ...cell, x, y });
  if (state.active)
    addActivePair(pieces, cellsForCapsuleVirusActive(state.active));
  return pieces;
}

function describePieces(
  pieces: ReadonlyMap<string, Piece>,
  labels: boolean,
  highlight?: ReadonlySet<string>,
  entering?: ReadonlySet<string>
) {
  const cells: CapsuleVirusViewCell[] = [];
  for (const [id, { x, y, color, kind, partnerId, active }] of pieces) {
    const appearance = graphics.pieces[color];
    const candidate = partnerId ? pieces.get(partnerId) : undefined;
    const partner = candidate?.partnerId === id ? candidate : undefined;
    let link = "";
    if (partner) {
      const direction =
        partner.x !== x
          ? partner.x < x
            ? "left"
            : "right"
          : partner.y < y
            ? "up"
            : "down";
      link = graphics.links[direction];
    }
    const text =
      kind === "virus"
        ? `${graphics.virus}${appearance.glyph}`
        : `${appearance.glyph}${link}`;
    const role = labels
      ? kind === "virus"
        ? "virus"
        : active
          ? "active capsule"
          : partner
            ? "linked capsule"
            : "unlinked capsule"
      : null;
    cells.push({
      x,
      y,
      key: id,
      color: highlight?.has(id) ? graphics.clear : appearance.color,
      text,
      ...(role ? { label: `${color} ${role}` } : {}),
      ...(entering?.has(id) ? { fromX: x, fromY: y - 1 } : {})
    });
  }
  return cells;
}

export function describeCapsuleVirusBoard(state: CapsuleVirusState) {
  return describePieces(collectPieces(state), true);
}

export function buildCapsuleVirusFrames(
  state: CapsuleVirusState,
  events: readonly CapsuleVirusEvent[]
): CapsuleVirusFrame[] {
  const frames: CapsuleVirusFrame[] = [];
  let overflow = false;
  if (events.length === 0) return frames;
  const pieces = collectPieces(state);

  function frame(
    duration: number,
    highlight?: ReadonlySet<string>,
    entering?: ReadonlySet<string>
  ) {
    if (frames.length === MAX_ANIMATION_FRAMES) {
      overflow = true;
      return;
    }
    frames.push({
      duration,
      cells: describePieces(pieces, false, highlight, entering)
    });
  }

  for (const [index, event] of events.entries()) {
    switch (event.kind) {
      case "capsule-spawned":
        addActivePair(pieces, event.cells);
        frame(120, undefined, new Set(event.cells.map(cell => cell.id)));
        break;
      case "capsule-moved":
      case "capsule-rotated":
        // Keyed cells already glide between scenes. A frame would hold back
        // input while held moves and soft drops repeat.
        for (const { id, x, y } of event.toCells)
          pieces.set(id, { ...pieces.get(id)!, x, y });
        break;
      case "capsule-locked":
        for (const cell of event.cells) pieces.set(cell.id, cell);
        frame(100, new Set(event.cells.map(cell => cell.id)));
        break;
      case "links-severed":
        for (const { survivor } of event.links)
          pieces.set(survivor.id, survivor);
        frame(120);
        break;
      case "cells-cleared":
        frame(120, new Set(event.cells.map(cell => cell.id)));
        for (const { id } of event.cells) pieces.delete(id);
        frame(60);
        break;
      case "gravity-applied":
        for (const { id, to } of event.movements)
          pieces.set(id, { ...pieces.get(id)!, ...to });
        // Animate one fall to the end of a contiguous series of waves. The
        // rules still resolve and retain every wave before the next clear.
        if (events[index + 1]?.kind !== "gravity-applied") frame(160);
        break;
    }
    if (overflow) return [];
  }
  return frames;
}
