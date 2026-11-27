import { describe, expect, test } from "bun:test";
import graphics from "@meshwork/capsule-virus-assets";
import {
  createMoveCommand,
  stepCapsuleVirusGame,
  type CapsuleVirusEvent
} from "@meshwork/capsule-virus-rules";
import {
  blockedSpawnState,
  reviewedCapsuleVirusCorpus,
  terminalWinState,
  twoChainState
} from "../../capsule-virus-rules/test/fixtures";
import { initial, update, view, type CapsuleVirusAppState } from "../src/main";
import { buildCapsuleVirusFrames } from "../src/presentation";

const SEED = 0x1234_5678;
const TICK = { type: "tick" } as const;
const DROP = { type: "action", id: "hard-drop" } as const;

function withBoard(state: CapsuleVirusAppState["game"]["state"]) {
  const app = initial(SEED);
  return { ...app, game: { ...app.game, state } };
}

describe("external Capsule Virus application", () => {
  test("maps seeded ticks and actions to the prior deterministic authority", () => {
    const before = initial(SEED);
    expect(view(before)).toMatchObject({
      width: 8,
      height: 16,
      tickMs: 500,
      actions: []
    });
    expect(update(before, DROP)).toBe(before);

    const spawned = update(before, TICK);
    const controls = view(spawned).actions;
    expect(controls).toEqual([
      { id: "move-left", label: "Move left", key: "ArrowLeft", buttons: [14] },
      {
        id: "move-right",
        label: "Move right",
        key: "ArrowRight",
        buttons: [15]
      },
      { id: "soft-drop", label: "Soft drop", key: "ArrowDown", buttons: [13] },
      {
        id: "rotate-clockwise",
        label: "Rotate clockwise",
        keys: ["ArrowUp", "x", "KeyX"],
        buttons: [12, 0]
      },
      {
        id: "rotate-counterclockwise",
        label: "Rotate counterclockwise",
        key: "z",
        keys: ["KeyZ"],
        buttons: [2]
      },
      { id: "hard-drop", label: "Hard drop", key: " ", buttons: [1] }
    ]);
    expect(
      spawned.frames[0]!.cells.find(cell => cell.key === "capsule:0:a")
    ).toMatchObject({
      x: 3,
      y: 0,
      fromX: 3,
      fromY: -1
    });
    const moved = update(spawned, { type: "action", id: "move-left" });
    const rotated = update(moved, { type: "action", id: "rotate-clockwise" });
    const next = update(rotated, DROP);
    expect(next.game).toMatchObject({ revision: 4, tick: 1 });
    const { session } = reviewedCapsuleVirusCorpus();
    expect(next.game.state).toEqual(session.revision.state);
    expect(next.game.scheduler).toEqual(session.revision.scheduler);
    expect(next.game.rng).toEqual(session.revision.rng);
    expect(next.game.state.board[9]![2]?.id).toBe("capsule:0:a");
    expect(next.game.state.board[10]![2]?.id).toBe("capsule:0:b");
    expect(next.game.state.active?.capsuleIndex).toBe(1);
    const restored = JSON.parse(JSON.stringify(rotated)) as typeof rotated;
    expect(update(restored, DROP)).toEqual(next);
  });

  test("gravity honors the existing two-tick lock deadline before spawning again", () => {
    let game = initial(SEED);
    for (let i = 0; i < 10; i++) game = update(game, TICK);
    expect(game.game.state).toMatchObject({
      active: { capsuleIndex: 0, origin: { y: 9 } },
      groundedSinceTick: 10
    });
    game = update(game, TICK);
    expect(game.game.state.active?.capsuleIndex).toBe(0);
    expect(game.game.state.groundedSinceTick).toBe(10);
    game = update(game, TICK);
    expect(game.game.state.active?.capsuleIndex).toBe(1);
    expect(game.game.state.groundedSinceTick).toBeNull();
    expect(game.game.tick).toBe(12);
  });

  test("presents linked halves, link severing, clear waves, and falling survivors in order", () => {
    const game = withBoard(twoChainState());
    expect(
      view(game).cells.find(cell => cell.key === "capsule:1:a")?.text
    ).toContain(graphics.links.right);
    const after = update(game, DROP);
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

  test("terminal wins and blocked spawns stop ticks and control actions", () => {
    const won = update(withBoard(terminalWinState()), DROP);
    expect(won.game.state.status).toBe("won");
    expect(view(won).status).toContain("All viruses cleared!");
    const lost = update(withBoard(blockedSpawnState()), DROP);
    expect(lost.game.state.status).toBe("lost");
    expect(view(lost).status).toContain("Spawn blocked.");
    for (const game of [won, lost]) {
      expect(view(game).tickMs).toBeUndefined();
      expect(view(game).actions).toEqual([]);
      for (const input of [TICK, DROP]) {
        const settled = update(game, input);
        expect(settled.game).toBe(game.game);
        expect(view(settled).frames).toBeUndefined();
      }
    }
  });

  test("omits motion beyond the frame budget and still displays the resolved state", () => {
    const start = update(initial(SEED), TICK);
    let game = start.game;
    const events: CapsuleVirusEvent[] = [];
    for (let i = 0; i < 49; i++) {
      const result = stepCapsuleVirusGame(
        game,
        createMoveCommand(i % 2 === 0 ? -1 : 1)
      );
      if (!result.accepted) throw new Error(result.reason);
      game = result.game;
      events.push(...result.events);
    }
    const frames = buildCapsuleVirusFrames(start.game.state, events);
    expect(frames).toEqual([]);
    const scene = view({ game, frames });
    expect(scene.frames).toBeUndefined();
    expect(scene.cells.find(cell => cell.key === "capsule:0:a")).toMatchObject({
      x: 2,
      y: 0
    });
  });
});
