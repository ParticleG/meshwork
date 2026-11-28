import { describe, expect, test } from "bun:test";
import {
  MAX_WAKE_MS,
  MIN_WAKE_MS,
  startRepeat,
  stopRepeat,
  takeRepeat,
  wakeDelay,
  type Repeats
} from "../src/main";

const every = (ms: number) => () => ms;

/** Fires every repeat due by `at`, the way a game's update loop does. */
function drain(repeats: Repeats, at: number, interval: (id: string) => number) {
  const fired: { id: string; at: number }[] = [];
  let schedule = repeats;
  for (
    let due = takeRepeat(schedule, at, interval);
    due !== null;
    due = takeRepeat(schedule, at, interval)
  ) {
    fired.push({ id: due.id, at: due.at });
    schedule = due.repeats;
  }
  return { fired, repeats: schedule };
}

describe("auto-repeat schedule", () => {
  test("waits the delay after a press, then repeats every interval", () => {
    const held = startRepeat({}, "move-right", 1000, 170);
    expect(held).toEqual({ "move-right": 1170 });
    expect(takeRepeat(held, 1169, every(50))).toBeNull();
    const first = takeRepeat(held, 1170, every(50));
    expect(first).toEqual({
      id: "move-right",
      at: 1170,
      repeats: { "move-right": 1220 }
    });
    expect(takeRepeat(first!.repeats, 1219, every(50))).toBeNull();
  });

  test("a late call catches up at the scheduled times without drift", () => {
    const pressed = startRepeat({}, "move-right", 1000, 170);
    const late = drain(pressed, 1400, every(50));
    expect(late.fired.map(repeat => repeat.at)).toEqual([
      1170, 1220, 1270, 1320, 1370
    ]);
    expect(late.repeats).toEqual({ "move-right": 1420 });

    const early = drain(pressed, 1300, every(50));
    expect(early.fired).toHaveLength(3);
    expect(drain(early.repeats, 1400, every(50))).toEqual({
      fired: late.fired.slice(3),
      repeats: late.repeats
    });
  });

  test("interleaves held actions in time order and breaks ties by action ID", () => {
    const repeats = startRepeat(
      startRepeat({}, "soft-drop", 0, 50),
      "move-left",
      30,
      70
    );
    expect(drain(repeats, 160, every(50)).fired).toEqual([
      { id: "soft-drop", at: 50 },
      { id: "move-left", at: 100 },
      { id: "soft-drop", at: 100 },
      { id: "move-left", at: 150 },
      { id: "soft-drop", at: 150 }
    ]);
  });

  test("each held action repeats at its own interval", () => {
    const repeats = startRepeat(
      startRepeat({}, "move-right", 0, 100),
      "soft-drop",
      0,
      20
    );
    const drained = drain(repeats, 110, id => (id === "soft-drop" ? 20 : 50));
    expect(drained.fired).toEqual([
      { id: "soft-drop", at: 20 },
      { id: "soft-drop", at: 40 },
      { id: "soft-drop", at: 60 },
      { id: "soft-drop", at: 80 },
      { id: "move-right", at: 100 },
      { id: "soft-drop", at: 100 }
    ]);
    expect(drained.repeats).toEqual({ "move-right": 150, "soft-drop": 120 });
  });

  test("a changed interval applies after the pending repeat", () => {
    const first = drain(startRepeat({}, "move-right", 0, 100), 100, every(50));
    expect(first.repeats).toEqual({ "move-right": 150 });
    const slower = drain(first.repeats, 600, every(200));
    expect(slower.fired.map(repeat => repeat.at)).toEqual([150, 350, 550]);
    expect(slower.repeats).toEqual({ "move-right": 750 });
  });

  test("a release stops only that action", () => {
    const repeats = startRepeat(
      startRepeat({}, "move-left", 0, 170),
      "soft-drop",
      0,
      50
    );
    const released = stopRepeat(repeats, "move-left");
    expect(released).toEqual({ "soft-drop": 50 });
    expect(stopRepeat(released, "move-left")).toBe(released);
    expect(
      drain(released, 200, every(50)).fired.map(repeat => repeat.id)
    ).toEqual(["soft-drop", "soft-drop", "soft-drop", "soft-drop"]);
  });

  test("always schedules the next repeat after the one that fired", () => {
    expect(takeRepeat({ hold: 10 }, 10, every(0))?.repeats).toEqual({
      hold: 11
    });
    expect(takeRepeat({ hold: 10 }, 10, every(-5))?.repeats).toEqual({
      hold: 11
    });
  });
});

describe("wake delay", () => {
  test("waits for the earliest pending time within the host bounds", () => {
    expect(wakeDelay(1000, [1500, null, 1170])).toBe(170);
    expect(wakeDelay(1000, [1005])).toBe(MIN_WAKE_MS);
    expect(wakeDelay(1000, [999])).toBe(MIN_WAKE_MS);
    expect(wakeDelay(0, [120_000])).toBe(MAX_WAKE_MS);
    expect(wakeDelay(1000, [null])).toBeUndefined();
    expect(wakeDelay(1000, [])).toBeUndefined();
  });
});
