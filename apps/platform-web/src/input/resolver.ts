import { canonicalSerialize } from "@meshwork/core";
import { bindingErrors } from "./profile";
import type {
  BindingTarget,
  ControlEvent,
  InputProfile,
  LayerState,
  ResolvedEvent
} from "./types";

/** A usable binding with its chord members in canonical form. */
type Trigger = { members: readonly string[]; target: BindingTarget };

export type Resolver = {
  /** Resolves one device transition into guest events stamped with the event's `at`. */
  handle(event: ControlEvent): ResolvedEvent[];
  /** Releases held actions, controls and hold layers; toggled layers stay on and a one-shot disarms. */
  releaseAll(at: number): ResolvedEvent[];
  /** Host-only layer state for the UI. */
  layers(): LayerState;
  /** Releases everything at `at`, then resolves with `profile`. */
  setProfile(profile: InputProfile, at: number): ResolvedEvent[];
};

/**
 * Turns device transitions into action presses and releases. Active layers are checked from the
 * highest index down to the base; the first layer with a matching binding wins, so unbound triggers
 * fall through. Within a layer the longest matching chord wins, ties going to profile order.
 */
export function createResolver(profile: InputProfile): Resolver {
  /** Usable bindings per layer, in profile order. */
  let table: Trigger[][] = [];
  const down = new Set<string>();
  /** Triggered chords whose controls are still held: action holds and hold layers. */
  let instances: Trigger[] = [];
  /** How many instances hold each action; insertion order is press order. */
  const counts = new Map<string, number>();
  const holds = new Map<number, number>();
  const toggled = new Set<number>();
  let oneshot: number | null = null;

  function load(next: InputProfile): void {
    table = next.layers.map(() => []);
    for (const binding of next.bindings)
      if (bindingErrors(next, binding).length === 0)
        table[binding.layer]?.push({
          members: binding.chord.map(control => canonicalSerialize(control)),
          target: { ...binding.target }
        });
    for (const layer of toggled)
      if (layer >= table.length) toggled.delete(layer);
  }

  function press(action: string, at: number, events: ResolvedEvent[]): void {
    const count = counts.get(action) ?? 0;
    counts.set(action, count + 1);
    if (count === 0) events.push({ kind: "press", action, at });
  }

  function release(action: string, at: number, events: ResolvedEvent[]): void {
    const count = counts.get(action) ?? 0;
    if (count > 1) counts.set(action, count - 1);
    else if (counts.delete(action))
      events.push({ kind: "release", action, at });
  }

  function trigger(key: string, at: number, momentary: boolean) {
    const events: ResolvedEvent[] = [];
    const active = new Set([0, ...holds.keys(), ...toggled]);
    if (oneshot !== null) active.add(oneshot);
    for (const layer of [...active].sort((a, b) => b - a)) {
      let best: Trigger | undefined;
      for (const candidate of table[layer] ?? [])
        if (
          (!best || candidate.members.length > best.members.length) &&
          candidate.members.includes(key) &&
          candidate.members.every(member => member === key || down.has(member))
        )
          best = candidate;
      if (!best) continue;
      const { target } = best;
      if (target.kind === "action") {
        press(target.action, at, events);
        if (momentary) release(target.action, at, events);
        else instances.push(best);
        oneshot = null;
      } else if (target.mode === "hold") {
        if (!momentary) {
          holds.set(target.layer, (holds.get(target.layer) ?? 0) + 1);
          instances.push(best);
        }
      } else if (target.mode === "toggle") {
        if (!toggled.delete(target.layer)) toggled.add(target.layer);
      } else oneshot = oneshot === target.layer ? null : target.layer;
      break;
    }
    return events;
  }

  function lift(key: string, at: number) {
    const events: ResolvedEvent[] = [];
    const remaining: Trigger[] = [];
    for (const instance of instances) {
      const { target } = instance;
      if (!instance.members.includes(key)) remaining.push(instance);
      else if (target.kind === "action") release(target.action, at, events);
      else {
        const count = (holds.get(target.layer) ?? 0) - 1;
        if (count > 0) holds.set(target.layer, count);
        else holds.delete(target.layer);
      }
    }
    instances = remaining;
    return events;
  }

  function releaseAll(at: number): ResolvedEvent[] {
    const events = [...counts.keys()].map(action => ({
      kind: "release" as const,
      action,
      at
    }));
    counts.clear();
    instances = [];
    holds.clear();
    down.clear();
    oneshot = null;
    return events;
  }

  load(profile);
  return {
    handle(event) {
      const key = canonicalSerialize(event.control);
      if (event.kind === "impulse") return trigger(key, event.at, true);
      if (event.kind === "up")
        return down.delete(key) ? lift(key, event.at) : [];
      if (down.has(key)) return [];
      down.add(key);
      return trigger(key, event.at, false);
    },
    releaseAll,
    layers() {
      return {
        held: [...holds.keys()].sort((a, b) => a - b),
        toggled: [...toggled].sort((a, b) => a - b),
        oneshot
      };
    },
    setProfile(next, at) {
      const events = releaseAll(at);
      load(next);
      return events;
    }
  };
}
