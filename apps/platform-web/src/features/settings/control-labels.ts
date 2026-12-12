import type { Chord, Control, TouchControl } from "../../input/types";
import type { Gesture } from "../../runtime/scene";

/** `KeyboardEvent.code` values whose readable name differs from the code. */
const KEY_NAMES: Readonly<Record<string, string>> = {
  ShiftLeft: "Left Shift",
  ShiftRight: "Right Shift",
  ControlLeft: "Left Ctrl",
  ControlRight: "Right Ctrl",
  AltLeft: "Left Alt",
  AltRight: "Right Alt",
  MetaLeft: "Left Meta",
  MetaRight: "Right Meta",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Escape: "Esc",
  CapsLock: "Caps Lock",
  NumLock: "Num Lock",
  ScrollLock: "Scroll Lock",
  PrintScreen: "Print Screen",
  ContextMenu: "Menu",
  PageUp: "Page Up",
  PageDown: "Page Down",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Backquote: "`",
  Comma: ",",
  Period: ".",
  Slash: "/",
  NumpadAdd: "Numpad +",
  NumpadSubtract: "Numpad -",
  NumpadMultiply: "Numpad *",
  NumpadDivide: "Numpad /",
  NumpadDecimal: "Numpad .",
  NumpadComma: "Numpad ,",
  NumpadEqual: "Numpad =",
  NumpadEnter: "Numpad Enter"
};

/** Standard gamepad mapping, buttons 0..17. */
const PAD_BUTTONS = [
  "A",
  "B",
  "X",
  "Y",
  "left bumper",
  "right bumper",
  "left trigger",
  "right trigger",
  "select",
  "start",
  "left stick press",
  "right stick press",
  "D-pad up",
  "D-pad down",
  "D-pad left",
  "D-pad right",
  "home",
  "touchpad"
];

/** Standard gamepad mapping: axes 0..3 are the sticks, x then y; y grows downwards. */
const STICKS = ["Left stick", "Right stick"];

const MOUSE_BUTTONS = [
  "Left mouse button",
  "Middle mouse button",
  "Right mouse button",
  "Back mouse button",
  "Forward mouse button"
];

const GESTURE_NAMES: Readonly<Record<Gesture, string>> = {
  tap: "Tap",
  "double-tap": "Double tap",
  "two-finger-tap": "Two-finger tap",
  "swipe-up": "Swipe up",
  "swipe-down": "Swipe down",
  "swipe-left": "Swipe left",
  "swipe-right": "Swipe right",
  "long-press": "Long press"
};

function keyName(code: string): string {
  // Codes such as `constructor` must not reach inherited members.
  if (Object.hasOwn(KEY_NAMES, code)) return KEY_NAMES[code] ?? code;
  const character = /^(?:Key|Digit)([A-Z0-9])$/.exec(code)?.[1];
  if (character !== undefined) return character;
  const numpad = /^Numpad([0-9])$/.exec(code)?.[1];
  if (numpad !== undefined) return `Numpad ${numpad}`;
  // Other codes are camel-case words: `AudioVolumeUp` reads "Audio Volume Up".
  return code.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
}

function axisName(axis: number, direction: -1 | 1): string {
  const stick = STICKS[Math.floor(axis / 2)];
  if (stick === undefined)
    return `Gamepad axis ${axis} ${direction < 0 ? "-" : "+"}`;
  const arrow =
    axis % 2 === 0 ? (direction < 0 ? "←" : "→") : direction < 0 ? "↑" : "↓";
  return `${stick} ${arrow}`;
}

/** A readable name for a control; on-screen controls are named by their label in `touch`. */
export function describeControl(
  control: Control,
  touch: readonly Pick<TouchControl, "id" | "label">[] = []
): string {
  switch (control.device) {
    case "key":
      return keyName(control.code);
    case "pad": {
      const name = PAD_BUTTONS[control.button];
      return name === undefined
        ? `Gamepad button ${control.button}`
        : `Gamepad ${name}`;
    }
    case "axis":
      return axisName(control.axis, control.direction);
    case "mouse":
      return MOUSE_BUTTONS[control.button] ?? `Mouse button ${control.button}`;
    case "wheel":
      return `Wheel ${control.direction}`;
    case "gesture":
      return GESTURE_NAMES[control.gesture];
    case "tilt":
      return `Tilt ${control.direction}`;
    case "shake":
      return "Shake";
    case "touch": {
      const label =
        touch.find(({ id }) => id === control.control)?.label ??
        control.control;
      return `Touch “${label}”`;
    }
  }
}

/** The controls of a chord in press order, joined with `+`. */
export function describeChord(
  chord: Chord,
  touch?: readonly Pick<TouchControl, "id" | "label">[]
): string {
  return chord.map(control => describeControl(control, touch)).join(" + ");
}
