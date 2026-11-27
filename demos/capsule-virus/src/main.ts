import {
  CAPSULE_VIRUS_HEIGHT,
  CAPSULE_VIRUS_WIDTH,
  createCapsuleVirusGame,
  createHardDropCommand,
  createMoveCommand,
  createRotateCommand,
  createSoftDropCommand,
  stepCapsuleVirusGame,
  type CapsuleVirusGame
} from "@meshwork/capsule-virus-rules";
import {
  buildCapsuleVirusFrames,
  describeCapsuleVirusBoard,
  type CapsuleVirusFrame
} from "./presentation";

type CapsuleVirusInput =
  | { readonly type: "action"; readonly id: string }
  | { readonly type: "tick" }
  | { readonly type: "cell"; readonly x: number; readonly y: number }
  | { readonly type: "effect"; readonly id: string; readonly value: unknown };

export interface CapsuleVirusAppState {
  readonly game: CapsuleVirusGame;
  readonly frames: readonly CapsuleVirusFrame[];
}

const TICK_MS = 500;
const CONTROLS = [
  {
    action: {
      id: "move-left",
      label: "Move left",
      key: "ArrowLeft",
      buttons: [14]
    },
    command: createMoveCommand(-1)
  },
  {
    action: {
      id: "move-right",
      label: "Move right",
      key: "ArrowRight",
      buttons: [15]
    },
    command: createMoveCommand(1)
  },
  {
    action: {
      id: "soft-drop",
      label: "Soft drop",
      key: "ArrowDown",
      buttons: [13]
    },
    command: createSoftDropCommand()
  },
  {
    action: {
      id: "rotate-clockwise",
      label: "Rotate clockwise",
      keys: ["ArrowUp", "x", "KeyX"],
      buttons: [12, 0]
    },
    command: createRotateCommand("clockwise")
  },
  {
    action: {
      id: "rotate-counterclockwise",
      label: "Rotate counterclockwise",
      key: "z",
      keys: ["KeyZ"],
      buttons: [2]
    },
    command: createRotateCommand("counterclockwise")
  },
  {
    action: { id: "hard-drop", label: "Hard drop", key: " ", buttons: [1] },
    command: createHardDropCommand()
  }
] as const;
const ACTIONS = CONTROLS.map(({ action }) => action);

export function initial(seed: number): CapsuleVirusAppState {
  return { game: createCapsuleVirusGame(seed), frames: [] };
}

export function update(
  state: CapsuleVirusAppState,
  input: CapsuleVirusInput
): CapsuleVirusAppState {
  const command =
    input.type === "tick"
      ? "tick"
      : input.type === "action"
        ? CONTROLS.find(({ action }) => action.id === input.id)?.command
        : undefined;
  const result =
    state.game.state.status === "playing" && command
      ? stepCapsuleVirusGame(state.game, command)
      : undefined;
  if (!result?.accepted)
    return state.frames.length ? { ...state, frames: [] } : state;
  return {
    game: result.game,
    frames: buildCapsuleVirusFrames(state.game.state, result.events)
  };
}

export function view(state: CapsuleVirusAppState) {
  const { game } = state;
  const { status, virusCount, active, groundedSinceTick } = game.state;
  const cells = describeCapsuleVirusBoard(game.state);
  const playing = status === "playing";
  const settledHalves = cells.length - virusCount - (active ? 2 : 0);
  const message =
    status === "won"
      ? "All viruses cleared!"
      : status === "lost"
        ? "Spawn blocked. Game over."
        : !active
          ? "Waiting for the first capsule."
          : groundedSinceTick !== null
            ? "Capsule grounded."
            : "Match four colors in a line.";
  return {
    width: CAPSULE_VIRUS_WIDTH,
    height: CAPSULE_VIRUS_HEIGHT,
    cells,
    actions: playing && active ? ACTIONS : [],
    status: `Viruses ${virusCount} · Settled halves ${settledHalves} · Tick ${game.tick} · ${message}`,
    ...(playing ? { tickMs: TICK_MS } : {}),
    ...(state.frames.length ? { frames: state.frames } : {})
  };
}
