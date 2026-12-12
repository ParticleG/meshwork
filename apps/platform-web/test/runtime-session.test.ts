import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import type { JsonValue } from "@meshwork/core";
import type { ValidatedNmeshPackage } from "@meshwork/package-format";
import {
  isChord,
  isGuestControl,
  isImpulseControl,
  readScene,
  type GuestControl,
  type Input
} from "../src/runtime/scene";
import { createGameSession, type SessionRecord } from "../src/runtime/session";
import {
  createBlobValue,
  resolveSettings,
  type SettingsSnapshot
} from "../src/runtime/settings";
import { blobSpec, pack, png, vp8l } from "./runtime-fixtures";

type Guest = Parameters<typeof createGameSession>[0]["guest"];

/** Counts applied inputs on a 2×1 board with actions a and b; `extend` adjusts the scene per state. */
function counter(
  extend: (state: number) => Record<string, unknown> = () => ({}),
  received: Input[] = []
): Guest {
  return {
    async initial(seed) {
      return seed;
    },
    async update(state, input) {
      received.push(input);
      return Number(state) + 1;
    },
    async view(state) {
      return {
        width: 2,
        height: 1,
        cells: [],
        actions: [
          { id: "a", label: "A" },
          { id: "b", label: "B" }
        ],
        status: `state ${JSON.stringify(state)}`,
        ...extend(Number(state))
      };
    },
    close() {}
  };
}

function open(
  root: ValidatedNmeshPackage,
  guest: Guest,
  options: {
    settings?: SettingsSnapshot;
    record?: SessionRecord | undefined;
    records?: SessionRecord[];
    execute?: () => Promise<JsonValue>;
  } = {}
) {
  return createGameSession({
    root,
    graph: [root],
    seed: 0,
    pins: [
      {
        id: root.manifest.package.id,
        version: root.manifest.package.version,
        digest: root.packageDigest
      }
    ],
    settings: options.settings ?? {},
    ...(options.record ? { record: options.record } : {}),
    controller: new AbortController(),
    guest,
    execute: options.execute ?? (async () => null),
    async persist(record) {
      options.records?.push(record);
    }
  });
}

test("a replay advances from seed one step at a time, a save resumes, neither reissues recorded effects", async () => {
  const root = await pack({ id: "@example/records" });
  const records: SessionRecord[] = [];
  let requests = 0;
  const guest: Guest = {
    async initial(seed) {
      return seed;
    },
    async update(state: JsonValue, input: Input) {
      if (input.type === "press") return -1;
      if (input.type === "effect") {
        const value = input.value;
        if (
          !value ||
          typeof value !== "object" ||
          !("data" in value) ||
          typeof value.data !== "number"
        )
          throw new TypeError("Expected a numeric effect result");
        return value.data;
      }
      return Number(state) + 1;
    },
    async view(state) {
      if (typeof state !== "number")
        throw new TypeError("Expected a numeric state");
      return {
        width: 2,
        height: 1,
        cells: [{ x: 0, y: 0, text: String(state) }],
        actions: [{ id: "read", label: "Read" }],
        status: `state ${String(state)}`,
        wakeMs: 500,
        ...(state === -1
          ? { effects: [{ kind: "userData.get", key: "number", id: "r" }] }
          : {})
      };
    },
    close() {}
  };
  const execute = async () => {
    requests++;
    return { ok: true, data: 10 };
  };
  const live = await open(root, guest, { records, execute });
  await live.input({ type: "press", id: "read", at: 10 });
  expect(live.lastAt).toBe(10);
  await live.input({ type: "release", id: "read", at: 20 });
  await live.input({ type: "tick", at: 520 });
  expect(live.scene.status).toBe("state 12");
  await live.save("replay");
  await live.save("save");
  live.close();
  expect(records[0]?.settings).toEqual({});
  // Effect results keep the time of the input whose scene requested them.
  expect(records[0]?.steps.map(step => step.input)).toEqual([
    { type: "press", id: "read", at: 10 },
    { type: "effect", id: "r", value: { ok: true, data: 10 }, at: 10 },
    { type: "release", id: "read", at: 20 },
    { type: "tick", at: 520 }
  ]);
  const replay = await open(root, guest, { record: records[0], execute });
  expect(replay.scene.status).toBe("state 0");
  expect(replay.length).toBe(4);
  await rejects(replay.input({ type: "tick", at: 600 }), /not allowed/);
  for (const [status, at] of [
    ["state -1", 10],
    ["state 10", 10],
    ["state 11", 20],
    ["state 12", 520]
  ] as const) {
    expect(replay.nextAt).toBe(at);
    await replay.next();
    expect(replay.scene.status).toBe(status);
  }
  expect(replay.nextAt).toBeUndefined();
  replay.close();
  const save = await open(root, guest, { record: records[1], execute });
  expect(save.scene.status).toBe("state 12");
  expect(save.lastAt).toBe(520);
  await save.input({ type: "cell", x: 1, y: 0, at: 600 });
  expect(save.scene.status).toBe("state 13");
  save.close();
  expect(requests).toBe(1);
  const corrupt = structuredClone(records[1]!);
  corrupt.steps[0]!.hash = "different";
  const resume = (record: SessionRecord) =>
    open(root, guest, { record, execute });
  await rejects(resume(corrupt), /Replay diverged at input 1/);
  const reordered = structuredClone(records[1]!);
  reordered.steps[2]!.input.at = 5;
  await rejects(resume(reordered), /never decreases/);

  const incomplete = structuredClone(records[0]!);
  incomplete.steps.splice(1);
  const truncatedReplay = await resume(incomplete);
  await rejects(truncatedReplay.next(), /ends before all effect results/);

  const missing = structuredClone(records[1]!);
  missing.steps.splice(1, 1);
  await rejects(resume(missing), /Missing effect before record input 2/);

  const extra = structuredClone(records[1]!);
  extra.steps.splice(2, 0, extra.steps[1]!);
  await rejects(resume(extra), /Unexpected effect at record input 3/);

  const outOfOrder = structuredClone(records[0]!);
  const effect = outOfOrder.steps[1]!.input;
  if (effect.type !== "effect") throw new Error("Expected a recorded effect");
  effect.id = "wrong-id";
  const wrongReplay = await resume(outOfOrder);
  await wrongReplay.next();
  await rejects(wrongReplay.next(), /Unexpected effect at record input 2/);
  await rejects(wrongReplay.next(), /abort/i);

  const delayed = structuredClone(records[1]!);
  delayed.steps[1]!.input.at++;
  await rejects(resume(delayed), /keeps the time of its input/);
  expect(requests).toBe(1);
});

test("initial effects and their follow-ups are mandatory and ordered, even with no player inputs", async () => {
  const root = await pack({ id: "@example/initial-effects" });
  const records: SessionRecord[] = [];
  const guest = counter(state => ({
    effects: (state === 0 ? ["a", "b"] : state === 1 ? ["c"] : []).map(id => ({
      kind: "userData.get",
      key: "number",
      id
    }))
  }));
  let requests = 0;
  const execute = async () => ++requests;
  const live = await open(root, guest, { records, execute });
  await live.save("save");
  await live.save("replay");
  live.close();
  for (const record of records) {
    expect(record.steps.map(step => step.input)).toEqual([
      { type: "effect", id: "a", value: 1, at: 0 },
      { type: "effect", id: "b", value: 2, at: 0 },
      { type: "effect", id: "c", value: 3, at: 0 }
    ]);
    const valid = await open(root, guest, { record, execute });
    while (valid.position < valid.length) await valid.next();
    expect(valid.scene.status).toBe("state 3");
    valid.close();
    await rejects(
      open(root, guest, { record: { ...record, steps: [] }, execute }),
      /ends before all effect results/
    );
  }
  const swapped = structuredClone(records[0]!);
  const second = swapped.steps[1]!;
  const third = swapped.steps[2]!;
  [second.input, third.input] = [third.input, second.input];
  await rejects(
    open(root, guest, { record: swapped, execute }),
    /Unexpected effect at record input 2/
  );
  expect(requests).toBe(3);
});

test("live play and replay both bound the cumulative effect chain", async () => {
  const root = await pack({ id: "@example/chain-limit" });
  const records: SessionRecord[] = [];
  const chain = (count: number) =>
    counter(state =>
      state < count
        ? { effects: [{ kind: "userData.get", key: "number", id: "read" }] }
        : {}
    );
  const live = await open(root, chain(32), { records });
  expect(live.position).toBe(32);
  await live.save("save");
  live.close();
  await rejects(open(root, chain(33)), /effect chain exceeds the limit/);
  await rejects(
    open(root, chain(33), { record: records[0] }),
    /effect chain exceeds the limit/
  );
});

test("presses pair with releases, a release outlives its action, and time never goes back", async () => {
  const root = await pack({ id: "@example/press" });
  const received: Input[] = [];
  // Action a leaves the scene once two inputs have been applied.
  const live = await open(
    root,
    counter(
      state => (state >= 2 ? { actions: [{ id: "b", label: "B" }] } : {}),
      received
    )
  );
  await rejects(
    live.input({ type: "press", id: "c", at: 0 }),
    /Unknown scene action/
  );
  await rejects(live.input({ type: "release", id: "a", at: 0 }), /not pressed/);
  await live.input({ type: "press", id: "a", at: 5 });
  await rejects(
    live.input({ type: "press", id: "a", at: 6 }),
    /already pressed/
  );
  for (const at of [4, -1, 5.5, Number.MAX_SAFE_INTEGER + 1])
    await rejects(
      live.input({ type: "press", id: "b", at }),
      /never decreases/
    );
  await live.input({ type: "press", id: "b", at: 5 });
  expect([...live.pressed]).toEqual(["a", "b"]);
  expect(live.scene.actions.map(action => action.id)).toEqual(["b"]);
  await rejects(
    live.input({ type: "press", id: "a", at: 7 }),
    /Unknown scene action/
  );
  await live.input({ type: "release", id: "a", at: 8 });
  expect([...live.pressed]).toEqual(["b"]);
  expect(live.lastAt).toBe(8);
  await live.input({ type: "cell", x: 1, y: 0, at: 8 });
  await rejects(
    live.input({ type: "cell", x: 2, y: 0, at: 9 }),
    /outside the board/
  );
  await rejects(
    live.input({ type: "effect", id: "x", value: null, at: 9 }),
    /not allowed/
  );
  // Rejected inputs neither reach the guest nor end the session.
  expect(received).toEqual([
    { type: "press", id: "a", at: 5 },
    { type: "press", id: "b", at: 5 },
    { type: "release", id: "a", at: 8 },
    { type: "cell", x: 1, y: 0, at: 8 }
  ]);
  expect(live.position).toBe(4);
  live.close();
});

test("a tick is due once active time reaches the producing input's time plus wakeMs", async () => {
  const root = await pack({ id: "@example/wake" });
  const records: SessionRecord[] = [];
  // Even states ask to be woken 100 ms after the input that produced them.
  const guest = counter(state => (state % 2 === 0 ? { wakeMs: 100 } : {}));
  const live = await open(root, guest, { records });
  await rejects(live.input({ type: "tick", at: 99 }), /No wake is due/);
  await live.input({ type: "tick", at: 100 });
  await rejects(live.input({ type: "tick", at: 5000 }), /No wake is due/);
  await live.input({ type: "cell", x: 0, y: 0, at: 150 });
  await rejects(live.input({ type: "tick", at: 249 }), /No wake is due/);
  await live.input({ type: "tick", at: 250 });
  await live.input({ type: "cell", x: 0, y: 0, at: 300 });
  await live.save("save");
  live.close();
  const resumed = await open(root, guest, { record: records[0] });
  expect(resumed.lastAt).toBe(300);
  await rejects(resumed.input({ type: "tick", at: 399 }), /No wake is due/);
  await resumed.input({ type: "tick", at: 400 });
  expect(resumed.scene.status).toBe("state 5");
  resumed.close();
});

test("resuming a save releases the actions it left pressed", async () => {
  const root = await pack({ id: "@example/held" });
  const records: SessionRecord[] = [];
  const received: Input[] = [];
  const live = await open(root, counter(undefined, received), { records });
  await live.input({ type: "press", id: "a", at: 30 });
  await live.input({ type: "press", id: "b", at: 40 });
  await live.input({ type: "release", id: "b", at: 45 });
  await live.save("save");
  live.close();
  received.length = 0;
  const resumed = await open(root, counter(undefined, received), {
    record: records[0],
    records
  });
  expect(received.slice(3)).toEqual([{ type: "release", id: "a", at: 45 }]);
  expect(resumed.pressed.size).toBe(0);
  expect(resumed.length).toBe(4);
  await resumed.save("replay");
  expect(records[1]?.steps.at(-1)?.input).toEqual({
    type: "release",
    id: "a",
    at: 45
  });
  resumed.close();
});

test("settings inputs change live keys only, reach the guest as references, and replay from the record", async () => {
  const root = await pack({
    id: "@example/settings",
    settings: {
      ghost: {
        type: "boolean",
        label: "Ghost piece",
        category: "display",
        live: true,
        default: true
      },
      speed: {
        type: "integer",
        label: "Speed",
        category: "gameplay",
        minimum: 1,
        maximum: 9,
        default: 5
      },
      face: {
        type: "image",
        label: "Face",
        category: "display",
        live: true,
        maxBytes: 4096,
        maxWidth: 64,
        maxHeight: 64,
        default: "face.png"
      },
      level: {
        type: "binary",
        label: "Level",
        category: "gameplay",
        live: true,
        maxBytes: 64
      }
    },
    files: { "face.png": png(16, 16) }
  });
  const key = "@example/settings@1.0.0";
  const ref = { package: "@example/settings", setting: "face" };
  const settings = resolveSettings([root], {}, {});
  const records: SessionRecord[] = [];
  const received: Input[] = [];
  const guest = counter(
    () => ({ cells: [{ x: 0, y: 0, image: ref }] }),
    received
  );
  const live = await open(root, guest, { settings, records });
  expect(live.settings).toBe(settings);
  const before = live.assetUrl(ref);
  expect(before).toStartWith("blob:");
  for (const [changes, error] of [
    [{ [key]: { speed: 6 } }, /cannot change during a session/],
    [{ [key]: { ghost: "no" } }, /Invalid value/],
    [{ "@example/other@1.0.0": { ghost: false } }, /has no settings/],
    [{}, /at least one setting/]
  ] as const)
    await rejects(live.input({ type: "settings", at: 1, changes }), error);
  const face = await createBlobValue(
    blobSpec(root, "face"),
    vp8l(8, 8),
    "image/webp"
  );
  const level = await createBlobValue(
    blobSpec(root, "level"),
    new Uint8Array([1, 2, 3]),
    ""
  );
  const changes = { [key]: { ghost: false, face, level } };
  await live.input({ type: "settings", at: 40, changes });
  const delivered = {
    type: "settings" as const,
    at: 40,
    changes: {
      [key]: {
        ghost: false,
        face: {
          sha256: face.sha256,
          mediaType: "image/webp",
          width: 8,
          height: 8
        },
        level: {
          sha256: level.sha256,
          mediaType: "application/octet-stream",
          bytes: 3,
          base64: "AQID"
        }
      }
    }
  };
  expect(received).toEqual([delivered]);
  const changed = { [key]: { ...settings[key], ghost: false, face, level } };
  expect(live.settings).toEqual(changed);
  expect(settings[key]?.ghost).toBe(true);
  const after = live.assetUrl(ref);
  expect(after).toStartWith("blob:");
  expect(after).not.toBe(before);
  expect(
    live.assetUrl({ package: "@example/settings", setting: "level" })
  ).toBeUndefined();
  expect(
    live.assetUrl({ package: "@example/settings@1.0.0", setting: "speed" })
  ).toBeUndefined();
  await live.save("replay");
  live.close();

  // The record keeps the initial snapshot and the change with its bytes.
  const record = records[0];
  expect(record?.settings).toEqual(settings);
  expect(record?.steps.map(step => step.input)).toEqual([
    { type: "settings", at: 40, changes }
  ]);
  received.length = 0;
  const replay = await open(root, guest, { settings, record });
  expect(replay.settings[key]?.ghost).toBe(true);
  expect(replay.nextAt).toBe(40);
  await replay.next();
  expect(received).toEqual([delivered]);
  expect(replay.settings).toEqual(changed);
  replay.close();
});

test("scenes declare default bindings as chords of guest controls and a one-shot wake", () => {
  const scene = {
    width: 8,
    height: 8,
    cells: [{ x: 0, y: 0, color: "#f00" }],
    actions: [],
    status: "ok"
  };
  expect(readScene(scene).cells[0]?.color).toBe("#f00");
  expect(() => readScene({ ...scene, width: 99999 })).toThrow("invalid scene");
  expect(() =>
    readScene({
      ...scene,
      cells: [{ x: 0, y: 0, color: "url(https://example.com)" }]
    })
  ).toThrow("invalid scene");

  const key = (code: string) => ({ device: "key", code });
  const bound = (...bindings: unknown[]) => ({
    ...scene,
    actions: [{ id: "a", label: "A", bindings }]
  });
  expect(
    readScene(
      bound(
        [key("ArrowLeft")],
        [key("ShiftLeft"), { device: "wheel", direction: "up" }],
        [
          { device: "pad", button: 63 },
          { device: "axis", axis: 15, direction: -1 }
        ],
        [{ device: "mouse", button: 4 }],
        [
          { device: "gesture", gesture: "long-press" },
          { device: "gesture", gesture: "swipe-left" }
        ],
        [{ device: "tilt", direction: "forward" }],
        [{ device: "shake" }]
      )
    ).actions[0]?.bindings
  ).toHaveLength(7);
  for (const binding of [
    [],
    [key("KeyA"), key("KeyB"), key("KeyC"), key("KeyD"), key("KeyE")],
    [{ device: "wheel", direction: "up" }, key("KeyA")],
    [{ device: "shake" }, { device: "gesture", gesture: "tap" }],
    [key("KeyA"), key("KeyA")],
    [key("Key-A")],
    [{ device: "pad", button: 64 }],
    [{ device: "axis", axis: 0, direction: 0 }],
    [{ device: "mouse", button: 5 }],
    [{ device: "gesture", gesture: "pinch" }],
    [{ device: "touch", control: "jump" }],
    [{ device: "key", code: "KeyA", repeat: true }],
    key("KeyA")
  ])
    expect(() => readScene(bound(binding))).toThrow("invalid scene");
  const many = Array.from({ length: 16 }, () => [key("KeyA")]);
  expect(readScene(bound(...many)).actions[0]?.bindings).toHaveLength(16);
  expect(() => readScene(bound(...many, [key("KeyB")]))).toThrow(
    "invalid scene"
  );

  for (const wakeMs of [16, 60000])
    expect(readScene({ ...scene, wakeMs }).wakeMs).toBe(wakeMs);
  for (const wakeMs of [15, 60001, 16.5, "16"])
    expect(() => readScene({ ...scene, wakeMs })).toThrow("invalid scene");

  const imaged = (image: unknown) => ({
    ...scene,
    cells: [{ x: 0, y: 0, image }]
  });
  for (const image of [
    { package: "a", path: "x.png" },
    { package: "a@1.0.0", setting: "face" }
  ])
    expect(readScene(imaged(image)).cells[0]?.image).toEqual(image);
  for (const image of [
    { package: "a" },
    { package: "a", path: "x.png", setting: "face" },
    { package: "a", setting: 1 }
  ])
    expect(() => readScene(imaged(image))).toThrow("invalid scene");
});

test("input profiles reuse the chord rules with host-only controls", () => {
  type Touch = { device: "touch"; control: string };
  const isProfileControl = (v: unknown): v is GuestControl | Touch =>
    isGuestControl(v) ||
    (typeof v === "object" &&
      v !== null &&
      (v as Touch).device === "touch" &&
      typeof (v as Touch).control === "string");
  const touch = { device: "touch", control: "jump" };
  expect(isChord([touch, { device: "shake" }], isProfileControl)).toBe(true);
  expect(isChord([touch, { device: "shake" }], isGuestControl)).toBe(false);
  expect(isChord([touch, { ...touch }], isProfileControl)).toBe(false);
  expect(isImpulseControl({ device: "gesture", gesture: "double-tap" })).toBe(
    true
  );
  expect(isImpulseControl({ device: "gesture", gesture: "long-press" })).toBe(
    false
  );
  expect(isImpulseControl({ device: "wheel", direction: "left" })).toBe(true);
  expect(isImpulseControl({ device: "tilt", direction: "left" })).toBe(false);
  expect(isImpulseControl({ device: "touch" })).toBe(false);
});
