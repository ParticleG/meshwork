import { describe, expect, test } from "bun:test";
import {
  LogicalTickDriver,
  type LogicalTickSchedulingAdapters
} from "../src/features/play/logical-tick-driver";

class FakeIntervalScheduler {
  readonly scheduledIntervals: number[] = [];
  readonly clearedHandles: number[] = [];
  readonly #callbacks = new Map<number, () => void>();
  #nextHandle = 1;

  readonly adapters: LogicalTickSchedulingAdapters<number> = {
    setInterval: (callback, intervalMs) => {
      const handle = this.#nextHandle++;
      this.scheduledIntervals.push(intervalMs);
      this.#callbacks.set(handle, callback);
      return handle;
    },
    clearInterval: handle => {
      this.clearedHandles.push(handle);
      this.#callbacks.delete(handle);
    }
  };

  get activeCount(): number {
    return this.#callbacks.size;
  }

  get activeHandle(): number {
    const handle = this.#callbacks.keys().next().value;
    if (handle === undefined) throw new Error("No active interval");
    return handle;
  }

  callback(handle: number): () => void {
    const callback = this.#callbacks.get(handle);
    if (!callback) throw new Error(`Interval ${handle} is not active`);
    return callback;
  }

  fire(times = 1): void {
    for (let index = 0; index < times; index += 1) {
      this.callback(this.activeHandle)();
    }
  }
}

function createDriver(
  scheduler: FakeIntervalScheduler,
  ticks: number[],
  initialNextTick = 1,
  requestTick: (tick: number) => void = tick => ticks.push(tick)
): LogicalTickDriver<number> {
  return new LogicalTickDriver({
    intervalMs: 25,
    initialNextTick,
    requestTick,
    scheduling: scheduler.adapters
  });
}

const INVALID_POSITIVE_SAFE_INTEGERS = [
  Number.NaN,
  Number.POSITIVE_INFINITY,
  Number.NEGATIVE_INFINITY,
  -1,
  0,
  0.5,
  Number.MAX_SAFE_INTEGER + 1
] as const;

describe("LogicalTickDriver", () => {
  test("continues the exact sequence across start, pause, and resume", () => {
    const scheduler = new FakeIntervalScheduler();
    const ticks: number[] = [];
    const driver = createDriver(scheduler, ticks, 4);

    driver.start();
    scheduler.fire(3);
    driver.pause();

    expect(ticks).toEqual([4, 5, 6]);
    expect(driver.nextTick).toBe(7);
    expect(driver.running).toBe(false);
    expect(scheduler.activeCount).toBe(0);

    driver.resume();
    scheduler.fire(2);

    expect(ticks).toEqual([4, 5, 6, 7, 8]);
    expect(driver.nextTick).toBe(9);
    expect(scheduler.scheduledIntervals).toEqual([25, 25]);
  });

  test("requests exactly one tick per callback without elapsed-time catch-up", () => {
    const scheduler = new FakeIntervalScheduler();
    const ticks: number[] = [];
    const driver = createDriver(scheduler, ticks, 20);

    driver.start();
    const callback = scheduler.callback(scheduler.activeHandle);

    callback();
    expect(ticks).toEqual([20]);
    callback();
    expect(ticks).toEqual([20, 21]);
    expect(scheduler.scheduledIntervals).toEqual([25]);
  });

  test("owns at most one interval across duplicate lifecycle calls", () => {
    const scheduler = new FakeIntervalScheduler();
    const ticks: number[] = [];
    const driver = createDriver(scheduler, ticks);

    driver.pause();
    driver.resume();
    expect(scheduler.activeCount).toBe(0);

    driver.start();
    const firstHandle = scheduler.activeHandle;
    driver.start();
    driver.start();
    expect(scheduler.activeCount).toBe(1);
    expect(scheduler.scheduledIntervals).toEqual([25]);

    driver.pause();
    driver.pause();
    expect(scheduler.activeCount).toBe(0);
    expect(scheduler.clearedHandles).toEqual([firstHandle]);

    driver.resume();
    driver.resume();
    expect(scheduler.activeCount).toBe(1);
    expect(scheduler.scheduledIntervals).toEqual([25, 25]);
  });

  test("releases interval ownership after a callback failure and can resume", () => {
    const scheduler = new FakeIntervalScheduler();
    const ticks: number[] = [];
    const failure = new Error("tick request failed");
    let shouldFail = true;
    const driver = createDriver(scheduler, ticks, 7, tick => {
      ticks.push(tick);
      if (shouldFail) throw failure;
    });

    driver.start();
    expect(() => scheduler.fire()).toThrow(failure);
    expect(ticks).toEqual([7]);
    expect(driver.nextTick).toBe(8);
    expect(driver.running).toBe(false);
    expect(scheduler.activeCount).toBe(0);

    shouldFail = false;
    driver.resume();
    scheduler.fire();
    expect(ticks).toEqual([7, 8]);
    expect(driver.nextTick).toBe(9);
  });

  test("allows a tick callback to pause scheduling reentrantly", () => {
    const scheduler = new FakeIntervalScheduler();
    const ticks: number[] = [];
    let driver: LogicalTickDriver<number>;
    driver = createDriver(scheduler, ticks, 12, tick => {
      ticks.push(tick);
      driver.pause();
    });

    driver.start();
    const handle = scheduler.activeHandle;
    scheduler.fire();

    expect(ticks).toEqual([12]);
    expect(driver.nextTick).toBe(13);
    expect(driver.running).toBe(false);
    expect(scheduler.activeCount).toBe(0);
    expect(scheduler.clearedHandles).toEqual([handle]);
  });

  test("preserves reentrant disposal when a tick callback fails", () => {
    const scheduler = new FakeIntervalScheduler();
    const failure = new Error("tick request failed after disposal");
    let driver: LogicalTickDriver<number>;
    driver = createDriver(scheduler, [], 3, () => {
      driver.dispose();
      throw failure;
    });

    driver.start();
    const handle = scheduler.activeHandle;

    expect(() => scheduler.fire()).toThrow(failure);
    expect(driver.disposed).toBe(true);
    expect(driver.running).toBe(false);
    expect(driver.nextTick).toBe(4);
    expect(scheduler.activeCount).toBe(0);
    expect(scheduler.clearedHandles).toEqual([handle]);

    driver.dispose();
    driver.resume();
    driver.start();
    expect(scheduler.scheduledIntervals).toEqual([25]);
    expect(scheduler.clearedHandles).toEqual([handle]);
  });

  test("validates interval, initial tick, and reset values as positive safe integers", () => {
    const scheduler = new FakeIntervalScheduler();

    for (const intervalMs of INVALID_POSITIVE_SAFE_INTEGERS) {
      expect(
        () =>
          new LogicalTickDriver({
            intervalMs,
            initialNextTick: 1,
            requestTick: () => undefined,
            scheduling: scheduler.adapters
          })
      ).toThrow(RangeError);
    }

    for (const initialNextTick of INVALID_POSITIVE_SAFE_INTEGERS) {
      expect(
        () =>
          new LogicalTickDriver({
            intervalMs: 1,
            initialNextTick,
            requestTick: () => undefined,
            scheduling: scheduler.adapters
          })
      ).toThrow(RangeError);
    }

    const driver = createDriver(scheduler, []);
    for (const nextTick of INVALID_POSITIVE_SAFE_INTEGERS) {
      expect(() => driver.resetNextTick(nextTick)).toThrow(RangeError);
    }
  });

  test("allows reset only while scheduling is stopped", () => {
    const scheduler = new FakeIntervalScheduler();
    const ticks: number[] = [];
    const driver = createDriver(scheduler, ticks);

    driver.resetNextTick(10);
    driver.start();
    expect(() => driver.resetNextTick(30)).toThrow(
      "Cannot reset the next logical tick while running"
    );
    scheduler.fire();
    driver.pause();
    driver.resetNextTick(30);
    driver.resume();
    scheduler.fire();

    expect(ticks).toEqual([10, 30]);
    expect(driver.nextTick).toBe(31);
  });

  test("disposal permanently and idempotently releases scheduling", () => {
    const scheduler = new FakeIntervalScheduler();
    const ticks: number[] = [];
    const driver = createDriver(scheduler, ticks);

    driver.start();
    const handle = scheduler.activeHandle;
    const staleCallback = scheduler.callback(handle);
    driver.dispose();
    driver.dispose();
    driver.pause();
    driver.resume();
    driver.start();
    staleCallback();

    expect(driver.disposed).toBe(true);
    expect(driver.running).toBe(false);
    expect(ticks).toEqual([]);
    expect(scheduler.activeCount).toBe(0);
    expect(scheduler.clearedHandles).toEqual([handle]);
    expect(scheduler.scheduledIntervals).toEqual([25]);
    expect(() => driver.resetNextTick(2)).toThrow(
      "Cannot reset a disposed logical tick driver"
    );
  });

  test("emits the largest safe tick once and stops before overflow", () => {
    const scheduler = new FakeIntervalScheduler();
    const ticks: number[] = [];
    const driver = createDriver(scheduler, ticks, Number.MAX_SAFE_INTEGER);

    driver.start();
    scheduler.fire();

    expect(ticks).toEqual([Number.MAX_SAFE_INTEGER]);
    expect(driver.nextTick).toBeNull();
    expect(driver.running).toBe(false);
    expect(scheduler.activeCount).toBe(0);
    expect(() => driver.resume()).toThrow("Logical tick sequence is exhausted");

    driver.resetNextTick(1);
    driver.resume();
    scheduler.fire();
    expect(ticks).toEqual([Number.MAX_SAFE_INTEGER, 1]);
  });
});
