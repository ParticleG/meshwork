import { describe, expect, test } from "bun:test";
import { defaultProfile } from "../src/input/profile";
import { createResolver, type Resolver } from "../src/input/resolver";
import type {
  BindingTarget,
  Control,
  ControlEvent,
  InputProfile,
  LayerMode,
  ProfileBinding,
  ResolvedEvent
} from "../src/input/types";

const key = (code: string): Control => ({ device: "key", code });
const A = key("KeyA");
const B = key("KeyB");
const C = key("KeyC");
const D = key("KeyD");
const FN = key("CapsLock");
const SHIFT = key("ShiftLeft");
const CTRL = key("ControlLeft");
const WHEEL: Control = { device: "wheel", direction: "up" };

const act = (action: string): BindingTarget => ({ kind: "action", action });
const layer = (index: number, mode: LayerMode): BindingTarget => ({
  kind: "layer",
  layer: index,
  mode
});
const bind = (
  index: number,
  chord: Control[],
  target: BindingTarget
): ProfileBinding => ({ layer: index, chord, target });

const down = (control: Control, at: number): ControlEvent => ({
  kind: "down",
  control,
  at
});
const up = (control: Control, at: number): ControlEvent => ({
  kind: "up",
  control,
  at
});
const impulse = (control: Control, at: number): ControlEvent => ({
  kind: "impulse",
  control,
  at
});
const press = (action: string, at: number): ResolvedEvent => ({
  kind: "press",
  action,
  at
});
const release = (action: string, at: number): ResolvedEvent => ({
  kind: "release",
  action,
  at
});

function profile(
  bindings: ProfileBinding[],
  layers = ["Base", "Fn", "Sym", "Nav"]
): InputProfile {
  return {
    ...defaultProfile("@meshwork/test"),
    layers,
    bindings,
    touch: [
      {
        id: "fire",
        label: "Fire",
        portrait: { x: 0, y: 0, width: 10, height: 10 },
        landscape: { x: 0, y: 0, width: 10, height: 10 }
      }
    ]
  };
}

function feed(resolver: Resolver, ...events: ControlEvent[]): ResolvedEvent[] {
  return events.flatMap(event => resolver.handle(event));
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, index) =>
    permutations([...items.slice(0, index), ...items.slice(index + 1)]).map(
      rest => [item, ...rest]
    )
  );
}

describe("input resolution", () => {
  test("a held control presses on down and releases on up at each event's time", () => {
    const resolver = createResolver(profile([bind(0, [A], act("left"))]));
    expect(resolver.handle(down(A, 10))).toEqual([press("left", 10)]);
    expect(resolver.handle(up(A, 25))).toEqual([release("left", 25)]);
  });

  test("a chord resolves in any press order once its last member goes down", () => {
    const chord = profile([bind(0, [A, B, C], act("combo"))]);
    for (const [first, second, last] of permutations([A, B, C])) {
      const resolver = createResolver(chord);
      expect(feed(resolver, down(first!, 1), down(second!, 2))).toEqual([]);
      expect(resolver.handle(down(last!, 3))).toEqual([press("combo", 3)]);
    }
    for (const member of [A, B, C]) {
      const resolver = createResolver(chord);
      feed(resolver, down(A, 1), down(B, 2), down(C, 3));
      expect(resolver.handle(up(member, 4))).toEqual([release("combo", 4)]);
      expect(feed(resolver, up(A, 5), up(B, 5), up(C, 5))).toEqual([]);
    }
  });

  test("an instance releases when any member goes up and retriggers when it returns", () => {
    const resolver = createResolver(profile([bind(0, [CTRL, A], act("copy"))]));
    expect(feed(resolver, down(CTRL, 1), down(A, 2))).toEqual([
      press("copy", 2)
    ]);
    expect(resolver.handle(up(CTRL, 3))).toEqual([release("copy", 3)]);
    expect(resolver.handle(up(A, 4))).toEqual([]);
    expect(resolver.handle(down(CTRL, 5))).toEqual([]);
    expect(resolver.handle(down(A, 6))).toEqual([press("copy", 6)]);
    expect(resolver.handle(up(A, 7))).toEqual([release("copy", 7)]);
    expect(resolver.handle(down(A, 8))).toEqual([press("copy", 8)]);
  });

  test("the longest chord wins within a layer and ties go to profile order", () => {
    const resolver = createResolver(
      profile([
        bind(0, [A], act("single")),
        bind(0, [A, B], act("pair")),
        bind(0, [B], act("other")),
        bind(0, [B, A], act("shadowed")),
        bind(0, [C], act("first")),
        bind(0, [C], act("second"))
      ])
    );
    expect(resolver.handle(down(A, 1))).toEqual([press("single", 1)]);
    expect(resolver.handle(down(B, 2))).toEqual([press("pair", 2)]);
    expect(resolver.handle(up(A, 3))).toEqual([
      release("single", 3),
      release("pair", 3)
    ]);
    expect(resolver.handle(up(B, 4))).toEqual([]);
    expect(resolver.handle(down(B, 5))).toEqual([press("other", 5)]);
    expect(resolver.handle(down(C, 6))).toEqual([press("first", 6)]);
  });

  test("unbound and repeated transitions do nothing but held controls still count for chords", () => {
    const resolver = createResolver(profile([bind(0, [D, A], act("combo"))]));
    expect(resolver.handle(down(D, 1))).toEqual([]);
    expect(resolver.handle(down(D, 2))).toEqual([]);
    expect(resolver.handle(up(B, 3))).toEqual([]);
    expect(resolver.handle(impulse(WHEEL, 4))).toEqual([]);
    expect(resolver.handle(down(A, 5))).toEqual([press("combo", 5)]);
    expect(resolver.handle(down(A, 6))).toEqual([]);
    expect(resolver.handle(up(A, 7))).toEqual([release("combo", 7)]);
    expect(resolver.handle(up(A, 8))).toEqual([]);
  });

  test("an action held through two bindings presses once and releases with its last holder", () => {
    const resolver = createResolver(
      profile([
        bind(0, [A], act("left")),
        bind(0, [{ device: "pad", button: 14 }], act("left"))
      ])
    );
    expect(resolver.handle(down(A, 1))).toEqual([press("left", 1)]);
    expect(resolver.handle(down({ device: "pad", button: 14 }, 2))).toEqual([]);
    expect(resolver.handle(up(A, 3))).toEqual([]);
    expect(resolver.handle(up({ device: "pad", button: 14 }, 4))).toEqual([
      release("left", 4)
    ]);
  });

  test("impulses press and release at once; a held modifier selects the longer chord", () => {
    const resolver = createResolver(
      profile([
        bind(0, [WHEEL], act("next")),
        bind(0, [CTRL, WHEEL], act("zoom")),
        bind(0, [{ device: "shake" }], act("shuffle"))
      ])
    );
    expect(resolver.handle(impulse(WHEEL, 5))).toEqual([
      press("next", 5),
      release("next", 5)
    ]);
    expect(resolver.handle(down(CTRL, 6))).toEqual([]);
    expect(resolver.handle(impulse(WHEEL, 7))).toEqual([
      press("zoom", 7),
      release("zoom", 7)
    ]);
    expect(resolver.handle(impulse({ device: "shake" }, 8))).toEqual([
      press("shuffle", 8),
      release("shuffle", 8)
    ]);
  });

  test("an impulse of an action that is already held emits nothing", () => {
    const resolver = createResolver(
      profile([bind(0, [A], act("fire")), bind(0, [WHEEL], act("fire"))])
    );
    expect(resolver.handle(down(A, 1))).toEqual([press("fire", 1)]);
    expect(resolver.handle(impulse(WHEEL, 2))).toEqual([]);
    expect(resolver.handle(up(A, 3))).toEqual([release("fire", 3)]);
  });

  test("touch controls and long presses resolve like any held control", () => {
    const fire: Control = { device: "touch", control: "fire" };
    const hold: Control = { device: "gesture", gesture: "long-press" };
    const resolver = createResolver(
      profile([bind(0, [fire], act("fire")), bind(0, [hold], act("menu"))])
    );
    expect(feed(resolver, down(fire, 1), down(hold, 2))).toEqual([
      press("fire", 1),
      press("menu", 2)
    ]);
    expect(feed(resolver, up(hold, 3), up(fire, 4))).toEqual([
      release("menu", 3),
      release("fire", 4)
    ]);
  });

  test("controls are identified by value, not by object identity or field order", () => {
    const resolver = createResolver(
      profile([
        bind(0, [{ device: "axis", axis: 1, direction: -1 }], act("up"))
      ])
    );
    const stick = JSON.parse(
      '{"direction":-1,"axis":1,"device":"axis"}'
    ) as Control;
    expect(resolver.handle(down(stick, 1))).toEqual([press("up", 1)]);
    expect(
      resolver.handle(up({ device: "axis", axis: 1, direction: -1 }, 2))
    ).toEqual([release("up", 2)]);
    expect(
      resolver.handle(down({ device: "axis", axis: 1, direction: 1 }, 3))
    ).toEqual([]);
  });

  test("bindings with errors never resolve", () => {
    const resolver = createResolver(
      profile(
        [
          bind(0, [WHEEL, A], act("misplaced")),
          bind(0, [B, B], act("doubled")),
          bind(2, [C], act("missing-layer")),
          bind(0, [D], layer(0, "toggle")),
          bind(0, [SHIFT, WHEEL], layer(1, "hold")),
          bind(0, [{ device: "touch", control: "ghost" }], act("ghost")),
          bind(0, [D], act("fallback"))
        ],
        ["Base", "Fn"]
      )
    );
    expect(feed(resolver, impulse(WHEEL, 1), down(A, 2))).toEqual([]);
    expect(resolver.handle(down(B, 3))).toEqual([]);
    expect(resolver.handle(down(C, 4))).toEqual([]);
    expect(resolver.handle(down(D, 5))).toEqual([press("fallback", 5)]);
    expect(feed(resolver, down(SHIFT, 6), impulse(WHEEL, 7))).toEqual([]);
    expect(resolver.layers().held).toEqual([]);
    expect(
      resolver.handle(down({ device: "touch", control: "ghost" }, 8))
    ).toEqual([]);
  });
});

describe("input layers", () => {
  test("active layers are searched from the top; unbound triggers fall through", () => {
    const resolver = createResolver(
      profile([
        bind(0, [FN], layer(1, "hold")),
        bind(0, [A], act("base-a")),
        bind(0, [B], act("base-b")),
        bind(1, [A], act("fn-a"))
      ])
    );
    expect(resolver.handle(down(FN, 1))).toEqual([]);
    expect(resolver.layers()).toEqual({
      held: [1],
      toggled: [],
      oneshot: null
    });
    expect(resolver.handle(down(A, 2))).toEqual([press("fn-a", 2)]);
    expect(resolver.handle(down(B, 3))).toEqual([press("base-b", 3)]);
    expect(resolver.handle(up(FN, 4))).toEqual([]);
    expect(resolver.layers().held).toEqual([]);
    expect(feed(resolver, up(A, 5), up(B, 6), down(A, 7))).toEqual([
      release("fn-a", 5),
      release("base-b", 6),
      press("base-a", 7)
    ]);
  });

  test("a higher layer beats a longer chord on a lower layer", () => {
    const resolver = createResolver(
      profile([
        bind(0, [SHIFT], layer(2, "hold")),
        bind(0, [SHIFT, A], act("long")),
        bind(2, [A], act("short"))
      ])
    );
    expect(feed(resolver, down(SHIFT, 1), down(A, 2))).toEqual([
      press("short", 2)
    ]);
  });

  test("a hold layer ends when any member of its chord goes up", () => {
    const resolver = createResolver(
      profile([
        bind(0, [CTRL, SHIFT], layer(3, "hold")),
        bind(3, [A], act("nav"))
      ])
    );
    resolver.handle(down(CTRL, 1));
    expect(resolver.layers().held).toEqual([]);
    resolver.handle(down(SHIFT, 2));
    expect(resolver.layers().held).toEqual([3]);
    resolver.handle(up(SHIFT, 3));
    expect(resolver.layers().held).toEqual([]);
    resolver.handle(down(SHIFT, 4));
    expect(resolver.layers().held).toEqual([3]);
    expect(resolver.handle(down(A, 5))).toEqual([press("nav", 5)]);
    expect(resolver.handle(up(CTRL, 6))).toEqual([]);
    expect(resolver.layers().held).toEqual([]);
  });

  test("a layer held by two chords stays active until both are released", () => {
    const resolver = createResolver(
      profile([
        bind(0, [CTRL], layer(2, "hold")),
        bind(0, [SHIFT], layer(2, "hold")),
        bind(2, [A], act("sym-a"))
      ])
    );
    feed(resolver, down(CTRL, 1), down(SHIFT, 2), up(CTRL, 3));
    expect(resolver.layers().held).toEqual([2]);
    expect(resolver.handle(down(A, 4))).toEqual([press("sym-a", 4)]);
    resolver.handle(up(SHIFT, 5));
    expect(resolver.layers().held).toEqual([]);
  });

  test("an action instance outlives the layer that resolved it", () => {
    const resolver = createResolver(
      profile([bind(0, [FN], layer(1, "hold")), bind(1, [A], act("fn-a"))])
    );
    expect(feed(resolver, down(FN, 1), down(A, 2), up(FN, 3))).toEqual([
      press("fn-a", 2)
    ]);
    expect(resolver.handle(up(A, 4))).toEqual([release("fn-a", 4)]);
    expect(resolver.handle(down(A, 5))).toEqual([]);
  });

  test("a toggle layer flips on each trigger and survives its chord's release", () => {
    const resolver = createResolver(
      profile([
        bind(0, [FN], layer(1, "toggle")),
        bind(0, [WHEEL], layer(2, "toggle")),
        bind(1, [A], act("fn-a")),
        bind(0, [A], act("base-a"))
      ])
    );
    feed(resolver, down(FN, 1), up(FN, 2));
    expect(resolver.layers().toggled).toEqual([1]);
    expect(feed(resolver, down(A, 3), up(A, 4))).toEqual([
      press("fn-a", 3),
      release("fn-a", 4)
    ]);
    resolver.handle(impulse(WHEEL, 5));
    expect(resolver.layers().toggled).toEqual([1, 2]);
    feed(resolver, down(FN, 6), up(FN, 7));
    resolver.handle(impulse(WHEEL, 8));
    expect(resolver.layers().toggled).toEqual([]);
    expect(resolver.handle(down(A, 9))).toEqual([press("base-a", 9)]);
  });

  test("a one-shot layer resolves exactly the next action press", () => {
    const resolver = createResolver(
      profile([
        bind(0, [FN], layer(2, "oneshot")),
        bind(0, [SHIFT], layer(1, "hold")),
        bind(2, [A], act("sym-a")),
        bind(0, [A], act("base-a")),
        bind(0, [B], act("base-b"))
      ])
    );
    feed(resolver, down(FN, 1), up(FN, 2));
    expect(resolver.layers().oneshot).toBe(2);
    feed(resolver, down(SHIFT, 3), up(SHIFT, 4));
    expect(resolver.layers().oneshot).toBe(2);
    expect(feed(resolver, down(A, 5), up(A, 6), down(A, 7), up(A, 8))).toEqual([
      press("sym-a", 5),
      release("sym-a", 6),
      press("base-a", 7),
      release("base-a", 8)
    ]);
    expect(resolver.layers().oneshot).toBeNull();

    feed(resolver, down(FN, 9), up(FN, 10));
    expect(feed(resolver, down(B, 11), down(A, 12))).toEqual([
      press("base-b", 11),
      press("base-a", 12)
    ]);
    expect(resolver.layers().oneshot).toBeNull();

    feed(resolver, down(FN, 13), up(FN, 14), down(FN, 15), up(FN, 16));
    expect(resolver.layers().oneshot).toBeNull();
  });

  test("releaseAll releases in press order, keeps toggles and disarms the one-shot", () => {
    const resolver = createResolver(
      profile([
        bind(0, [FN], layer(1, "toggle")),
        bind(0, [SHIFT], layer(2, "hold")),
        bind(0, [CTRL], layer(3, "oneshot")),
        bind(1, [B], act("fn-b")),
        bind(0, [A], act("base-a")),
        bind(0, [C], act("base-c"))
      ])
    );
    feed(resolver, down(FN, 1), up(FN, 2), down(C, 3), down(B, 4));
    feed(resolver, down(A, 5), down(SHIFT, 6), down(CTRL, 7));
    expect(resolver.layers()).toEqual({ held: [2], toggled: [1], oneshot: 3 });
    expect(resolver.releaseAll(8)).toEqual([
      release("base-c", 8),
      release("fn-b", 8),
      release("base-a", 8)
    ]);
    expect(resolver.layers()).toEqual({
      held: [],
      toggled: [1],
      oneshot: null
    });
    expect(feed(resolver, up(A, 9), up(B, 10), up(SHIFT, 11))).toEqual([]);
    expect(resolver.releaseAll(12)).toEqual([]);
    expect(resolver.handle(down(B, 13))).toEqual([press("fn-b", 13)]);
  });

  test("setProfile releases everything first and keeps only toggles that still exist", () => {
    const resolver = createResolver(
      profile([
        bind(0, [FN], layer(3, "toggle")),
        bind(0, [SHIFT], layer(1, "toggle")),
        bind(0, [A], act("old"))
      ])
    );
    feed(resolver, down(FN, 1), up(FN, 2), down(SHIFT, 3), up(SHIFT, 4));
    resolver.handle(down(A, 5));
    expect(
      resolver.setProfile(
        profile([bind(0, [A], act("new"))], ["Base", "Fn"]),
        6
      )
    ).toEqual([release("old", 6)]);
    expect(resolver.layers()).toEqual({
      held: [],
      toggled: [1],
      oneshot: null
    });
    expect(resolver.handle(up(A, 7))).toEqual([]);
    expect(resolver.handle(down(A, 8))).toEqual([press("new", 8)]);
  });
});

test("a toggle chord rebound on its own layer still switches the layer off", () => {
  const resolver = createResolver(
    profile([
      bind(0, [FN], layer(1, "toggle")),
      bind(0, [A], act("base")),
      bind(1, [FN], act("trap")),
      bind(1, [A], act("fn"))
    ])
  );
  expect(resolver.handle(down(FN, 0))).toEqual([]);
  resolver.handle(up(FN, 1));
  expect(resolver.handle(down(A, 2))).toEqual([press("fn", 2)]);
  resolver.handle(up(A, 3));
  expect(resolver.handle(down(FN, 4))).toEqual([]);
  expect(resolver.layers().toggled).toEqual([]);
  resolver.handle(up(FN, 5));
  expect(resolver.handle(down(A, 6))).toEqual([press("base", 6)]);
});
