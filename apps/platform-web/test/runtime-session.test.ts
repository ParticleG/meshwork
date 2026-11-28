import { expect, test } from "bun:test";
import { rejects as assertRejects } from "node:assert/strict";
import type { JsonValue } from "@meshwork/core";
import { packNmesh, validateNmeshArchive } from "@meshwork/package-format";
import { createGameSession, type SessionRecord } from "../src/runtime/session";
import { readScene, type Input } from "../src/runtime/scene";

test("a replay advances from seed one step at a time, a save resumes, neither reissues recorded effects", async () => {
  const packed = await packNmesh({
    manifest: {
      formatVersion: 2,
      package: {
        id: "@example/records",
        version: "1.0.0",
        kind: "application"
      },
      entry: "main.js",
      dependencies: {}
    },
    files: {
      "main.js": new TextEncoder().encode("export const initial=()=>0;")
    }
  });
  const root = await validateNmeshArchive(packed.bytes);
  const records: SessionRecord[] = [];
  let requests = 0;
  const open = (record?: SessionRecord) =>
    createGameSession({
      root,
      graph: [root],
      seed: 0,
      pins: [
        {
          id: root.manifest.package.id,
          version: "1.0.0",
          digest: root.packageDigest
        }
      ],
      ...(record ? { record } : {}),
      controller: new AbortController(),
      guest: {
        async initial(seed) {
          return seed;
        },
        async update(state: JsonValue, input: Input) {
          if (input.type === "action") return -1;
          if (input.type === "effect") {
            const value = input.value as { data: number };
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
            tickMs: 500,
            ...(state === -1
              ? { effects: [{ kind: "userData.get", key: "number", id: "r" }] }
              : {})
          };
        },
        close() {}
      },
      async execute() {
        requests++;
        return { ok: true, data: 10 };
      },
      async persist(r) {
        records.push(r);
      }
    });
  const live = await open();
  await live.input({ type: "action", id: "read" });
  await live.input({ type: "tick" });
  expect(live.scene.status).toBe("state 11");
  await live.save("replay");
  await live.save("save");
  live.close();
  const replay = await open(records[0]);
  expect(replay.scene.status).toBe("state 0");
  expect(replay.length).toBe(3);
  await assertRejects(replay.input({ type: "tick" }), /not allowed/);
  for (const status of ["state -1", "state 10", "state 11"]) {
    await replay.next();
    expect(replay.scene.status).toBe(status);
  }
  replay.close();
  const save = await open(records[1]);
  expect(save.scene.status).toBe("state 11");
  await save.input({ type: "cell", x: 1, y: 0 });
  expect(save.scene.status).toBe("state 12");
  save.close();
  expect(requests).toBe(1);
  const corrupt = structuredClone(records[1]!);
  corrupt.steps[0]!.hash = "different";
  await assertRejects(open(corrupt), /Replay diverged at input 1/);

  const incomplete = structuredClone(records[0]!);
  incomplete.steps.splice(1);
  const truncatedReplay = await open(incomplete);
  await assertRejects(truncatedReplay.next(), /ends before all effect results/);

  const outOfOrder = structuredClone(records[0]!);
  const effect = outOfOrder.steps[1]!.input;
  if (effect.type !== "effect") throw new Error("Expected a recorded effect");
  effect.id = "wrong-id";
  const wrongReplay = await open(outOfOrder);
  await wrongReplay.next();
  await assertRejects(
    wrongReplay.next(),
    /Unexpected effect at record input 2/
  );
  expect(requests).toBe(1);
});

test("only bounded board geometry and literal colors may enter the host scene", () => {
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
});
