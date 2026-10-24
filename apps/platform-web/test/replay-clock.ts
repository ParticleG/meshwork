import type { ReplayPlaybackScheduling } from "../src/features/records/replay-playback";

export class ManualReplayClock {
  readonly pending = new Map<number, () => void>();
  readonly callbacks: (() => void)[] = [];
  readonly delays: number[] = [];
  #nextHandle = 1;
  readonly scheduling: ReplayPlaybackScheduling = {
    setTimeout: (callback, delayMs) => {
      const handle = this.#nextHandle++;
      this.pending.set(handle, callback);
      this.callbacks.push(callback);
      this.delays.push(delayMs);
      return handle;
    },
    clearTimeout: handle => {
      this.pending.delete(handle);
    }
  };

  fire(): void {
    const next = this.pending.entries().next().value;
    if (!next) throw new Error("No replay presentation callback is scheduled");
    this.pending.delete(next[0]);
    next[1]();
  }
}

export async function withReplayClock(
  run: (clock: ManualReplayClock) => Promise<void>
): Promise<void> {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  const clock = new ManualReplayClock();
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: clock.scheduling
  });
  try {
    await run(clock);
  } finally {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  }
}
