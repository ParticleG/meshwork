import { describe, expect, test } from "bun:test";
import {
  bindingErrors,
  chordKey,
  defaultProfile,
  defaultTouchPlacement,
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
  type TouchControl,
  type TouchOrientation,
  type TouchRect
} from "../src/input/types";
import type { Action, GuestControl } from "../src/runtime/scene";

const key = (code: string): GuestControl => ({ device: "key", code });
const act = (action: string): BindingTarget => ({ kind: "action", action });
const wheelUp: GuestControl = { device: "wheel", direction: "up" };

function sample(): InputProfile {
  return {
    format: "meshwork-input-profile",
    version: 2,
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
      {
        id: "left",
        label: "Left",
        portrait: { x: 1, y: 88.5, width: 10.5, height: 10.5 },
        landscape: { x: 1, y: 78, width: 10, height: 21 }
      }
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
    expect(copy.touch[0]?.portrait).not.toBe(profile.touch[0]?.portrait);
    expect(copy.touch[0]?.landscape).not.toBe(profile.touch[0]?.landscape);
    expect(copy.settings.tiltNeutral).not.toBe(profile.settings.tiltNeutral);
    expect(findConflicts(profile)).toEqual([]);
  });

  test("the default profile is valid, empty and independent of the frozen defaults", () => {
    const profile = defaultProfile("@meshwork/demo");
    expect(readProfile(profile)).toEqual({
      format: "meshwork-input-profile",
      version: 2,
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
    rejected({ ...profile, version: 1 }, /version must be 2/);
    rejected({ ...profile, version: 3 }, /version must be 2/);
    // Version 1 stored the flat rect on the control itself; there is no migration.
    rejected(
      {
        ...profile,
        version: 1,
        touch: [
          {
            id: "left",
            label: "Left",
            x: 1,
            y: 88.5,
            width: 10.5,
            height: 10.5
          }
        ]
      },
      /version must be 2/
    );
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
    rejected(
      {
        ...profile,
        touch: [{ id: "left", label: "Left", x: 0, y: 0, width: 4, height: 4 }]
      },
      /touch\[0\] has unknown field x/
    );
    for (const orientation of ["portrait", "landscape"] as const)
      for (const [field, value] of [
        ["x", -0.1],
        ["y", 100.1],
        ["width", 3.9],
        ["height", 101],
        ["x", Number.NaN],
        ["y", "1"]
      ] as const)
        rejected(
          {
            ...profile,
            touch: [
              {
                ...control,
                [orientation]: { ...control[orientation], [field]: value }
              }
            ]
          },
          new RegExp(`touch\\[0\\]\\.${orientation}\\.${field}`)
        );
    rejected(
      {
        ...profile,
        touch: [{ ...control, portrait: { x: 0, y: 0, width: 4 } }]
      },
      /touch\[0\]\.portrait is missing height/
    );
    rejected(
      {
        ...profile,
        touch: [{ ...control, landscape: { ...control.landscape, extra: 1 } }]
      },
      /touch\[0\]\.landscape has unknown field extra/
    );
    rejected(
      {
        ...profile,
        touch: [
          { id: control.id, label: control.label, portrait: control.portrait }
        ]
      },
      /touch\[0\] is missing landscape/
    );
    expect(
      readProfile({
        ...profile,
        touch: [
          {
            ...control,
            portrait: { x: 0, y: 100, width: 4, height: 100 },
            landscape: { x: 0, y: 0, width: 100, height: 4 }
          }
        ]
      }).touch[0]
    ).toEqual({
      ...control,
      portrait: { x: 0, y: 100, width: 4, height: 100 },
      landscape: { x: 0, y: 0, width: 100, height: 4 }
    });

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
      parseProfile(text.replace('"version": 2,', '"version": 2, "version": 2,'))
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
        portrait: { x: 1.5, y: 89, width: 22, height: 10 },
        landscape: { x: 0.25, y: 78, width: 9.5, height: 21 }
      },
      {
        id: "drop",
        label: "Drop",
        portrait: { x: 26.5, y: 89, width: 22, height: 10 },
        landscape: { x: 90.25, y: 78, width: 9.5, height: 21 }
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

  test("defaultTouchPlacement picks the first free slot per orientation", () => {
    const existing: TouchControl = {
      id: "moved",
      label: "Moved",
      portrait: { x: 1.5, y: 89, width: 22, height: 10 },
      landscape: { x: 90.25, y: 78, width: 9.5, height: 21 }
    };
    expect(defaultTouchPlacement([existing])).toEqual({
      portrait: { x: 26.5, y: 89, width: 22, height: 10 },
      landscape: { x: 0.25, y: 78, width: 9.5, height: 21 }
    });
  });

  test("lays touch controls on the first free slot of each orientation", () => {
    const profile: InputProfile = {
      ...defaultProfile("@meshwork/demo"),
      touch: [
        {
          id: "moved",
          label: "Moved",
          portrait: { x: 1.5, y: 89, width: 22, height: 10 },
          landscape: { x: 90.25, y: 78, width: 9.5, height: 21 }
        }
      ],
      actions: [{ id: "moved", label: "Moved" }]
    };
    const found = discoverActions(profile, [{ id: "fire", label: "Fire" }]);
    // The moved control covers the first portrait slot and the second landscape
    // slot, so the new one takes each orientation's first free slot independently.
    expect(found.touch[1]).toEqual({
      id: "fire",
      label: "Fire",
      portrait: { x: 26.5, y: 89, width: 22, height: 10 },
      landscape: { x: 0.25, y: 78, width: 9.5, height: 21 }
    });
  });

  test("fills two rows of large thumb slots before the compact overflow", () => {
    const found = discoverActions(
      defaultProfile("@meshwork/demo"),
      Array.from({ length: 9 }, (_, index) => ({
        id: `a${index}`,
        label: `A${index}`
      }))
    );
    expect(found.touch.slice(0, 8).map(control => control.portrait)).toEqual([
      { x: 1.5, y: 89, width: 22, height: 10 },
      { x: 26.5, y: 89, width: 22, height: 10 },
      { x: 51.5, y: 89, width: 22, height: 10 },
      { x: 76.5, y: 89, width: 22, height: 10 },
      { x: 1.5, y: 78, width: 22, height: 10 },
      { x: 26.5, y: 78, width: 22, height: 10 },
      { x: 51.5, y: 78, width: 22, height: 10 },
      { x: 76.5, y: 78, width: 22, height: 10 }
    ]);
    expect(found.touch.slice(0, 8).map(control => control.landscape)).toEqual([
      { x: 0.25, y: 78, width: 9.5, height: 21 },
      { x: 90.25, y: 78, width: 9.5, height: 21 },
      { x: 10.25, y: 78, width: 9.5, height: 21 },
      { x: 80.25, y: 78, width: 9.5, height: 21 },
      { x: 0.25, y: 56.5, width: 9.5, height: 21 },
      { x: 90.25, y: 56.5, width: 9.5, height: 21 },
      { x: 10.25, y: 56.5, width: 9.5, height: 21 },
      { x: 80.25, y: 56.5, width: 9.5, height: 21 }
    ]);
    expect(found.touch[8]?.portrait).toMatchObject({
      x: 0.5,
      y: 72.5,
      width: 10.5,
      height: 5
    });
    expect(found.touch[8]?.landscape).toMatchObject({
      x: 0.25,
      y: 46,
      width: 4.5,
      height: 9.5
    });
  });

  test("default placements stay clear of the center and never overlap", () => {
    const found = discoverActions(
      defaultProfile("@meshwork/demo"),
      Array.from({ length: MAX_TOUCH_CONTROLS }, (_, index) => ({
        id: `action-${index}`,
        label: `Action ${index}`
      }))
    );
    expect(found.touch).toHaveLength(MAX_TOUCH_CONTROLS);
    expect(readProfile(found)).toEqual(found);
    // The central half of the stage (x/y 25-75) is where the board sits.
    const center: TouchRect = { x: 25, y: 25, width: 50, height: 50 };
    const orientations: readonly TouchOrientation[] = ["portrait", "landscape"];
    for (const orientation of orientations) {
      const rects = found.touch.map(control => control[orientation]);
      for (const [index, rect] of rects.entries()) {
        expect(rect.width).toBeGreaterThanOrEqual(4);
        expect(rect.height).toBeGreaterThanOrEqual(4);
        expect(rect.x).toBeGreaterThanOrEqual(0);
        expect(rect.y).toBeGreaterThanOrEqual(0);
        expect(rect.x + rect.width).toBeLessThanOrEqual(100);
        expect(rect.y + rect.height).toBeLessThanOrEqual(100);
        expect(
          rect.x < center.x + center.width &&
            center.x < rect.x + rect.width &&
            rect.y < center.y + center.height &&
            center.y < rect.y + rect.height
        ).toBe(false);
        for (const other of rects.slice(index + 1))
          expect(
            rect.x < other.x + other.width &&
              other.x < rect.x + rect.width &&
              rect.y < other.y + other.height &&
              other.y < rect.y + rect.height
          ).toBe(false);
      }
    }
  });

  test("a crowded custom layout still yields a valid placement", () => {
    const crowded: InputProfile = {
      ...defaultProfile("@meshwork/demo"),
      touch: Array.from(
        { length: MAX_TOUCH_CONTROLS - 1 },
        (_, index): TouchControl => ({
          id: `t${index}`,
          label: "T",
          portrait: { x: 0, y: 0, width: 100, height: 100 },
          landscape: { x: 0, y: 0, width: 100, height: 100 }
        })
      )
    };
    const found = discoverActions(crowded, [{ id: "fire", label: "Fire" }]);
    expect(found.touch).toHaveLength(MAX_TOUCH_CONTROLS);
    expect(readProfile(found)).toEqual(found);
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
          portrait: { x: 0, y: 0, width: 4, height: 4 },
          landscape: { x: 0, y: 0, width: 4, height: 4 }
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

  test("a binding on its layer's toggle chord is an error unless the layer has its own exit", () => {
    const toggle = (layer: number, code: string, to = 1): ProfileBinding => ({
      layer,
      chord: [key("ShiftLeft"), key(code)],
      target: { kind: "layer", layer: to, mode: "toggle" }
    });
    const trapped: InputProfile = {
      ...profile,
      bindings: [
        toggle(0, "KeyW"),
        // Chords are sets: the order of the members does not matter.
        { layer: 1, chord: [key("KeyW"), key("ShiftLeft")], target: act("x") },
        { layer: 0, chord: [key("ShiftLeft"), key("KeyW")], target: act("z") }
      ]
    };
    expect(findConflicts(trapped)).toEqual([
      { severity: "error", kind: "duplicate-chord", bindings: [0, 2] },
      { severity: "error", kind: "toggle-trap", bindings: [1] }
    ]);
    expect(
      findConflicts({
        ...trapped,
        bindings: [...trapped.bindings.slice(0, 2), toggle(1, "KeyQ")]
      })
    ).toEqual([]);
    // The same toggle repeated on the layer itself switches it off.
    expect(
      findConflicts({
        ...profile,
        bindings: [toggle(0, "KeyW"), toggle(1, "KeyW")]
      })
    ).toEqual([]);
    // Hold and one-shot switches end on their own.
    expect(
      findConflicts({
        ...profile,
        bindings: [
          {
            layer: 0,
            chord: [key("KeyW")],
            target: { kind: "layer", layer: 1, mode: "oneshot" }
          },
          { layer: 1, chord: [key("KeyW")], target: act("x") }
        ]
      })
    ).toEqual([]);
  });
});
