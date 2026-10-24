import { describe, expect, test } from "bun:test";
import {
  canonicalHash,
  command,
  createRngState,
  createSession,
  logicalTick,
  type DomainEvent
} from "@meshwork/core";
import {
  CAPSULE_VIRUS_APPROVAL,
  CAPSULE_VIRUS_DEFAULT_CONFIG,
  createInitialCapsuleVirusScheduler,
  createHardDropCommand,
  createInitialCapsuleVirusState,
  resolveApprovedCapsuleVirusRules,
  type CapsuleVirusRules,
  type CapsuleVirusEvent
} from "../src/rulesets/capsule-virus";
import type {
  CapsuleVirusAnimationMode,
  CapsuleVirusRenderer,
  CapsuleVirusRendererCallbacks,
  CapsuleVirusRendererFrame,
  CapsuleVirusRendererIntent
} from "../src/renderer/pixi";
import {
  CapsuleVirusGameHost,
  type CapsuleVirusSession
} from "../src/features/play/capsule-virus-game-host";
import { withReplayClock } from "./replay-clock";

type WithoutRevision<T> = T extends { readonly revision: number }
  ? Omit<T, "revision">
  : never;
type UnstampedCapsuleVirusIntent = WithoutRevision<CapsuleVirusRendererIntent>;

class FakeRenderer implements CapsuleVirusRenderer {
  callbacks: CapsuleVirusRendererCallbacks | null = null;
  readonly frames: CapsuleVirusRendererFrame[] = [];
  readonly eventBatches: (readonly DomainEvent<CapsuleVirusEvent>[])[] = [];
  readonly calls: string[] = [];
  readonly modes: CapsuleVirusAnimationMode[] = [];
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
    callbacks: CapsuleVirusRendererCallbacks
  ): Promise<void> {
    this.callbacks = callbacks;
    this.calls.push("mount");
    if (this.mountError) throw this.mountError;
  }

  syncFrame(frame: CapsuleVirusRendererFrame): void {
    this.calls.push(`frame:${frame.revision}`);
    if (this.syncError) throw this.syncError;
    this.frames.push(frame);
    if (this.emitDuringPresentation)
      this.callbacks?.onIntent({
        kind: "move",
        revision: frame.revision,
        deltaX: -1
      });
  }

  consumeEvents(events: readonly DomainEvent<CapsuleVirusEvent>[]): void {
    this.calls.push(`events:${events.length}`);
    this.eventBatches.push(events);
    if (this.emitDuringPresentation) {
      const revision = this.frames.at(-1)?.revision;
      if (revision !== undefined)
        this.callbacks?.onIntent({ kind: "hard-drop", revision });
    }
  }

  setAnimationMode(mode: CapsuleVirusAnimationMode): void {
    this.calls.push(`mode:${mode}`);
    this.modes.push(mode);
    const revision = this.frames.at(-1)?.revision;
    if (this.emitDuringPresentation && revision !== undefined)
      this.callbacks?.onIntent({ kind: "hard-drop", revision });
  }

  skipAnimations(): void {
    this.calls.push("skip");
    this.skipCalls += 1;
    const revision = this.frames.at(-1)?.revision;
    if (this.emitDuringPresentation && revision !== undefined)
      this.callbacks?.onIntent({ kind: "hard-drop", revision });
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

  emit(intent: CapsuleVirusRendererIntent): void {
    this.callbacks?.onIntent(intent);
  }
}

class DeferredRenderer extends FakeRenderer {
  #resolveMount: (() => void) | null = null;

  override async mount(
    _target: HTMLElement,
    callbacks: CapsuleVirusRendererCallbacks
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

class ManualScheduling {
  #nextHandle = 1;
  readonly callbacks = new Map<number, () => void>();
  readonly cleared: number[] = [];

  readonly adapters = {
    setInterval: (callback: () => void, _intervalMs: number): number => {
      const handle = this.#nextHandle;
      this.#nextHandle += 1;
      this.callbacks.set(handle, callback);
      return handle;
    },
    clearInterval: (handle: number): void => {
      this.cleared.push(handle);
    }
  };

  fire(handle: number): void {
    this.callbacks.get(handle)?.();
  }

  fireActive(): number {
    const handle = Math.max(
      ...[...this.callbacks.keys()].filter(
        candidate => !this.cleared.includes(candidate)
      )
    );
    if (!Number.isFinite(handle))
      throw new Error("No active logical tick callback");
    this.fire(handle);
    return handle;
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

function restoredSession(seed = 0x4356_4736): CapsuleVirusSession {
  return createSession({
    initialState: createInitialCapsuleVirusState(CAPSULE_VIRUS_DEFAULT_CONFIG),
    rng: createRngState(seed),
    scheduler: createInitialCapsuleVirusScheduler(),
    rules: resolveApprovedCapsuleVirusRules(CAPSULE_VIRUS_APPROVAL)
  });
}

function intent(
  host: CapsuleVirusGameHost,
  value: UnstampedCapsuleVirusIntent
): CapsuleVirusRendererIntent {
  return {
    ...value,
    revision: host.currentSnapshot!.revision
  } as CapsuleVirusRendererIntent;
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

describe("CapsuleVirusGameHost", () => {
  test("publishes approved tick and command events before each final authoritative frame", async () => {
    const scheduling = new ManualScheduling();
    const harness = rendererHarness();
    const host = new CapsuleVirusGameHost(
      harness.factory,
      CAPSULE_VIRUS_DEFAULT_CONFIG,
      { scheduling: scheduling.adapters }
    );

    await host.start(target);
    const renderer = harness.renderers[0]!;
    expect(renderer.calls.slice(-2)).toEqual(["events:0", "frame:0"]);
    expect(host.currentSnapshot?.state.active).toBeNull();
    expect(host.view.virusCount).toBe(12);

    scheduling.fireActive();
    expect(host.currentSnapshot?.logicalTick).toBe(1);
    expect(host.currentSnapshot?.state.active).not.toBeNull();
    const tickEvents = renderer.eventBatches.at(-1)!;
    expect(tickEvents.map(domainEvent => domainEvent.event.kind)).toEqual([
      "capsule-spawned"
    ]);
    expect(renderer.calls.at(-2)).toBe(`events:${tickEvents.length}`);
    expect(renderer.calls.at(-1)).toBe("frame:1");

    const accepted = host.submitIntent(intent(host, { kind: "hard-drop" }));
    expect(accepted).toBe(true);
    const commandEvents = renderer.eventBatches.at(-1)!;
    expect(commandEvents.length).toBeGreaterThan(0);
    expect(renderer.calls.at(-2)).toBe(`events:${commandEvents.length}`);
    expect(renderer.calls.at(-1)).toBe(
      `frame:${host.currentSnapshot!.revision}`
    );
    const orders = commandEvents.map(event => event.order);
    expect(orders).toEqual(
      Array.from({ length: orders.length }, (_, index) => orders[0]! + index)
    );
    expect(renderer.frames.at(-1)?.snapshot.hash).toBe(
      host.currentSnapshot?.hash
    );
  });

  test("rejects hostile, malformed, extra-key, stale, and currently illegal intents without recording them", async () => {
    const scheduling = new ManualScheduling();
    const harness = rendererHarness();
    const host = new CapsuleVirusGameHost(
      harness.factory,
      CAPSULE_VIRUS_DEFAULT_CONFIG,
      { scheduling: scheduling.adapters }
    );
    await host.start(target);
    const initialRecords = host.currentTranscript!.records.length;

    for (const value of [
      hostile("getPrototypeOf"),
      hostile("ownKeys"),
      hostile("getOwnPropertyDescriptor"),
      null,
      [],
      { kind: "move", revision: 0, deltaX: 0 },
      { kind: "move", revision: 0, deltaX: -1, extra: true },
      { kind: "rotate", revision: -0, direction: "clockwise" },
      { kind: "soft-drop", revision: Number.MAX_SAFE_INTEGER + 1 },
      { kind: "hard-drop", revision: 0 }
    ])
      expect(host.submitIntent(value)).toBe(false);

    expect(host.currentTranscript!.records.length).toBe(initialRecords);
    scheduling.fireActive();
    const recordsAfterSpawn = host.currentTranscript!.records.length;
    expect(
      host.submitIntent({
        kind: "move",
        revision: host.currentSnapshot!.revision - 1,
        deltaX: -1
      })
    ).toBe(false);
    expect(host.currentTranscript!.records.length).toBe(recordsAfterSpawn);
  });

  test("generation-guards pending mounts, replacement callbacks, and renderer reentrancy", async () => {
    const scheduling = new ManualScheduling();
    const pending = new DeferredRenderer();
    const active = new FakeRenderer();
    let creation = 0;
    const host = new CapsuleVirusGameHost(
      () => (creation++ === 0 ? pending : active),
      CAPSULE_VIRUS_DEFAULT_CONFIG,
      { scheduling: scheduling.adapters }
    );

    const firstStart = host.start(target);
    await Promise.resolve();
    await host.retryPresentation();
    scheduling.fireActive();
    const before = host.currentSnapshot!.hash;
    pending.emit(intent(host, { kind: "hard-drop" }));
    expect(host.currentSnapshot!.hash).toBe(before);
    pending.finishMount();
    await firstStart;
    expect(pending.disposeCalls).toBe(1);

    const replacement = new DeferredRenderer();
    const replacementPromise = host.replaceRendererFactory(() => replacement);
    await Promise.resolve();
    const beforeReplacement = canonicalHash(host.currentTranscript!);
    active.emit(intent(host, { kind: "hard-drop" }));
    replacement.emit(intent(host, { kind: "hard-drop" }));
    expect(canonicalHash(host.currentTranscript!)).toBe(beforeReplacement);
    replacement.finishMount();
    await replacementPromise;
    expect(active.disposeCalls).toBe(1);

    active.emit(intent(host, { kind: "hard-drop" }));
    expect(canonicalHash(host.currentTranscript!)).toBe(beforeReplacement);
    replacement.emitDuringPresentation = true;
    host.setAnimationMode("accelerated");
    host.skipAnimations();
    expect(canonicalHash(host.currentTranscript!)).toBe(beforeReplacement);
  });

  test("retains exact authority through presentation failure, retry, animation controls, and resource remount", async () => {
    const scheduling = new ManualScheduling();
    const failing = new FakeRenderer();
    failing.syncError = new Error("GPU unavailable");
    const retry = new FakeRenderer();
    let creation = 0;
    const host = new CapsuleVirusGameHost(
      () => (creation++ === 0 ? failing : retry),
      CAPSULE_VIRUS_DEFAULT_CONFIG,
      { scheduling: scheduling.adapters }
    );

    await host.start(target);
    const failedHash = host.currentSnapshot!.hash;
    scheduling.fireActive();
    const authoritativeHash = host.currentSnapshot!.hash;
    const failedTranscript = canonicalHash(host.currentTranscript!);
    expect(host.view.lifecycle).toBe("error");
    expect(host.view.error).toBe("GPU unavailable");
    expect(authoritativeHash).not.toBe(failedHash);
    await host.retryPresentation();
    expect(host.view.lifecycle).toBe("running");
    expect(host.view.error).toBeNull();
    expect(host.currentSnapshot!.hash).toBe(authoritativeHash);
    expect(canonicalHash(host.currentTranscript!)).toBe(failedTranscript);

    host.setAnimationMode("accelerated");
    host.skipAnimations();
    expect(host.currentSnapshot!.hash).toBe(authoritativeHash);
    expect(canonicalHash(host.currentTranscript!)).toBe(failedTranscript);

    const resourceRenderer = new FakeRenderer();
    await host.replaceRendererFactory(() => resourceRenderer);
    expect(host.currentSnapshot!.hash).toBe(authoritativeHash);
    expect(canonicalHash(host.currentTranscript!)).toBe(failedTranscript);
    expect(resourceRenderer.modes).toEqual(["accelerated"]);
    const emptyEventsIndex = resourceRenderer.calls.indexOf("events:0");
    const frameIndex = resourceRenderer.calls.findIndex(call =>
      call.startsWith("frame:")
    );
    expect(emptyEventsIndex).toBeGreaterThanOrEqual(0);
    expect(frameIndex).toBeGreaterThan(emptyEventsIndex);
  });

  test("validates approval before reconstructing restored authority and keeps replay authority read-only", async () => {
    const session = restoredSession();
    let transcriptReads = 0;
    const unreadableSession = {
      revision: session.revision,
      snapshot: () => session.snapshot(),
      transition: input => session.transition(input),
      transcript: () => {
        transcriptReads += 1;
        throw new Error("transcript read before approval");
      }
    } satisfies CapsuleVirusSession;
    let rendererCreations = 0;
    expect(
      () =>
        new CapsuleVirusGameHost(
          () => {
            rendererCreations += 1;
            return new FakeRenderer();
          },
          CAPSULE_VIRUS_DEFAULT_CONFIG,
          {
            initialSession: unreadableSession,
            resolveRules: () => {
              throw new Error("approval rejected");
            }
          }
        )
    ).toThrow("approval rejected");
    expect(rendererCreations).toBe(0);
    expect(transcriptReads).toBe(0);
    const scheduling = new ManualScheduling();
    const renderer = new FakeRenderer();
    const replay = new CapsuleVirusGameHost(
      () => renderer,
      CAPSULE_VIRUS_DEFAULT_CONFIG,
      {
        initialSession: session,
        readOnly: true,
        startSuspended: true,
        scheduling: scheduling.adapters
      }
    );
    await replay.start(target);
    const replayHash = replay.currentSnapshot!.hash;
    const replayTranscript = canonicalHash(replay.currentTranscript!);
    expect(replay.view.lifecycle).toBe("suspended");
    expect(scheduling.callbacks.size).toBe(0);
    expect(replay.resume()).toBe(false);
    expect(replay.submitIntent(intent(replay, { kind: "hard-drop" }))).toBe(
      false
    );
    const replayRestart = replay.restart();
    expect(replayRestart).rejects.toThrow("read-only replay");
    await replayRestart.catch(() => undefined);
    expect(replay.currentSnapshot!.hash).toBe(replayHash);
    expect(canonicalHash(replay.currentTranscript!)).toBe(replayTranscript);
  });

  test("replays exact-default external sessions under private approved rules", async () => {
    const arbitraryRules: CapsuleVirusRules = {
      transition: () => {
        throw new Error("caller rules must never execute");
      }
    };
    const arbitrarySession = createSession({
      initialState: createInitialCapsuleVirusState(
        CAPSULE_VIRUS_DEFAULT_CONFIG
      ),
      rng: createRngState(0x4356_4736),
      scheduler: createInitialCapsuleVirusScheduler(),
      rules: arbitraryRules
    });
    const arbitraryScheduling = new ManualScheduling();
    const arbitraryHost = new CapsuleVirusGameHost(
      () => new FakeRenderer(),
      CAPSULE_VIRUS_DEFAULT_CONFIG,
      {
        initialSession: arbitrarySession,
        scheduling: arbitraryScheduling.adapters
      }
    );
    await arbitraryHost.start(target);
    arbitraryScheduling.fireActive();
    expect(arbitraryHost.currentSnapshot?.logicalTick).toBe(1);
    expect(arbitraryHost.currentSnapshot?.state.active).not.toBeNull();

    const divergentRules: CapsuleVirusRules = {
      transition: context => ({
        accepted: true,
        state: context.state,
        events: []
      })
    };
    const divergentSession = createSession({
      initialState: createInitialCapsuleVirusState(
        CAPSULE_VIRUS_DEFAULT_CONFIG
      ),
      rng: createRngState(0x4356_4736),
      scheduler: createInitialCapsuleVirusScheduler(),
      rules: divergentRules
    });
    expect(divergentSession.transition(logicalTick(0, 1)).accepted).toBe(true);
    expect(
      () =>
        new CapsuleVirusGameHost(
          () => new FakeRenderer(),
          CAPSULE_VIRUS_DEFAULT_CONFIG,
          { initialSession: divergentSession }
        )
    ).toThrow("Replay diverged");
    const externalSession = restoredSession();
    const privateHost = new CapsuleVirusGameHost(
      () => new FakeRenderer(),
      CAPSULE_VIRUS_DEFAULT_CONFIG,
      { initialSession: externalSession, readOnly: true }
    );
    await privateHost.start(target);
    const privateSnapshotHash = privateHost.currentSnapshot!.hash;
    const privateTranscriptHash = canonicalHash(privateHost.currentTranscript!);

    expect(externalSession.transition(logicalTick(0, 1)).accepted).toBe(true);
    expect(externalSession.snapshot().hash).not.toBe(privateSnapshotHash);
    expect(privateHost.currentSnapshot!.hash).toBe(privateSnapshotHash);
    expect(canonicalHash(privateHost.currentTranscript!)).toBe(
      privateTranscriptHash
    );
    expect(Object.isFrozen(privateHost.currentSnapshot)).toBe(true);
    expect(Object.isFrozen(privateHost.currentSnapshot!.state)).toBe(true);
    expect(Object.isFrozen(privateHost.currentTranscript)).toBe(true);
    expect(Object.isFrozen(privateHost.currentTranscript!.records)).toBe(true);
  });

  test("partitions suspension reasons and rejects stale cadence after resume and restart", async () => {
    const scheduling = new ManualScheduling();
    const harness = rendererHarness();
    const host = new CapsuleVirusGameHost(
      harness.factory,
      CAPSULE_VIRUS_DEFAULT_CONFIG,
      { scheduling: scheduling.adapters }
    );
    await host.start(target);
    const oldHandle = scheduling.fireActive();
    const tickOneHash = host.currentSnapshot!.hash;

    expect(host.suspend("visibility")).toBe(true);
    expect(host.suspend("resource")).toBe(true);
    scheduling.fire(oldHandle);
    expect(host.currentSnapshot!.hash).toBe(tickOneHash);
    expect(host.resume("visibility")).toBe(true);
    expect(host.view.lifecycle).toBe("suspended");
    expect(host.resume("resource")).toBe(true);
    expect(host.view.lifecycle).toBe("running");
    scheduling.fireActive();
    expect(host.currentSnapshot!.logicalTick).toBe(2);

    const staleHandle = Math.max(...scheduling.callbacks.keys());
    await host.restart();
    const restartedHash = host.currentSnapshot!.hash;
    scheduling.fire(staleHandle);
    expect(host.currentSnapshot!.hash).toBe(restartedHash);
    expect(host.currentSnapshot!.logicalTick).toBe(0);
  });

  test("pauses terminal cadence, rejects further input, restarts cleanly, and disposes exactly once", async () => {
    const scheduling = new ManualScheduling();
    const harness = rendererHarness();
    const host = new CapsuleVirusGameHost(
      harness.factory,
      CAPSULE_VIRUS_DEFAULT_CONFIG,
      { scheduling: scheduling.adapters }
    );
    await host.start(target);
    scheduling.fireActive();

    for (
      let count = 0;
      count < 256 && host.currentSnapshot!.state.status === "playing";
      count += 1
    )
      expect(host.submitIntent(intent(host, { kind: "hard-drop" }))).toBe(true);

    expect(host.currentSnapshot!.state.status).not.toBe("playing");
    const terminalHash = host.currentSnapshot!.hash;
    const terminalRecords = host.currentTranscript!.records.length;
    expect(host.submitIntent(intent(host, { kind: "hard-drop" }))).toBe(false);
    expect(host.currentSnapshot!.hash).toBe(terminalHash);
    expect(host.currentTranscript!.records.length).toBe(terminalRecords);

    await host.restart();
    expect(host.currentSnapshot!.revision).toBe(0);
    expect(host.currentSnapshot!.logicalTick).toBe(0);
    expect(host.currentSnapshot!.state.status).toBe("playing");
    const renderers = [...harness.renderers];
    host.dispose();
    host.dispose();
    expect(host.view.lifecycle).toBe("disposed");
    expect(renderers.every(renderer => renderer.disposeCalls === 1)).toBe(true);
    for (const callback of scheduling.callbacks.values()) callback();
    expect(host.currentSnapshot).toBeNull();
  });

  test("rejects restored sessions with a different exact initial definition", () => {
    const altered = {
      ...CAPSULE_VIRUS_DEFAULT_CONFIG,
      initialViruses: CAPSULE_VIRUS_DEFAULT_CONFIG.initialViruses.slice(1)
    };
    const session = createSession({
      initialState: createInitialCapsuleVirusState(altered),
      rng: createRngState(1),
      scheduler: createInitialCapsuleVirusScheduler(),
      rules: resolveApprovedCapsuleVirusRules(CAPSULE_VIRUS_APPROVAL)
    });
    expect(
      () =>
        new CapsuleVirusGameHost(
          () => new FakeRenderer(),
          CAPSULE_VIRUS_DEFAULT_CONFIG,
          { initialSession: session }
        )
    ).toThrow("different rules defaults");
  });
});

describe("Capsule / Virus recorded playback", () => {
  test("uses only recorded ticks and commands and keeps replay read-only through completion and restart", async () => {
    await withReplayClock(async clock => {
      const recorded = restoredSession();
      recorded.transition(logicalTick(0, 1));
      recorded.transition(command(1, createHardDropCommand()));
      recorded.transition(logicalTick(2, 2));
      const transcript = recorded.transcript();
      const scheduling = new ManualScheduling();
      const harness = rendererHarness();
      const host = new CapsuleVirusGameHost(
        harness.factory,
        CAPSULE_VIRUS_DEFAULT_CONFIG,
        {
          scheduling: scheduling.adapters,
          replay: { createSession: restoredSession, transcript }
        }
      );
      try {
        await host.start(target);
        const renderer = harness.renderers[0]!;
        expect(renderer.frames.at(-1)?.snapshot).toEqual(
          transcript.initialSnapshot
        );
        expect(scheduling.callbacks.size).toBe(0);
        clock.fire();
        expect(host.currentSnapshot?.logicalTick).toBe(1);
        expect(renderer.eventBatches.at(-1)).toEqual(
          transcript.records[0]!.events
        );
        expect(host.submitIntent(intent(host, { kind: "hard-drop" }))).toBe(
          false
        );
        host.replayPlayback!.pause();
        host.suspend("visibility");
        host.resume("visibility");
        expect(clock.pending.size).toBe(0);
        expect(host.submitIntent(intent(host, { kind: "hard-drop" }))).toBe(
          false
        );
        host.replayPlayback!.play();
        clock.fire();
        expect(renderer.eventBatches.at(-1)).toEqual(
          transcript.records[1]!.events
        );
        expect(host.currentSnapshot?.logicalTick).toBe(1);
        clock.fire();
        expect(host.currentSnapshot).toEqual(transcript.finalSnapshot);
        expect(host.currentTranscript).toEqual(transcript);
        expect(host.replayPlayback?.view.status).toBe("completed");
        expect(host.submitIntent(intent(host, { kind: "hard-drop" }))).toBe(
          false
        );
        expect(scheduling.callbacks.size).toBe(0);

        host.replayPlayback!.restart();
        await Promise.resolve();
        await Promise.resolve();
        expect(renderer.disposeCalls).toBe(1);
        expect(harness.renderers.at(-1)?.frames.at(-1)?.snapshot).toEqual(
          transcript.initialSnapshot
        );
        clock.fire();
        expect(host.currentSnapshot?.logicalTick).toBe(1);
      } finally {
        host.dispose();
      }
      for (const callback of clock.callbacks) callback();
      expect(host.currentSnapshot).toBeNull();
      expect(clock.pending.size).toBe(0);
    });
  });
});

test("Capsule / Virus saves resume their exact saved state with live input and native cadence", async () => {
  const saved = restoredSession();
  saved.transition(logicalTick(0, 1));
  const savedSnapshot = saved.snapshot();
  const scheduling = new ManualScheduling();
  const host = new CapsuleVirusGameHost(
    () => new FakeRenderer(),
    CAPSULE_VIRUS_DEFAULT_CONFIG,
    { initialSession: saved, scheduling: scheduling.adapters }
  );
  try {
    await host.start(target);
    expect(host.currentSnapshot).toEqual(savedSnapshot);
    expect(host.replayPlayback).toBeNull();
    expect(host.submitIntent(intent(host, { kind: "hard-drop" }))).toBe(true);
    expect(host.currentTranscript?.records).toHaveLength(2);
    scheduling.fireActive();
    expect(host.currentSnapshot?.logicalTick).toBe(2);
    expect(host.currentTranscript?.records).toHaveLength(3);
  } finally {
    host.dispose();
  }
});
