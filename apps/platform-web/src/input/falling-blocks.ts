import * as legacyCommands from "../rulesets/falling-blocks";
import * as enhancedCommands from "../rulesets/falling-blocks-v2";
import type { FallingBlocksRuntimeCommand as FallingBlocksCommand } from "../rulesets/falling-blocks-runtime";

export const FALLING_BLOCKS_GAMEPAD_DEAD_ZONE = 0.5;

export interface FallingBlocksGamepadSnapshot {
  readonly axes: readonly number[];
  readonly buttons: readonly boolean[];
}

type GamepadAction =
  | "move-left"
  | "move-right"
  | "soft-drop"
  | "rotate-clockwise"
  | "rotate-counterclockwise"
  | "hard-drop";

const GAMEPAD_ACTION_ORDER: readonly GamepadAction[] = [
  "move-left",
  "move-right",
  "soft-drop",
  "rotate-clockwise",
  "rotate-counterclockwise",
  "hard-drop"
];

const STANDARD_GAMEPAD_BUTTON = Object.freeze({
  rotateClockwise: 0,
  hardDrop: 1,
  rotateCounterclockwise: 2,
  dpadUp: 12,
  dpadDown: 13,
  dpadLeft: 14,
  dpadRight: 15
});

const EMPTY_GAMEPAD_SNAPSHOT: FallingBlocksGamepadSnapshot = Object.freeze({
  axes: Object.freeze([]),
  buttons: Object.freeze([])
});

export function mapFallingBlocksKeyboardCode(
  code: string,
  rulesVersion: 1 | 2 = 2
): FallingBlocksCommand | null {
  const commands = rulesVersion === 2 ? enhancedCommands : legacyCommands;
  switch (code) {
    case "ArrowLeft":
      return commands.createMoveCommand(-1);
    case "ArrowRight":
      return commands.createMoveCommand(1);
    case "ArrowDown":
      return commands.createSoftDropCommand();
    case "ArrowUp":
    case "KeyX":
      return commands.createRotateCommand("clockwise");
    case "KeyZ":
      return commands.createRotateCommand("counterclockwise");
    case "Space":
      return commands.createHardDropCommand();
    case "KeyC":
    case "ShiftLeft":
    case "ShiftRight":
      return rulesVersion === 2 ? enhancedCommands.createHoldCommand() : null;
    default:
      return null;
  }
}

export function mapFallingBlocksGamepadSnapshot(
  current: FallingBlocksGamepadSnapshot,
  previous: FallingBlocksGamepadSnapshot = EMPTY_GAMEPAD_SNAPSHOT,
  rulesVersion: 1 | 2 = 2
): readonly FallingBlocksCommand[] {
  const currentActions = readGamepadActions(current);
  const previousActions = readGamepadActions(previous);
  const commands: FallingBlocksCommand[] = [];

  for (const action of GAMEPAD_ACTION_ORDER) {
    if (currentActions.has(action) && !previousActions.has(action)) {
      commands.push(createCommand(action, rulesVersion));
    }
  }

  return commands;
}

function readGamepadActions(
  snapshot: FallingBlocksGamepadSnapshot
): ReadonlySet<GamepadAction> {
  const actions = new Set<GamepadAction>();
  const horizontal = finiteAxis(snapshot.axes[0]);
  const vertical = finiteAxis(snapshot.axes[1]);

  if (
    horizontal <= -FALLING_BLOCKS_GAMEPAD_DEAD_ZONE ||
    pressed(snapshot, STANDARD_GAMEPAD_BUTTON.dpadLeft)
  ) {
    actions.add("move-left");
  }
  if (
    horizontal >= FALLING_BLOCKS_GAMEPAD_DEAD_ZONE ||
    pressed(snapshot, STANDARD_GAMEPAD_BUTTON.dpadRight)
  ) {
    actions.add("move-right");
  }
  if (
    vertical >= FALLING_BLOCKS_GAMEPAD_DEAD_ZONE ||
    pressed(snapshot, STANDARD_GAMEPAD_BUTTON.dpadDown)
  ) {
    actions.add("soft-drop");
  }
  if (
    vertical <= -FALLING_BLOCKS_GAMEPAD_DEAD_ZONE ||
    pressed(snapshot, STANDARD_GAMEPAD_BUTTON.dpadUp) ||
    pressed(snapshot, STANDARD_GAMEPAD_BUTTON.rotateClockwise)
  ) {
    actions.add("rotate-clockwise");
  }
  if (pressed(snapshot, STANDARD_GAMEPAD_BUTTON.rotateCounterclockwise)) {
    actions.add("rotate-counterclockwise");
  }
  if (pressed(snapshot, STANDARD_GAMEPAD_BUTTON.hardDrop)) {
    actions.add("hard-drop");
  }

  return actions;
}

function finiteAxis(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function pressed(
  snapshot: FallingBlocksGamepadSnapshot,
  index: number
): boolean {
  return snapshot.buttons[index] === true;
}

function createCommand(
  action: GamepadAction,
  rulesVersion: 1 | 2
): FallingBlocksCommand {
  const commands = rulesVersion === 2 ? enhancedCommands : legacyCommands;
  switch (action) {
    case "move-left":
      return commands.createMoveCommand(-1);
    case "move-right":
      return commands.createMoveCommand(1);
    case "soft-drop":
      return commands.createSoftDropCommand();
    case "rotate-clockwise":
      return commands.createRotateCommand("clockwise");
    case "rotate-counterclockwise":
      return commands.createRotateCommand("counterclockwise");
    case "hard-drop":
      return commands.createHardDropCommand();
  }
}
