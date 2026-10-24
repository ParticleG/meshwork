import {
  command,
  createRngState,
  createSession,
  logicalTick,
  type ReferenceSession
} from "@meshwork/core";
import {
  FALLING_BLOCKS_APPROVAL,
  createHardDropCommand,
  createInitialFallingBlocksScheduler,
  createInitialFallingBlocksState,
  resolveFallingBlocksRules,
  type FallingBlocksActivePiece,
  type FallingBlocksCell,
  type FallingBlocksCommand,
  type FallingBlocksEvent,
  type FallingBlocksPiece,
  type FallingBlocksSchedulerPayload,
  type FallingBlocksSchedulerState,
  type FallingBlocksState
} from "../../../src/rulesets/falling-blocks";

export function emptyBoard(): FallingBlocksCell[][] {
  return Array.from({ length: 20 }, () =>
    Array<FallingBlocksCell>(10).fill(null)
  );
}

export function stateFixture(
  options: {
    board?: FallingBlocksCell[][];
    active?: FallingBlocksActivePiece | null;
    bag?: readonly FallingBlocksPiece[];
    generation?: number;
    score?: number;
    lines?: number;
    groundedSinceTick?: number | null;
    status?: "playing" | "game-over";
  } = {}
): FallingBlocksState {
  return {
    schemaVersion: 1,
    board: options.board ?? emptyBoard(),
    active: options.active === undefined ? null : options.active,
    bag: {
      remaining: options.bag ?? [],
      generation:
        options.generation ??
        (options.bag !== undefined && options.bag.length > 0 ? 1 : 0)
    },
    score: options.score ?? 0,
    lines: options.lines ?? 0,
    groundedSinceTick: options.groundedSinceTick ?? null,
    status: options.status ?? "playing"
  };
}

export function sessionFixture(
  state: FallingBlocksState = createInitialFallingBlocksState(),
  seed = 0x463242,
  scheduler: FallingBlocksSchedulerState = createInitialFallingBlocksScheduler()
): ReferenceSession<
  FallingBlocksState,
  FallingBlocksCommand,
  FallingBlocksEvent,
  FallingBlocksSchedulerPayload
> {
  return createSession({
    initialState: state,
    rng: createRngState(seed),
    scheduler,
    rules: resolveFallingBlocksRules(FALLING_BLOCKS_APPROVAL)
  });
}

export function spawnFixture(seed = 0x463242) {
  const session = sessionFixture(createInitialFallingBlocksState(), seed);
  const result = session.transition(logicalTick(0, 1));
  if (!result.accepted)
    throw new Error(`Spawn fixture rejected: ${result.reason}`);
  return session;
}

export function groundedScheduler(
  lockDueTick: number
): FallingBlocksSchedulerState {
  return {
    nextSequence: 2,
    items: [
      {
        id: "falling-blocks:lock",
        dueTick: lockDueTick,
        priority: 0,
        sequence: 1,
        payload: { schemaVersion: 1, kind: "lock" }
      },
      {
        id: "falling-blocks:gravity",
        dueTick: lockDueTick,
        priority: 10,
        sequence: 0,
        payload: { schemaVersion: 1, kind: "gravity" }
      }
    ]
  };
}

export function createDeterministicTerminalFixture(seed = 0x7ba6_1234) {
  const session = spawnFixture(seed);
  const commands: FallingBlocksCommand[] = [];
  let sequence = 1;
  while (session.revision.state.status === "playing") {
    const hardDrop = createHardDropCommand();
    const result = session.transition(command(sequence, hardDrop));
    if (!result.accepted)
      throw new Error(`Terminal fixture rejected: ${result.reason}`);
    commands.push(hardDrop);
    sequence += 1;
    if (commands.length > 100)
      throw new Error("Terminal fixture did not terminate");
  }
  return Object.freeze({ session, commands: Object.freeze(commands) });
}
