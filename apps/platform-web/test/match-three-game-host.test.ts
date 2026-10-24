import { describe, expect, test } from "bun:test";
import {
  canonicalHash,
  command,
  createRngState,
  createSession,
  type DomainEvent
} from "@meshwork/core";
import {
  MATCH_THREE_APPROVAL,
  MATCH_THREE_DEFAULT_CONFIG,
  createInitialMatchThreeState,
  createSwapCommand,
  resolveApprovedMatchThreeRules,
  swapCreatesMatch,
  type MatchThreeApproval,
  type MatchThreeConfig,
  type MatchThreeEvent
} from "../src/rulesets/match-three";
import type {
  MatchThreeAnimationMode,
  MatchThreeRenderer,
  MatchThreeRendererCallbacks,
  MatchThreeRendererFrame,
  MatchThreeRendererIntent
} from "../src/renderer/pixi";
import {
  MatchThreeGameHost,
  type MatchThreeSession
} from "../src/features/play/match-three-game-host";
import { withReplayClock } from "./replay-clock";

class FakeRenderer implements MatchThreeRenderer {
  callbacks: MatchThreeRendererCallbacks | null = null;
  readonly frames: MatchThreeRendererFrame[] = [];
  readonly eventBatches: (readonly DomainEvent<MatchThreeEvent>[])[] = [];
  readonly calls: string[] = [];
  readonly modes: MatchThreeAnimationMode[] = [];
  mountError: Error | null = null;
  syncError: Error | null = null;
  emitDuringPresentation = false;
  skipCalls = 0;
  suspendCalls = 0;
  resumeCalls = 0;
  resizeCalls = 0;
  disposeCalls = 0;

  async mount(
    _target: HTMLElement,
    callbacks: MatchThreeRendererCallbacks
  ): Promise<void> {
    this.callbacks = callbacks;
    this.calls.push("mount");
    if (this.mountError) throw this.mountError;
  }

  syncFrame(frame: MatchThreeRendererFrame): void {
    this.calls.push(`frame:${frame.revision}`);
    if (this.syncError) throw this.syncError;
    this.frames.push(frame);
  }

  consumeEvents(events: readonly DomainEvent<MatchThreeEvent>[]): void {
    this.calls.push(`events:${events.length}`);
    this.eventBatches.push(events);
  }

  setAnimationMode(mode: MatchThreeAnimationMode): void {
    this.calls.push(`mode:${mode}`);
    this.modes.push(mode);
    const revision = this.frames.at(-1)?.revision;
    if (this.emitDuringPresentation && revision !== undefined)
      this.callbacks?.onIntent({
        kind: "swap",
        revision,
        from: { x: 4, y: 0 },
        to: { x: 5, y: 0 }
      });
  }

  skipAnimations(): void {
    this.calls.push("skip");
    this.skipCalls += 1;
    const revision = this.frames.at(-1)?.revision;
    if (this.emitDuringPresentation && revision !== undefined)
      this.callbacks?.onIntent({
        kind: "swap",
        revision,
        from: { x: 4, y: 0 },
        to: { x: 5, y: 0 }
      });
  }

  resize(): void {
    this.resizeCalls += 1;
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

  emit(intent: MatchThreeRendererIntent): void {
    this.callbacks?.onIntent(intent);
  }
}
class DeferredRenderer extends FakeRenderer {
  #resolveMount: (() => void) | null = null;

  override async mount(
    _target: HTMLElement,
    callbacks: MatchThreeRendererCallbacks
  ): Promise<void> {
    this.callbacks = callbacks;
    this.calls.push("mount");
    await new Promise<void>(resolve => {
      this.#resolveMount = resolve;
    });
  }

  finishMount(): void {
    this.#resolveMount?.();
    this.#resolveMount = null;
  }
}

interface RendererHarness {
  readonly renderers: FakeRenderer[];
  readonly factory: () => FakeRenderer;
}

function rendererHarness(): RendererHarness {
  const renderers: FakeRenderer[] = [];
  return {
    renderers,
    factory: () => {
      const renderer = new FakeRenderer();
      renderers.push(renderer);
      return renderer;
    }
  };
}

function swapIntent(
  host: MatchThreeGameHost,
  from = { x: 4, y: 0 },
  to = { x: 5, y: 0 }
): MatchThreeRendererIntent {
  return {
    kind: "swap",
    revision: host.currentSnapshot!.revision,
    from,
    to
  };
}

function restoredSession(
  config: MatchThreeConfig = MATCH_THREE_DEFAULT_CONFIG,
  seed = 8
): MatchThreeSession {
  return createSession({
    initialState: createInitialMatchThreeState(config),
    rng: createRngState(seed),
    rules: resolveApprovedMatchThreeRules(MATCH_THREE_APPROVAL)
  });
}

const target = {} as HTMLElement;

function hostile(
  trap: "getPrototypeOf" | "ownKeys" | "getOwnPropertyDescriptor"
) {
  return new Proxy(
    {},
    {
      [trap]() {
        throw new Error(`${trap} trap`);
      }
    }
  );
}

describe("MatchThreeGameHost", () => {
  test("creates the approved seed-8 authority and publishes each accepted swap event batch before one final frame", async () => {
    const harness = rendererHarness();
    const host = new MatchThreeGameHost(
      harness.factory,
      MATCH_THREE_DEFAULT_CONFIG
    );
    await host.start(target);
    const renderer = harness.renderers[0]!;
    renderer.calls.length = 0;

    expect(host.submitIntent(swapIntent(host))).toBe(true);

    expect(host.view).toEqual({
      lifecycle: "running",
      revision: 1,
      score: 160,
      movesRemaining: 19,
      targetScore: 1000,
      status: "playing",
      result: null,
      error: null
    });
    expect(Object.isFrozen(host.view)).toBe(true);
    expect(renderer.eventBatches.at(-1)!.length).toBeGreaterThan(0);
    expect(renderer.calls[0]).toMatch(/^events:\d+$/);
    expect(renderer.calls[1]).toBe("frame:1");
    expect(renderer.calls).toHaveLength(2);
    expect(renderer.frames.at(-1)!.snapshot.hash).toBe(
      host.currentSnapshot!.hash
    );
    expect(host.currentTranscript?.records).toHaveLength(1);
  });

  test("strictly rejects hostile, accessor, extra-key, malformed, stale, diagonal, out-of-range, and nonmatching input without events", async () => {
    const harness = rendererHarness();
    const host = new MatchThreeGameHost(
      harness.factory,
      MATCH_THREE_DEFAULT_CONFIG
    );
    await host.start(target);
    const renderer = harness.renderers[0]!;
    const before = canonicalHash(host.currentSnapshot!);
    const batchCount = renderer.eventBatches.length;
    const accessor = Object.defineProperty(
      {
        kind: "swap",
        revision: 0,
        to: { x: 5, y: 0 }
      },
      "from",
      { enumerable: true, get: () => ({ x: 4, y: 0 }) }
    );
    const values: unknown[] = [
      hostile("getPrototypeOf"),
      hostile("ownKeys"),
      hostile("getOwnPropertyDescriptor"),
      accessor,
      { ...swapIntent(host), extra: true },
      { ...swapIntent(host), revision: -0 },
      { ...swapIntent(host), revision: 1 },
      { ...swapIntent(host), from: { x: 4, y: 0, extra: true } },
      { ...swapIntent(host), to: hostile("ownKeys") },
      { ...swapIntent(host), to: { x: 5, y: 1 } },
      { ...swapIntent(host), to: { x: 8, y: 0 } },
      { ...swapIntent(host), from: { x: 0, y: 0 }, to: { x: 1, y: 0 } }
    ];

    for (const value of values)
      expect(() => host.submitIntent(value)).not.toThrow();
    for (const value of values) expect(host.submitIntent(value)).toBe(false);
    expect(canonicalHash(host.currentSnapshot!)).toBe(before);
    expect(host.currentTranscript?.records).toHaveLength(0);
    expect(renderer.eventBatches).toHaveLength(batchCount);
  });

  test("disposes a stale pending mount and prevents its captured callback from mutating authority", async () => {
    const pending = new DeferredRenderer();
    const active = new FakeRenderer();
    let creation = 0;
    const host = new MatchThreeGameHost(
      () => (creation++ === 0 ? pending : active),
      MATCH_THREE_DEFAULT_CONFIG
    );
    const staleStart = host.start(target);
    await host.start(target);
    const before = host.currentSnapshot!.hash;

    pending.emit(swapIntent(host));
    pending.finishMount();
    await staleStart;
    pending.emit(swapIntent(host));

    expect(host.currentSnapshot!.hash).toBe(before);
    expect(host.currentTranscript?.records).toHaveLength(0);
    expect(pending.disposeCalls).toBe(1);
    expect(active.disposeCalls).toBe(0);
    expect(host.view.lifecycle).toBe("running");
  });

  test("generation-binds callbacks across replacement and ignores input while suspended", async () => {
    const firstHarness = rendererHarness();
    const replacement = new DeferredRenderer();
    const host = new MatchThreeGameHost(
      firstHarness.factory,
      MATCH_THREE_DEFAULT_CONFIG
    );
    await host.start(target);
    const staleRenderer = firstHarness.renderers[0]!;
    const before = canonicalHash(host.currentSnapshot!);

    host.suspend();
    staleRenderer.emit(swapIntent(host));
    expect(canonicalHash(host.currentSnapshot!)).toBe(before);
    host.resume();
    const replacing = host.replaceRendererFactory(() => {
      expect(host.submitIntent(swapIntent(host))).toBe(false);
      return replacement;
    });
    await Promise.resolve();
    replacement.emit(swapIntent(host));
    replacement.finishMount();
    await replacing;
    staleRenderer.emit(swapIntent(host));

    expect(canonicalHash(host.currentSnapshot!)).toBe(before);
    expect(host.currentTranscript?.records).toHaveLength(0);
    expect(staleRenderer.disposeCalls).toBe(1);
    expect(replacement.frames.at(-1)!.snapshot.hash).toBe(
      host.currentSnapshot!.hash
    );
  });

  test("animation mode and skip controls never alter authority or consume randomness", async () => {
    const harness = rendererHarness();
    const host = new MatchThreeGameHost(
      harness.factory,
      MATCH_THREE_DEFAULT_CONFIG
    );
    await host.start(target);
    harness.renderers[0]!.emitDuringPresentation = true;
    const beforeSnapshot = canonicalHash(host.currentSnapshot!);
    const beforeTranscript = canonicalHash(host.currentTranscript!);

    host.setAnimationMode("accelerated");
    host.skipAnimations();
    host.setAnimationMode("skipped");
    host.skipAnimations();

    expect(canonicalHash(host.currentSnapshot!)).toBe(beforeSnapshot);
    expect(canonicalHash(host.currentTranscript!)).toBe(beforeTranscript);
    expect(harness.renderers[0]!.modes).toEqual([
      "full",
      "accelerated",
      "skipped"
    ]);
    expect(harness.renderers[0]!.skipCalls).toBe(2);
  });

  test("retains authority through presentation failure, retry, and resource replacement", async () => {
    const failing = new FakeRenderer();
    const retry = new FakeRenderer();
    let creation = 0;
    const host = new MatchThreeGameHost(
      () => (creation++ === 0 ? failing : retry),
      MATCH_THREE_DEFAULT_CONFIG
    );
    await host.start(target);
    failing.syncError = new Error("frame failed");

    expect(host.submitIntent(swapIntent(host))).toBe(true);
    expect(host.view.lifecycle).toBe("error");
    expect(host.view.score).toBe(160);
    expect(failing.disposeCalls).toBe(1);
    host.suspend();
    expect(host.view).toMatchObject({
      lifecycle: "error",
      error: "frame failed"
    });
    host.resume();
    expect(host.view.lifecycle).toBe("error");
    const beforeHash = host.currentSnapshot!.hash;
    const beforeLength = host.currentTranscript!.records.length;

    await host.retryPresentation();
    expect(host.view.lifecycle).toBe("running");
    expect(retry.eventBatches.every(batch => batch.length === 0)).toBe(true);
    const rejectedReplacement = new FakeRenderer();
    rejectedReplacement.syncError = new Error("replacement frame failed");
    expect(
      host.replaceRendererFactory(() => rejectedReplacement)
    ).rejects.toThrow("replacement frame failed");
    expect(host.currentSnapshot!.hash).toBe(beforeHash);
    expect(host.currentTranscript!.records).toHaveLength(beforeLength);
    expect(rejectedReplacement.disposeCalls).toBe(1);
    expect(retry.disposeCalls).toBe(0);
    expect(host.view.lifecycle).toBe("running");
    const replacement = new FakeRenderer();
    await host.replaceRendererFactory(() => replacement);

    expect(host.currentSnapshot!.hash).toBe(beforeHash);
    expect(host.currentTranscript!.records).toHaveLength(beforeLength);
    expect(replacement.frames.at(-1)!.snapshot.hash).toBe(beforeHash);
    expect(retry.disposeCalls).toBe(1);
  });

  test("restores verified sessions as read-only suspended hosts and rejects different defaults", async () => {
    const session = restoredSession();
    const snapshot = session.snapshot();
    session.transition(
      command(
        snapshot.nextSequence,
        createSwapCommand({ x: 4, y: 0 }, { x: 5, y: 0 })
      )
    );
    const harness = rendererHarness();
    const host = new MatchThreeGameHost(
      harness.factory,
      MATCH_THREE_DEFAULT_CONFIG,
      { initialSession: session, readOnly: true, startSuspended: true }
    );
    await host.start(target);

    expect(host.view.lifecycle).toBe("suspended");
    host.resume();
    expect(host.view.lifecycle).toBe("suspended");
    expect(host.view.score).toBe(160);
    expect(host.submitIntent(swapIntent(host))).toBe(false);
    expect(host.currentTranscript?.records).toHaveLength(1);
    expect(harness.renderers[0]!.suspendCalls).toBe(1);
    const readOnlyHash = host.currentSnapshot!.hash;
    const readOnlyRecords = host.currentTranscript!.records.length;
    const restart = host.restart();
    expect(restart).rejects.toThrow("Cannot restart a read-only replay");
    await restart.catch(() => undefined);
    expect(host.currentSnapshot!.hash).toBe(readOnlyHash);
    expect(host.currentTranscript?.records).toHaveLength(readOnlyRecords);

    const different: MatchThreeConfig = {
      ...MATCH_THREE_DEFAULT_CONFIG,
      targetScore: 999
    };
    expect(
      () =>
        new MatchThreeGameHost(harness.factory, different, {
          initialSession: session
        })
    ).toThrow("different rules defaults");
  });

  test("terminal authority rejects further swaps; restart replaces authority; dispose releases each renderer once", async () => {
    const terminalConfig: MatchThreeConfig = {
      ...MATCH_THREE_DEFAULT_CONFIG,
      moveLimit: 1,
      targetScore: 1000
    };
    const harness = rendererHarness();
    const host = new MatchThreeGameHost(harness.factory, terminalConfig);
    await host.start(target);
    const first = harness.renderers[0]!;

    expect(host.submitIntent(swapIntent(host))).toBe(true);
    expect(host.view).toMatchObject({
      status: "finished",
      result: "lost",
      movesRemaining: 0
    });
    const terminalHash = host.currentSnapshot!.hash;
    expect(host.submitIntent(swapIntent(host))).toBe(false);
    expect(host.currentSnapshot!.hash).toBe(terminalHash);

    await host.restart();
    const second = harness.renderers[1]!;
    expect(host.view).toMatchObject({
      lifecycle: "running",
      revision: 0,
      score: 0,
      movesRemaining: 1,
      status: "playing",
      result: null
    });
    expect(host.currentTranscript?.records).toHaveLength(0);
    expect(first.disposeCalls).toBe(1);

    host.dispose();
    host.dispose();
    expect(second.disposeCalls).toBe(1);
    expect(host.view.lifecycle).toBe("disposed");
    expect(host.currentSnapshot).toBeNull();
    expect(
      host.submitIntent({
        kind: "swap",
        revision: 0,
        from: { x: 4, y: 0 },
        to: { x: 5, y: 0 }
      })
    ).toBe(false);
    second.emit({
      kind: "swap",
      revision: 0,
      from: { x: 4, y: 0 },
      to: { x: 5, y: 0 }
    });
    expect(host.currentSnapshot).toBeNull();
  });

  test("rejects unapproved rule metadata before mounting a playable authority", async () => {
    const approval = {
      ...MATCH_THREE_APPROVAL,
      implementationId: "unapproved"
    } as unknown as MatchThreeApproval;
    const host = new MatchThreeGameHost(
      () => new FakeRenderer(),
      MATCH_THREE_DEFAULT_CONFIG,
      { approval }
    );

    expect(host.start(target)).rejects.toThrow("approval mismatch");
    const restored = new MatchThreeGameHost(
      () => new FakeRenderer(),
      MATCH_THREE_DEFAULT_CONFIG,
      { approval, initialSession: restoredSession() }
    );
    const restoredStart = restored.start(target);
    expect(restoredStart).rejects.toThrow("approval mismatch");
    await restoredStart.catch(() => undefined);
    expect(restored.currentSnapshot).toBeNull();
    expect(host.view).toMatchObject({ lifecycle: "error", status: "error" });
    expect(host.currentSnapshot).toBeNull();
  });
});

describe("Match Three recorded playback", () => {
  test("presents ordered intermediate revisions, pauses through remounts, and never accepts replay input", async () => {
    await withReplayClock(async clock => {
      const recorded = restoredSession();
      recorded.transition(
        command(0, createSwapCommand({ x: 4, y: 0 }, { x: 5, y: 0 }))
      );
      recorded.transition(
        command(1, createSwapCommand({ x: 4, y: 0 }, { x: 5, y: 0 }))
      );
      const transcript = recorded.transcript();
      const harness = rendererHarness();
      const host = new MatchThreeGameHost(
        harness.factory,
        MATCH_THREE_DEFAULT_CONFIG,
        { replay: { createSession: restoredSession, transcript } }
      );
      try {
        await host.start(target);
        const renderer = harness.renderers[0]!;
        expect(renderer.frames.at(-1)?.snapshot).toEqual(
          transcript.initialSnapshot
        );
        expect(host.submitIntent(swapIntent(host))).toBe(false);
        clock.fire();
        expect(host.currentTranscript?.records).toEqual(
          transcript.records.slice(0, 1)
        );
        expect(renderer.eventBatches.at(-1)).toEqual(
          transcript.records[0]!.events
        );
        expect(renderer.frames.at(-1)?.snapshot).toEqual(host.currentSnapshot!);
        expect(renderer.frames.at(-1)?.snapshot.nextSequence).toBe(1);
        host.replayPlayback!.pause();
        expect(host.submitIntent(swapIntent(host))).toBe(false);
        host.suspend();
        host.resume();
        expect(clock.pending.size).toBe(0);

        const replacement = new DeferredRenderer();
        let initialReplacement = true;
        const replacing = host.replaceRendererFactory(() => {
          if (!initialReplacement) return harness.factory();
          initialReplacement = false;
          return replacement;
        });
        await Promise.resolve();
        host.replayPlayback!.play();
        expect(clock.pending.size).toBe(0);
        replacement.finishMount();
        await replacing;
        expect(replacement.frames.at(-1)?.snapshot).toEqual(
          host.currentSnapshot!
        );
        expect(clock.pending.size).toBe(1);
        clock.fire();
        expect(host.currentSnapshot).toEqual(transcript.finalSnapshot);
        expect(host.currentTranscript).toEqual(transcript);
        expect(host.replayPlayback?.view.status).toBe("completed");
        expect(host.submitIntent(swapIntent(host))).toBe(false);
        expect(replacement.eventBatches.at(-1)).toEqual(
          transcript.records[1]!.events
        );

        host.replayPlayback!.restart();
        await Promise.resolve();
        await Promise.resolve();
        expect(replacement.disposeCalls).toBe(1);
        expect(harness.renderers.at(-1)?.frames.at(-1)?.snapshot).toEqual(
          transcript.initialSnapshot
        );
        clock.fire();
        expect(host.currentTranscript?.records).toHaveLength(1);
        host.dispose();
        for (const callback of clock.callbacks) callback();
        expect(host.currentSnapshot).toBeNull();
        expect(clock.pending.size).toBe(0);
      } finally {
        host.dispose();
      }
    });
  });
});

test("Match Three saves resume at their saved revision and remain interactive", async () => {
  const saved = restoredSession();
  saved.transition(
    command(0, createSwapCommand({ x: 4, y: 0 }, { x: 5, y: 0 }))
  );
  const savedSnapshot = saved.snapshot();
  const savedRecords = saved.transcript().records;
  const host = new MatchThreeGameHost(
    () => new FakeRenderer(),
    MATCH_THREE_DEFAULT_CONFIG,
    { initialSession: saved }
  );
  try {
    await host.start(target);
    expect(host.currentSnapshot).toEqual(savedSnapshot);
    expect(host.replayPlayback).toBeNull();
    const board = host.currentSnapshot!.state.board;
    let nextIntent: MatchThreeRendererIntent | null = null;
    for (let y = 0; y < board.length && !nextIntent; y += 1) {
      for (let x = 0; x < board[y]!.length && !nextIntent; x += 1) {
        const from = { x, y };
        for (const to of [
          { x: x + 1, y },
          { x, y: y + 1 }
        ]) {
          if (
            to.y < board.length &&
            to.x < board[to.y]!.length &&
            swapCreatesMatch(board, from, to)
          ) {
            nextIntent = {
              kind: "swap",
              revision: savedSnapshot.revision,
              from,
              to
            };
            break;
          }
        }
      }
    }
    if (!nextIntent)
      throw new Error("Expected a legal continuation from the saved board");
    expect(host.submitIntent(nextIntent)).toBe(true);
    expect(savedRecords).toEqual(
      host.currentTranscript!.records.slice(0, savedRecords.length)
    );
    expect(host.currentTranscript?.records).toHaveLength(
      savedRecords.length + 1
    );
  } finally {
    host.dispose();
  }
});
