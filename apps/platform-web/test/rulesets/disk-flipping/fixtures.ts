import {
  command,
  createRngState,
  createSession,
  type ReferenceSession
} from "@meshwork/core";
import {
  DISK_FLIPPING_APPROVAL,
  createInitialDiskFlippingState,
  createPlacementCommand,
  listLegalMoves,
  resolveDiskFlippingRules,
  type DiskFlippingCell,
  type DiskFlippingCommand,
  type DiskFlippingEvent,
  type DiskFlippingPlayer,
  type DiskFlippingState
} from "../../../src/rulesets/disk-flipping";

export function stateFromRows(
  rows: readonly (readonly DiskFlippingCell[])[],
  activePlayer: DiskFlippingPlayer = "dark"
): DiskFlippingState {
  return {
    schemaVersion: 1,
    board: rows.map(row => [...row]),
    activePlayer,
    status: "playing",
    result: null
  };
}

export function filledBoard(cell: DiskFlippingCell): DiskFlippingCell[][] {
  return Array.from({ length: 8 }, () => Array<DiskFlippingCell>(8).fill(cell));
}

export function createHostileSemanticStates(): readonly DiskFlippingState[] {
  const fullPlayingBoard = filledBoard("dark");
  const noMovePlayingBoard = filledBoard("dark");
  noMovePlayingBoard[7]![7] = null;
  const legalFinishedBoard = createInitialDiskFlippingState().board.map(row => [
    ...row
  ]);
  const wrongScoreFinishedBoard = filledBoard("dark");

  return [
    {
      schemaVersion: 1,
      board: fullPlayingBoard,
      activePlayer: "dark",
      status: "playing",
      result: null
    },
    {
      schemaVersion: 1,
      board: noMovePlayingBoard,
      activePlayer: "dark",
      status: "playing",
      result: null
    },
    {
      schemaVersion: 1,
      board: legalFinishedBoard,
      activePlayer: null,
      status: "finished",
      result: { dark: 2, light: 2, winner: "draw" }
    },
    {
      schemaVersion: 1,
      board: wrongScoreFinishedBoard,
      activePlayer: null,
      status: "finished",
      result: { dark: 63, light: 1, winner: "dark" }
    }
  ];
}

export interface DeterministicFullGameFixture {
  readonly session: ReferenceSession<
    DiskFlippingState,
    DiskFlippingCommand,
    DiskFlippingEvent
  >;
  readonly commands: readonly DiskFlippingCommand[];
}

export function createDeterministicFullGameFixture(): DeterministicFullGameFixture {
  const rules = resolveDiskFlippingRules(DISK_FLIPPING_APPROVAL);
  const session = createSession({
    initialState: createInitialDiskFlippingState(),
    rng: createRngState(0x4d455348),
    rules
  });
  const commands: DiskFlippingCommand[] = [];
  while (session.revision.state.status === "playing") {
    const player = session.revision.state.activePlayer;
    if (player === null)
      throw new Error("Playing fixture state has no active player");
    const move = listLegalMoves(session.revision.state)[0];
    if (move === undefined)
      throw new Error("Playing fixture state has no legal move");
    const placement = createPlacementCommand(player, move.x, move.y);
    const result = session.transition(command(commands.length, placement));
    if (!result.accepted)
      throw new Error(`Fixture command rejected: ${result.reason}`);
    commands.push(placement);
  }
  return Object.freeze({ session, commands: Object.freeze(commands) });
}
