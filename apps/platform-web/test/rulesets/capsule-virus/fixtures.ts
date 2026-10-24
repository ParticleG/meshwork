import {
  command,
  createRngState,
  createSession,
  logicalTick,
  type ReferenceSession
} from "@meshwork/core";
import {
  CAPSULE_VIRUS_APPROVAL,
  CAPSULE_VIRUS_HEIGHT,
  CAPSULE_VIRUS_WIDTH,
  createEmptyCapsuleVirusBoard,
  createHardDropCommand,
  createInitialCapsuleVirusScheduler,
  createInitialCapsuleVirusState,
  createMoveCommand,
  createRotateCommand,
  resolveApprovedCapsuleVirusRules,
  type CapsuleVirusActiveCapsule,
  type CapsuleVirusBoard,
  type CapsuleVirusCell,
  type CapsuleVirusColor,
  type CapsuleVirusCommand,
  type CapsuleVirusEvent,
  type CapsuleVirusPair,
  type CapsuleVirusSchedulerPayload,
  type CapsuleVirusSchedulerState,
  type CapsuleVirusSettledCell,
  type CapsuleVirusState
} from "../../../src/rulesets/capsule-virus";

const capsuleVirusRules = resolveApprovedCapsuleVirusRules(
  CAPSULE_VIRUS_APPROVAL
);

export const CAPSULE_VIRUS_FIXTURE_SEED = 0x4356_4736;

export function emptyBoard(): CapsuleVirusCell[][] {
  return createEmptyCapsuleVirusBoard();
}

export function virus(
  id: number,
  color: CapsuleVirusColor
): CapsuleVirusSettledCell {
  return { id: `virus:${id}`, kind: "virus", color, partnerId: null };
}

export function capsuleHalf(
  index: number,
  slot: "a" | "b",
  color: CapsuleVirusColor,
  partnerId: string | null = null
): CapsuleVirusSettledCell {
  return {
    id: `capsule:${index}:${slot}`,
    kind: "capsule",
    color,
    partnerId
  };
}

export function placeLinkedPair(
  board: CapsuleVirusCell[][],
  index: number,
  a: readonly [number, number],
  b: readonly [number, number],
  colors: CapsuleVirusPair
): void {
  board[a[1]]![a[0]] = capsuleHalf(index, "a", colors[0], `capsule:${index}:b`);
  board[b[1]]![b[0]] = capsuleHalf(index, "b", colors[1], `capsule:${index}:a`);
}

export function stateFixture(
  options: {
    readonly board?: CapsuleVirusCell[][];
    readonly active?: CapsuleVirusActiveCapsule | null;
    readonly bag?: readonly CapsuleVirusPair[];
    readonly generation?: number;
    readonly nextCapsuleIndex?: number;
    readonly groundedSinceTick?: number | null;
    readonly status?: "playing" | "won" | "lost";
  } = {}
): CapsuleVirusState {
  const initial = createInitialCapsuleVirusState();
  const board = options.board ?? initial.board.map(row => [...row]);
  const active = options.active === undefined ? initial.active : options.active;
  const bag = options.bag ?? [];
  const generation = options.generation ?? (bag.length === 0 ? 0 : 1);
  const nextCapsuleIndex =
    options.nextCapsuleIndex ?? generation * 9 - bag.length;
  return {
    schemaVersion: 1,
    board,
    active,
    bag: {
      generation,
      remaining: bag
    },
    nextCapsuleIndex,
    virusCount: board.flat().filter(cell => cell?.kind === "virus").length,
    groundedSinceTick: options.groundedSinceTick ?? null,
    status: options.status ?? "playing"
  };
}

export function sessionFixture(
  state: CapsuleVirusState = createInitialCapsuleVirusState(),
  seed = CAPSULE_VIRUS_FIXTURE_SEED,
  scheduler: CapsuleVirusSchedulerState = createInitialCapsuleVirusScheduler()
): ReferenceSession<
  CapsuleVirusState,
  CapsuleVirusCommand,
  CapsuleVirusEvent,
  CapsuleVirusSchedulerPayload
> {
  return createSession({
    initialState: state,
    rng: createRngState(seed),
    scheduler,
    rules: capsuleVirusRules
  });
}

export function reviewedCapsuleVirusCorpus() {
  const initialState = createInitialCapsuleVirusState();
  const session = sessionFixture(initialState, 0x1234_5678);
  const batches = [
    session.transition(logicalTick(0, 1)),
    session.transition(command(1, createMoveCommand(-1))),
    session.transition(command(2, createRotateCommand("clockwise"))),
    session.transition(command(3, createHardDropCommand()))
  ];
  return { initialState, session, batches } as const;
}

export function linkedSeverBoard(): CapsuleVirusCell[][] {
  const board = emptyBoard();
  board[5]![1] = virus(0, "red");
  board[5]![2] = virus(1, "red");
  board[5]![3] = virus(2, "red");
  placeLinkedPair(board, 0, [4, 5], [4, 6], ["red", "blue"]);
  return board;
}

export function bothHalvesClearBoard(): CapsuleVirusCell[][] {
  const board = emptyBoard();
  board[8]![0] = virus(0, "yellow");
  board[8]![1] = virus(1, "yellow");
  placeLinkedPair(board, 0, [2, 8], [3, 8], ["yellow", "yellow"]);
  return board;
}

export function crossingAndDisjointBoard(): CapsuleVirusCell[][] {
  const board = emptyBoard();
  let id = 0;
  for (const [x, y] of [
    [1, 5],
    [2, 5],
    [3, 5],
    [4, 5],
    [2, 3],
    [2, 4],
    [2, 6]
  ] as const)
    board[y]![x] = virus(id++, "red");
  for (let x = 0; x < 4; x += 1) board[10]![x] = virus(id++, "yellow");
  return board;
}

export function twoChainState(): CapsuleVirusState {
  const board = emptyBoard();
  board[15]![0] = virus(0, "yellow");
  board[15]![1] = virus(1, "yellow");
  board[15]![2] = virus(2, "yellow");
  board[13]![3] = capsuleHalf(0, "a", "yellow");
  board[12]![6] = virus(3, "blue");
  board[12]![7] = virus(4, "red");
  board[13]![7] = virus(5, "red");
  board[14]![7] = virus(6, "red");
  return stateFixture({
    board,
    active: {
      capsuleIndex: 1,
      orientation: 0,
      origin: { x: 6, y: 0 },
      colors: ["blue", "red"]
    },
    bag: [
      ["red", "blue"],
      ["red", "red"],
      ["red", "yellow"],
      ["yellow", "yellow"],
      ["yellow", "blue"],
      ["blue", "red"],
      ["blue", "yellow"]
    ],
    generation: 1,
    nextCapsuleIndex: 2
  });
}

export function blockedSpawnState(): CapsuleVirusState {
  const board = emptyBoard();
  board[0]![3] = virus(0, "red");
  board[15]![0] = virus(1, "blue");
  return stateFixture({
    board,
    active: {
      capsuleIndex: 0,
      orientation: 0,
      origin: { x: 4, y: 14 },
      colors: ["yellow", "blue"]
    },
    bag: [
      ["red", "yellow"],
      ["red", "red"],
      ["red", "blue"],
      ["yellow", "red"],
      ["yellow", "yellow"],
      ["yellow", "blue"],
      ["blue", "red"],
      ["blue", "yellow"]
    ],
    generation: 1,
    nextCapsuleIndex: 1
  });
}

export function terminalWinState(): CapsuleVirusState {
  const board = emptyBoard();
  board[15]![0] = virus(0, "red");
  board[15]![1] = capsuleHalf(0, "a", "red");
  board[15]![2] = capsuleHalf(1, "a", "red");
  return stateFixture({
    board,
    active: {
      capsuleIndex: 2,
      orientation: 0,
      origin: { x: 3, y: 0 },
      colors: ["red", "blue"]
    },
    bag: [
      ["yellow", "yellow"],
      ["red", "red"],
      ["red", "yellow"],
      ["red", "blue"],
      ["yellow", "red"],
      ["yellow", "blue"]
    ],
    generation: 1,
    nextCapsuleIndex: 3
  });
}

export const EMPTY_ROWS = Object.freeze(
  Array.from({ length: CAPSULE_VIRUS_HEIGHT }, () =>
    ".".repeat(CAPSULE_VIRUS_WIDTH)
  )
);

export function eventKinds(result: {
  readonly events: readonly { readonly event: { readonly kind: string } }[];
}): string[] {
  return result.events.map(entry => entry.event.kind);
}

export function settledBoard(state: CapsuleVirusState): CapsuleVirusBoard {
  return state.board;
}
