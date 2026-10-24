import { describe, expect, test } from "bun:test";
import {
  CAPSULE_VIRUS_GAMEPAD_DEAD_ZONE,
  mapCapsuleVirusGamepadSnapshot,
  mapCapsuleVirusKeyboardCode,
  mapCapsuleVirusTouchAction
} from "../src/input/capsule-virus";

const buttons = (...pressed: number[]): readonly boolean[] =>
  Array.from({ length: 16 }, (_, index) => pressed.includes(index));

describe("Capsule/Virus input", () => {
  test("normalizes equivalent keyboard and touch actions", () => {
    const equivalents = [
      ["ArrowLeft", "move-left"],
      ["ArrowRight", "move-right"],
      ["ArrowDown", "soft-drop"],
      ["KeyX", "rotate-clockwise"],
      ["KeyZ", "rotate-counterclockwise"],
      ["Space", "hard-drop"]
    ] as const;
    for (const [code, action] of equivalents)
      expect(mapCapsuleVirusKeyboardCode(code)).toEqual(
        mapCapsuleVirusTouchAction(action)
      );
    expect(mapCapsuleVirusKeyboardCode("ArrowUp")).toEqual(
      mapCapsuleVirusKeyboardCode("KeyX")
    );
    expect(mapCapsuleVirusKeyboardCode("KeyQ")).toBeNull();
  });

  test("uses dead-zone and rising edges without device timing", () => {
    const below = {
      axes: [CAPSULE_VIRUS_GAMEPAD_DEAD_ZONE - 0.01, 0],
      buttons: buttons()
    };
    const right = {
      axes: [CAPSULE_VIRUS_GAMEPAD_DEAD_ZONE, 0],
      buttons: buttons()
    };
    expect(mapCapsuleVirusGamepadSnapshot(below)).toEqual([]);
    expect(mapCapsuleVirusGamepadSnapshot(right)).toEqual([
      mapCapsuleVirusTouchAction("move-right")
    ]);
    expect(mapCapsuleVirusGamepadSnapshot(right, right)).toEqual([]);
    expect(mapCapsuleVirusGamepadSnapshot(below, right)).toEqual([]);
    expect(mapCapsuleVirusGamepadSnapshot(right, below)).toHaveLength(1);
  });

  test("emits simultaneous actions once in canonical semantic order", () => {
    expect(
      mapCapsuleVirusGamepadSnapshot({
        axes: [-1, 1],
        buttons: buttons(0, 1, 2, 15)
      })
    ).toEqual([
      mapCapsuleVirusTouchAction("move-left"),
      mapCapsuleVirusTouchAction("move-right"),
      mapCapsuleVirusTouchAction("soft-drop"),
      mapCapsuleVirusTouchAction("rotate-clockwise"),
      mapCapsuleVirusTouchAction("rotate-counterclockwise"),
      mapCapsuleVirusTouchAction("hard-drop")
    ]);
  });

  test("maps standard d-pad and face buttons to the same commands", () => {
    expect(
      mapCapsuleVirusGamepadSnapshot({ axes: [], buttons: buttons(14) })
    ).toEqual([mapCapsuleVirusTouchAction("move-left")]);
    expect(
      mapCapsuleVirusGamepadSnapshot({ axes: [], buttons: buttons(13) })
    ).toEqual([mapCapsuleVirusTouchAction("soft-drop")]);
    expect(
      mapCapsuleVirusGamepadSnapshot({ axes: [], buttons: buttons(0, 1, 2) })
    ).toEqual([
      mapCapsuleVirusTouchAction("rotate-clockwise"),
      mapCapsuleVirusTouchAction("rotate-counterclockwise"),
      mapCapsuleVirusTouchAction("hard-drop")
    ]);
  });
});
