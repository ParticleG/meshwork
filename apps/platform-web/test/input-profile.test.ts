import { describe, expect, test } from "bun:test";
import {
  bindingErrors,
  chordKey,
  defaultProfile,
  discoverActions,
  findConflicts,
  INPUT_SETTING_LIMITS,
  isControl,
  MAX_PROFILE_BYTES,
  parseProfile,
  readProfile,
  sameControl,
  serializeProfile,
  TILT_NEUTRAL_LIMITS
} from "../src/input/profile";
import {
  DEFAULT_INPUT_SETTINGS,
  MAX_KNOWN_ACTIONS,
  MAX_PROFILE_BINDINGS,
  MAX_TOUCH_CONTROLS,
  type BindingTarget,
  type Control,
  type InputProfile,
  type InputSettings,
  type ProfileBinding,
  type TouchControl
} from "../src/input/types";
import type { Action, GuestControl } from "../src/runtime/scene";

const key = (code: string): GuestControl => ({ device: "key", code });
const act = (action: string): BindingTarget => ({ kind: "action", action });
const wheelUp: GuestControl = { device: "wheel", direction: "up" };

function sample(): InputProfile {
  return {
    format: "meshwork-input-profile",
    version: 1,
    application: "@meshwork/falling-blocks",
    layers: ["Base", "Fn"],
    bindings: [
      { layer: 0, chord: [key("ArrowLeft")], target: act("left") },
      { layer: 0, chord: [{ device: "pad", button: 14 }], target: act("left") },
      {
        layer: 0,
        chord: [{ device: "axis", axis: 0, direction: -1 }],
        target: act("left")
      },
      {
        layer: 0,
        chord: [key("ControlLeft"), wheelUp],
        target: act("rotate")
      },
      {
        layer: 0,
        chord: [{ device: "mouse", button: 2 }],
        target: act("drop")
      },
      {
        layer: 0,
        chord: [{ device: "gesture", gesture: "swipe-down" }],
        target: act("drop")
      },
      {
        layer: 0,
        chord: [{ device: "tilt", direction: "left" }],
        target: act("left")
      },
      { layer: 0, chord: [{ device: "shake" }], target: act("hold") },
      {
        layer: 0,
        chord: [{ device: "touch", control: "left" }],
        target: act("left")
      },
      {
        layer: 0,
        chord: [key("ShiftLeft")],
        target: { kind: "layer", layer: 1, mode: "hold" }
      },
      { layer: 1, chord: [key("ArrowLeft")], target: act("drop") }
    ],
    touch: [
      { id: "left", label: "Left", x: 1, y: 88.5, width: 10.5, height: 10.5 }
    ],
    actions: [
      { id: "left", label: "Move left" },
      { id: "rotate", label: "Rotate" },
      { id: "drop", label: "Drop" },
      { id: "hold", label: "Hold" }
    ],
    settings: {
      ...DEFAULT_INPUT_SETTINGS,
      tiltNeutral: { beta: 10, gamma: -5 }
    }
  };
}

function rejected(value: unknown, message: RegExp): void {
  expect(() => readProfile(value)).toThrow(message);
}

describe("input profile validation", () => {
  test("accepts every device and returns a detached copy", () => {
    const profile = sample();
    const copy = readProfile(profile);
    expect(copy).toEqual(profile);
    expect(copy).not.toBe(profile);
    expect(copy.bindings[0]).not.toBe(profile.bindings[0]);
    expect(copy.bindings[0]?.chord[0]).not.toBe(profile.bindings[0]?.chord[0]);
    expect(copy.settings.tiltNeutral).not.toBe(profile.settings.tiltNeutral);
    expect(findConflicts(profile)).toEqual([]);
  });

  test("the default profile is valid, empty and independent of the frozen defaults", () => {
    const profile = defaultProfile("@meshwork/demo");
    expect(readProfile(profile)).toEqual({
      format: "meshwork-input-profile",
      version: 1,
      application: "@meshwork/demo",
      layers: ["Base"],
      bindings: [],
      touch: [],
      actions: [],
      settings: { ...DEFAULT_INPUT_SETTINGS }
    });
    profile.settings.tiltNeutral.beta = 30;
    profile.settings.axisThreshold = 0.8;
    expect(DEFAULT_INPUT_SETTINGS.tiltNeutral.beta).toBe(0);
    expect(DEFAULT_INPUT_SETTINGS.axisThreshold).toBe(0.5);
  });

  test("rejects foreign documents, unknown fields and missing fields", () => {
    const profile = sample();
    rejected(null, /profile must be an object/);
    rejected([], /profile must be an object/);
    rejected(
      Object.assign(Object.create({ inherited: true }) as object, profile),
      /profile must be an object/
    );
    rejected({ ...profile, format: "other" }, /format/);
    rejected({ ...profile, version: 2 }, /version must be 1/);
    rejected({ ...profile, extra: true }, /unknown field extra/);
    const missing: Partial<InputProfile> = { ...profile };
    delete missing.settings;
    rejected(missing, /missing settings/);
    rejected({ ...profile, application: "" }, /application/);
    rejected({ ...profile, application: "x".repeat(129) }, /application/);
  });

  test("enforces layer, binding, touch and action limits", () => {
    const profile = sample();
    const binding = profile.bindings[0]!;
    const control = profile.touch[0]!;
    rejected({ ...profile, layers: [] }, /layers must be a list of 1\.\.4/);
    rejected({ ...profile, layers: ["A", "B", "C", "D", "E"] }, /layers/);
    rejected({ ...profile, layers: [""] }, /layers\[0\]/);
    rejected({ ...profile, layers: ["x".repeat(81)] }, /layers\[0\]/);
    expect(
      readProfile({ ...profile, layers: ["A", "B", "C", "x".repeat(80)] })
        .layers
    ).toHaveLength(4);

    const full = Array.from({ length: MAX_PROFILE_BINDINGS }, () => binding);
    expect(readProfile({ ...profile, bindings: full }).bindings).toHaveLength(
      MAX_PROFILE_BINDINGS
    );
    rejected({ ...profile, bindings: [...full, binding] }, /bindings/);
    rejected({ ...profile, bindings: [{ ...binding, chord: [] }] }, /chord/);
    rejected(
      {
        ...profile,
        bindings: [
          {
            ...binding,
            chord: [
              key("KeyA"),
              key("KeyB"),
              key("KeyC"),
              key("KeyD"),
              key("KeyE")
            ]
          }
        ]
      },
      /chord must be a list of 1\.\.4/
    );
    for (const layer of [-1, 4, 1.5, "0"])
      rejected(
        { ...profile, bindings: [{ ...binding, layer }] },
        /bindings\[0\]\.layer/
      );
    rejected(
      { ...profile, bindings: [{ ...binding, extra: 1 }] },
      /bindings\[0\] has unknown field extra/
    );
    rejected(
      { ...profile, bindings: [{ ...binding, target: { kind: "macro" } }] },
      /target\.kind must be action or layer/
    );
    rejected(
      { ...profile, bindings: [{ ...binding, target: act("") }] },
      /target\.action/
    );
    rejected(
      {
        ...profile,
        bindings: [{ ...binding, target: act("a".repeat(257)) }]
      },
      /target\.action/
    );
    rejected(
      {
        ...profile,
        bindings: [
          { ...binding, target: { kind: "layer", layer: 1, mode: "latch" } }
        ]
      },
      /mode must be hold, toggle or oneshot/
    );
    rejected(
      {
        ...profile,
        bindings: [
          { ...binding, target: { kind: "layer", layer: 4, mode: "hold" } }
        ]
      },
      /target\.layer/
    );

    const pads = Array.from(
      { length: MAX_TOUCH_CONTROLS + 1 },
      (_, index): TouchControl => ({ ...control, id: `pad-${index}` })
    );
    expect(
      readProfile({ ...profile, touch: pads.slice(0, MAX_TOUCH_CONTROLS) })
        .touch
    ).toHaveLength(MAX_TOUCH_CONTROLS);
    rejected({ ...profile, touch: pads }, /touch must be a list of 0\.\.32/);
    rejected({ ...profile, touch: [control, control] }, /touch repeats left/);
    for (const id of ["", "Left", "left_1", "x".repeat(33)])
      rejected({ ...profile, touch: [{ ...control, id }] }, /touch\[0\]\.id/);
    rejected({ ...profile, touch: [{ ...control, label: "" }] }, /label/);
    for (const [field, value] of [
      ["x", -0.1],
      ["y", 100.1],
      ["width", 3.9],
      ["height", 101],
      ["x", Number.NaN],
      ["y", "1"]
    ] as const)
      rejected(
        { ...profile, touch: [{ ...control, [field]: value }] },
        new RegExp(`touch\\[0\\]\\.${field}`)
      );
    expect(
      readProfile({
        ...profile,
        touch: [{ ...control, x: 0, y: 100, width: 4, height: 100 }]
      }).touch[0]
    ).toEqual({ ...control, x: 0, y: 100, width: 4, height: 100 });

    const actions = Array.from(
      { length: MAX_KNOWN_ACTIONS + 1 },
      (_, index) => ({ id: `action-${index}`, label: "" })
    );
    expect(
      readProfile({ ...profile, actions: actions.slice(0, MAX_KNOWN_ACTIONS) })
        .actions
    ).toHaveLength(MAX_KNOWN_ACTIONS);
    rejected({ ...profile, actions }, /actions must be a list of 0\.\.256/);
    rejected(
      {
        ...profile,
        actions: [
          { id: "a", label: "A" },
          { id: "a", label: "B" }
        ]
      },
      /actions repeats a/
    );
    rejected(
      { ...profile, actions: [{ id: "", label: "A" }] },
      /actions\[0\]\.id/
    );
    rejected(
      { ...profile, actions: [{ id: "a", label: "x".repeat(513) }] },
      /actions\[0\]\.label/
    );
  });

  test("checks the control grammar of every device", () => {
    const valid: unknown[] = [
      key("KeyA"),
      key("F12"),
      { device: "pad", button: 0 },
      { device: "pad", button: 63 },
      { device: "axis", axis: 15, direction: 1 },
      { device: "mouse", button: 4 },
      { device: "wheel", direction: "left" },
      { device: "gesture", gesture: "long-press" },
      { device: "gesture", gesture: "two-finger-tap" },
      { device: "tilt", direction: "back" },
      { device: "shake" },
      { device: "touch", control: "fire-2" }
    ];
    for (const control of valid) expect(isControl(control)).toBe(true);
    const invalid: unknown[] = [
      key("Key-A"),
      key(""),
      key("K".repeat(33)),
      { device: "key", code: "KeyA", key: "a" },
      { device: "pad", button: 64 },
      { device: "pad", button: 1.5 },
      { device: "axis", axis: 16, direction: 1 },
      { device: "axis", axis: 0, direction: 0 },
      { device: "mouse", button: 5 },
      { device: "wheel", direction: "forward" },
      { device: "gesture", gesture: "pinch" },
      { device: "tilt", direction: "up" },
      { device: "shake", strength: 2 },
      { device: "touch", control: "Fire" },
      { device: "touch", control: "x".repeat(33) },
      { device: "touch" },
      { device: "joystick", button: 1 },
      "KeyA",
      null
    ];
    const profile = sample();
    for (const control of invalid) {
      expect(isControl(control)).toBe(false);
      rejected(
        {
          ...profile,
          bindings: [{ layer: 0, chord: [control], target: act("left") }]
        },
        /bindings\[0\]\.chord\[0\] is not a control/
      );
    }
  });

  test("bounds every device threshold", () => {
    const profile = sample();
    for (const [name, range] of Object.entries(INPUT_SETTING_LIMITS)) {
      for (const value of [range.minimum, range.maximum])
        expect(
          readProfile({
            ...profile,
            settings: { ...profile.settings, [name]: value }
          }).settings
        ).toMatchObject({ [name]: value });
      for (const value of [
        range.minimum - 0.01,
        range.maximum + 0.01,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        String(range.minimum)
      ])
        rejected(
          { ...profile, settings: { ...profile.settings, [name]: value } },
          new RegExp(`settings\\.${name} must be a number`)
        );
    }
    for (const [axis, range] of Object.entries(TILT_NEUTRAL_LIMITS)) {
      const neutral = profile.settings.tiltNeutral;
      for (const value of [range.minimum, range.maximum])
        expect(
          readProfile({
            ...profile,
            settings: {
              ...profile.settings,
              tiltNeutral: { ...neutral, [axis]: value }
            }
          }).settings.tiltNeutral
        ).toMatchObject({ [axis]: value });
      for (const value of [range.minimum - 1, range.maximum + 1])
        rejected(
          {
            ...profile,
            settings: {
              ...profile.settings,
              tiltNeutral: { ...neutral, [axis]: value }
            }
          },
          new RegExp(`settings\\.tiltNeutral\\.${axis}`)
        );
    }
    rejected(
      { ...profile, settings: { ...profile.settings, showTouchControls: 1 } },
      /showTouchControls must be a boolean/
    );
    rejected(
      { ...profile, settings: { ...profile.settings, vibration: true } },
      /settings has unknown field vibration/
    );
    const partial: Partial<InputSettings> = { ...profile.settings };
    delete partial.doubleTapMs;
    rejected(
      { ...profile, settings: partial },
      /settings is missing doubleTapMs/
    );
    rejected(
      {
        ...profile,
        settings: { ...profile.settings, tiltNeutral: { beta: 0 } }
      },
      /settings\.tiltNeutral is missing gamma/
    );
  });
});

describe("input profile documents", () => {
  test("serialize and parse round-trip into mutable profiles", () => {
    const profile = sample();
    const text = serializeProfile(profile);
    expect(text).toContain('\n  "format": "meshwork-input-profile"');
    const parsed = parseProfile(text);
    expect(parsed).toEqual(profile);
    expect(Object.isFrozen(parsed.bindings)).toBe(false);
    parsed.layers.push("Extra");
    expect(parsed.layers).toHaveLength(3);
  });

  test("parsing is strict JSON and bounded to 256 KiB", () => {
    const text = serializeProfile(sample());
    expect(() => parseProfile(`${text} trailing`)).toThrow(/trailing data/);
    expect(() =>
      parseProfile(text.replace('"version": 1,', '"version": 1, "version": 1,'))
    ).toThrow(/duplicate object key/);
    expect(() => parseProfile(" ".repeat(MAX_PROFILE_BYTES + 1))).toThrow(
      RangeError
    );
    const wide = JSON.stringify({
      ...sample(),
      layers: ["\u00e9".repeat(140_000)]
    });
    expect(wide.length).toBeLessThan(MAX_PROFILE_BYTES);
    expect(() => parseProfile(wide)).toThrow(/byte length exceeds the limit/);
    expect(() =>
      parseProfile(JSON.stringify({ ...sample(), layers: [] }))
    ).toThrow(/Invalid input profile: layers/);
  });

  test("serializing refuses invalid or oversized profiles", () => {
    expect(() => serializeProfile({ ...sample(), layers: [] })).toThrow(
      TypeError
    );
    const huge = {
      ...sample(),
      actions: Array.from({ length: MAX_KNOWN_ACTIONS }, (_, index) => ({
        id: `action-${index}`,
        label: "\u20ac".repeat(512)
      }))
    };
    expect(readProfile(huge).actions).toHaveLength(MAX_KNOWN_ACTIONS);
    expect(() => serializeProfile(huge)).toThrow(/exceeds 256 KiB/);
  });
});

describe("chord identity", () => {
  test("controls compare by value regardless of field order", () => {
    expect(sameControl(key("KeyA"), key("KeyA"))).toBe(true);
    expect(
      sameControl(
        { device: "axis", axis: 1, direction: -1 },
        JSON.parse('{"direction":-1,"device":"axis","axis":1}') as Control
      )
    ).toBe(true);
    expect(sameControl(key("KeyA"), key("KeyB"))).toBe(false);
    expect(
      sameControl({ device: "pad", button: 1 }, { device: "mouse", button: 1 })
    ).toBe(false);
    expect(
      sameControl(
        { device: "axis", axis: 0, direction: 1 },
        { device: "axis", axis: 0, direction: -1 }
      )
    ).toBe(false);
  });

  test("a chord key identifies the set of controls", () => {
    const ctrl = key("ControlLeft");
    expect(chordKey([ctrl, key("KeyA")])).toBe(chordKey([key("KeyA"), ctrl]));
    expect(chordKey([ctrl, wheelUp])).toBe(chordKey([wheelUp, ctrl]));
    expect(chordKey([ctrl])).not.toBe(chordKey([ctrl, key("KeyA")]));
    expect(chordKey([{ device: "touch", control: "a" }])).not.toBe(
      chordKey([key("a")])
    );
  });
});

describe("action discovery", () => {
  const actions: Action[] = [
    {
      id: "rotateLeft",
      label: "Rotate left",
      bindings: [[key("KeyZ")], [{ device: "pad", button: 2 }]]
    },
    {
      id: "drop",
      label: "Drop",
      bindings: [[key("ControlLeft"), { device: "wheel", direction: "down" }]]
    }
  ];

  test("appends unseen actions with default bindings and a bound touch control", () => {
    const empty = defaultProfile("@meshwork/demo");
    const found = discoverActions(empty, actions);
    expect(empty).toEqual(defaultProfile("@meshwork/demo"));
    expect(found.actions).toEqual([
      { id: "rotateLeft", label: "Rotate left" },
      { id: "drop", label: "Drop" }
    ]);
    expect(found.bindings).toEqual([
      { layer: 0, chord: [key("KeyZ")], target: act("rotateLeft") },
      {
        layer: 0,
        chord: [{ device: "pad", button: 2 }],
        target: act("rotateLeft")
      },
      {
        layer: 0,
        chord: [{ device: "touch", control: "rotate-left" }],
        target: act("rotateLeft")
      },
      {
        layer: 0,
        chord: [key("ControlLeft"), { device: "wheel", direction: "down" }],
        target: act("drop")
      },
      {
        layer: 0,
        chord: [{ device: "touch", control: "drop" }],
        target: act("drop")
      }
    ]);
    expect(found.touch).toEqual([
      {
        id: "rotate-left",
        label: "Rotate left",
        x: 1,
        y: 52,
        width: 23,
        height: 46
      },
      {
        id: "drop",
        label: "Drop",
        x: 26,
        y: 52,
        width: 23,
        height: 46
      }
    ]);
    expect(found.bindings[0]?.chord[0]).not.toBe(
      actions[0]?.bindings?.[0]?.[0]
    );
    expect(readProfile(found)).toEqual(found);
    expect(findConflicts(found)).toEqual([]);
  });

  test("is idempotent and never restores what the user deleted", () => {
    const found = discoverActions(defaultProfile("@meshwork/demo"), actions);
    expect(discoverActions(found, actions)).toBe(found);
    expect(discoverActions(found, [])).toBe(found);
    const pruned: InputProfile = {
      ...found,
      bindings: found.bindings.filter(
        ({ chord }) => chord[0]?.device !== "touch"
      ),
      touch: []
    };
    expect(discoverActions(pruned, actions)).toBe(pruned);
    const later = discoverActions(pruned, [
      ...actions,
      { id: "hold", label: "Hold" }
    ]);
    expect(later.actions.map(({ id }) => id)).toEqual([
      "rotateLeft",
      "drop",
      "hold"
    ]);
    expect(later.bindings.slice(0, pruned.bindings.length)).toEqual(
      pruned.bindings
    );
    expect(later.bindings.slice(pruned.bindings.length)).toEqual([
      {
        layer: 0,
        chord: [{ device: "touch", control: "hold" }],
        target: act("hold")
      }
    ]);
  });

  test("derives unique touch ids and labels", () => {
    const found = discoverActions(defaultProfile("@meshwork/demo"), [
      { id: "drop", label: "  " },
      { id: "Drop!", label: "Drop" },
      { id: "\u8df3", label: "Jump" },
      { id: "--", label: "Dash" },
      { id: "x".repeat(40), label: "a".repeat(79) + "\u{1f600}" },
      { id: "x".repeat(41), label: "Long" },
      { id: "", label: "Nameless" }
    ]);
    expect(found.touch.map(({ id }) => id)).toEqual([
      "drop",
      "drop-2",
      "action",
      "action-2",
      "x".repeat(32),
      `${"x".repeat(30)}-2`
    ]);
    expect(found.touch.map(({ label }) => label)).toEqual([
      "drop",
      "Drop",
      "Jump",
      "Dash",
      "a".repeat(79),
      "Long"
    ]);
    expect(found.actions.map(({ id }) => id)).not.toContain("");
    expect(readProfile(found)).toEqual(found);
  });

  test("lays touch controls out on free grid slots", () => {
    const profile: InputProfile = {
      ...defaultProfile("@meshwork/demo"),
      touch: [
        { id: "moved", label: "Moved", x: 0, y: 87, width: 12, height: 13 }
      ],
      actions: [{ id: "moved", label: "Moved" }]
    };
    const found = discoverActions(
      profile,
      Array.from({ length: 9 }, (_, index) => ({
        id: `a${index}`,
        label: `A${index}`
      }))
    );
    // Large squares first (the moved control covers the first), then the small grid.
    expect(found.touch.slice(1).map(({ x, y }) => [x, y])).toEqual([
      [26, 52],
      [51, 52],
      [76, 52],
      [1, 2],
      [26, 2],
      [51, 2],
      [76, 2],
      [13.5, 77],
      [1, 52]
    ]);
    const covered = discoverActions(
      {
        ...defaultProfile("@meshwork/demo"),
        touch: [
          { id: "pad", label: "Pad", x: 0, y: 0, width: 100, height: 100 }
        ]
      },
      [{ id: "fire", label: "Fire" }]
    );
    expect(covered.touch[1]).toMatchObject({ x: 13.5, y: 77 });
  });

  test("skips invalid default chords and respects every limit", () => {
    const found = discoverActions(defaultProfile("@meshwork/demo"), [
      {
        id: "fire",
        label: "Fire",
        bindings: [
          [wheelUp, key("KeyA")],
          [key("KeyA"), key("KeyA")],
          [{ device: "touch", control: "fire" }] as Control[],
          [key("KeyF")]
        ] as Action["bindings"]
      }
    ]);
    expect(found.bindings.map(({ chord }) => chord)).toEqual([
      [key("KeyF")],
      [{ device: "touch", control: "fire" }]
    ]);

    const known = {
      ...defaultProfile("@meshwork/demo"),
      actions: Array.from({ length: MAX_KNOWN_ACTIONS }, (_, index) => ({
        id: `known-${index}`,
        label: ""
      }))
    };
    expect(discoverActions(known, [{ id: "new", label: "New" }])).toBe(known);
    const nearlyKnown = { ...known, actions: known.actions.slice(1) };
    expect(
      discoverActions(nearlyKnown, [
        { id: "first", label: "First" },
        { id: "second", label: "Second" }
      ]).actions.map(({ id }) => id)
    ).toEqual([...nearlyKnown.actions.map(({ id }) => id), "first"]);

    const filler: ProfileBinding = {
      layer: 0,
      chord: [key("KeyQ")],
      target: act("known-0")
    };
    const crowded = {
      ...defaultProfile("@meshwork/demo"),
      bindings: Array.from({ length: MAX_PROFILE_BINDINGS - 1 }, () => filler)
    };
    const capped = discoverActions(crowded, [
      { id: "fire", label: "Fire", bindings: [[key("KeyF")], [key("KeyG")]] }
    ]);
    expect(capped.bindings).toHaveLength(MAX_PROFILE_BINDINGS);
    expect(capped.bindings.at(-1)).toEqual({
      layer: 0,
      chord: [key("KeyF")],
      target: act("fire")
    });
    expect(capped.touch).toEqual([]);
    expect(capped.actions).toEqual([{ id: "fire", label: "Fire" }]);

    const busy = {
      ...defaultProfile("@meshwork/demo"),
      touch: Array.from(
        { length: MAX_TOUCH_CONTROLS },
        (_, index): TouchControl => ({
          id: `t${index}`,
          label: "T",
          x: 0,
          y: 0,
          width: 4,
          height: 4
        })
      )
    };
    const noRoom = discoverActions(busy, [
      { id: "fire", label: "Fire", bindings: [[key("KeyF")]] }
    ]);
    expect(noRoom.touch).toHaveLength(MAX_TOUCH_CONTROLS);
    expect(noRoom.bindings).toEqual([
      { layer: 0, chord: [key("KeyF")], target: act("fire") }
    ]);
  });
});

describe("binding conflicts", () => {
  const touch: Control = { device: "touch", control: "ghost" };
  const profile: InputProfile = {
    ...defaultProfile("@meshwork/demo"),
    layers: ["Base", "Fn"],
    actions: ["x", "y", "z"].map(id => ({ id, label: id.toUpperCase() })),
    bindings: [
      { layer: 0, chord: [key("KeyA")], target: act("x") },
      { layer: 0, chord: [key("KeyB"), key("KeyA")], target: act("y") },
      { layer: 0, chord: [key("KeyA"), key("KeyB")], target: act("z") },
      { layer: 1, chord: [key("KeyA")], target: act("x") },
      { layer: 0, chord: [wheelUp, key("KeyC")], target: act("x") },
      { layer: 0, chord: [key("KeyD"), key("KeyD")], target: act("x") },
      {
        layer: 0,
        chord: [{ device: "wheel", direction: "down" }, wheelUp],
        target: act("x")
      },
      {
        layer: 0,
        chord: [key("ShiftLeft"), wheelUp],
        target: { kind: "layer", layer: 1, mode: "hold" }
      },
      { layer: 0, chord: [touch], target: act("x") },
      { layer: 2, chord: [key("KeyE")], target: act("x") },
      {
        layer: 0,
        chord: [key("KeyF")],
        target: { kind: "layer", layer: 0, mode: "toggle" }
      },
      {
        layer: 0,
        chord: [key("KeyG")],
        target: { kind: "layer", layer: 2, mode: "oneshot" }
      },
      { layer: 0, chord: [key("KeyH")], target: act("missing") },
      {
        layer: 0,
        chord: [key("ShiftLeft"), key("KeyI")],
        target: { kind: "layer", layer: 1, mode: "toggle" }
      },
      { layer: 0, chord: [key("ShiftLeft"), wheelUp], target: act("y") }
    ]
  };

  test("reports errors before warnings, each in binding order", () => {
    expect(findConflicts(profile)).toEqual([
      { severity: "error", kind: "duplicate-chord", bindings: [1, 2] },
      { severity: "error", kind: "invalid-chord", bindings: [4] },
      { severity: "error", kind: "invalid-chord", bindings: [5] },
      { severity: "error", kind: "invalid-chord", bindings: [6] },
      { severity: "error", kind: "hold-impulse", bindings: [7] },
      { severity: "error", kind: "unknown-touch", bindings: [8] },
      { severity: "error", kind: "layer-range", bindings: [9] },
      { severity: "error", kind: "layer-range", bindings: [10] },
      { severity: "error", kind: "layer-range", bindings: [11] },
      { severity: "warning", kind: "subset-chord", bindings: [0, 1] },
      { severity: "warning", kind: "subset-chord", bindings: [0, 2] },
      { severity: "warning", kind: "unknown-action", bindings: [12] }
    ]);
  });

  test("lists every problem of one binding and groups all duplicates", () => {
    const broken: ProfileBinding = {
      layer: 3,
      chord: [touch, wheelUp, wheelUp],
      target: { kind: "layer", layer: 1, mode: "hold" }
    };
    expect(bindingErrors(profile, broken)).toEqual([
      "invalid-chord",
      "layer-range",
      "hold-impulse",
      "unknown-touch"
    ]);
    const triple: InputProfile = {
      ...profile,
      bindings: [0, 1, 2].map(() => ({
        layer: 0,
        chord: [key("KeyA"), key("KeyB")],
        target: act("x")
      }))
    };
    expect(findConflicts(triple)).toEqual([
      { severity: "error", kind: "duplicate-chord", bindings: [0, 1, 2] }
    ]);
    expect(
      findConflicts({
        ...profile,
        bindings: [
          { layer: 0, chord: [key("KeyA")], target: act("x") },
          { layer: 1, chord: [key("KeyA"), key("KeyB")], target: act("y") }
        ]
      })
    ).toEqual([]);
  });
});
