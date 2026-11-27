import type { Action } from "../../runtime/platform";

type KeyEvent = Pick<
  KeyboardEvent,
  "key" | "code" | "altKey" | "ctrlKey" | "metaKey" | "isComposing"
>;

export function keyboardAction(
  actions: readonly Action[],
  event: KeyEvent
): Action | undefined {
  if (
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.isComposing ||
    event.key === "Tab"
  )
    return;
  const key = event.key === " " ? "space" : event.key.toLowerCase();
  const code = event.code.toLowerCase();
  for (const action of actions) {
    if (action.key !== undefined) {
      const match = action.key === " " ? "space" : action.key.toLowerCase();
      if (match === key || match === code) return action;
    }
    if (!action.keys) continue;
    for (const shortcut of action.keys) {
      const match = shortcut === " " ? "space" : shortcut.toLowerCase();
      if (match === key || match === code) return action;
    }
  }
  return undefined;
}

export function neighborCell(
  key: string,
  index: number,
  width: number,
  height: number
): number | undefined {
  switch (key) {
    case "ArrowLeft":
      return index % width > 0 ? index - 1 : index;
    case "ArrowRight":
      return index % width < width - 1 ? index + 1 : index;
    case "ArrowUp":
      return index >= width ? index - width : index;
    case "ArrowDown":
      return index < width * (height - 1) ? index + width : index;
    default:
      return undefined;
  }
}

type Pad = Pick<Gamepad, "axes" | "mapping" | "buttons">;

export function sampleGamepadButtons(
  pads: readonly (Pad | null)[],
  current: Set<number>
): void {
  current.clear();
  for (const pad of pads) {
    if (!pad) continue;
    for (let index = 0; index < pad.buttons.length; index += 1) {
      if (pad.buttons[index]?.pressed) current.add(index);
    }
    if (pad.mapping !== "standard") continue;
    const [x = 0, y = 0] = pad.axes;
    if (x <= -0.5) current.add(14);
    if (x >= 0.5) current.add(15);
    if (y <= -0.5) current.add(12);
    if (y >= 0.5) current.add(13);
  }
}

export function gamepadAction(
  actions: readonly Action[],
  current: ReadonlySet<number>,
  previous: ReadonlySet<number>
): Action | undefined {
  for (const action of actions) {
    if (!action.buttons) continue;
    for (const index of action.buttons) {
      if (current.has(index) && !previous.has(index)) return action;
    }
  }
  return undefined;
}
