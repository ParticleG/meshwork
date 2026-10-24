import { describe, expect, test } from "bun:test";
import {
  FALLING_BLOCKS_GAMEPAD_DEAD_ZONE,
  mapFallingBlocksGamepadSnapshot,
  mapFallingBlocksKeyboardCode
} from "../src/input/falling-blocks";
import {
  createHardDropCommand,
  createHoldCommand,
  createMoveCommand,
  createRotateCommand,
  createSoftDropCommand
} from "../src/rulesets/falling-blocks-v2";

const NO_BUTTONS = Object.freeze(Array<boolean>(16).fill(false));
const EMPTY_SNAPSHOT = Object.freeze({
  axes: Object.freeze([0, 0]),
  buttons: NO_BUTTONS
});

describe("falling blocks keyboard input", () => {
  test("maps keyboard codes to the public semantic command creators", () => {
    expect(mapFallingBlocksKeyboardCode("ArrowLeft")).toEqual(
      createMoveCommand(-1)
    );
    expect(mapFallingBlocksKeyboardCode("ArrowRight")).toEqual(
      createMoveCommand(1)
    );
    expect(mapFallingBlocksKeyboardCode("ArrowDown")).toEqual(
      createSoftDropCommand()
    );
    expect(mapFallingBlocksKeyboardCode("ArrowUp")).toEqual(
      createRotateCommand("clockwise")
    );
    expect(mapFallingBlocksKeyboardCode("KeyX")).toEqual(
      createRotateCommand("clockwise")
    );
    expect(mapFallingBlocksKeyboardCode("KeyZ")).toEqual(
      createRotateCommand("counterclockwise")
    );
    expect(mapFallingBlocksKeyboardCode("Space")).toEqual(
      createHardDropCommand()
    );
  });

  test("maps Hold controls only for the enhanced exact rules version", () => {
    for (const code of ["KeyC", "ShiftLeft", "ShiftRight"]) {
      expect(mapFallingBlocksKeyboardCode(code)).toEqual(createHoldCommand());
      expect(mapFallingBlocksKeyboardCode(code, 1)).toBeNull();
    }
    expect(mapFallingBlocksKeyboardCode("ArrowLeft", 1)).toEqual({
      schemaVersion: 1,
      kind: "move",
      deltaX: -1
    });
    expect(
      mapFallingBlocksGamepadSnapshot(
        { axes: [-1, 0], buttons: [] },
        undefined,
        1
      )
    ).toEqual([{ schemaVersion: 1, kind: "move", deltaX: -1 }]);
  });

  test("rejects unknown and layout-dependent keyboard values", () => {
    expect(mapFallingBlocksKeyboardCode("KeyA")).toBeNull();
    expect(mapFallingBlocksKeyboardCode("x")).toBeNull();
    expect(mapFallingBlocksKeyboardCode("")).toBeNull();
  });
});

describe("falling blocks gamepad input", () => {
  test("maps D-pad, left-axis, and face buttons to the same commands", () => {
    const dpadLeft = [...NO_BUTTONS];
    dpadLeft[14] = true;
    expect(
      mapFallingBlocksGamepadSnapshot({ axes: [0, 0], buttons: dpadLeft })
    ).toEqual([createMoveCommand(-1)]);
    expect(
      mapFallingBlocksGamepadSnapshot({ axes: [1, 0], buttons: NO_BUTTONS })
    ).toEqual([createMoveCommand(1)]);

    const dpadDown = [...NO_BUTTONS];
    dpadDown[13] = true;
    expect(
      mapFallingBlocksGamepadSnapshot({ axes: [0, 0], buttons: dpadDown })
    ).toEqual([createSoftDropCommand()]);

    const dpadUp = [...NO_BUTTONS];
    dpadUp[12] = true;
    expect(
      mapFallingBlocksGamepadSnapshot({ axes: [0, 0], buttons: dpadUp })
    ).toEqual([createRotateCommand("clockwise")]);

    const faceButtons = [...NO_BUTTONS];
    faceButtons[0] = true;
    faceButtons[1] = true;
    faceButtons[2] = true;
    expect(
      mapFallingBlocksGamepadSnapshot({ axes: [0, 0], buttons: faceButtons })
    ).toEqual([
      createRotateCommand("clockwise"),
      createRotateCommand("counterclockwise"),
      createHardDropCommand()
    ]);
  });

  test("uses an inclusive deterministic dead-zone", () => {
    expect(
      mapFallingBlocksGamepadSnapshot({
        axes: [FALLING_BLOCKS_GAMEPAD_DEAD_ZONE - 0.001, 0],
        buttons: NO_BUTTONS
      })
    ).toEqual([]);
    expect(
      mapFallingBlocksGamepadSnapshot({
        axes: [-FALLING_BLOCKS_GAMEPAD_DEAD_ZONE, 0],
        buttons: NO_BUTTONS
      })
    ).toEqual([createMoveCommand(-1)]);
    expect(
      mapFallingBlocksGamepadSnapshot({
        axes: [0, FALLING_BLOCKS_GAMEPAD_DEAD_ZONE],
        buttons: NO_BUTTONS
      })
    ).toEqual([createSoftDropCommand()]);
    expect(
      mapFallingBlocksGamepadSnapshot({
        axes: [0, -FALLING_BLOCKS_GAMEPAD_DEAD_ZONE],
        buttons: NO_BUTTONS
      })
    ).toEqual([createRotateCommand("clockwise")]);
  });

  test("emits only rising edges and normalizes duplicate physical controls", () => {
    const dpadLeft = [...NO_BUTTONS];
    dpadLeft[14] = true;
    const bothLeft = { axes: [-1, 0], buttons: dpadLeft } as const;

    expect(mapFallingBlocksGamepadSnapshot(bothLeft)).toEqual([
      createMoveCommand(-1)
    ]);
    expect(mapFallingBlocksGamepadSnapshot(bothLeft, bothLeft)).toEqual([]);
    expect(
      mapFallingBlocksGamepadSnapshot(bothLeft, {
        axes: [-1, 0],
        buttons: NO_BUTTONS
      })
    ).toEqual([]);
    expect(mapFallingBlocksGamepadSnapshot(EMPTY_SNAPSHOT, bothLeft)).toEqual(
      []
    );
    expect(mapFallingBlocksGamepadSnapshot(bothLeft, EMPTY_SNAPSHOT)).toEqual([
      createMoveCommand(-1)
    ]);
  });

  test("rejects missing, invalid, and unassigned controls", () => {
    const unassigned = [...NO_BUTTONS];
    unassigned[3] = true;
    unassigned[9] = true;

    expect(mapFallingBlocksGamepadSnapshot({ axes: [], buttons: [] })).toEqual(
      []
    );
    expect(
      mapFallingBlocksGamepadSnapshot({
        axes: [Number.NaN, Number.POSITIVE_INFINITY],
        buttons: unassigned
      })
    ).toEqual([]);
  });

  test("orders simultaneous rising edges independently of input representation", () => {
    const buttons = [...NO_BUTTONS];
    buttons[0] = true;
    buttons[1] = true;
    buttons[2] = true;
    buttons[13] = true;
    buttons[14] = true;
    buttons[15] = true;

    expect(
      mapFallingBlocksGamepadSnapshot({ axes: [-1, -1], buttons })
    ).toEqual([
      createMoveCommand(-1),
      createMoveCommand(1),
      createSoftDropCommand(),
      createRotateCommand("clockwise"),
      createRotateCommand("counterclockwise"),
      createHardDropCommand()
    ]);
  });

  test("returns JSON-only commands without timestamps or device state", () => {
    const buttons = [...NO_BUTTONS];
    buttons[1] = true;
    const commands = mapFallingBlocksGamepadSnapshot({
      axes: [0.75, 0],
      buttons
    });
    const serialized = JSON.stringify(commands);

    expect(JSON.parse(serialized)).toEqual([
      createMoveCommand(1),
      createHardDropCommand()
    ]);
    expect(serialized).not.toContain("timestamp");
    expect(serialized).not.toContain("buttons");
    expect(serialized).not.toContain("axes");
    expect(serialized).not.toContain("gamepad");
  });
});
