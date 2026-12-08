import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import type {
  NmeshChoiceSetting,
  NmeshIntegerSetting,
  NmeshJsonSetting,
  NmeshNumberSetting,
  NmeshStringSetting
} from "@meshwork/package-format";
import { createMemoryHistory, createRouter } from "vue-router";
import {
  emptyAppSettings,
  removeUserValue,
  resetUserValues,
  setUserValue,
  userValue
} from "../src/features/settings/app-settings";
import {
  SPECIAL_EDITORS,
  settingsTabs
} from "../src/features/settings/categories";
import {
  awaitsDoubleTap,
  captureEvent,
  capturePick,
  EMPTY_CAPTURE,
  type ChordCapture
} from "../src/features/settings/chord-capture";
import {
  describeChord,
  describeControl
} from "../src/features/settings/control-labels";
import {
  addLayer,
  addTouchControl,
  applyCapture,
  fitTouchRect,
  layerBindings,
  readLabel,
  removeLayer,
  removeTouchControl,
  renameLayer,
  resizeTouchRect,
  updateInputSettings,
  updateTouchControl
} from "../src/features/settings/input-editing";
import {
  isLocked,
  isSingleChoice,
  numberStep,
  readJsonInput,
  readNumberInput,
  sameSettingValue,
  sessionChanges,
  snapNumber,
  stringProblem,
  toggleChoice
} from "../src/features/settings/setting-values";
import {
  defaultProfile,
  defaultTouchPlacement,
  findConflicts
} from "../src/input/profile";
import type { Control, ControlEvent, InputProfile } from "../src/input/types";
import { settingsPath } from "../src/router/platform-paths";
import { resolveSettings } from "../src/runtime/settings";
import { pack } from "./runtime-fixtures";

const key = (code: string): Control => ({ device: "key", code });
const down = (control: Control, at = 0): ControlEvent => ({
  kind: "down",
  control,
  at
});
const up = (control: Control, at = 0): ControlEvent => ({
  kind: "up",
  control,
  at
});
const impulse = (control: Control, at = 0): ControlEvent => ({
  kind: "impulse",
  control,
  at
});
const tap: Control = { device: "gesture", gesture: "tap" };
const doubleTap: Control = { device: "gesture", gesture: "double-tap" };

function feed(...events: ControlEvent[]): ChordCapture {
  return events.reduce(captureEvent, EMPTY_CAPTURE);
}

function profile(): InputProfile {
  return {
    ...defaultProfile("@example/app"),
    layers: ["Base", "Fn", "Shift"],
    actions: [
      { id: "left", label: "Left" },
      { id: "rotate", label: "Rotate" }
    ],
    touch: [
      {
        id: "rotate",
        label: "Rotate",
        portrait: { x: 0, y: 0, width: 10, height: 10 },
        landscape: { x: 70, y: 10, width: 12, height: 12 }
      }
    ],
    bindings: [
      {
        layer: 0,
        chord: [key("ArrowLeft")],
        target: { kind: "action", action: "left" }
      },
      {
        layer: 0,
        chord: [key("ShiftLeft")],
        target: { kind: "layer", layer: 2, mode: "hold" }
      },
      {
        layer: 0,
        chord: [key("KeyF")],
        target: { kind: "layer", layer: 1, mode: "toggle" }
      },
      {
        layer: 1,
        chord: [key("KeyA")],
        target: { kind: "action", action: "left" }
      },
      {
        layer: 2,
        chord: [key("KeyZ")],
        target: { kind: "action", action: "rotate" }
      },
      {
        layer: 2,
        chord: [key("KeyX")],
        target: { kind: "layer", layer: 1, mode: "oneshot" }
      },
      {
        layer: 0,
        chord: [{ device: "touch", control: "rotate" }],
        target: { kind: "action", action: "rotate" }
      }
    ]
  };
}

describe("settings categories", () => {
  test("tabs follow the preset order, keep the controls tab for the input editor, and list the root first", async () => {
    const lib = await pack({
      id: "@example/lib",
      kind: "lib",
      settings: {
        ghost: {
          type: "boolean",
          label: "Ghost",
          category: "display",
          live: true,
          default: true
        },
        volume: {
          type: "integer",
          label: "Volume",
          category: "audio",
          minimum: 0,
          maximum: 10,
          default: 5
        }
      }
    });
    const app = await pack({
      id: "@example/app",
      settings: {
        theme: {
          type: "choice",
          label: "Theme",
          category: "display",
          options: [
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" }
          ],
          minItems: 1,
          maxItems: 1,
          default: ["light"]
        },
        speed: {
          type: "integer",
          label: "Speed",
          category: "gameplay",
          minimum: 1,
          maximum: 9,
          default: 3
        }
      }
    });
    // Graphs list dependencies before the root.
    const tabs = settingsTabs([lib, app], "@example/app");
    expect(tabs.map(tab => tab.category)).toEqual([
      "gameplay",
      "controls",
      "display",
      "audio"
    ]);
    const controls = tabs[1]!;
    expect(controls.special).toEqual(["input-bindings"]);
    expect(controls.packages).toEqual([]);
    const display = tabs[2]!;
    expect(display.special).toEqual([]);
    expect(
      display.packages.map(group => [
        group.coordinate,
        group.settings.map(setting => setting.key)
      ])
    ).toEqual([
      ["@example/app@1.0.0", ["theme"]],
      ["@example/lib@1.0.0", ["ghost"]]
    ]);
    // Without special editors, a category needs settings to appear.
    expect(
      settingsTabs([lib, app], "@example/app", []).map(tab => tab.category)
    ).toEqual(["gameplay", "display", "audio"]);
    expect(SPECIAL_EDITORS.map(editor => editor.category)).toEqual([
      "controls"
    ]);
    expect(settingsTabs([], "@example/app").map(tab => tab.category)).toEqual([
      "controls"
    ]);
  });
});

describe("control labels", () => {
  test("keys, gamepads, mice, gestures, motion and on-screen controls read naturally", () => {
    const touch = [
      {
        id: "rotate",
        label: "Rotate",
        portrait: { x: 0, y: 0, width: 10, height: 10 },
        landscape: { x: 0, y: 0, width: 10, height: 10 }
      }
    ];
    const cases: [Control, string][] = [
      [key("KeyZ"), "Z"],
      [key("Digit7"), "7"],
      [key("ShiftLeft"), "Left Shift"],
      [key("ControlRight"), "Right Ctrl"],
      [key("ArrowUp"), "↑"],
      [key("ArrowLeft"), "←"],
      [key("Space"), "Space"],
      [key("Escape"), "Esc"],
      [key("Numpad4"), "Numpad 4"],
      [key("NumpadAdd"), "Numpad +"],
      [key("F12"), "F12"],
      [key("AudioVolumeUp"), "Audio Volume Up"],
      // Codes that name inherited object members are ordinary codes.
      [key("constructor"), "constructor"],
      [{ device: "pad", button: 0 }, "Gamepad A"],
      [{ device: "pad", button: 4 }, "Gamepad left bumper"],
      [{ device: "pad", button: 12 }, "Gamepad D-pad up"],
      [{ device: "pad", button: 17 }, "Gamepad touchpad"],
      [{ device: "pad", button: 40 }, "Gamepad button 40"],
      [{ device: "axis", axis: 0, direction: -1 }, "Left stick ←"],
      [{ device: "axis", axis: 1, direction: 1 }, "Left stick ↓"],
      [{ device: "axis", axis: 3, direction: -1 }, "Right stick ↑"],
      [{ device: "axis", axis: 6, direction: 1 }, "Gamepad axis 6 +"],
      [{ device: "mouse", button: 0 }, "Left mouse button"],
      [{ device: "mouse", button: 4 }, "Forward mouse button"],
      [{ device: "wheel", direction: "down" }, "Wheel down"],
      [doubleTap, "Double tap"],
      [{ device: "gesture", gesture: "long-press" }, "Long press"],
      [{ device: "tilt", direction: "forward" }, "Tilt forward"],
      [{ device: "shake" }, "Shake"],
      [{ device: "touch", control: "rotate" }, "Touch “Rotate”"],
      [{ device: "touch", control: "gone" }, "Touch “gone”"]
    ];
    for (const [control, label] of cases)
      expect(describeControl(control, touch)).toBe(label);
    expect(
      describeChord(
        [key("ControlLeft"), { device: "wheel", direction: "up" }],
        touch
      )
    ).toBe("Left Ctrl + Wheel up");
  });
});

describe("chord capture", () => {
  test("controls join in press order and the first release completes the chord", () => {
    const state = feed(
      down(key("ShiftLeft"), 1),
      down(key("KeyZ"), 2),
      down(key("ShiftLeft"), 3),
      up(key("KeyZ"), 4),
      down(key("KeyX"), 5)
    );
    expect(state).toEqual({
      chord: [key("ShiftLeft"), key("KeyZ")],
      done: true,
      overflow: false
    });
  });

  test("releases of controls held before the capture are ignored", () => {
    const state = feed(up(key("ShiftLeft")), down(key("KeyA")));
    expect(state.chord).toEqual([key("KeyA")]);
    expect(state.done).toBe(false);
  });

  test("an impulse completes the chord as its last control", () => {
    const wheel: Control = { device: "wheel", direction: "up" };
    expect(feed(down(key("ControlLeft")), impulse(wheel, 9))).toEqual({
      chord: [key("ControlLeft"), wheel],
      done: true,
      overflow: false
    });
  });

  test("a chord keeps at most four controls", () => {
    const state = feed(
      down(key("KeyA")),
      down(key("KeyB")),
      down(key("KeyC")),
      down(key("KeyD")),
      down(key("KeyE"))
    );
    expect(state.chord).toHaveLength(4);
    expect(state.overflow).toBe(true);
    expect(state.done).toBe(false);
    const full = captureEvent(state, impulse({ device: "shake" }, 3));
    expect(full.chord).toEqual(state.chord);
    expect(full.done).toBe(true);
    expect(captureEvent(full, up(key("KeyA"), 4))).toBe(full);
  });

  test("a completed tap still becomes a double tap; other chords stay as they are", () => {
    const tapped = feed(impulse(tap, 10));
    expect(tapped.chord).toEqual([tap]);
    expect(awaitsDoubleTap(tapped)).toBe(true);
    // The second tap reports `tap`, then `double-tap`.
    const second = captureEvent(tapped, impulse(tap, 200));
    expect(second).toBe(tapped);
    const doubled = captureEvent(second, impulse(doubleTap, 200));
    expect(doubled.chord).toEqual([doubleTap]);
    expect(awaitsDoubleTap(doubled)).toBe(false);
    const swiped = feed(impulse({ device: "gesture", gesture: "swipe-up" }));
    expect(awaitsDoubleTap(swiped)).toBe(false);
    expect(captureEvent(swiped, impulse(doubleTap))).toBe(swiped);
  });

  test("picked controls toggle, and a picked impulse completes the chord", () => {
    const rotate: Control = { device: "touch", control: "rotate" };
    let state = capturePick(EMPTY_CAPTURE, rotate);
    expect(state.chord).toEqual([rotate]);
    expect(state.done).toBe(false);
    state = capturePick(captureEvent(state, down(key("ShiftLeft"))), rotate);
    expect(state.chord).toEqual([key("ShiftLeft")]);
    state = capturePick(state, { device: "gesture", gesture: "swipe-up" });
    expect(state.chord).toEqual([
      key("ShiftLeft"),
      { device: "gesture", gesture: "swipe-up" }
    ]);
    expect(state.done).toBe(true);
    expect(capturePick(state, rotate)).toBe(state);
  });
});

describe("input profile editing", () => {
  test("removing a layer removes its bindings and switches to it, and renumbers the layers above", () => {
    const next = removeLayer(profile(), 1);
    expect(next.layers).toEqual(["Base", "Shift"]);
    expect(next.bindings).toEqual([
      {
        layer: 0,
        chord: [key("ArrowLeft")],
        target: { kind: "action", action: "left" }
      },
      {
        layer: 0,
        chord: [key("ShiftLeft")],
        target: { kind: "layer", layer: 1, mode: "hold" }
      },
      {
        layer: 1,
        chord: [key("KeyZ")],
        target: { kind: "action", action: "rotate" }
      },
      {
        layer: 0,
        chord: [{ device: "touch", control: "rotate" }],
        target: { kind: "action", action: "rotate" }
      }
    ]);
    expect(findConflicts(next)).toEqual([]);
    expect(removeLayer(profile(), 0)).toEqual(profile());
    expect(removeLayer(profile(), 3)).toEqual(profile());
  });

  test("layers stay within four and labels within 1..80 characters", () => {
    const four = addLayer(profile(), "Extra");
    expect(four.layers).toEqual(["Base", "Fn", "Shift", "Extra"]);
    expect(addLayer(four, "Fifth")).toBe(four);
    expect(renameLayer(four, 0, "Main").layers[0]).toBe("Main");
    expect(readLabel("  Fn  ")).toBe("Fn");
    expect(readLabel("   ")).toBeUndefined();
    expect(readLabel("x".repeat(81))).toBeUndefined();
  });

  test("bindings of a layer are grouped by action, switch and unknown target", () => {
    const value = profile();
    value.bindings.push({
      layer: 0,
      chord: [key("KeyQ")],
      target: { kind: "action", action: "gone" }
    });
    const groups = layerBindings(value, 0);
    expect([...groups.actions]).toEqual([
      ["left", [0]],
      ["rotate", [6]]
    ]);
    expect(groups.switches).toEqual([1, 2]);
    expect(groups.unknown).toEqual([7]);
  });

  test("captured chords add action bindings, layer switches, or replace a chord", () => {
    const chord = [key("KeyR")];
    const added = applyCapture(
      profile(),
      { kind: "action", layer: 1, action: "rotate" },
      chord
    );
    expect(added.bindings.at(-1)).toEqual({
      layer: 1,
      chord,
      target: { kind: "action", action: "rotate" }
    });
    expect(
      applyCapture(profile(), { kind: "switch", layer: 1 }, chord).bindings.at(
        -1
      )?.target
    ).toEqual({ kind: "layer", layer: 2, mode: "hold" });
    // An impulse cannot be held, so the switch toggles.
    expect(
      applyCapture(profile(), { kind: "switch", layer: 0 }, [
        { device: "shake" }
      ]).bindings.at(-1)?.target
    ).toEqual({ kind: "layer", layer: 1, mode: "toggle" });
    const replaced = applyCapture(
      profile(),
      { kind: "replace", index: 0 },
      chord
    );
    expect(replaced.bindings[0]).toEqual({
      layer: 0,
      chord,
      target: { kind: "action", action: "left" }
    });
    expect(
      applyCapture(profile(), { kind: "replace", index: 99 }, chord)
    ).toEqual(profile());
  });

  test("on-screen controls keep independent orientations, use the shared default, and removing one removes its bindings", () => {
    expect(fitTouchRect({ x: 98.04, y: -3, width: 2, height: 150 })).toEqual({
      x: 96,
      y: 0,
      width: 4,
      height: 100
    });
    expect(
      resizeTouchRect({ x: 70, y: 10, width: 10, height: 10 }, 50, 1)
    ).toEqual({ x: 70, y: 10, width: 30, height: 4 });
    const base = profile();
    const first = addTouchControl(base, "Button");
    const firstPlacement = defaultTouchPlacement(base.touch);
    expect(first.touch[1]).toEqual({
      id: "button-1",
      label: "Button",
      ...firstPlacement
    });
    const secondPlacement = defaultTouchPlacement(first.touch);
    const added = addTouchControl(first, "Button");
    expect(added.touch.map(control => control.id)).toEqual([
      "rotate",
      "button-1",
      "button-2"
    ]);
    expect(added.touch[2]).toEqual({
      id: "button-2",
      label: "Button",
      ...secondPlacement
    });
    const moved = updateTouchControl(added, "button-1", "portrait", {
      x: 95
    });
    const portrait = fitTouchRect({ ...firstPlacement.portrait, x: 95 });
    expect(moved.touch[1]!.portrait).toEqual(portrait);
    expect(moved.touch[1]!.landscape).toEqual(firstPlacement.landscape);
    const relabeled = updateTouchControl(moved, "button-1", "portrait", {
      label: "Jump"
    });
    expect(relabeled.touch[1]!.label).toBe("Jump");
    expect(relabeled.touch[1]!.portrait).toEqual(portrait);
    expect(relabeled.touch[1]!.landscape).toEqual(firstPlacement.landscape);
    const turned = updateTouchControl(relabeled, "button-1", "landscape", {
      y: 20
    });
    expect(turned.touch[1]!.landscape).toEqual(
      fitTouchRect({ ...firstPlacement.landscape, y: 20 })
    );
    expect(turned.touch[1]!.portrait).toEqual(portrait);
    const removed = removeTouchControl(base, "rotate");
    expect(removed.touch).toEqual([]);
    expect(
      removed.bindings.some(binding =>
        binding.chord.some(control => control.device === "touch")
      )
    ).toBe(false);
    expect(findConflicts(removed)).toEqual([]);
  });

  test("device settings are clamped to their limits", () => {
    const next = updateInputSettings(profile(), {
      axisThreshold: 2,
      longPressMs: 10,
      tiltNeutral: { beta: 500, gamma: -120 }
    });
    expect(next.settings.axisThreshold).toBe(0.95);
    expect(next.settings.longPressMs).toBe(200);
    expect(next.settings.tiltNeutral).toEqual({ beta: 180, gamma: -90 });
    expect(next.settings.showTouchControls).toBe(false);
  });
});

describe("setting value editors", () => {
  const integer: NmeshIntegerSetting = {
    type: "integer",
    label: "Count",
    category: "gameplay",
    minimum: 2,
    maximum: 20,
    step: 3,
    default: 5
  };
  const number: NmeshNumberSetting = {
    type: "number",
    label: "Speed",
    category: "gameplay",
    minimum: 0.05,
    maximum: 1,
    step: 0.1,
    default: 0.25
  };
  const free: NmeshNumberSetting = {
    type: "number",
    label: "Scale",
    category: "display",
    minimum: 0,
    maximum: 5,
    default: 1
  };

  test("numbers parse strictly and report why they do not fit", () => {
    expect(readNumberInput(integer, " 8 ")).toEqual({ value: 8 });
    expect(readNumberInput(integer, "9")).toEqual({ problem: "step" });
    expect(readNumberInput(integer, "8.5")).toEqual({ problem: "integer" });
    expect(readNumberInput(integer, "23")).toEqual({ problem: "range" });
    expect(readNumberInput(integer, "")).toEqual({ problem: "number" });
    expect(readNumberInput(integer, "0x10")).toEqual({ problem: "number" });
    expect(readNumberInput(number, "0.35")).toEqual({ value: 0.35 });
    expect(readNumberInput(number, "0.3")).toEqual({ problem: "step" });
    expect(readNumberInput(free, "1e0")).toEqual({ value: 1 });
  });

  test("slider positions snap onto the step grid without float noise", () => {
    expect(numberStep(integer)).toBe(3);
    expect(numberStep(free)).toBe(0.001);
    expect(snapNumber(integer, 9.4)).toBe(8);
    expect(snapNumber(integer, 25)).toBe(20);
    expect(snapNumber(number, 0.29)).toBe(0.25);
    expect(snapNumber(number, 1)).toBe(0.95);
    expect(snapNumber(free, 1.23456)).toBe(1.235);
  });

  test("strings report length, line breaks and pattern problems", () => {
    const code: NmeshStringSetting = {
      type: "string",
      label: "Code",
      category: "other",
      maxLength: 4,
      pattern: "[A-Z]+",
      default: "AB"
    };
    expect(stringProblem(code, "ABCD")).toBeUndefined();
    expect(stringProblem(code, "ABCDE")).toBe("length");
    expect(stringProblem(code, "AB\nC")).toBe("lines");
    expect(stringProblem(code, "ab")).toBe("pattern");
    expect(stringProblem(code, "A\uD800")).toBe("text");
    expect(
      stringProblem({ ...code, multiline: true, pattern: undefined }, "A\nB")
    ).toBeUndefined();
  });

  test("choices keep declaration order and their item bounds", () => {
    const tags: NmeshChoiceSetting = {
      type: "choice",
      label: "Tags",
      category: "other",
      options: [
        { value: "a", label: "A" },
        { value: "b", label: "B" },
        { value: "c", label: "C" }
      ],
      minItems: 1,
      maxItems: 2,
      default: ["a"]
    };
    expect(isSingleChoice(tags)).toBe(false);
    expect(isSingleChoice({ ...tags, maxItems: 1 })).toBe(true);
    expect(toggleChoice(tags, ["c"], "a", true)).toEqual(["a", "c"]);
    expect(toggleChoice(tags, ["a", "c"], "b", true)).toBeUndefined();
    expect(toggleChoice(tags, ["a"], "a", false)).toBeUndefined();
    expect(toggleChoice(tags, ["a", "b"], "a", false)).toEqual(["b"]);
  });

  test("JSON parses strictly within its canonical size and depth", () => {
    const json: NmeshJsonSetting = {
      type: "json",
      label: "Rules",
      category: "gameplay",
      maxBytes: 20,
      default: {}
    };
    // Its compact form `{"a":[true],"b":1}` takes 18 bytes.
    expect(readJsonInput(json, '{ "b": 1,\n "a": [true] }')).toEqual({
      value: { b: 1, a: [true] }
    });
    expect(readJsonInput(json, "{'a': 1}")).toMatchObject({
      problem: "syntax"
    });
    expect(readJsonInput(json, '{"a":1,"a":2}')).toMatchObject({
      problem: "syntax"
    });
    expect(readJsonInput(json, '"0123456789abcdefghij"')).toEqual({
      problem: "size",
      bytes: 22
    });
    expect(
      readJsonInput(
        { ...json, maxBytes: 1024 },
        "[".repeat(30) + "]".repeat(30)
      )
    ).toMatchObject({ problem: "syntax" });
  });

  test("session changes hold only changed, valid, live and unlocked values", async () => {
    const app = await pack({
      id: "@example/app",
      settings: {
        ghost: {
          type: "boolean",
          label: "Ghost",
          category: "display",
          live: true,
          default: true
        },
        speed: {
          type: "integer",
          label: "Speed",
          category: "gameplay",
          live: true,
          minimum: 1,
          maximum: 9,
          default: 3
        },
        size: {
          type: "integer",
          label: "Size",
          category: "gameplay",
          minimum: 1,
          maximum: 9,
          default: 3
        },
        theme: {
          type: "string",
          label: "Theme",
          category: "display",
          live: true,
          maxLength: 8,
          default: "light"
        }
      }
    });
    const snapshot = resolveSettings([app], {}, {});
    const coordinate = "@example/app@1.0.0";
    const draft = {
      [coordinate]: { ghost: false, speed: 12, size: 5, theme: "light" }
    };
    expect(sessionChanges([app], snapshot, draft, undefined)).toEqual({
      [coordinate]: { ghost: false }
    });
    expect(
      sessionChanges([app], snapshot, draft, { "@example/app": ["ghost"] })
    ).toEqual({});
    expect(
      isLocked({ "@example/app": ["ghost"] }, "@example/app", "ghost")
    ).toBe(true);
    expect(isLocked(undefined, "@example/app", "ghost")).toBe(false);
    expect(
      sameSettingValue(
        {
          type: "image",
          label: "Face",
          category: "display",
          maxBytes: 10,
          maxWidth: 1,
          maxHeight: 1
        },
        null,
        null
      )
    ).toBe(true);
  });

  test("user values are stored by package id and removed again", () => {
    const empty = emptyAppSettings("@example/app");
    const set = setUserValue(
      setUserValue(empty, "@example/lib", "ghost", false),
      "@example/lib",
      "speed",
      4
    );
    expect(set.values).toEqual({ "@example/lib": { ghost: false, speed: 4 } });
    expect(userValue(set, "@example/lib", "constructor")).toBeUndefined();
    const removed = removeUserValue(set, "@example/lib", "ghost");
    expect(removed.values).toEqual({ "@example/lib": { speed: 4 } });
    expect(removeUserValue(removed, "@example/lib", "speed").values).toEqual(
      {}
    );
    expect(removeUserValue(removed, "@example/lib", "ghost")).toBe(removed);
    expect(
      resetUserValues(
        { ...set, values: { ...set.values, "@other/pkg": { x: 1 } } },
        ["@example/lib"],
        { "@example/lib": ["speed"] }
      ).values
    ).toEqual({ "@example/lib": { speed: 4 }, "@other/pkg": { x: 1 } });
  });
});

describe("settings entry points", () => {
  test("the settings path names the application and version in its query", () => {
    const path = settingsPath("@external/my-game", "2.3.1");
    expect(path).toBe("/settings?app=%40external%2Fmy-game&version=2.3.1");
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: "/settings", component: {} }]
    });
    expect(router.resolve(path).query).toEqual({
      app: "@external/my-game",
      version: "2.3.1"
    });
  });

  test("the in-game dialog follows the shared contract", async () => {
    const source = await readFile(
      new URL(
        "../src/features/settings/SessionSettingsDialog.vue",
        import.meta.url
      ),
      "utf8"
    );
    expect(source).toContain("modelValue: boolean;");
    expect(source).toContain("graph: readonly ValidatedNmeshPackage[];");
    expect(source).toContain("snapshot: SettingsSnapshot;");
    expect(source).toContain('locked?: PlatformSettingsLayer["locked"];');
    expect(source).toContain("apply: [changes: HostSettingsChanges];");
    expect(source).toContain("settings.session.nextGame");
  });
});
