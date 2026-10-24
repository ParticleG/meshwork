import type { DomainEvent } from "@meshwork/core";
import type {
  DiskFlippingCoordinate,
  DiskFlippingEvent
} from "../../rulesets/disk-flipping";

export interface DiskFlippingEventPresentation {
  readonly lastEventOrder: number;
  readonly flippedCells: readonly DiskFlippingCoordinate[];
}

export function stageDiskFlippingEvents(
  events: readonly DomainEvent<DiskFlippingEvent>[],
  lastEventOrder: number | null
): DiskFlippingEventPresentation {
  if (events.length === 0) {
    throw new Error("Cannot stage an empty event sequence");
  }

  let expectedOrder =
    lastEventOrder === null ? events[0]!.order : lastEventOrder + 1;
  const flippedCells: DiskFlippingCoordinate[] = [];

  for (const envelope of events) {
    if (envelope.order !== expectedOrder) {
      throw new Error("Renderer received events out of order");
    }
    expectedOrder += 1;
    if (envelope.event.kind === "flipped") {
      flippedCells.push(...envelope.event.cells);
    }
  }

  return {
    lastEventOrder: expectedOrder - 1,
    flippedCells
  };
}
