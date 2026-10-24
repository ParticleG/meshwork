import {
  createHardDropCommand,
  createMoveCommand,
  createRotateCommand,
  createSoftDropCommand,
  type CapsuleVirusCommand
} from "../rulesets/capsule-virus";

export const CAPSULE_VIRUS_GAMEPAD_DEAD_ZONE = 0.5;

export type CapsuleVirusSemanticAction =
  | "move-left"
  | "move-right"
  | "soft-drop"
  | "rotate-clockwise"
  | "rotate-counterclockwise"
  | "hard-drop";

export interface CapsuleVirusGamepadSnapshot {
  readonly axes: readonly number[];
  readonly buttons: readonly boolean[];
}

const ACTION_ORDER: readonly CapsuleVirusSemanticAction[] = [
  "move-left",
  "move-right",
  "soft-drop",
  "rotate-clockwise",
  "rotate-counterclockwise",
  "hard-drop"
];

const BUTTON = Object.freeze({
  rotateClockwise: 0,
  hardDrop: 1,
  rotateCounterclockwise: 2,
  dpadUp: 12,
  dpadDown: 13,
  dpadLeft: 14,
  dpadRight: 15
});

const EMPTY_GAMEPAD: CapsuleVirusGamepadSnapshot = Object.freeze({
  axes: Object.freeze([]),
  buttons: Object.freeze([])
});

export function mapCapsuleVirusKeyboardCode(
  code: string
): CapsuleVirusCommand | null {
  switch (code) {
    case "ArrowLeft":
      return createMoveCommand(-1);
    case "ArrowRight":
      return createMoveCommand(1);
    case "ArrowDown":
      return createSoftDropCommand();
    case "ArrowUp":
    case "KeyX":
      return createRotateCommand("clockwise");
    case "KeyZ":
      return createRotateCommand("counterclockwise");
    case "Space":
      return createHardDropCommand();
    default:
      return null;
  }
}

export function mapCapsuleVirusTouchAction(
  action: CapsuleVirusSemanticAction
): CapsuleVirusCommand {
  return createCommand(action);
}

export function mapCapsuleVirusGamepadSnapshot(
  current: CapsuleVirusGamepadSnapshot,
  previous: CapsuleVirusGamepadSnapshot = EMPTY_GAMEPAD
): readonly CapsuleVirusCommand[] {
  const active = readActions(current);
  const prior = readActions(previous);
  const commands: CapsuleVirusCommand[] = [];
  for (const action of ACTION_ORDER)
    if (active.has(action) && !prior.has(action))
      commands.push(createCommand(action));
  return Object.freeze(commands);
}

function readActions(
  snapshot: CapsuleVirusGamepadSnapshot
): ReadonlySet<CapsuleVirusSemanticAction> {
  const actions = new Set<CapsuleVirusSemanticAction>();
  const horizontal = finiteAxis(snapshot.axes[0]);
  const vertical = finiteAxis(snapshot.axes[1]);
  if (
    horizontal <= -CAPSULE_VIRUS_GAMEPAD_DEAD_ZONE ||
    pressed(snapshot, BUTTON.dpadLeft)
  )
    actions.add("move-left");
  if (
    horizontal >= CAPSULE_VIRUS_GAMEPAD_DEAD_ZONE ||
    pressed(snapshot, BUTTON.dpadRight)
  )
    actions.add("move-right");
  if (
    vertical >= CAPSULE_VIRUS_GAMEPAD_DEAD_ZONE ||
    pressed(snapshot, BUTTON.dpadDown)
  )
    actions.add("soft-drop");
  if (
    vertical <= -CAPSULE_VIRUS_GAMEPAD_DEAD_ZONE ||
    pressed(snapshot, BUTTON.dpadUp) ||
    pressed(snapshot, BUTTON.rotateClockwise)
  )
    actions.add("rotate-clockwise");
  if (pressed(snapshot, BUTTON.rotateCounterclockwise))
    actions.add("rotate-counterclockwise");
  if (pressed(snapshot, BUTTON.hardDrop)) actions.add("hard-drop");
  return actions;
}

function finiteAxis(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function pressed(
  snapshot: CapsuleVirusGamepadSnapshot,
  index: number
): boolean {
  return snapshot.buttons[index] === true;
}

function createCommand(
  action: CapsuleVirusSemanticAction
): CapsuleVirusCommand {
  switch (action) {
    case "move-left":
      return createMoveCommand(-1);
    case "move-right":
      return createMoveCommand(1);
    case "soft-drop":
      return createSoftDropCommand();
    case "rotate-clockwise":
      return createRotateCommand("clockwise");
    case "rotate-counterclockwise":
      return createRotateCommand("counterclockwise");
    case "hard-drop":
      return createHardDropCommand();
  }
}
