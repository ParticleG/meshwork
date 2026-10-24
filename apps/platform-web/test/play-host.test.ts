import { describe, expect, test } from "bun:test";
import {
  command,
  createRngState,
  createSession,
  type DomainEvent,
  type Snapshot
} from "@meshwork/core";
import {
  DISK_FLIPPING_APPROVAL,
  createInitialDiskFlippingState,
  createPlacementCommand,
  listLegalMoves,
  resolveDiskFlippingRules,
  type DiskFlippingCommand,
  type DiskFlippingEvent,
  type DiskFlippingState
} from "../src/rulesets/disk-flipping";
import {
  DiskFlippingGameHost,
  type DiskFlippingSession
} from "../src/features/play/game-host";
import type {
  BoardCoordinate,
  DiskFlippingRenderer,
  DiskFlippingRendererCallbacks
} from "../src/renderer/pixi/types";
import { withReplayClock } from "./replay-clock";

const TARGET = {} as HTMLElement;

type PresentationMode =
  | "immediate"
  | "delayed"
  | "skipped"
  | "consume-throw"
  | "sync-throw";

class Deferred {
  readonly promise: Promise<void>;
  #resolvePromise: (() => void) | null;

  constructor() {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.promise = promise;
    this.#resolvePromise = resolve;
  }

  resolve(): void {
    this.#resolvePromise?.();
    this.#resolvePromise = null;
  }
}

class FakeRenderer implements DiskFlippingRenderer {
  readonly snapshots: Snapshot<DiskFlippingState>[] = [];
  readonly presentedEvents: DomainEvent<DiskFlippingEvent>[] = [];
  mountCalls = 0;
  disposeCalls = 0;
  suspendCalls = 0;
  resumeCalls = 0;
  callbacks: DiskFlippingRendererCallbacks | null = null;
  readonly #presentation: PresentationMode;
  readonly #mountGate: Deferred | null;
  #disposed = false;

  constructor(
    presentation: PresentationMode = "immediate",
    mountGate: Deferred | null = null
  ) {
    this.#presentation = presentation;
    this.#mountGate = mountGate;
  }

  async mount(
    _target: HTMLElement,
    callbacks: DiskFlippingRendererCallbacks
  ): Promise<void> {
    this.mountCalls += 1;
    this.callbacks = callbacks;
    await this.#mountGate?.promise;
  }

  syncSnapshot(snapshot: Snapshot<DiskFlippingState>): void {
    if (this.#presentation === "sync-throw" && this.snapshots.length > 0)
      throw new Error("snapshot presentation failed");
    if (!this.#disposed) this.snapshots.push(snapshot);
  }

  consumeEvents(events: readonly DomainEvent<DiskFlippingEvent>[]): void {
    if (this.#presentation === "consume-throw")
      throw new Error("event presentation failed");
    if (this.#presentation === "skipped") return;
    if (this.#presentation === "delayed") {
      queueMicrotask(() => {
        if (!this.#disposed) this.presentedEvents.push(...events);
      });
      return;
    }
    this.presentedEvents.push(...events);
  }

  resize(): void {}

  suspend(): void {
    this.suspendCalls += 1;
  }

  resume(): void {
    this.resumeCalls += 1;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.disposeCalls += 1;
  }

  fire(coordinate: BoardCoordinate): void {
    this.callbacks?.onCell(coordinate);
  }
}

async function settleInput(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function createAdvancedDiskSession(): DiskFlippingSession {
  const session = createSession<
    DiskFlippingState,
    DiskFlippingCommand,
    DiskFlippingEvent
  >({
    initialState: createInitialDiskFlippingState(),
    rng: createRngState(0x5a_17),
    rules: resolveDiskFlippingRules(DISK_FLIPPING_APPROVAL)
  });
  for (let index = 0; index < 2; index += 1) {
    const snapshot = session.snapshot();
    const move = listLegalMoves(snapshot.state)[0];
    const player = snapshot.state.activePlayer;
    if (!move || !player)
      throw new Error("Expected an available restored move");
    session.transition(
      command(
        snapshot.nextSequence,
        createPlacementCommand(player, move.x, move.y)
      )
    );
  }
  return session;
}

async function playToCompletion(presentation: PresentationMode): Promise<{
  readonly commands: readonly BoardCoordinate[];
  readonly finalView: string;
  readonly finalSnapshotHash: string;
}> {
  const renderer = new FakeRenderer(presentation);
  const host = new DiskFlippingGameHost(() => renderer);
  const commands: BoardCoordinate[] = [];
  await host.start(TARGET);

  for (let turn = 0; host.view.status === "playing" && turn < 64; turn += 1) {
    const move = host.view.legalMoves[0];
    if (!move)
      throw new Error(
        "A playing position must expose an authoritative legal move"
      );
    const previousRevision = host.view.revision;
    commands.push({ x: move.x, y: move.y });
    renderer.fire(move);
    await settleInput();
    if (host.view.revision === previousRevision) {
      throw new Error(
        "An authoritative legal move must advance the session revision"
      );
    }
  }

  expect(host.view.status).toBe("finished");
  const finalSnapshot = renderer.snapshots.at(-1);
  if (!finalSnapshot)
    throw new Error("Renderer must receive the terminal snapshot");
  return {
    commands,
    finalView: JSON.stringify(host.view),
    finalSnapshotHash: finalSnapshot.hash
  };
}

describe("DiskFlippingGameHost", () => {
  test("rules state is identical across immediate, delayed, and skipped presentation", async () => {
    const immediate = await playToCompletion("immediate");
    const delayed = await playToCompletion("delayed");
    const skipped = await playToCompletion("skipped");

    expect(delayed.commands).toEqual(immediate.commands);
    expect(skipped.commands).toEqual(immediate.commands);
    expect(delayed.finalView).toBe(immediate.finalView);
    expect(skipped.finalView).toBe(immediate.finalView);
    expect(delayed.finalSnapshotHash).toBe(immediate.finalSnapshotHash);
    expect(skipped.finalSnapshotHash).toBe(immediate.finalSnapshotHash);
  });

  test("mounts and continues the supplied session without rebuilding its history", async () => {
    const restored = createAdvancedDiskSession();
    const headless = createAdvancedDiskSession();
    const restoredSnapshot = restored.snapshot();
    const restoredTranscript = restored.transcript();
    const renderer = new FakeRenderer();
    const host = new DiskFlippingGameHost(() => renderer, {
      seed: 0xffff,
      initialSession: restored
    });

    await host.start(TARGET);

    expect(host.currentSnapshot).toEqual(restoredSnapshot);
    expect(host.currentTranscript).toEqual(restoredTranscript);
    expect(renderer.snapshots).toEqual([restoredSnapshot]);
    expect(host.view.revision).toBe(restoredSnapshot.revision);

    const move = host.view.legalMoves[0];
    const headlessSnapshot = headless.snapshot();
    const player = headlessSnapshot.state.activePlayer;
    if (!move || !player) throw new Error("Expected a legal continuation move");
    headless.transition(
      command(
        headlessSnapshot.nextSequence,
        createPlacementCommand(player, move.x, move.y)
      )
    );
    renderer.fire(move);
    await settleInput();

    expect(host.currentSnapshot?.hash).toBe(headless.snapshot().hash);
    expect(host.currentTranscript?.records).toHaveLength(
      restoredTranscript.records.length + 1
    );
  });

  test("presentation failure and remount retain the restored authority exactly once", async () => {
    const restored = createAdvancedDiskSession();
    const failed = new FakeRenderer("consume-throw");
    const replacement = new FakeRenderer();
    const renderers = [failed, replacement];
    const host = new DiskFlippingGameHost(
      () => {
        const renderer = renderers.shift();
        if (!renderer) throw new Error("Unexpected renderer allocation");
        return renderer;
      },
      { initialSession: restored }
    );
    await host.start(TARGET);
    const move = host.view.legalMoves[0];
    if (!move) throw new Error("Expected a legal restored move");
    failed.fire(move);
    await settleInput();
    const committedSnapshot = host.currentSnapshot;
    const committedTranscript = host.currentTranscript;
    if (!committedSnapshot || !committedTranscript)
      throw new Error("Expected presentation failure after a committed move");

    expect(host.view.lifecycle).toBe("error");
    await host.start(TARGET);

    expect(host.currentSnapshot).toEqual(committedSnapshot);
    expect(host.currentTranscript).toEqual(committedTranscript);
    expect(replacement.snapshots).toEqual([committedSnapshot]);
    expect(host.view.lifecycle).toBe("running");
  });

  test("restart discards a supplied session and creates fresh seeded authority", async () => {
    const restored = createAdvancedDiskSession();
    const renderers = [new FakeRenderer(), new FakeRenderer()];
    const host = new DiskFlippingGameHost(
      () => {
        const renderer = renderers.shift();
        if (!renderer) throw new Error("Unexpected renderer allocation");
        return renderer;
      },
      { initialSession: restored, seed: 0x1234 }
    );
    await host.start(TARGET);
    await host.restart();

    expect(host.currentSnapshot).toMatchObject({
      revision: 0,
      nextSequence: 0
    });
    expect(host.currentTranscript?.records).toEqual([]);
    expect(host.view).toMatchObject({
      lifecycle: "running",
      revision: 0,
      status: "playing"
    });
  });

  test("repeated start and unload dispose each renderer exactly once", async () => {
    const renderers: FakeRenderer[] = [];
    const host = new DiskFlippingGameHost(() => {
      const renderer = new FakeRenderer();
      renderers.push(renderer);
      return renderer;
    });

    await host.start(TARGET);
    host.unload();
    host.unload();
    await host.start(TARGET);
    host.unload();

    expect(renderers).toHaveLength(2);
    expect(renderers.map(renderer => renderer.mountCalls)).toEqual([1, 1]);
    expect(renderers.map(renderer => renderer.disposeCalls)).toEqual([1, 1]);
    expect(host.view.lifecycle).toBe("idle");
  });

  test("a stale mount generation cannot attach after restart", async () => {
    const firstGate = new Deferred();
    const secondGate = new Deferred();
    const first = new FakeRenderer("immediate", firstGate);
    const second = new FakeRenderer("immediate", secondGate);
    const renderers = [first, second];
    const host = new DiskFlippingGameHost(() => {
      const renderer = renderers.shift();
      if (!renderer) throw new Error("Unexpected renderer allocation");
      return renderer;
    });

    const firstStart = host.start(TARGET);
    const secondStart = host.start(TARGET);
    secondGate.resolve();
    await secondStart;
    firstGate.resolve();
    await firstStart;

    expect(first.disposeCalls).toBe(1);
    expect(first.snapshots).toHaveLength(0);
    expect(second.snapshots).toHaveLength(1);
    expect(host.view.lifecycle).toBe("running");
  });

  test("only the current renderer callback owns command submission", async () => {
    const first = new FakeRenderer();
    const second = new FakeRenderer();
    const renderers = [first, second];
    const host = new DiskFlippingGameHost(() => {
      const renderer = renderers.shift();
      if (!renderer) throw new Error("Unexpected renderer allocation");
      return renderer;
    });

    await host.start(TARGET);
    await host.restart();
    const move = host.view.legalMoves[0];
    if (!move) throw new Error("Initial state must have a legal move");
    first.fire(move);
    await settleInput();
    expect(host.view.revision).toBe(0);

    second.fire(move);
    await settleInput();
    expect(host.view.revision).toBe(1);
    expect(second.snapshots).toHaveLength(2);
  });

  test.each([
    ["consume-throw", "event presentation failed"],
    ["sync-throw", "snapshot presentation failed"]
  ] as const)(
    "%s after commit publishes recoverable metadata and rejects later input",
    async (mode, message) => {
      const failed = new FakeRenderer(mode);
      const replacement = new FakeRenderer();
      const renderers = [failed, replacement];
      const host = new DiskFlippingGameHost(() => {
        const renderer = renderers.shift();
        if (!renderer) throw new Error("Unexpected renderer allocation");
        return renderer;
      });
      await host.start(TARGET);
      const move = host.view.legalMoves[0];
      if (!move) throw new Error("Initial state must have a legal move");

      failed.fire(move);
      failed.fire(move);
      await settleInput();

      expect(host.view).toMatchObject({
        lifecycle: "error",
        status: "error",
        revision: 1,
        error: message
      });
      expect(host.view.darkScore + host.view.lightScore).toBe(5);
      expect(failed.disposeCalls).toBe(1);
      const failedView = JSON.stringify(host.view);
      failed.fire(move);
      await settleInput();
      expect(JSON.stringify(host.view)).toBe(failedView);

      await host.restart();
      expect(host.view).toMatchObject({
        lifecycle: "running",
        status: "playing",
        revision: 0,
        error: null
      });
      const restartedMove = host.view.legalMoves[0];
      if (!restartedMove)
        throw new Error("Restarted state must have a legal move");
      replacement.fire(restartedMove);
      await settleInput();
      expect(host.view.revision).toBe(1);
    }
  );

  test("a throwing listener is removed without blocking peers or input", async () => {
    const renderer = new FakeRenderer();
    const host = new DiskFlippingGameHost(() => renderer);
    let failingCalls = 0;
    const healthyRevisions: Array<number | null> = [];
    host.subscribe(view => {
      failingCalls += 1;
      if (view.revision === 1) throw new Error("listener failed");
    });
    host.subscribe(view => {
      healthyRevisions.push(view.revision);
    });
    await host.start(TARGET);

    const firstMove = host.view.legalMoves[0];
    if (!firstMove) throw new Error("Initial state must have a legal move");
    renderer.fire(firstMove);
    await settleInput();
    const secondMove = host.view.legalMoves[0];
    if (!secondMove) throw new Error("Advanced state must have a legal move");
    renderer.fire(secondMove);
    await settleInput();

    expect(host.view).toMatchObject({ lifecycle: "running", revision: 2 });
    expect(failingCalls).toBe(4);
    expect(healthyRevisions.at(-1)).toBe(2);
  });

  test("suspend and resume preserve the exact authoritative presentation", async () => {
    const renderer = new FakeRenderer();
    const host = new DiskFlippingGameHost(() => renderer);
    await host.start(TARGET);
    const before = {
      revision: host.view.revision,
      activePlayer: host.view.activePlayer,
      darkScore: host.view.darkScore,
      lightScore: host.view.lightScore,
      status: host.view.status,
      result: host.view.result,
      legalMoves: host.view.legalMoves
    };
    const move = host.view.legalMoves[0];
    if (!move) throw new Error("Initial state must have a legal move");

    host.suspend();
    renderer.fire(move);
    await settleInput();
    expect(host.view).toMatchObject({ ...before, lifecycle: "suspended" });
    expect(renderer.snapshots).toHaveLength(1);

    host.resume();
    expect(host.view).toMatchObject({ ...before, lifecycle: "running" });
    expect(renderer.snapshots).toHaveLength(1);
    expect(renderer.suspendCalls).toBe(1);
    expect(renderer.resumeCalls).toBe(1);
  });

  test("unsubscribe deterministically releases listener ownership", async () => {
    const renderer = new FakeRenderer();
    const host = new DiskFlippingGameHost(() => renderer);
    let calls = 0;
    const unsubscribe = host.subscribe(() => {
      calls += 1;
    });
    await host.start(TARGET);
    const callsBeforeTeardown = calls;

    unsubscribe();
    host.suspend();
    host.resume();
    host.unload();

    expect(calls).toBe(callsBeforeTeardown);
  });
  test("atomically replaces the renderer and routes later input only to it", async () => {
    const prior = new FakeRenderer();
    const candidate = new FakeRenderer();
    const host = new DiskFlippingGameHost(() => prior);
    await host.start(TARGET);
    const before = JSON.stringify(host.view);
    const snapshotBefore = JSON.stringify(host.currentSnapshot);
    const transcriptBefore = JSON.stringify(host.currentTranscript);

    await host.replaceRendererFactory(() => candidate);

    expect(JSON.stringify(host.view)).toBe(before);
    expect(JSON.stringify(host.currentSnapshot)).toBe(snapshotBefore);
    expect(JSON.stringify(host.currentTranscript)).toBe(transcriptBefore);
    expect(prior.disposeCalls).toBe(1);
    expect(candidate.disposeCalls).toBe(0);
    expect(candidate.snapshots).toHaveLength(1);
    const move = host.view.legalMoves[0];
    if (!move) throw new Error("Initial state must have a legal move");
    prior.fire(move);
    candidate.fire(move);
    await settleInput();
    expect(host.view.revision).toBe(1);
    expect(host.currentTranscript?.records).toHaveLength(1);
    expect(candidate.snapshots).toHaveLength(2);
  });

  test("keeps the prior renderer live and serializes input behind a delayed swap", async () => {
    const gate = new Deferred();
    const prior = new FakeRenderer();
    const candidate = new FakeRenderer("immediate", gate);
    const host = new DiskFlippingGameHost(() => prior);
    await host.start(TARGET);
    const move = host.view.legalMoves[0];
    if (!move) throw new Error("Initial state must have a legal move");

    const swap = host.replaceRendererFactory(() => candidate);
    prior.fire(move);
    await settleInput();
    expect(host.view.revision).toBe(0);
    expect(prior.disposeCalls).toBe(0);

    gate.resolve();
    await swap;
    await settleInput();
    expect(host.view.revision).toBe(1);
    expect(prior.disposeCalls).toBe(1);
    expect(candidate.snapshots.at(-1)?.revision).toBe(1);
  });

  test("rolls back a failed replacement without changing authority", async () => {
    const prior = new FakeRenderer();
    const host = new DiskFlippingGameHost(() => prior);
    await host.start(TARGET);
    const before = JSON.stringify(host.view);
    const snapshotBefore = JSON.stringify(host.currentSnapshot);
    const transcriptBefore = JSON.stringify(host.currentTranscript);

    expect(
      host.replaceRendererFactory(() => {
        throw new Error("replacement allocation failed");
      })
    ).rejects.toThrow("replacement allocation failed");
    expect(JSON.stringify(host.view)).toBe(before);
    expect(JSON.stringify(host.currentSnapshot)).toBe(snapshotBefore);
    expect(JSON.stringify(host.currentTranscript)).toBe(transcriptBefore);
    expect(prior.disposeCalls).toBe(0);

    const move = host.view.legalMoves[0];
    if (!move) throw new Error("Initial state must have a legal move");
    prior.fire(move);
    await settleInput();
    expect(host.view.revision).toBe(1);
  });

  test("unload during a delayed replacement cannot resurrect its renderer", async () => {
    const gate = new Deferred();
    const prior = new FakeRenderer();
    const candidate = new FakeRenderer("immediate", gate);
    const host = new DiskFlippingGameHost(() => prior);
    await host.start(TARGET);
    const swap = host.replaceRendererFactory(() => candidate);
    await settleInput();

    host.unload();
    gate.resolve();
    expect(swap).rejects.toThrow("lost host ownership");
    expect(host.view.lifecycle).toBe("idle");
    expect(prior.disposeCalls).toBe(1);
    expect(candidate.disposeCalls).toBe(1);
    expect(candidate.snapshots).toHaveLength(0);
  });
});

describe("Disk Flipping recorded playback", () => {
  test("renders each recorded move and keeps replay read-only through pause, restart, and reopening", async () => {
    await withReplayClock(async clock => {
      const transcript = createAdvancedDiskSession().transcript();
      const renderers: FakeRenderer[] = [];
      const host = new DiskFlippingGameHost(
        () => {
          const renderer = new FakeRenderer();
          renderers.push(renderer);
          return renderer;
        },
        {
          replay: {
            createSession: () =>
              createSession({
                initialState: createInitialDiskFlippingState(),
                rng: createRngState(0x5a_17),
                rules: resolveDiskFlippingRules(DISK_FLIPPING_APPROVAL)
              }),
            transcript
          }
        }
      );
      try {
        await host.start(TARGET);
        const renderer = renderers[0]!;
        expect(renderer.snapshots.at(-1)).toEqual(transcript.initialSnapshot);
        expect(host.currentTranscript?.records).toHaveLength(0);
        renderer.fire(host.view.legalMoves[0]!);
        await settleInput();
        expect(host.currentTranscript?.records).toHaveLength(0);

        clock.fire();
        expect(host.currentTranscript?.records).toEqual(
          transcript.records.slice(0, 1)
        );
        expect(renderer.snapshots.at(-1)).toEqual(host.currentSnapshot!);
        expect(renderer.snapshots.at(-1)?.nextSequence).toBe(1);
        expect(transcript.records[0]!.events).toEqual(renderer.presentedEvents);
        host.replayPlayback!.pause();
        renderer.fire(host.view.legalMoves[0]!);
        await settleInput();
        expect(host.currentTranscript?.records).toHaveLength(1);
        expect(clock.pending.size).toBe(0);
        host.replayPlayback!.play();
        clock.fire();
        expect(host.currentSnapshot).toEqual(transcript.finalSnapshot);
        expect(host.replayPlayback?.view.status).toBe("completed");
        renderer.fire(host.view.legalMoves[0]!);
        await settleInput();
        expect(host.currentTranscript).toEqual(transcript);

        host.replayPlayback!.restart();
        await settleInput();
        expect(renderer.disposeCalls).toBe(1);
        expect(renderers.at(-1)?.snapshots.at(-1)).toEqual(
          transcript.initialSnapshot
        );
        clock.fire();
        expect(host.currentTranscript?.records).toHaveLength(1);
        host.unload();
        for (const callback of clock.callbacks) callback();
        expect(host.currentSnapshot).toBeNull();
        expect(clock.pending.size).toBe(0);

        await host.start(TARGET);
        expect(host.currentSnapshot).toEqual(transcript.initialSnapshot);
        expect(host.currentTranscript?.records).toHaveLength(0);
        clock.fire();
        expect(host.currentTranscript?.records).toHaveLength(1);
      } finally {
        host.unload();
      }
      expect(clock.pending.size).toBe(0);
    });
  });

  test("keeps a hidden-page suspension through an asynchronous replay restart remount", async () => {
    await withReplayClock(async clock => {
      const transcript = createAdvancedDiskSession().transcript();
      const mountGate = new Deferred();
      const renderers: FakeRenderer[] = [];
      const host = new DiskFlippingGameHost(
        () => {
          const renderer = new FakeRenderer(
            "immediate",
            renderers.length === 0 ? null : mountGate
          );
          renderers.push(renderer);
          return renderer;
        },
        {
          replay: {
            createSession: () =>
              createSession({
                initialState: createInitialDiskFlippingState(),
                rng: createRngState(0x5a_17),
                rules: resolveDiskFlippingRules(DISK_FLIPPING_APPROVAL)
              }),
            transcript
          }
        }
      );
      try {
        await host.start(TARGET);
        clock.fire();
        const staleCallbacks = [...clock.callbacks];
        host.replayPlayback!.restart();
        expect(host.view.lifecycle).toBe("starting");
        host.suspend();
        host.replayPlayback!.play();
        mountGate.resolve();
        await settleInput();

        expect(host.view.lifecycle).toBe("suspended");
        expect(renderers.at(-1)?.suspendCalls).toBe(1);
        expect(renderers.at(-1)?.snapshots.at(-1)).toEqual(
          transcript.initialSnapshot
        );
        expect(host.replayPlayback?.view.index).toBe(0);
        expect(clock.pending.size).toBe(0);
        for (const callback of staleCallbacks) callback();
        expect(host.currentTranscript?.records).toHaveLength(0);
        expect(clock.pending.size).toBe(0);

        host.resume();
        expect(host.view.lifecycle).toBe("running");
        expect(clock.pending.size).toBe(1);
        clock.fire();
        expect(host.currentTranscript?.records).toEqual(
          transcript.records.slice(0, 1)
        );
      } finally {
        host.unload();
        mountGate.resolve();
      }
      expect(clock.pending.size).toBe(0);
    });
  });
});
