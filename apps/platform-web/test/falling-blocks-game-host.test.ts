import { describe, expect, test } from "bun:test";
import {
  command,
  createRngState,
  createSession,
  logicalTick,
  type DomainEvent,
  type Snapshot
} from "@meshwork/core";
import {
  FALLING_BLOCKS_APPROVAL,
  createHardDropCommand,
  createHoldCommand,
  createInitialFallingBlocksScheduler,
  createInitialFallingBlocksState,
  createMoveCommand,
  createSoftDropCommand,
  resolveFallingBlocksRules,
  type FallingBlocksCommand,
  type FallingBlocksEvent,
  type FallingBlocksSchedulerPayload,
  type FallingBlocksState
} from "../src/rulesets/falling-blocks-v2";
import * as legacyFalling from "../src/rulesets/falling-blocks";
import type {
  FallingBlocksRuntimeApproval as FallingBlocksApproval,
  FallingBlocksRuntimeEvent,
  FallingBlocksRuntimeState
} from "../src/rulesets/falling-blocks-runtime";
import {
  FallingBlocksGameHost,
  type FallingBlocksSession
} from "../src/features/play/falling-blocks-game-host";
import type { FallingBlocksRenderer } from "../src/renderer/pixi";

const TARGET = {} as HTMLElement;

class FakeScheduling {
  readonly callbacks = new Map<number, () => void>();
  readonly cleared: number[] = [];
  intervals = 0;

  readonly adapters = {
    setInterval: (callback: () => void, _intervalMs: number): number => {
      const handle = ++this.intervals;
      this.callbacks.set(handle, callback);
      return handle;
    },
    clearInterval: (handle: number): void => {
      this.cleared.push(handle);
      this.callbacks.delete(handle);
    }
  };

  fire(): void {
    for (const callback of this.callbacks.values()) callback();
  }
}

class Deferred {
  readonly promise: Promise<void>;
  #resolve: (() => void) | null;

  constructor() {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.promise = promise;
    this.#resolve = resolve;
  }

  release(): void {
    this.#resolve?.();
    this.#resolve = null;
  }
}

class FakeRenderer implements FallingBlocksRenderer {
  readonly snapshots: Snapshot<
    FallingBlocksRuntimeState,
    FallingBlocksSchedulerPayload
  >[] = [];
  readonly events: DomainEvent<FallingBlocksRuntimeEvent>[] = [];
  mountCalls = 0;
  suspendCalls = 0;
  resumeCalls = 0;
  disposeCalls = 0;
  resizeCalls: Array<readonly [number, number]> = [];
  throwOnSync = false;
  readonly #gate: Deferred | null;

  constructor(gate: Deferred | null = null) {
    this.#gate = gate;
  }

  async mount(_target: HTMLElement): Promise<void> {
    this.mountCalls += 1;
    await this.#gate?.promise;
  }

  syncSnapshot(
    snapshot: Snapshot<FallingBlocksRuntimeState, FallingBlocksSchedulerPayload>
  ): void {
    if (this.throwOnSync) throw new Error("presentation failed");
    this.snapshots.push(snapshot);
  }

  consumeEvents(
    events: readonly DomainEvent<FallingBlocksRuntimeEvent>[]
  ): void {
    this.events.push(...events);
  }

  resize(width: number, height: number): void {
    this.resizeCalls.push([width, height]);
  }

  suspend(): void {
    this.suspendCalls += 1;
  }

  resume(): void {
    this.resumeCalls += 1;
  }

  dispose(): void {
    this.disposeCalls += 1;
  }
}

class FakeReplayScheduling {
  readonly callbacks = new Map<number, () => void>();
  #nextHandle = 0;
  readonly adapters = {
    setTimeout: (callback: () => void, _delayMs: number): number => {
      const handle = ++this.#nextHandle;
      this.callbacks.set(handle, callback);
      return handle;
    },
    clearTimeout: (handle: number): void => {
      this.callbacks.delete(handle);
    }
  };
  fire(): void {
    const callbacks = [...this.callbacks.values()];
    this.callbacks.clear();
    for (const callback of callbacks) callback();
  }
}

function createHarness(renderers: FakeRenderer[] = [new FakeRenderer()]) {
  const scheduling = new FakeScheduling();
  const allocated: FakeRenderer[] = [];
  const host = new FallingBlocksGameHost(
    () => {
      const renderer = renderers[allocated.length];
      if (!renderer) throw new Error("Unexpected renderer allocation");
      allocated.push(renderer);
      return renderer;
    },
    { scheduling: scheduling.adapters, tickIntervalMs: 25, seed: 0x4632_4742 }
  );
  return { host, scheduling, allocated };
}

function createAdvancedFallingSession(): FallingBlocksSession {
  const session = createSession<
    FallingBlocksState,
    FallingBlocksCommand,
    FallingBlocksEvent,
    FallingBlocksSchedulerPayload
  >({
    initialState: createInitialFallingBlocksState(),
    rng: createRngState(0x5a_18),
    scheduler: createInitialFallingBlocksScheduler(),
    rules: resolveFallingBlocksRules(FALLING_BLOCKS_APPROVAL)
  });
  session.transition(logicalTick(0, 1));
  session.transition(command(1, createMoveCommand(-1)));
  return session;
}

describe("FallingBlocksGameHost", () => {
  test("launch is approval-bound and sequences ticks and commands deterministically", async () => {
    const renderer = new FakeRenderer();
    const scheduling = new FakeScheduling();
    const approvals: FallingBlocksApproval[] = [];
    const host = new FallingBlocksGameHost(() => renderer, {
      scheduling: scheduling.adapters,
      seed: 0x1234,
      resolveRules: approval => {
        approvals.push(approval);
        if (
          approval.implementationId !== FALLING_BLOCKS_APPROVAL.implementationId
        )
          throw new Error("Expected enhanced approval");
        return resolveFallingBlocksRules(approval);
      }
    });

    await host.start(TARGET);
    scheduling.fire();
    expect(host.submitCommand(createMoveCommand(-1))).toBe(true);
    scheduling.fire();

    expect(approvals).toEqual([FALLING_BLOCKS_APPROVAL]);
    expect(host.currentTranscript?.records.map(record => record.input)).toEqual(
      [
        { kind: "tick", sequence: 0, tick: 1 },
        { kind: "command", sequence: 1, command: createMoveCommand(-1) },
        { kind: "tick", sequence: 2, tick: 2 }
      ]
    );
    expect(host.currentSnapshot?.logicalTick).toBe(2);
    expect(renderer.snapshots.at(-1)?.hash).toBe(host.currentSnapshot?.hash);
    expect(Object.isFrozen(host.view)).toBe(true);
  });

  test("publishes authoritative preview and one Hold per lock", async () => {
    const { host, scheduling } = createHarness();
    await host.start(TARGET);
    scheduling.fire();
    const before = host.currentSnapshot!.state;
    if (before.schemaVersion !== 2)
      throw new Error("Expected current Falling rules");
    expect(host.view.nextPieces).toEqual(before.next);
    expect(host.view.canHold).toBe(true);
    expect(host.submitCommand(createHoldCommand())).toBe(true);
    expect(host.view.heldPiece).toBe(before.active!.piece);
    expect(host.view.canHold).toBe(false);
    expect(host.currentSnapshot?.state.active?.piece).toBe(before.next[0]);
    expect(host.submitCommand(createHoldCommand())).toBe(false);
    expect(host.submitCommand(createHardDropCommand())).toBe(true);
    expect(host.view.canHold).toBe(true);
    host.dispose();
  });

  test("retains the actual legacy implementation for exact v1 sessions", async () => {
    const renderer = new FakeRenderer();
    const scheduling = new FakeScheduling();
    const host = new FallingBlocksGameHost(() => renderer, {
      approval: legacyFalling.FALLING_BLOCKS_APPROVAL,
      scheduling: scheduling.adapters
    });
    await host.start(TARGET);
    scheduling.fire();
    expect(host.currentSnapshot?.state.schemaVersion).toBe(1);
    expect(host.view.rulesVersion).toBe(1);
    expect(host.view.nextPieces).toEqual([]);
    expect(host.view.canHold).toBe(false);
    expect(host.submitCommand(legacyFalling.createMoveCommand(-1))).toBe(true);
    expect(host.submitCommand(createHoldCommand())).toBe(false);
    host.dispose();
  });

  test("plays verified inputs read-only without native cadence and remounts on replay restart", async () => {
    const recorded = createAdvancedFallingSession();
    const transcript = recorded.transcript();
    const nativeScheduling = new FakeScheduling();
    const replayScheduling = new FakeReplayScheduling();
    const renderers: FakeRenderer[] = [];
    const host = new FallingBlocksGameHost(
      () => {
        const renderer = new FakeRenderer();
        renderers.push(renderer);
        return renderer;
      },
      {
        scheduling: nativeScheduling.adapters,
        replayScheduling: replayScheduling.adapters,
        replay: {
          createSession: () =>
            createSession({
              initialState: createInitialFallingBlocksState(),
              rng: createRngState(0x5a_18),
              scheduler: createInitialFallingBlocksScheduler(),
              rules: resolveFallingBlocksRules(FALLING_BLOCKS_APPROVAL)
            }),
          transcript
        }
      }
    );
    await host.start(TARGET);
    expect(host.currentSnapshot).toEqual(transcript.initialSnapshot);
    expect(nativeScheduling.intervals).toBe(0);
    expect(host.submitCommand(createMoveCommand(-1))).toBe(false);
    replayScheduling.fire();
    expect(host.currentSnapshot?.revision).toBe(1);
    host.replayPlayback?.pause();
    expect(replayScheduling.callbacks.size).toBe(0);
    expect(host.submitCommand(createHoldCommand())).toBe(false);
    host.replayPlayback?.play();
    host.suspend("visibility");
    expect(replayScheduling.callbacks.size).toBe(0);
    host.resume("visibility");
    replayScheduling.fire();
    expect(host.currentSnapshot).toEqual(transcript.finalSnapshot);
    expect(host.replayPlayback?.view.status).toBe("completed");
    expect(host.submitCommand(createHardDropCommand())).toBe(false);
    host.replayPlayback?.restart();
    await host.start(TARGET);
    expect(host.currentSnapshot).toEqual(transcript.initialSnapshot);
    expect(renderers[0]?.disposeCalls).toBe(1);
    expect(nativeScheduling.intervals).toBe(0);
    host.dispose();
    expect(replayScheduling.callbacks.size).toBe(0);
  });

  test("mounts the supplied transcript and continues at its next logical tick", async () => {
    const restored = createAdvancedFallingSession();
    const headless = createAdvancedFallingSession();
    const restoredSnapshot = restored.snapshot();
    const restoredTranscript = restored.transcript();
    const renderer = new FakeRenderer();
    const scheduling = new FakeScheduling();
    const host = new FallingBlocksGameHost(() => renderer, {
      initialSession: restored,
      scheduling: scheduling.adapters,
      tickIntervalMs: 25,
      seed: 0xffff
    });

    await host.start(TARGET);

    expect(host.currentSnapshot).toEqual(restoredSnapshot);
    expect(host.currentTranscript).toEqual(restoredTranscript);
    expect(renderer.snapshots).toEqual([restoredSnapshot]);
    expect(host.view.logicalTick).toBe(restoredSnapshot.logicalTick);

    const headlessBefore = headless.snapshot();
    headless.transition(
      logicalTick(headlessBefore.nextSequence, headlessBefore.logicalTick + 1)
    );
    scheduling.fire();

    expect(host.currentSnapshot?.logicalTick).toBe(
      restoredSnapshot.logicalTick + 1
    );
    expect(host.currentSnapshot?.hash).toBe(headless.snapshot().hash);
    expect(host.currentTranscript?.records).toHaveLength(
      restoredTranscript.records.length + 1
    );
  });

  test("start-suspended replay stays byte-identical before and after its first mounted frame", async () => {
    const restored = createAdvancedFallingSession();
    const expectedSnapshot = JSON.stringify(restored.snapshot());
    const expectedTranscript = JSON.stringify(restored.transcript());
    const gate = new Deferred();
    const renderer = new FakeRenderer(gate);
    const scheduling = new FakeScheduling();
    const host = new FallingBlocksGameHost(() => renderer, {
      initialSession: restored,
      startSuspended: true,
      scheduling: scheduling.adapters,
      tickIntervalMs: 25
    });

    const mounting = host.start(TARGET);
    expect(host.view.lifecycle).toBe("suspended");
    expect(scheduling.callbacks.size).toBe(0);
    scheduling.fire();
    expect(JSON.stringify(host.currentSnapshot)).toBe(expectedSnapshot);
    expect(JSON.stringify(host.currentTranscript)).toBe(expectedTranscript);
    expect(host.submitCommand(createMoveCommand(-1))).toBe(false);

    gate.release();
    await mounting;
    expect(renderer.snapshots).toEqual([restored.snapshot()]);
    expect(renderer.suspendCalls).toBe(1);
    scheduling.fire();
    expect(JSON.stringify(host.currentSnapshot)).toBe(expectedSnapshot);
    expect(JSON.stringify(host.currentTranscript)).toBe(expectedTranscript);
    expect(scheduling.callbacks.size).toBe(0);
  });

  test("unsuspended launch keeps cadence active while mount is pending and after mount", async () => {
    const gate = new Deferred();
    const renderer = new FakeRenderer(gate);
    const scheduling = new FakeScheduling();
    const host = new FallingBlocksGameHost(() => renderer, {
      scheduling: scheduling.adapters,
      tickIntervalMs: 25
    });

    const mounting = host.start(TARGET);
    expect(scheduling.callbacks.size).toBe(1);
    scheduling.fire();
    expect(host.currentSnapshot?.logicalTick).toBe(1);

    gate.release();
    await mounting;
    expect(renderer.snapshots.at(-1)?.logicalTick).toBe(1);
    scheduling.fire();
    expect(host.currentSnapshot?.logicalTick).toBe(2);
  });

  test("renderer failure and remount preserve a restored session, while restart is fresh", async () => {
    const restored = createAdvancedFallingSession();
    const failed = new FakeRenderer();
    failed.throwOnSync = true;
    const replacement = new FakeRenderer();
    const restarted = new FakeRenderer();
    const renderers = [failed, replacement, restarted];
    const scheduling = new FakeScheduling();
    const host = new FallingBlocksGameHost(
      () => {
        const renderer = renderers.shift();
        if (!renderer) throw new Error("Unexpected renderer allocation");
        return renderer;
      },
      {
        initialSession: restored,
        scheduling: scheduling.adapters,
        tickIntervalMs: 25
      }
    );

    await host.start(TARGET);
    const restoredSnapshot = restored.snapshot();
    const restoredTranscript = restored.transcript();
    expect(host.view.error).toBe("presentation failed");

    await host.start(TARGET);
    expect(host.currentSnapshot).toEqual(restoredSnapshot);
    expect(host.currentTranscript).toEqual(restoredTranscript);
    expect(replacement.snapshots).toEqual([restoredSnapshot]);
    expect(scheduling.intervals).toBe(1);

    await host.restart();
    expect(host.currentSnapshot).toMatchObject({
      revision: 0,
      logicalTick: 0,
      nextSequence: 0
    });
    expect(host.currentTranscript?.records).toEqual([]);
    const restartedSnapshot = host.currentSnapshot;
    if (!restartedSnapshot)
      throw new Error("Restart must create an authoritative snapshot");
    expect(restarted.snapshots.at(-1)).toEqual(restartedSnapshot);
    expect(scheduling.intervals).toBe(2);
    expect(scheduling.cleared).toEqual([1]);
  });

  test("composed suspension pauses one driver and restores it only after every reason", async () => {
    const renderer = new FakeRenderer();
    const { host, scheduling } = createHarness([renderer]);
    await host.start(TARGET);

    host.suspend("visibility");
    host.suspend("user");
    scheduling.fire();
    expect(host.currentSnapshot?.logicalTick).toBe(0);
    expect(renderer.suspendCalls).toBe(1);
    expect(scheduling.callbacks.size).toBe(0);

    host.resume("visibility");
    expect(host.view.lifecycle).toBe("suspended");
    expect(scheduling.callbacks.size).toBe(0);
    host.resume("user");
    expect(host.view.lifecycle).toBe("running");
    expect(renderer.resumeCalls).toBe(1);
    expect(scheduling.callbacks.size).toBe(1);

    scheduling.fire();
    expect(host.currentSnapshot?.logicalTick).toBe(1);
  });

  test("restart retains constructor replay suspension and runtime user suspension", async () => {
    const renderers = [new FakeRenderer(), new FakeRenderer()];
    const scheduling = new FakeScheduling();
    const host = new FallingBlocksGameHost(
      () => {
        const renderer = renderers.shift();
        if (!renderer) throw new Error("Unexpected renderer allocation");
        return renderer;
      },
      {
        startSuspended: true,
        scheduling: scheduling.adapters,
        tickIntervalMs: 25
      }
    );
    await host.start(TARGET);
    host.suspend("user");

    await host.restart();
    expect(host.view.lifecycle).toBe("suspended");
    expect(scheduling.callbacks.size).toBe(0);
    scheduling.fire();
    expect(host.currentSnapshot?.logicalTick).toBe(0);
    host.resume("user");
    expect(host.view.lifecycle).toBe("suspended");
    expect(scheduling.callbacks.size).toBe(0);
  });

  test("renderer-only remount rejects stale ownership while controlled ticks continue", async () => {
    const first = new FakeRenderer();
    const gate = new Deferred();
    const second = new FakeRenderer(gate);
    const { host, scheduling } = createHarness([first, second]);
    await host.start(TARGET);
    scheduling.fire();
    const remount = host.start(TARGET);

    expect(first.disposeCalls).toBe(1);
    expect(scheduling.callbacks.size).toBe(1);
    scheduling.fire();
    expect(host.currentSnapshot?.logicalTick).toBe(2);
    gate.release();
    await remount;

    expect(second.snapshots).toHaveLength(1);
    expect(second.snapshots[0]?.logicalTick).toBe(2);
    expect(scheduling.intervals).toBe(1);
  });

  test("restart replaces authority without duplicate tick or renderer ownership", async () => {
    const first = new FakeRenderer();
    const second = new FakeRenderer();
    const { host, scheduling } = createHarness([first, second]);
    await host.start(TARGET);
    scheduling.fire();
    host.submitCommand(createSoftDropCommand());
    await host.restart();

    expect(first.disposeCalls).toBe(1);
    expect(host.currentSnapshot).toMatchObject({ logicalTick: 0, revision: 0 });
    expect(host.currentTranscript?.records).toHaveLength(0);
    expect(scheduling.callbacks.size).toBe(1);
    expect(scheduling.intervals).toBe(2);
    expect(scheduling.cleared).toEqual([1]);
    expect(second.mountCalls).toBe(1);
  });

  test("subscriber and presentation failures cannot stop authoritative input", async () => {
    const failed = new FakeRenderer();
    failed.throwOnSync = true;
    const replacement = new FakeRenderer();
    const { host, scheduling } = createHarness([failed, replacement]);
    let failingCalls = 0;
    const healthyTicks: number[] = [];
    host.subscribe(view => {
      failingCalls += 1;
      if (view.logicalTick === 1) throw new Error("subscriber failed");
    });
    host.subscribe(view => healthyTicks.push(view.logicalTick));

    await host.start(TARGET);
    expect(host.view.error).toBe("presentation failed");
    expect(failed.disposeCalls).toBe(1);
    scheduling.fire();
    scheduling.fire();
    expect(host.currentSnapshot?.logicalTick).toBe(2);
    expect(healthyTicks.at(-1)).toBe(2);
    expect(failingCalls).toBe(5);

    await host.start(TARGET);
    expect(host.view.error).toBeNull();
    expect(replacement.snapshots.at(-1)?.logicalTick).toBe(2);
    expect(scheduling.callbacks.size).toBe(1);
  });

  test("terminal state stops cadence before another logical tick can be requested", async () => {
    const { host, scheduling } = createHarness();
    await host.start(TARGET);
    scheduling.fire();

    for (
      let drops = 0;
      host.view.status === "playing" && drops < 100;
      drops += 1
    ) {
      host.submitCommand(createHardDropCommand());
    }

    expect(host.view.status).toBe("game-over");
    expect(scheduling.callbacks.size).toBe(0);
    const terminalTick = host.currentSnapshot?.logicalTick;
    scheduling.fire();
    expect(host.currentSnapshot?.logicalTick).toBe(terminalTick);
    expect(host.submitCommand(createHardDropCommand())).toBe(false);
  });

  test("dispose releases all ownership exactly once and is terminal", async () => {
    const renderer = new FakeRenderer();
    const { host, scheduling } = createHarness([renderer]);
    await host.start(TARGET);
    let calls = 0;
    const unsubscribe = host.subscribe(() => {
      calls += 1;
    });
    const beforeDispose = calls;

    host.dispose();
    host.dispose();
    unsubscribe();
    scheduling.fire();

    expect(renderer.disposeCalls).toBe(1);
    expect(scheduling.callbacks.size).toBe(0);
    expect(scheduling.cleared).toEqual([1]);
    expect(host.currentSnapshot).toBeNull();
    expect(host.currentTranscript).toBeNull();
    expect(host.view.lifecycle).toBe("disposed");
    expect(calls).toBe(beforeDispose);
    expect(() => host.submitCommand(createMoveCommand(1))).not.toThrow();
    let startError: unknown;
    try {
      await host.start(TARGET);
    } catch (error) {
      startError = error;
    }
    expect(startError).toBeInstanceOf(Error);
    expect(startError).toHaveProperty(
      "message",
      "Falling-blocks host is disposed"
    );
  });
  test("atomically swaps presentation without changing session or cadence", async () => {
    const prior = new FakeRenderer();
    const candidate = new FakeRenderer();
    const { host, scheduling } = createHarness([prior]);
    await host.start(TARGET);
    scheduling.fire();
    host.submitCommand(createMoveCommand(-1));
    const snapshot = JSON.stringify(host.currentSnapshot);
    const transcript = JSON.stringify(host.currentTranscript);
    const callbacks = scheduling.callbacks.size;

    await host.replaceRendererFactory(() => candidate);

    expect(JSON.stringify(host.currentSnapshot)).toBe(snapshot);
    expect(JSON.stringify(host.currentTranscript)).toBe(transcript);
    expect(scheduling.callbacks.size).toBe(callbacks);
    expect(prior.disposeCalls).toBe(1);
    expect(candidate.disposeCalls).toBe(0);
    const replacementSnapshot = host.currentSnapshot;
    if (!replacementSnapshot)
      throw new Error("Renderer replacement requires an active snapshot");
    expect(candidate.snapshots.at(-1)).toEqual(replacementSnapshot);
    expect(candidate.events).toHaveLength(0);
  });

  test("synchronizes a delayed replacement to the latest authoritative snapshot", async () => {
    const gate = new Deferred();
    const prior = new FakeRenderer();
    const candidate = new FakeRenderer(gate);
    const { host, scheduling } = createHarness([prior]);
    await host.start(TARGET);
    const swap = host.replaceRendererFactory(() => candidate);
    await Promise.resolve();

    scheduling.fire();
    expect(host.submitCommand(createSoftDropCommand())).toBe(true);
    expect(prior.disposeCalls).toBe(0);
    const latest = JSON.stringify(host.currentSnapshot);
    const transcript = JSON.stringify(host.currentTranscript);

    gate.release();
    await swap;
    expect(JSON.stringify(candidate.snapshots.at(-1))).toBe(latest);
    expect(JSON.stringify(host.currentTranscript)).toBe(transcript);
    expect(prior.disposeCalls).toBe(1);
  });

  test("rolls back a candidate sync failure and preserves prior presentation", async () => {
    const prior = new FakeRenderer();
    const candidate = new FakeRenderer();
    candidate.throwOnSync = true;
    const { host, scheduling } = createHarness([prior]);
    await host.start(TARGET);
    const snapshot = JSON.stringify(host.currentSnapshot);
    const transcript = JSON.stringify(host.currentTranscript);

    expect(host.replaceRendererFactory(() => candidate)).rejects.toThrow(
      "presentation failed"
    );
    expect(JSON.stringify(host.currentSnapshot)).toBe(snapshot);
    expect(JSON.stringify(host.currentTranscript)).toBe(transcript);
    expect(prior.disposeCalls).toBe(0);
    expect(candidate.disposeCalls).toBe(1);

    scheduling.fire();
    const currentSnapshot = host.currentSnapshot;
    if (!currentSnapshot)
      throw new Error("Controlled ticks require an active snapshot");
    expect(prior.snapshots.at(-1)).toEqual(currentSnapshot);
  });

  test("dispose during delayed swap revokes and disposes the candidate exactly once", async () => {
    const gate = new Deferred();
    const prior = new FakeRenderer();
    const candidate = new FakeRenderer(gate);
    const { host, scheduling } = createHarness([prior]);
    await host.start(TARGET);
    const swap = host.replaceRendererFactory(() => candidate);
    await Promise.resolve();
    const transcript = JSON.stringify(host.currentTranscript);

    host.dispose();
    gate.release();
    expect(swap).rejects.toThrow("lost host ownership");
    scheduling.fire();
    expect(host.view.lifecycle).toBe("disposed");
    expect(host.currentSnapshot).toBeNull();
    expect(host.currentTranscript).toBeNull();
    expect(prior.disposeCalls).toBe(1);
    expect(candidate.disposeCalls).toBe(1);
    expect(transcript).not.toBe("null");
  });
});
