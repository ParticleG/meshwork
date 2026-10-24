import { describe, expect, test } from "bun:test";
import { command, createRngState, createSession } from "@meshwork/core";
import {
  createInitialMicroTacticsState,
  findMovementPath,
  listEffectTargets,
  listReachableLocations,
  MICRO_TACTICS_APPROVAL,
  resolveApprovedMicroTacticsRules
} from "../src/rulesets/micro-tactics";
import type {
  MicroTacticsProjectionMode,
  MicroTacticsRenderer,
  MicroTacticsRendererCallbacks,
  MicroTacticsRendererFrame,
  MicroTacticsRendererIntent
} from "../src/renderer/pixi";
import {
  MicroTacticsGameHost,
  type MicroTacticsSession
} from "../src/features/play/micro-tactics-game-host";
import {
  axialHexRadius2Config,
  squareProjectionProofConfig
} from "./rulesets/micro-tactics/fixtures";
import { withReplayClock } from "./replay-clock";

class FakeRenderer implements MicroTacticsRenderer {
  callbacks: MicroTacticsRendererCallbacks | null = null;
  readonly frames: MicroTacticsRendererFrame[] = [];
  readonly consumedEventCounts: number[] = [];
  mountCalls = 0;
  resizeCalls = 0;
  suspendCalls = 0;
  resumeCalls = 0;
  disposeCalls = 0;
  mountError: Error | null = null;
  syncError: Error | null = null;

  async mount(
    _target: HTMLElement,
    callbacks: MicroTacticsRendererCallbacks
  ): Promise<void> {
    this.mountCalls += 1;
    this.callbacks = callbacks;
    if (this.mountError) throw this.mountError;
  }

  syncFrame(frame: MicroTacticsRendererFrame): void {
    if (this.syncError) {
      const error = this.syncError;
      this.syncError = null;
      throw error;
    }
    this.frames.push(frame);
  }

  consumeEvents(events: readonly unknown[]): void {
    this.consumedEventCounts.push(events.length);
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

  emit(intent: MicroTacticsRendererIntent): void {
    this.callbacks?.onIntent(intent);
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

function currentRenderer(harness: RendererHarness): FakeRenderer {
  return harness.renderers.at(-1)!;
}

function locationIntent(
  host: MicroTacticsGameHost,
  locationId: string
): MicroTacticsRendererIntent {
  return {
    kind: "location",
    revision: host.view.revision!,
    locationId
  };
}

const target = {} as HTMLElement;

describe("MicroTacticsGameHost", () => {
  test("plays select, move, act, and end-turn only through semantic intents", async () => {
    const harness = rendererHarness();
    const host = new MicroTacticsGameHost(
      harness.factory,
      axialHexRadius2Config
    );
    await host.start(target);
    const renderer = currentRenderer(harness);

    renderer.emit(locationIntent(host, "hex:-2,0"));
    expect(host.view.phase).toBe("move");
    expect(host.view.activeUnitId).toBe("alpha-scout");

    renderer.emit({
      kind: "hover-location",
      revision: host.view.revision!,
      locationId: "hex:0,0"
    });
    expect(host.view.pathPreview).toEqual(
      findMovementPath(host.currentSnapshot!.state, "alpha-scout", "hex:0,0")
    );

    renderer.emit(locationIntent(host, "hex:0,0"));
    expect(host.view.phase).toBe("act");
    expect(host.view.selectedEffectId).toBe("strike");

    renderer.emit(locationIntent(host, "hex:2,0"));
    expect(host.view.phase).toBe("end-turn");
    expect(host.endTurn()).toBe(true);
    expect(host.view).toMatchObject({
      phase: "select",
      turnNumber: 2,
      activePlayerId: "beta",
      activeUnitId: null
    });
    expect(host.currentTranscript?.records).toHaveLength(4);
  });

  test("derives every renderer frame and view query from one snapshot revision", async () => {
    const harness = rendererHarness();
    const host = new MicroTacticsGameHost(
      harness.factory,
      axialHexRadius2Config
    );
    await host.start(target);
    const renderer = currentRenderer(harness);
    renderer.emit(locationIntent(host, "hex:-2,0"));

    const moveFrame = renderer.frames.at(-1)!;
    expect(moveFrame.revision).toBe(moveFrame.snapshot.revision);
    expect(moveFrame.reachableLocations).toEqual(
      listReachableLocations(moveFrame.snapshot.state, "alpha-scout")
    );
    expect(host.view.revision).toBe(moveFrame.revision);
    expect(host.view.reachableLocations).toBe(moveFrame.reachableLocations);

    renderer.emit(locationIntent(host, "hex:0,0"));
    const actFrame = renderer.frames.at(-1)!;
    expect(actFrame.revision).toBe(actFrame.snapshot.revision);
    expect(actFrame.effectTargets).toEqual(
      listEffectTargets(actFrame.snapshot.state, "alpha-scout", "strike")
    );
    expect(host.view.effectTargets).toBe(actFrame.effectTargets);
  });

  test("drops malformed and stale intents before the approved session", async () => {
    const harness = rendererHarness();
    const host = new MicroTacticsGameHost(
      harness.factory,
      axialHexRadius2Config
    );
    await host.start(target);
    const before = host.currentTranscript!.records.length;
    const revision = host.view.revision!;

    expect(host.submitIntent({})).toBe(false);
    expect(
      host.submitIntent({
        kind: "location",
        revision: revision + 1,
        locationId: "hex:-2,0"
      })
    ).toBe(false);
    expect(
      host.submitIntent({
        kind: "location",
        revision,
        locationId: "hex:-2,0",
        command: "activate-unit"
      })
    ).toBe(false);
    expect(
      host.submitIntent(
        Object.create(
          { kind: "location" },
          {
            revision: { value: revision, enumerable: true },
            locationId: { value: "hex:-2,0", enumerable: true }
          }
        )
      )
    ).toBe(false);
    expect(host.currentTranscript!.records).toHaveLength(before);
    expect(host.view.revision).toBe(revision);
  });

  test("projection remounts are byte-neutral to square authority", async () => {
    const harness = rendererHarness();
    const host = new MicroTacticsGameHost(
      harness.factory,
      squareProjectionProofConfig,
      { initialProjection: "square-orthographic" }
    );
    await host.start(target);
    currentRenderer(harness).emit(locationIntent(host, "square:0,1"));
    const beforeHash = host.currentSnapshot!.hash;
    const beforeRecords = host.currentTranscript!.records.length;
    const priorRenderer = currentRenderer(harness);

    await host.setProjection("square-isometric");

    expect(host.view.projection).toBe("square-isometric");
    expect(host.currentSnapshot!.hash).toBe(beforeHash);
    expect(host.currentTranscript!.records).toHaveLength(beforeRecords);
    expect(priorRenderer.disposeCalls).toBe(1);
    expect(currentRenderer(harness).frames.at(-1)).toMatchObject({
      revision: host.view.revision,
      projection: "square-isometric"
    });
  });

  test("retries presentation after a nonzero-session sync failure without changing authority bytes", async () => {
    const harness = rendererHarness();
    const host = new MicroTacticsGameHost(
      harness.factory,
      axialHexRadius2Config
    );
    await host.start(target);
    const failedRenderer = currentRenderer(harness);
    failedRenderer.emit(locationIntent(host, "hex:-2,0"));
    expect(host.view.revision).toBeGreaterThan(0);
    const snapshotBytes = JSON.stringify(host.currentSnapshot);
    const transcriptBytes = JSON.stringify(host.currentTranscript);

    failedRenderer.syncError = new Error("sync failed");
    failedRenderer.emit({
      kind: "hover-location",
      revision: host.view.revision!,
      locationId: "hex:0,0"
    });
    expect(host.view).toMatchObject({
      lifecycle: "error",
      error: "sync failed"
    });
    expect(failedRenderer.disposeCalls).toBe(1);

    await host.retryPresentation();

    expect(host.view.lifecycle).toBe("running");
    expect(JSON.stringify(host.currentSnapshot)).toBe(snapshotBytes);
    expect(JSON.stringify(host.currentTranscript)).toBe(transcriptBytes);
    expect(currentRenderer(harness)).not.toBe(failedRenderer);
    expect(currentRenderer(harness).frames.at(-1)?.revision ?? null).toBe(
      host.view.revision
    );
  });

  test("recovers a mount failure by remounting the same authoritative session", async () => {
    const harness = rendererHarness();
    let failFirstMount = true;
    const host = new MicroTacticsGameHost(() => {
      const renderer = harness.factory();
      if (failFirstMount) {
        failFirstMount = false;
        renderer.mountError = new Error("mount failed");
      }
      return renderer;
    }, axialHexRadius2Config);

    const failedStart = host.start(target);
    expect(failedStart).rejects.toThrow("mount failed");
    await failedStart.catch(() => undefined);
    const snapshotBytes = JSON.stringify(host.currentSnapshot);
    const transcriptBytes = JSON.stringify(host.currentTranscript);
    expect(host.view.lifecycle).toBe("error");
    expect(harness.renderers[0]?.disposeCalls).toBe(1);

    await host.retryPresentation();

    expect(host.view.lifecycle).toBe("running");
    expect(JSON.stringify(host.currentSnapshot)).toBe(snapshotBytes);
    expect(JSON.stringify(host.currentTranscript)).toBe(transcriptBytes);
    expect(harness.renderers).toHaveLength(2);
  });

  test("orthographic and isometric sessions produce identical command state", async () => {
    async function play(
      projection: MicroTacticsProjectionMode
    ): Promise<Readonly<{ hash: string; records: number }>> {
      const harness = rendererHarness();
      const host = new MicroTacticsGameHost(
        harness.factory,
        squareProjectionProofConfig,
        { initialProjection: projection }
      );
      await host.start(target);
      const renderer = currentRenderer(harness);
      renderer.emit(locationIntent(host, "square:0,1"));
      renderer.emit(locationIntent(host, "square:0,0"));
      expect(host.skipPhase()).toBe(true);
      expect(host.endTurn()).toBe(true);
      return {
        hash: host.currentSnapshot!.hash,
        records: host.currentTranscript!.records.length
      };
    }

    expect(await play("square-orthographic")).toEqual(
      await play("square-isometric")
    );
  });

  test("restores a matching approved session and disposes exactly once", async () => {
    const initialSession = createSession({
      initialState: createInitialMicroTacticsState(axialHexRadius2Config),
      rng: createRngState(19),
      rules: resolveApprovedMicroTacticsRules(MICRO_TACTICS_APPROVAL)
    }) as MicroTacticsSession;
    const harness = rendererHarness();
    const host = new MicroTacticsGameHost(
      harness.factory,
      axialHexRadius2Config,
      { initialSession }
    );
    await host.start(target);
    const renderer = currentRenderer(harness);

    host.dispose();
    host.dispose();

    expect(renderer.disposeCalls).toBe(1);
    expect(host.view.lifecycle).toBe("disposed");
    expect(host.currentSnapshot).toBeNull();
    expect(
      host.submitIntent({
        kind: "location",
        revision: 0,
        locationId: "hex:-2,0"
      })
    ).toBe(false);
  });
});

describe("Micro Tactics recorded playback", () => {
  test("renders recorded phases in order and blocks every semantic input when playing, paused, or complete", async () => {
    await withReplayClock(async clock => {
      const createInitialSession = (): MicroTacticsSession =>
        createSession({
          initialState: createInitialMicroTacticsState(axialHexRadius2Config),
          rng: createRngState(19),
          rules: resolveApprovedMicroTacticsRules(MICRO_TACTICS_APPROVAL)
        });
      const recorded = createInitialSession();
      recorded.transition(
        command(0, {
          schemaVersion: 1,
          kind: "activate-unit",
          turnNumber: 1,
          playerId: "alpha",
          unitId: "alpha-scout"
        })
      );
      recorded.transition(
        command(1, {
          schemaVersion: 1,
          kind: "skip-move",
          turnNumber: 1,
          playerId: "alpha",
          unitId: "alpha-scout"
        })
      );
      recorded.transition(
        command(2, {
          schemaVersion: 1,
          kind: "skip-act",
          turnNumber: 1,
          playerId: "alpha",
          unitId: "alpha-scout"
        })
      );
      const transcript = recorded.transcript();
      const harness = rendererHarness();
      const host = new MicroTacticsGameHost(
        harness.factory,
        axialHexRadius2Config,
        {
          replay: { createSession: createInitialSession, transcript }
        }
      );
      try {
        await host.start(target);
        const renderer = currentRenderer(harness);
        expect(renderer.frames.at(-1)?.snapshot).toEqual(
          transcript.initialSnapshot
        );
        expect(host.submitIntent(locationIntent(host, "hex:-2,0"))).toBe(false);
        clock.fire();
        expect(host.view.phase).toBe("move");
        expect(host.skipPhase()).toBe(false);
        expect(renderer.frames.at(-1)?.snapshot).toEqual(host.currentSnapshot!);
        expect(renderer.frames.at(-1)?.snapshot.nextSequence).toBe(1);
        host.suspend();
        const stale = clock.callbacks.at(-1)!;
        stale();
        expect(host.currentTranscript?.records).toHaveLength(1);
        host.resume();
        clock.fire();
        expect(host.view.phase).toBe("act");
        host.replayPlayback!.pause();
        expect(host.selectEffect("strike")).toBe(false);
        expect(host.skipPhase()).toBe(false);
        expect(clock.pending.size).toBe(0);
        host.replayPlayback!.play();
        clock.fire();
        expect(host.view.phase).toBe("end-turn");
        expect(host.endTurn()).toBe(false);
        expect(host.currentSnapshot).toEqual(transcript.finalSnapshot);
        expect(host.currentTranscript).toEqual(transcript);
        expect(host.replayPlayback?.view.status).toBe("completed");
        expect(renderer.consumedEventCounts.filter(count => count > 0)).toEqual(
          transcript.records
            .map(record => record.events.length)
            .filter(count => count > 0)
        );
      } finally {
        host.dispose();
      }
      for (const callback of clock.callbacks) callback();
      expect(host.currentSnapshot).toBeNull();
      expect(clock.pending.size).toBe(0);
    });
  });
});
