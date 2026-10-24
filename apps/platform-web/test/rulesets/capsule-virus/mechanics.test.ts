import { describe, expect, test } from "bun:test";
import {
  CAPSULE_VIRUS_ORIENTATION_OFFSETS,
  applyCapsuleVirusGravityWave,
  cellsForCapsuleVirusActive,
  clearCapsuleVirusCells,
  findCapsuleVirusMatchUnion,
  findCapsuleVirusRotation,
  severCapsuleVirusLinks,
  type CapsuleVirusActiveCapsule
} from "../../../src/rulesets/capsule-virus";
import {
  bothHalvesClearBoard,
  capsuleHalf,
  crossingAndDisjointBoard,
  emptyBoard,
  linkedSeverBoard,
  placeLinkedPair,
  virus
} from "./fixtures";

const active: CapsuleVirusActiveCapsule = {
  capsuleIndex: 0,
  orientation: 1,
  origin: { x: 3, y: 5 },
  colors: ["red", "blue"]
};

describe("capsule-virus pair transforms and ordered kicks", () => {
  test("uses slot a as pivot and the literal four slot-b offsets", () => {
    expect(CAPSULE_VIRUS_ORIENTATION_OFFSETS).toEqual({
      0: { x: 1, y: 0 },
      1: { x: 0, y: 1 },
      2: { x: -1, y: 0 },
      3: { x: 0, y: -1 }
    });
    expect(
      ([0, 1, 2, 3] as const).map(orientation =>
        cellsForCapsuleVirusActive({ ...active, orientation }).map(cell => [
          cell.slot,
          cell.x,
          cell.y,
          cell.color
        ])
      )
    ).toEqual([
      [
        ["a", 3, 5, "red"],
        ["b", 4, 5, "blue"]
      ],
      [
        ["a", 3, 5, "red"],
        ["b", 3, 6, "blue"]
      ],
      [
        ["a", 3, 5, "red"],
        ["b", 2, 5, "blue"]
      ],
      [
        ["a", 3, 5, "red"],
        ["b", 3, 4, "blue"]
      ]
    ]);
  });

  test("applies the first legal wall and floor kicks", () => {
    const wall = findCapsuleVirusRotation(
      { ...active, origin: { x: 7, y: 5 } },
      "counterclockwise",
      emptyBoard()
    );
    expect(wall).toEqual({
      active: {
        ...active,
        orientation: 0,
        origin: { x: 6, y: 5 }
      },
      kick: { x: -1, y: 0 }
    });

    const floor = findCapsuleVirusRotation(
      { ...active, orientation: 0, origin: { x: 3, y: 15 } },
      "clockwise",
      emptyBoard()
    );
    expect(floor?.active).toMatchObject({
      orientation: 1,
      origin: { x: 3, y: 14 }
    });
    expect(floor?.kick).toEqual({ x: 0, y: -1 });
  });

  test("uses the literal later gap kick and rejects when all seven candidates block", () => {
    const gap = emptyBoard();
    gap[5]![2] = virus(0, "yellow");
    gap[5]![4] = virus(2, "yellow");
    gap[4]![2] = virus(3, "yellow");
    gap[6]![2] = virus(4, "yellow");
    const later = findCapsuleVirusRotation(active, "clockwise", gap);
    expect(later?.active).toMatchObject({
      orientation: 2,
      origin: { x: 1, y: 5 }
    });
    expect(later?.kick).toEqual({ x: -2, y: 0 });

    gap[5]![0] = virus(5, "blue");
    expect(findCapsuleVirusRotation(active, "clockwise", gap)).toBeNull();
  });
});

describe("capsule-virus simultaneous match and link mechanics", () => {
  test("returns crossing and disjoint runs once in canonical row-major order", () => {
    expect(
      findCapsuleVirusMatchUnion(crossingAndDisjointBoard()).map(cell => [
        cell.x,
        cell.y,
        cell.color
      ])
    ).toEqual([
      [2, 3, "red"],
      [2, 4, "red"],
      [1, 5, "red"],
      [2, 5, "red"],
      [3, 5, "red"],
      [4, 5, "red"],
      [2, 6, "red"],
      [0, 10, "yellow"],
      [1, 10, "yellow"],
      [2, 10, "yellow"],
      [3, 10, "yellow"]
    ]);
  });

  test("severs exactly one cleared endpoint before simultaneous removal", () => {
    const board = linkedSeverBoard();
    const matches = findCapsuleVirusMatchUnion(board);
    const severed = severCapsuleVirusLinks(board, matches);
    expect(severed.links).toEqual([
      {
        survivor: {
          id: "capsule:0:b",
          kind: "capsule",
          color: "blue",
          partnerId: null,
          x: 4,
          y: 6
        },
        clearedId: "capsule:0:a"
      }
    ]);
    const cleared = clearCapsuleVirusCells(severed.board, matches);
    expect(cleared[6]![4]).toMatchObject({
      id: "capsule:0:b",
      partnerId: null
    });
  });

  test("emits no survivor when both reciprocal halves clear", () => {
    const board = bothHalvesClearBoard();
    const matches = findCapsuleVirusMatchUnion(board);
    const severed = severCapsuleVirusLinks(board, matches);
    expect(severed.links).toEqual([]);
    expect(clearCapsuleVirusCells(severed.board, matches)[8]).toEqual(
      Array(8).fill(null)
    );
  });
});

describe("capsule-virus snapshot component gravity", () => {
  test("moves horizontal and vertical reciprocal pairs as coupled components", () => {
    const horizontal = emptyBoard();
    placeLinkedPair(horizontal, 0, [1, 5], [2, 5], ["red", "blue"]);
    const horizontalWave = applyCapsuleVirusGravityWave(horizontal);
    expect(horizontalWave.movements.map(move => [move.id, move.to])).toEqual([
      ["capsule:0:a", { x: 1, y: 6 }],
      ["capsule:0:b", { x: 2, y: 6 }]
    ]);

    const vertical = emptyBoard();
    placeLinkedPair(vertical, 0, [4, 4], [4, 5], ["yellow", "blue"]);
    const verticalWave = applyCapsuleVirusGravityWave(vertical);
    expect(verticalWave.movements.map(move => [move.id, move.to])).toEqual([
      ["capsule:0:a", { x: 4, y: 5 }],
      ["capsule:0:b", { x: 4, y: 6 }]
    ]);
  });

  test("keeps a pair coupled when either destination is blocked", () => {
    const board = emptyBoard();
    placeLinkedPair(board, 0, [1, 5], [2, 5], ["red", "yellow"]);
    board[6]![2] = virus(0, "blue");
    const wave = applyCapsuleVirusGravityWave(board);
    expect(wave.movements).toEqual([]);
    expect(wave.board[5]![1]?.partnerId).toBe("capsule:0:b");
    expect(wave.board[5]![2]?.partnerId).toBe("capsule:0:a");
  });

  test("moves severed halves independently from one pre-wave snapshot", () => {
    const board = emptyBoard();
    board[5]![1] = capsuleHalf(0, "a", "red");
    board[5]![3] = capsuleHalf(1, "b", "blue");
    board[6]![1] = virus(0, "yellow");
    const wave = applyCapsuleVirusGravityWave(board);
    expect(wave.movements).toEqual([
      {
        id: "capsule:1:b",
        color: "blue",
        partnerId: null,
        from: { x: 3, y: 5 },
        to: { x: 3, y: 6 }
      }
    ]);
    expect(wave.board[5]![1]?.id).toBe("capsule:0:a");
    expect(wave.board[6]![3]?.id).toBe("capsule:1:b");
  });

  test("emits simultaneously applied components in canonical source-row-major order", () => {
    const board = emptyBoard();
    board[8]![5] = capsuleHalf(0, "a", "red");
    board[3]![1] = capsuleHalf(1, "b", "blue");
    const wave = applyCapsuleVirusGravityWave(board);
    expect(wave.movements.map(move => [move.id, move.from, move.to])).toEqual([
      ["capsule:1:b", { x: 1, y: 3 }, { x: 1, y: 4 }],
      ["capsule:0:a", { x: 5, y: 8 }, { x: 5, y: 9 }]
    ]);
    expect(wave.board[4]![1]?.id).toBe("capsule:1:b");
    expect(wave.board[9]![5]?.id).toBe("capsule:0:a");
  });
});
