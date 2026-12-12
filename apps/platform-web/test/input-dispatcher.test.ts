import { describe, expect, test } from "bun:test";
import { rejects as assertRejects } from "node:assert/strict";
import {
  createDispatcher,
  MAX_QUEUED_INPUTS,
  type DispatcherOptions
} from "../src/input/dispatcher";
import type { Input } from "../src/runtime/scene";

type QueuedInput = Exclude<Input, { type: "effect" }>;

const press = (id: string, at: number): QueuedInput => ({
  type: "press",
  id,
  at
});
const release = (id: string, at: number): QueuedInput => ({
  type: "release",
  id,
  at
});
const tick = (at: number): QueuedInput => ({ type: "tick", at });
const cell = (at: number): QueuedInput => ({ type: "cell", x: 0, y: 0, at });
const settings = (at: number): QueuedInput => ({
  type: "settings",
  at,
  changes: { "@meshwork/demo@1.0.0": { ghost: false } }
});

/** Every delivery stays in flight until the test settles it. */
function harness(options: Partial<DispatcherOptions<QueuedInput>> = {}) {
  const delivered: QueuedInput[] = [];
  const replies: PromiseWithResolvers<boolean>[] = [];
  const errors: unknown[] = [];
  const waiters: { count: number; resolve: () => void }[] = [];
  const dispatcher = createDispatcher<QueuedInput>({
    deliver(input) {
      delivered.push(input);
      for (const waiter of waiters)
        if (delivered.length >= waiter.count) waiter.resolve();
      const reply = Promise.withResolvers<boolean>();
      replies.push(reply);
      return reply.promise;
    },
    onError: error => errors.push(error),
    ...options
  });
  /**
   * Settles the delivery in flight; `animates` reports a scene with frames. The dispatcher reacted
   * to the reply before this resolves, since its handler was attached first.
   */
  async function settle(animates = false): Promise<void> {
    const reply = replies.shift();
    if (!reply) throw new Error("No delivery is in flight");
    reply.resolve(animates);
    await reply.promise;
  }
  /** Resolves once `count` inputs have been delivered. */
  function until(count: number): Promise<void> {
    const waiter = { count, ...Promise.withResolvers<void>() };
    if (delivered.length >= count) waiter.resolve();
    else waiters.push(waiter);
    return waiter.promise;
  }
  return { dispatcher, delivered, replies, errors, settle, until };
}

describe("input dispatcher", () => {
  test("delivers at once when idle and in strict FIFO order while busy", async () => {
    const { dispatcher, delivered, settle } = harness();
    expect(dispatcher.push(press("left", 1))).toBe(true);
    expect(delivered).toEqual([press("left", 1)]);
    for (const input of [cell(2), tick(3), release("left", 4), settings(5)])
      expect(dispatcher.push(input)).toBe(true);
    expect(delivered).toHaveLength(1);
    expect(dispatcher.pending).toBe(4);
    for (let step = 0; step < 5; step++) await settle();
    expect(delivered).toEqual([
      press("left", 1),
      cell(2),
      tick(3),
      release("left", 4),
      settings(5)
    ]);
    expect(dispatcher.pending).toBe(0);
  });

  test("while frames play, new presses, cells and settings drop; releases and ticks wait", async () => {
    const { dispatcher, delivered, settle } = harness();
    dispatcher.push(press("left", 1));
    await settle(true);
    expect(dispatcher.push(press("right", 2))).toBe(false);
    expect(dispatcher.push(cell(3))).toBe(false);
    expect(dispatcher.push(settings(4))).toBe(false);
    expect(dispatcher.push(release("left", 5))).toBe(true);
    expect(dispatcher.push(tick(6))).toBe(true);
    expect(dispatcher.push(release("right", 7))).toBe(false);
    expect(delivered).toEqual([press("left", 1)]);
    dispatcher.setAnimating(true);
    expect(delivered).toHaveLength(1);
    dispatcher.setAnimating(false);
    expect(delivered.at(-1)).toEqual(release("left", 5));
    await settle();
    expect(delivered.at(-1)).toEqual(tick(6));
    await settle();
    expect(dispatcher.push(press("right", 8))).toBe(true);
    expect(delivered.at(-1)).toEqual(press("right", 8));
  });

  test("a paused game can save without advancing a queued wake or losing a release", async () => {
    const { dispatcher, delivered, settle, until } = harness();
    dispatcher.push(press("drop", 10));
    await settle(true);
    dispatcher.push(tick(20));
    dispatcher.setPaused(true);
    expect(dispatcher.push(release("drop", 21))).toBe(true);
    expect(dispatcher.push(press("left", 21))).toBe(false);
    const saved = await dispatcher.run(async () => delivered.slice());
    expect(saved).toEqual([press("drop", 10)]);
    dispatcher.setAnimating(false);
    expect(delivered).toEqual(saved);
    dispatcher.setPaused(false);
    await until(2);
    expect(delivered.at(-1)).toEqual(tick(20));
    await settle();
    expect(delivered.at(-1)).toEqual(release("drop", 21));
  });

  test("resuming does not skip the rest of a paused animation", async () => {
    const { dispatcher, delivered, settle } = harness();
    dispatcher.push(cell(10));
    dispatcher.push(tick(15));
    dispatcher.setPaused(true);
    await settle(true);
    dispatcher.setPaused(false);
    expect(delivered).toEqual([cell(10)]);
    dispatcher.setAnimating(false);
    expect(delivered).toEqual([cell(10), tick(15)]);
  });

  test("inputs accepted before frames started wait for the animation instead of dropping", async () => {
    const { dispatcher, delivered, settle } = harness();
    dispatcher.push(press("drop", 1));
    expect(dispatcher.push(press("left", 2))).toBe(true);
    expect(dispatcher.push(cell(3))).toBe(true);
    await settle(true);
    expect(delivered).toEqual([press("drop", 1)]);
    expect(dispatcher.pending).toBe(2);
    dispatcher.setAnimating(false);
    expect(delivered.at(-1)).toEqual(press("left", 2));
    await settle();
    expect(delivered.at(-1)).toEqual(cell(3));
  });

  test("a release follows its press: orphans drop on arrival or when the press drops", async () => {
    const { dispatcher, delivered, settle } = harness({
      accepts: input => !(input.type === "press" && input.id === "gone")
    });
    expect(dispatcher.push(release("never", 1))).toBe(false);
    dispatcher.push(tick(2));
    for (const input of [
      press("gone", 3),
      release("gone", 4),
      press("kept", 5),
      release("kept", 6)
    ])
      expect(dispatcher.push(input)).toBe(true);
    await settle();
    expect(delivered).toEqual([tick(2), press("kept", 5)]);
    await settle();
    expect(delivered.at(-1)).toEqual(release("kept", 6));
    expect(dispatcher.pending).toBe(0);
    expect(dispatcher.push(release("kept", 7))).toBe(false);
  });

  test("the queue holds 64 inputs; releases still enter past the bound", async () => {
    const { dispatcher, delivered, settle } = harness();
    dispatcher.push(press("held", 0));
    for (let index = 1; index <= MAX_QUEUED_INPUTS; index++)
      expect(dispatcher.push(press(`p${index}`, index))).toBe(true);
    expect(dispatcher.pending).toBe(MAX_QUEUED_INPUTS);
    expect(dispatcher.push(press("late", 65))).toBe(false);
    expect(dispatcher.push(cell(65))).toBe(false);
    expect(dispatcher.push(tick(65))).toBe(false);
    expect(dispatcher.push(settings(65))).toBe(false);
    expect(dispatcher.push(release("late", 66))).toBe(false);
    expect(dispatcher.push(release("held", 66))).toBe(true);
    expect(dispatcher.push(release("p1", 67))).toBe(true);
    expect(dispatcher.pending).toBe(MAX_QUEUED_INPUTS + 2);
    while (delivered.length < MAX_QUEUED_INPUTS + 3) await settle();
    expect(delivered.slice(-2)).toEqual([
      release("held", 66),
      release("p1", 67)
    ]);
    const times = delivered.map(({ at }) => at);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  test("waiting ticks coalesce into one", async () => {
    const { dispatcher, delivered, settle } = harness();
    dispatcher.push(press("left", 1));
    expect(dispatcher.push(tick(2))).toBe(true);
    expect(dispatcher.push(tick(3))).toBe(false);
    await settle();
    expect(delivered.at(-1)).toEqual(tick(2));
    expect(dispatcher.push(tick(4))).toBe(true);
    expect(dispatcher.push(tick(5))).toBe(false);
    await settle();
    expect(delivered).toEqual([press("left", 1), tick(2), tick(4)]);
  });

  test("waiting inputs are re-checked right before delivery; releases never are", async () => {
    let wakeAt = 10;
    let offered = true;
    const { dispatcher, delivered, settle } = harness({
      accepts: input =>
        input.type === "tick"
          ? input.at >= wakeAt
          : input.type !== "press" || offered
    });
    dispatcher.push(press("left", 1));
    dispatcher.push(tick(12));
    wakeAt = 20;
    await settle();
    expect(delivered).toEqual([press("left", 1)]);
    offered = false;
    expect(dispatcher.push(release("left", 21))).toBe(true);
    expect(delivered.at(-1)).toEqual(release("left", 21));
    await settle();
    expect(dispatcher.push(press("left", 22))).toBe(true);
    expect(dispatcher.push(release("left", 23))).toBe(false);
    expect(dispatcher.push(tick(24))).toBe(true);
    expect(delivered.at(-1)).toEqual(tick(24));
  });

  test("a press of an action that is still pressed drops at delivery", async () => {
    const { dispatcher, delivered, settle } = harness();
    dispatcher.push(press("left", 1));
    expect(dispatcher.push(press("left", 2))).toBe(true);
    await settle();
    expect(delivered).toEqual([press("left", 1)]);
    expect(dispatcher.push(release("left", 3))).toBe(true);
    expect(delivered.at(-1)).toEqual(release("left", 3));
  });
});

describe("input dispatcher operations and failures", () => {
  test("operations run in FIFO order with inputs and their failures stay local", async () => {
    const { dispatcher, delivered, settle, until } = harness();
    const order: string[] = [];
    dispatcher.push(press("left", 1));
    const saved = dispatcher.run(async () => {
      order.push(`save after ${delivered.length}`);
      return "saved";
    });
    dispatcher.push(release("left", 2));
    expect(order).toEqual([]);
    await settle();
    expect(order).toEqual(["save after 1"]);
    expect(await saved).toBe("saved");
    await until(2);
    expect(delivered.at(-1)).toEqual(release("left", 2));

    const broken = dispatcher.run(() => Promise.reject(new Error("disk full")));
    await settle();
    await assertRejects(broken, /disk full/);
    await assertRejects(
      dispatcher.run(() => {
        throw new Error("sync failure");
      }),
      /sync failure/
    );
    expect(dispatcher.failed).toBe(false);
    expect(dispatcher.push(tick(3))).toBe(true);
    await until(3);
    expect(delivered.at(-1)).toEqual(tick(3));
  });

  test("inputs wait for a running operation, which may run while frames play", async () => {
    const { dispatcher, delivered, until } = harness();
    dispatcher.setAnimating(true);
    expect(await dispatcher.run(async () => "during frames")).toBe(
      "during frames"
    );
    dispatcher.setAnimating(false);
    const gate = Promise.withResolvers<void>();
    const saving = dispatcher.run(() => gate.promise);
    expect(dispatcher.push(press("left", 1))).toBe(true);
    expect(delivered).toEqual([]);
    gate.resolve();
    await saving;
    await until(1);
    expect(delivered).toEqual([press("left", 1)]);
  });

  test("a failed delivery drops everything and refuses further work", async () => {
    const { dispatcher, delivered, replies, errors } = harness();
    dispatcher.push(press("left", 1));
    dispatcher.push(release("left", 2));
    const saving = dispatcher.run(async () => "saved");
    const failure = new Error("guest crashed");
    replies.shift()?.reject(failure);
    await assertRejects(saving, /guest crashed/);
    expect(errors).toEqual([failure]);
    expect(dispatcher.failed).toBe(true);
    expect(dispatcher.pending).toBe(0);
    expect(dispatcher.push(release("left", 3))).toBe(false);
    expect(dispatcher.push(tick(4))).toBe(false);
    await assertRejects(
      dispatcher.run(async () => 1),
      /guest crashed/
    );
    expect(delivered).toEqual([press("left", 1)]);
    expect(errors).toHaveLength(1);
  });

  test("synchronous throws from deliver or accepts fail the dispatcher", () => {
    const closed = new Error("bridge closed");
    const thrown = harness({
      deliver() {
        throw closed;
      }
    });
    expect(thrown.dispatcher.push(press("left", 1))).toBe(true);
    expect(thrown.dispatcher.failed).toBe(true);
    expect(thrown.errors).toEqual([closed]);

    const missing = new Error("no scene");
    const checked = harness({
      accepts() {
        throw missing;
      }
    });
    checked.dispatcher.push(tick(1));
    expect(checked.delivered).toEqual([]);
    expect(checked.dispatcher.failed).toBe(true);
    expect(checked.errors).toEqual([missing]);
  });

  test("dispose drops waiting inputs, rejects waiting operations and ignores late results", async () => {
    const { dispatcher, delivered, replies, errors } = harness();
    dispatcher.push(press("left", 1));
    dispatcher.push(cell(2));
    const saving = dispatcher.run(async () => "saved");
    dispatcher.dispose();
    await assertRejects(saving, /closed/);
    expect(dispatcher.pending).toBe(0);
    expect(dispatcher.push(release("left", 3))).toBe(false);
    await assertRejects(
      dispatcher.run(async () => 1),
      /closed/
    );
    const late = replies.shift()!;
    late.reject(new Error("late"));
    await late.promise.catch(() => undefined);
    expect(errors).toEqual([]);
    expect(dispatcher.failed).toBe(false);
    expect(delivered).toEqual([press("left", 1)]);
    dispatcher.dispose();
  });
});
