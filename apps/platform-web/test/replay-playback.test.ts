import { describe, expect, test } from "bun:test";
import {
  command,
  createRngState,
  createSession,
  logicalTick,
  type ReferenceSession,
  type SimulationInput
} from "@meshwork/core";
import {
  ReplayPlayback,
  type ReplayPlaybackSource,
  type ReplayPlaybackView
} from "../src/features/records/replay-playback";
import { ManualReplayClock } from "./replay-clock";

function initialSession(): ReferenceSession<number, number, number> {
  return createSession<number, number, number>({
    initialState: 0,
    rng: createRngState(11),
    rules: {
      transition: ({ state, input }) => {
        if (input.kind === "command" && input.command < 0)
          return { accepted: false, reason: "negative", details: null };
        const next = state + (input.kind === "tick" ? 10 : input.command);
        return { accepted: true, state: next, events: [next] };
      }
    }
  });
}

function source(empty = false): ReplayPlaybackSource<number, number, number> {
  const session = initialSession();
  if (!empty) {
    session.transition(command(0, 2));
    session.transition(logicalTick(1, 1));
    session.transition(command(2, -1));
    session.transition(command(3, 5));
  }
  return { createSession: initialSession, transcript: session.transcript() };
}

function harness(empty = false) {
  const clock = new ManualReplayClock();
  const replay = source(empty);
  const states: number[] = [];
  const inputs: SimulationInput<number>[] = [];
  const eventBatches: (readonly number[])[] = [];
  const views: ReplayPlaybackView[] = [];
  const playback = new ReplayPlayback({
    source: replay,
    scheduling: clock.scheduling,
    onReset: session => states.push(session.snapshot().state),
    onTransition: (result, snapshot) => {
      inputs.push(result.input);
      states.push(snapshot.state);
      eventBatches.push(result.events.map(envelope => envelope.event));
    }
  });
  playback.subscribe(view => views.push(view));
  return { playback, clock, replay, states, inputs, eventBatches, views };
}

describe("verified transcript presentation playback", () => {
  test("shows initial and every intermediate result in exact command/tick order before completion", () => {
    const { playback, clock, replay, states, inputs, eventBatches } = harness();
    expect(playback.session.snapshot()).toEqual(
      replay.transcript.initialSnapshot
    );
    playback.start();
    playback.start();
    playback.play();
    expect(states).toEqual([0]);
    expect(clock.pending.size).toBe(1);
    expect(clock.delays).toEqual([500]);

    for (let index = 1; index <= 4; index += 1) {
      clock.fire();
      expect(playback.view.index).toBe(index);
      expect(playback.session.snapshot().nextSequence).toBe(index);
    }
    expect(states).toEqual([0, 2, 12, 12, 17]);
    expect(inputs).toEqual(
      replay.transcript.records.map(record => record.input)
    );
    expect(eventBatches).toEqual([[2], [12], [], [17]]);
    expect(playback.session.snapshot()).toEqual(
      replay.transcript.finalSnapshot
    );
    expect(playback.session.transcript()).toEqual(replay.transcript);
    expect(playback.view).toMatchObject({
      status: "completed",
      index: 4,
      total: 4
    });
    expect(clock.pending.size).toBe(0);
    playback.play();
    playback.resume("visibility");
    expect(clock.pending.size).toBe(0);
    playback.dispose();
  });

  test("pause cancels ownership, rejects stale callbacks, and resumes at the next input only", () => {
    const { playback, clock, states } = harness();
    playback.start();
    const stale = clock.callbacks[0]!;
    playback.pause();
    stale();
    expect(states).toEqual([0]);
    expect(playback.view.status).toBe("paused");
    expect(clock.pending.size).toBe(0);
    playback.play();
    playback.play();
    expect(clock.pending.size).toBe(1);
    stale();
    expect(states).toEqual([0]);
    clock.fire();
    expect(states).toEqual([0, 2]);
    clock.callbacks.at(-2)!();
    expect(states).toEqual([0, 2]);
    playback.dispose();
    expect(clock.pending.size).toBe(0);
  });

  test("visibility and renderer/resource suspensions preserve manual pause and prevent catch-up", () => {
    const { playback, clock, states } = harness();
    playback.start();
    clock.fire();
    playback.suspend("visibility");
    playback.suspend("renderer");
    playback.suspend("resource");
    playback.resume("visibility");
    playback.resume("renderer");
    expect(clock.pending.size).toBe(0);
    expect(states).toEqual([0, 2]);
    playback.pause();
    playback.resume("resource");
    expect(playback.view.status).toBe("paused");
    expect(clock.pending.size).toBe(0);
    playback.play();
    clock.fire();
    expect(states).toEqual([0, 2, 12]);
    expect(playback.session.snapshot().logicalTick).toBe(1);
    playback.dispose();
  });

  test("restart and reopening create independent trusted histories without reusing old timers", () => {
    const first = harness();
    first.playback.start();
    first.clock.fire();
    const priorSession = first.playback.session;
    const stale = first.clock.callbacks.at(-1)!;
    first.playback.suspend("renderer");
    first.playback.restart();
    expect(first.playback.session).not.toBe(priorSession);
    expect(first.states).toEqual([0, 2, 0]);
    expect(first.playback.view.index).toBe(0);
    expect(first.clock.pending.size).toBe(0);
    first.playback.resume("renderer");
    stale();
    expect(first.playback.view.index).toBe(0);
    first.clock.fire();
    expect(first.states).toEqual([0, 2, 0, 2]);
    first.playback.dispose();
    for (const callback of first.clock.callbacks) callback();
    expect(first.states).toEqual([0, 2, 0, 2]);

    const reopened = harness();
    reopened.playback.start();
    expect(reopened.states).toEqual([0]);
    reopened.clock.fire();
    expect(reopened.states).toEqual([0, 2]);
    reopened.playback.dispose();
  });

  test("an empty transcript is already complete and never schedules a simulation input", () => {
    const { playback, clock, replay, inputs, states } = harness(true);
    playback.start();
    playback.play();
    playback.restart();
    expect(playback.view).toMatchObject({
      status: "completed",
      index: 0,
      total: 0
    });
    expect(clock.pending.size).toBe(0);
    expect(inputs).toEqual([]);
    expect(states).toEqual([0, 0]);
    expect(playback.session.snapshot()).toEqual(
      replay.transcript.finalSnapshot
    );
    playback.dispose();
  });

  test("stops visibly instead of accepting a diverged presentation session", () => {
    const replay = source();
    const clock = new ManualReplayClock();
    const playback = new ReplayPlayback({
      source: {
        ...replay,
        transcript: {
          ...replay.transcript,
          records: replay.transcript.records.map((record, index) =>
            index === 0 ? { ...record, revisionHash: "wrong" } : record
          )
        }
      },
      scheduling: clock.scheduling,
      onReset: () => undefined,
      onTransition: () => {
        throw new Error("Diverged transitions must not be presented");
      }
    });
    playback.start();
    clock.fire();
    expect(playback.view.status).toBe("error");
    expect(playback.view.error).toContain("Replay diverged at input 1");
    expect(clock.pending.size).toBe(0);
    playback.play();
    expect(clock.pending.size).toBe(0);
    playback.dispose();
  });
});
