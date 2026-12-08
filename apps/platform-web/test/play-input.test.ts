import { describe, expect, test } from "bun:test";
import {
  acceptsInput,
  bindingHints,
  boundControls,
  boundDevices,
  createHoldMerge,
  mergeSettingValues,
  pointerlessClick,
  REPLAY_MAX_GAP_MS,
  REPLAY_SPEEDS,
  replayDelay,
  settingChanges,
  storedProfile,
  touchOverlayVisible,
  wakeDelay
} from "../src/features/play/play-input";
import { defaultProfile } from "../src/input/profile";
import type {
  BindingTarget,
  Control,
  InputProfile,
  ProfileBinding
} from "../src/input/types";
import type { Scene } from "../src/runtime/platform";

const APP = "@meshwork/falling-blocks";
const key = (code: string): Control => ({ device: "key", code });
const act = (action: string): BindingTarget => ({ kind: "action", action });
const bind = (action: string, chord: Control[], layer = 0): ProfileBinding => ({
  layer,
  chord,
  target: act(action)
});

function profile(fields: Partial<InputProfile> = {}): InputProfile {
  return { ...defaultProfile(APP), ...fields };
}

describe("hold merge", () => {
  test("every source together yields one press and one release per action", () => {
    const holds = createHoldMerge();
    expect(holds.press("left", "resolver")).toBe(true);
    expect(holds.press("left", "pointer:1")).toBe(false);
    expect(holds.press("left", "pointer:1")).toBe(false);
    expect(holds.release("left", "resolver")).toBe(false);
    expect(holds.release("left", "pointer:2")).toBe(false);
    expect(holds.release("left", "pointer:1")).toBe(true);
    expect(holds.release("left", "pointer:1")).toBe(false);
  });

  test("a keyboard activation presses and releases unless another source holds the action", () => {
    const holds = createHoldMerge();
    expect(holds.press("drop", "activation")).toBe(true);
    expect(holds.release("drop", "activation")).toBe(true);
    holds.press("drop", "resolver");
    expect(holds.press("drop", "activation")).toBe(false);
    expect(holds.release("drop", "activation")).toBe(false);
    expect(holds.release("drop", "resolver")).toBe(true);
  });

  test("leaving the page releases every held action once; later lifts change nothing", () => {
    const holds = createHoldMerge();
    holds.press("left", "resolver");
    holds.press("rotate", "pointer:3");
    holds.press("left", "pointer:4");
    expect(holds.releaseAll()).toEqual(["left", "rotate"]);
    expect(holds.releaseAll()).toEqual([]);
    expect(holds.release("left", "pointer:4")).toBe(false);
    expect(holds.press("left", "pointer:4")).toBe(true);
  });
});

describe("replay pacing", () => {
  test("waits for the recorded gap divided by the speed", () => {
    expect(REPLAY_SPEEDS).toEqual([0.5, 1, 2, 4]);
    expect(replayDelay(1000, 1600, 1)).toBe(600);
    expect(replayDelay(1000, 1600, 2)).toBe(300);
    expect(replayDelay(1000, 1600, 4)).toBe(150);
    expect(replayDelay(1000, 1600, 0.5)).toBe(1200);
    // Effect results keep the time of their input.
    expect(replayDelay(500, 500, 1)).toBe(0);
  });

  test("shortens recorded pauses to three seconds before applying the speed", () => {
    expect(REPLAY_MAX_GAP_MS).toBe(3000);
    expect(replayDelay(0, 60_000, 1)).toBe(3000);
    expect(replayDelay(0, 60_000, 4)).toBe(750);
    expect(replayDelay(0, 60_000, 0.5)).toBe(6000);
  });
});

describe("scene wakes", () => {
  test("are due once active time reaches the producing input's time plus the delay", () => {
    expect(wakeDelay(undefined, 0, 10_000)).toBeUndefined();
    expect(wakeDelay(500, 1000, 1200)).toBe(300);
    expect(wakeDelay(500, 1000, 1500)).toBe(0);
    // A late timer still owes one wake, never a backlog.
    expect(wakeDelay(500, 1000, 9000)).toBe(0);
  });
});

describe("waiting inputs", () => {
  const scene: Scene = {
    width: 3,
    height: 2,
    status: "",
    cells: [],
    actions: [{ id: "left", label: "Left" }],
    wakeMs: 100
  };
  const session = { scene, lastAt: 1000, pressed: new Set<string>() };

  test("a press needs an offered action that is not held already", () => {
    expect(acceptsInput(session, { type: "press", id: "left", at: 1000 })).toBe(
      true
    );
    expect(acceptsInput(session, { type: "press", id: "drop", at: 1000 })).toBe(
      false
    );
    expect(
      acceptsInput(
        { ...session, pressed: new Set(["left"]) },
        { type: "press", id: "left", at: 1001 }
      )
    ).toBe(false);
  });

  test("a cell must be on the current board", () => {
    expect(acceptsInput(session, { type: "cell", x: 2, y: 1, at: 1000 })).toBe(
      true
    );
    expect(acceptsInput(session, { type: "cell", x: 3, y: 0, at: 1000 })).toBe(
      false
    );
    expect(acceptsInput(session, { type: "cell", x: 0, y: -1, at: 1000 })).toBe(
      false
    );
  });

  test("a tick must still be due for the current scene", () => {
    expect(acceptsInput(session, { type: "tick", at: 1099 })).toBe(false);
    expect(acceptsInput(session, { type: "tick", at: 1100 })).toBe(true);
    expect(
      acceptsInput(
        { ...session, scene: { ...scene, wakeMs: undefined } },
        { type: "tick", at: 9000 }
      )
    ).toBe(false);
  });

  test("settings pass through, and nothing may be earlier than the session", () => {
    expect(
      acceptsInput(session, {
        type: "settings",
        at: 1000,
        changes: { [`${APP}@3.0.0`]: { ghost: false } }
      })
    ).toBe(true);
    expect(acceptsInput(session, { type: "press", id: "left", at: 999 })).toBe(
      false
    );
  });
});

describe("profile bindings on the play screen", () => {
  const touch = [
    {
      id: "left",
      label: "Left",
      portrait: { x: 1.5, y: 89, width: 22, height: 10 },
      landscape: { x: 0.25, y: 78, width: 9.5, height: 21 }
    }
  ];
  const sample = profile({
    layers: ["Base", "Fn"],
    touch,
    bindings: [
      bind("left", [{ device: "touch", control: "left" }]),
      bind("left", [key("ArrowLeft")]),
      bind("left", [{ device: "pad", button: 14 }]),
      bind("rotate", [key("KeyX")], 1),
      bind("rotate", [key("ShiftLeft"), key("KeyZ")]),
      // Unusable: an impulse that is not the last control of its chord.
      bind("drop", [{ device: "wheel", direction: "up" }, key("KeyC")]),
      bind("drop", [{ device: "gesture", gesture: "swipe-down" }]),
      bind("drop", [{ device: "wheel", direction: "down" }]),
      {
        layer: 0,
        chord: [{ device: "tilt", direction: "left" }],
        target: { kind: "layer", layer: 1, mode: "hold" }
      }
    ]
  });

  test("a control counts as bound in any chord, whatever its field order", () => {
    const bound = boundControls(sample);
    expect(bound(key("ArrowLeft"))).toBe(true);
    expect(bound(key("KeyZ"))).toBe(true);
    expect(bound({ code: "ShiftLeft", device: "key" })).toBe(true);
    expect(bound({ device: "touch", control: "left" })).toBe(true);
    expect(bound({ device: "tilt", direction: "left" })).toBe(true);
    expect(bound(key("ArrowRight"))).toBe(false);
    expect(bound({ device: "mouse", button: 0 })).toBe(false);
    expect(boundControls(defaultProfile(APP))(key("ArrowLeft"))).toBe(false);
  });

  test("only devices the profile binds are attached", () => {
    expect(boundDevices(sample)).toEqual({
      gamepad: true,
      mouse: true,
      gestures: true,
      tilt: true,
      shake: false
    });
    expect(
      boundDevices(
        profile({
          bindings: [
            bind("shake", [{ device: "shake" }]),
            bind("left", [{ device: "axis", axis: 0, direction: -1 }])
          ]
        })
      )
    ).toEqual({
      gamepad: true,
      mouse: false,
      gestures: false,
      tilt: false,
      shake: true
    });
    expect(Object.values(boundDevices(defaultProfile(APP)))).not.toContain(
      true
    );
  });

  test("an action button shows its first usable base-layer binding of physical controls", () => {
    const hints = bindingHints(sample);
    expect(hints.get("left")).toEqual([key("ArrowLeft")]);
    expect(hints.get("rotate")).toEqual([key("ShiftLeft"), key("KeyZ")]);
    expect(hints.get("drop")).toEqual([
      { device: "gesture", gesture: "swipe-down" }
    ]);
    expect([...hints.keys()]).toEqual(["left", "rotate", "drop"]);
    expect(
      bindingHints(
        profile({
          touch,
          bindings: [bind("left", [{ device: "touch", control: "left" }])]
        })
      ).size
    ).toBe(0);
  });

  test("the touch overlay shows on coarse pointers or when the user asks for it", () => {
    const withControls = profile({ touch });
    expect(touchOverlayVisible(withControls, true)).toBe(true);
    expect(touchOverlayVisible(withControls, false)).toBe(false);
    expect(
      touchOverlayVisible(
        profile({
          touch,
          settings: { ...withControls.settings, showTouchControls: true }
        }),
        false
      )
    ).toBe(true);
    expect(touchOverlayVisible(profile(), true)).toBe(false);
  });

  test("a stored profile is used only when valid and for this application", () => {
    const stored = JSON.parse(JSON.stringify(sample)) as unknown;
    const loaded = storedProfile(stored, APP);
    expect(loaded).toEqual(sample);
    expect(loaded).not.toBe(stored);
    expect(storedProfile(stored, "@meshwork/other")).toEqual(
      defaultProfile("@meshwork/other")
    );
    // Version 1 profiles are invalid: the stored profile falls back to defaults.
    expect(
      storedProfile(
        {
          ...sample,
          version: 1,
          touch: [
            { id: "left", label: "Left", x: 0, y: 0, width: 10, height: 10 }
          ]
        },
        APP
      )
    ).toEqual(defaultProfile(APP));
    expect(storedProfile({ ...sample, version: 3 }, APP)).toEqual(
      defaultProfile(APP)
    );
    expect(storedProfile(undefined, APP)).toEqual(defaultProfile(APP));
  });
});

describe("in-game settings", () => {
  const blocks = { id: APP, version: "3.0.0" };
  const preview = { id: "@meshwork/falling-preview", version: "2.0.0" };

  test("empty package entries are dropped and no change at all is no input", () => {
    expect(settingChanges({})).toBeUndefined();
    expect(settingChanges({ [`${APP}@3.0.0`]: {} })).toBeUndefined();
    expect(
      settingChanges({
        [`${APP}@3.0.0`]: {},
        "@meshwork/falling-preview@2.0.0": { previewCount: 3 }
      })
    ).toEqual({ "@meshwork/falling-preview@2.0.0": { previewCount: 3 } });
  });

  test("applied changes become user values by package id, except locked keys", () => {
    const values = {
      [APP]: { repeatDelay: 170, ghost: true },
      "@meshwork/other": { volume: 4 }
    };
    const merged = mergeSettingValues(
      values,
      {
        [`${APP}@3.0.0`]: { repeatDelay: 120, ghost: false },
        "@meshwork/falling-preview@2.0.0": { previewCount: 3 },
        "@meshwork/unknown@1.0.0": { anything: 1 }
      },
      [blocks, preview],
      { [APP]: ["ghost"] }
    );
    expect(merged).toEqual({
      [APP]: { repeatDelay: 120, ghost: true },
      "@meshwork/other": { volume: 4 },
      "@meshwork/falling-preview": { previewCount: 3 }
    });
    expect(values[APP]).toEqual({ repeatDelay: 170, ghost: true });
  });

  test("a package whose changed keys are all locked keeps its stored values", () => {
    expect(
      mergeSettingValues({}, { [`${APP}@3.0.0`]: { ghost: false } }, [blocks], {
        [APP]: ["ghost"]
      })
    ).toEqual({});
    expect(
      mergeSettingValues({}, { [`${APP}@3.0.0`]: { ghost: false } }, [blocks])
    ).toEqual({ [APP]: { ghost: false } });
  });
});

test("only clicks without a pointer press activate on-screen buttons", () => {
  expect(pointerlessClick(new Event("click"))).toBe(true);
  expect(pointerlessClick(new CustomEvent("click", { detail: 0 }))).toBe(true);
  expect(pointerlessClick(new CustomEvent("click", { detail: 1 }))).toBe(false);
});
