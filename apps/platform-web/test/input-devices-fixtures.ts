import type {
  DeviceEnvironment,
  PadSnapshot
} from "../src/input/devices/common";
import type { ControlEvent } from "../src/input/types";

/** An element stand-in that counts attached listeners and records pointer capture. */
export class FakeTarget extends EventTarget {
  /** Listeners still attached; adapters detach through their abort signal. */
  listeners = 0;
  readonly captured = new Set<number>();
  rect = { left: 0, top: 0, width: 200, height: 100 };

  override addEventListener(
    type: string,
    callback: EventListenerOrEventListenerObject | null,
    options?: AddEventListenerOptions | boolean
  ): void {
    super.addEventListener(type, callback, options);
    if (callback === null) return;
    this.listeners += 1;
    const signal = typeof options === "object" ? options.signal : undefined;
    signal?.addEventListener(
      "abort",
      () => {
        this.listeners -= 1;
      },
      { once: true }
    );
  }

  setPointerCapture(pointerId: number): void {
    this.captured.add(pointerId);
  }

  getBoundingClientRect(): {
    left: number;
    top: number;
    width: number;
    height: number;
  } {
    return this.rect;
  }
}

export class FakeDocument extends FakeTarget {
  visibilityState: DocumentVisibilityState = "visible";

  setVisibility(state: DocumentVisibilityState): void {
    this.visibilityState = state;
    this.dispatchEvent(new Event("visibilitychange"));
  }
}

/** Fake browser services; one manual clock drives both `now` and timers. */
export function fakeEnvironment() {
  const window = new FakeTarget();
  const document = new FakeDocument();
  const screen = { orientation: { angle: 0 } };
  const pads: (PadSnapshot | null)[] = [];
  const frames = new Map<number, () => void>();
  const timers = new Map<number, { due: number; callback: () => void }>();
  let handles = 0;
  let time = 0;
  const environment: DeviceEnvironment = {
    window,
    document,
    screen,
    getGamepads: () => pads,
    requestFrame: callback => {
      handles += 1;
      frames.set(handles, callback);
      return handles;
    },
    cancelFrame: handle => {
      frames.delete(handle);
    },
    setTimer: (callback, ms) => {
      handles += 1;
      timers.set(handles, { due: time + ms, callback });
      return handles;
    },
    clearTimer: handle => {
      timers.delete(handle);
    }
  };
  return {
    environment,
    window,
    document,
    screen,
    pads,
    now: (): number => time,
    /** Moves the clock forward and runs the timers that came due. */
    advance: (ms: number): void => {
      time += ms;
      for (const [handle, timer] of Array.from(timers)) {
        if (timer.due > time || !timers.has(handle)) continue;
        timers.delete(handle);
        timer.callback();
      }
    },
    /** Runs the animation frames requested so far. */
    frame: (): void => {
      const due = [...frames.values()];
      frames.clear();
      for (const callback of due) callback();
    },
    pendingFrames: (): number => frames.size,
    pendingTimers: (): number => timers.size
  };
}

export function recorder() {
  const events: ControlEvent[] = [];
  return {
    events,
    emit: (event: ControlEvent): void => {
      events.push(event);
    },
    /** Returns the events recorded since the last call. */
    take: (): ControlEvent[] => events.splice(0)
  };
}

/**
 * Dispatches a cancelable synthetic event carrying `fields` (DOM event classes
 * do not exist here). `origin` stands in for the element the event came from.
 */
export function dispatch<T extends object>(
  target: EventTarget,
  type: string,
  fields: T,
  origin?: object
): Event & T {
  const event = Object.assign(new Event(type, { cancelable: true }), fields);
  if (origin !== undefined)
    Object.defineProperty(event, "target", { value: origin });
  target.dispatchEvent(event);
  return event;
}

export function key(
  target: EventTarget,
  type: "keydown" | "keyup",
  code: string,
  fields: { repeat?: boolean; isComposing?: boolean; key?: string } = {},
  origin?: object
): Event {
  return dispatch(
    target,
    type,
    { code, key: code, repeat: false, isComposing: false, ...fields },
    origin
  );
}

export type PointerFields = {
  pointerId?: number;
  pointerType?: string;
  button?: number;
  buttons?: number;
  clientX?: number;
  clientY?: number;
};

export function pointer(
  target: EventTarget,
  type: string,
  fields: PointerFields = {},
  origin?: object
): Event {
  return dispatch(
    target,
    type,
    {
      pointerId: 1,
      pointerType: "touch",
      button: type === "pointermove" ? -1 : 0,
      buttons: type === "pointerdown" ? 1 : 0,
      clientX: 0,
      clientY: 0,
      ...fields
    },
    origin
  );
}

/** A gamepad snapshot with the given buttons pressed. */
export function pad(
  pressed: readonly number[],
  axes: readonly number[] = []
): PadSnapshot {
  const count = Math.max(17, ...pressed.map(button => button + 1));
  return {
    buttons: Array.from({ length: count }, (_, index) => ({
      pressed: pressed.includes(index)
    })),
    axes
  };
}
