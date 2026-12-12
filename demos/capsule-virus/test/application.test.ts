import { beforeEach, describe, expect, test } from "bun:test";
import graphics from "@meshwork/capsule-virus-assets";
import type { CapsuleVirusEvent } from "@meshwork/capsule-virus-rules";
import {
  blockedSpawnState,
  reviewedCapsuleVirusCorpus,
  terminalWinState,
  twoChainState
} from "../../capsule-virus-rules/test/fixtures";
import { setSettings } from "../../test-support/meshwork-settings";
import type { CapsuleVirusAppState } from "../src/main";
import { buildCapsuleVirusFrames } from "../src/presentation";

// The application imports `meshwork:settings`, which only resolves once the
// mock above is registered, so it must load afterwards.
const { initial, update, view } = await import("../src/main");

const SEED = 0x1234_5678;
const COORDINATE = "@meshwork/capsule-virus@3.0.0";

beforeEach(() => setSettings({}));

function withBoard(state: CapsuleVirusAppState["game"]["state"]) {
  const app = initial(SEED);
  return { ...app, game: { ...app.game, state } };
}

function press(state: CapsuleVirusAppState, id: string, at = state.now) {
  return update(state, { type: "press", id, at });
}

function release(state: CapsuleVirusAppState, id: string, at = state.now) {
  return update(state, { type: "release", id, at });
}

function tick(state: CapsuleVirusAppState, at: number) {
  return update(state, { type: "tick", at });
}

/** The first capsule spawns on the first rules tick, half a second in. */
function spawned(): CapsuleVirusAppState {
  return tick(initial(SEED), 500);
}

describe("external Capsule Virus application", () => {
  test("maps seeded ticks and presses to the prior deterministic authority", () => {
    const before = initial(SEED);
    expect(view(before)).toMatchObject({
      width: 8,
      height: 16,
      wakeMs: 500,
      actions: []
    });
    expect(press(before, "hard-drop").game).toBe(before.game);

    const start = spawned();
    const key = (code: string) => [{ device: "key" as const, code }];
    const pad = (button: number) => [{ device: "pad" as const, button }];
    const gesture = (name: string) => [
      { device: "gesture" as const, gesture: name }
    ];
    expect(view(start).actions).toEqual([
      {
        id: "move-left",
        label: "Move left",
        bindings: [
          key("ArrowLeft"),
          pad(14),
          [{ device: "axis", axis: 0, direction: -1 }],
          gesture("swipe-left")
        ]
      },
      {
        id: "move-right",
        label: "Move right",
        bindings: [
          key("ArrowRight"),
          pad(15),
          [{ device: "axis", axis: 0, direction: 1 }],
          gesture("swipe-right")
        ]
      },
      {
        id: "soft-drop",
        label: "Soft drop",
        bindings: [
          key("ArrowDown"),
          pad(13),
          [{ device: "axis", axis: 1, direction: 1 }],
          gesture("long-press")
        ]
      },
      {
        id: "rotate-clockwise",
        label: "Rotate clockwise",
        bindings: [
          key("ArrowUp"),
          key("KeyX"),
          pad(12),
          pad(0),
          gesture("tap"),
          gesture("swipe-up")
        ]
      },
      {
        id: "rotate-counterclockwise",
        label: "Rotate counterclockwise",
        bindings: [key("KeyZ"), pad(2), gesture("two-finger-tap")]
      },
      {
        id: "hard-drop",
        label: "Hard drop",
        bindings: [key("Space"), pad(1), gesture("swipe-down")]
      }
    ]);
    expect(
      start.frames[0]!.cells.find(cell => cell.key === "capsule:0:a")
    ).toMatchObject({
      x: 3,
      y: 0,
      fromX: 3,
      fromY: -1
    });
    // Releasing at once keeps the move from repeating before the drop.
    const moved = release(press(start, "move-left", 600), "move-left", 600);
    const rotated = press(moved, "rotate-clockwise", 700);
    const next = press(rotated, "hard-drop", 800);
    expect(next.game).toMatchObject({ revision: 4, tick: 1 });
    const { session } = reviewedCapsuleVirusCorpus();
    expect(next.game.state).toEqual(session.revision.state);
    expect(next.game.scheduler).toEqual(session.revision.scheduler);
    expect(next.game.rng).toEqual(session.revision.rng);
    expect(next.game.state.board[9]![2]?.id).toBe("capsule:0:a");
    expect(next.game.state.board[10]![2]?.id).toBe("capsule:0:b");
    expect(next.game.state.active?.capsuleIndex).toBe(1);
    const restored = JSON.parse(JSON.stringify(rotated)) as typeof rotated;
    expect(press(restored, "hard-drop", 800)).toEqual(next);
  });

  test("gravity follows active time and honors the two-tick lock deadline", () => {
    let game = tick(initial(SEED), 5000);
    expect(game.game.tick).toBe(10);
    expect(game.game.state).toMatchObject({
      active: { capsuleIndex: 0, origin: { y: 9 } },
      groundedSinceTick: 10
    });
    expect(view(game).wakeMs).toBe(500);
    game = tick(game, 5500);
    expect(game.game.state.active?.capsuleIndex).toBe(0);
    expect(game.game.state.groundedSinceTick).toBe(10);
    game = tick(game, 6000);
    expect(game.game.state.active?.capsuleIndex).toBe(1);
    expect(game.game.state.groundedSinceTick).toBeNull();
    expect(game.game.tick).toBe(12);

    const late = tick(initial(SEED), 6230);
    expect(late.game).toEqual(game.game);
    expect(view(late).wakeMs).toBe(270);
  });

  test("held moves repeat after the delay, catch up late wakes, and stop on release", () => {
    const pressed = press(spawned(), "move-right", 600);
    expect(pressed.game.state.active?.origin).toEqual({ x: 4, y: 0 });
    expect(pressed.repeats).toEqual({ "move-right": 770 });
    expect(view(pressed).wakeMs).toBe(170);
    const repeated = tick(pressed, 900);
    expect(repeated.game.state.active?.origin).toEqual({ x: 6, y: 0 });
    expect(repeated.repeats).toEqual({ "move-right": 920 });
    expect(view(repeated).wakeMs).toBe(20);
    const released = release(repeated, "move-right", 950);
    expect(released.repeats).toEqual({});
    expect(view(released).wakeMs).toBe(50);

    const left = press(press(spawned(), "move-right", 600), "move-left", 700);
    expect(left.game.state.active?.origin).toEqual({ x: 3, y: 0 });
    expect(left.repeats).toEqual({ "move-left": 870 });
  });

  test("soft drop repeats at its own interval from the press", () => {
    const dropping = press(spawned(), "soft-drop", 600);
    expect(dropping.game.state.active?.origin.y).toBe(1);
    expect(dropping.repeats).toEqual({ "soft-drop": 650 });
    const later = tick(dropping, 760);
    expect(later.game.state.active?.origin.y).toBe(4);
    expect(release(later, "soft-drop", 770).repeats).toEqual({});
  });

  test("reads launch timing and applies changed timing from the pending repeat on", () => {
    const start = tick(
      initial(SEED, {
        repeatDelay: 100,
        repeatInterval: 30,
        softDropInterval: 25
      }),
      500
    );
    expect(start.timing).toEqual({
      repeatDelay: 100,
      repeatInterval: 30,
      softDropInterval: 25
    });
    const pressed = press(start, "move-left", 600);
    expect(pressed.repeats).toEqual({ "move-left": 700 });
    setSettings({
      repeatDelay: 200,
      repeatInterval: 120,
      softDropInterval: 25
    });
    const retimed = update(pressed, {
      type: "settings",
      at: 650,
      changes: { [COORDINATE]: { repeatDelay: 200, repeatInterval: 120 } }
    });
    expect(retimed.timing).toEqual({
      repeatDelay: 200,
      repeatInterval: 120,
      softDropInterval: 25
    });
    const later = tick(retimed, 820);
    expect(later.game.state.active?.origin.x).toBe(0);
    expect(later.repeats).toEqual({ "move-left": 940 });
  });

  test("presents linked halves, link severing, clear waves, and falling survivors in order", () => {
    const game = withBoard(twoChainState());
    expect(
      view(game).cells.find(cell => cell.key === "capsule:1:a")?.text
    ).toContain(graphics.links.right);
    const after = press(game, "hard-drop");
    expect(after.game.state.virusCount).toBe(1);
    const frames = after.frames;
    const severed = frames.findIndex(frame => {
      const a = frame.cells.find(cell => cell.key === "capsule:1:a");
      return (
        a?.text === graphics.pieces.blue.glyph &&
        frame.cells.some(cell => cell.key === "capsule:1:b")
      );
    });
    const fallen = frames.findIndex(frame =>
      frame.cells.some(cell => cell.key === "capsule:0:a" && cell.y === 15)
    );
    const secondClear = frames.findIndex(
      (frame, index) =>
        index > fallen && !frame.cells.some(cell => cell.key === "capsule:0:a")
    );
    expect(severed).toBeGreaterThan(0);
    expect(fallen).toBeGreaterThan(severed);
    expect(secondClear).toBeGreaterThan(fallen);
    expect(
      view(after).cells.find(cell => cell.key === "capsule:1:a")?.label
    ).toContain("unlinked capsule");
    expect(view(after).cells.some(cell => cell.key === "capsule:1:b")).toBe(
      false
    );
    for (const { cells } of frames) {
      expect(new Set(cells.map(cell => cell.key)).size).toBe(cells.length);
      expect(new Set(cells.map(({ x, y }) => `${x},${y}`)).size).toBe(
        cells.length
      );
    }
  });

  test("moves and rotations glide between scenes without blocking frames", () => {
    const moved = press(spawned(), "move-left", 600);
    expect(moved.frames).toEqual([]);
    expect(view(moved).frames).toBeUndefined();
    expect(
      view(moved).cells.find(cell => cell.key === "capsule:0:a")
    ).toMatchObject({ x: 2, y: 0 });
    const turned = press(release(moved, "move-left"), "rotate-clockwise");
    expect(turned.game.state.active?.orientation).toBe(1);
    expect(view(turned).frames).toBeUndefined();
  });

  test("terminal wins and blocked spawns stop waking and control actions", () => {
    const won = press(withBoard(terminalWinState()), "hard-drop");
    expect(won.game.state.status).toBe("won");
    expect(view(won).status).toContain("All viruses cleared!");
    const lost = press(withBoard(blockedSpawnState()), "hard-drop");
    expect(lost.game.state.status).toBe("lost");
    expect(view(lost).status).toContain("Spawn blocked.");
    for (const game of [won, lost]) {
      expect(view(game).wakeMs).toBeUndefined();
      expect(view(game).actions).toEqual([]);
      for (const settled of [
        tick(game, 1000),
        press(game, "hard-drop", 1000)
      ]) {
        expect(settled.game).toBe(game.game);
        expect(view(settled).frames).toBeUndefined();
      }
    }
  });

  test("omits motion beyond the frame budget and still displays the resolved state", () => {
    const start = spawned();
    const cleared: CapsuleVirusEvent = {
      schemaVersion: 1,
      kind: "cells-cleared",
      depth: 1,
      cells: [],
      virusesCleared: 0,
      virusesRemaining: 12
    };
    // Every clear shows two frames: 24 fit the 48-frame budget, 25 do not.
    const fitting = Array.from({ length: 24 }, () => cleared);
    expect(buildCapsuleVirusFrames(start.game.state, fitting)).toHaveLength(48);
    expect(
      buildCapsuleVirusFrames(start.game.state, [...fitting, cleared])
    ).toEqual([]);
    const scene = view({ ...start, frames: [] });
    expect(scene.frames).toBeUndefined();
    expect(scene.cells.find(cell => cell.key === "capsule:0:a")).toMatchObject({
      x: 3,
      y: 0
    });
  });
});
