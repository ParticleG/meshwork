import { canonicalHash, type JsonValue } from "@meshwork/core";
import type { ValidatedNmeshPackage } from "@meshwork/package-format";
import { RECORD_RUNTIME } from "./engine/identity";
import {
  readScene,
  type Effect,
  type ImageRef,
  type Input,
  type Scene
} from "./scene";

export type StoredRecord = {
  id: string;
  title: string;
  kind: "save" | "replay";
  createdAt: number;
  packageId: string;
  version: string;
};
export const MAX_RECORD_STEPS = 100_000;
export type Pin = { id: string; version: string; digest: string };
export type Step = { input: Input; hash: string };
export type SessionRecord = StoredRecord & {
  guestAbiVersion?: number;
  engineIdentity?: string;
  seed: number;
  pins: Pin[];
  initialHash: string;
  steps: Step[];
};
export interface GameSession {
  readonly mode: "live" | "replay";
  readonly scene: Scene;
  readonly position: number;
  readonly seed: number;
  readonly length: number;
  input(value: Input): Promise<void>;
  next(): Promise<void>;
  save(kind: StoredRecord["kind"]): Promise<void>;
  assetUrl(image: ImageRef): string | undefined;
  close(): void;
}
interface SessionOptions {
  guest: {
    initial(seed: number): Promise<JsonValue>;
    update(state: JsonValue, input: Input): Promise<JsonValue>;
    view(state: JsonValue): Promise<unknown>;
    close(): void;
  };
  root: ValidatedNmeshPackage;
  graph: readonly ValidatedNmeshPackage[];
  pins: Pin[];
  seed: number;
  record?: SessionRecord;
  execute(effect: Effect): Promise<JsonValue>;
  persist(record: SessionRecord): Promise<void>;
  controller: AbortController;
}
const MAX_EFFECT_CHAIN = 32;

function assertSceneInput(
  scene: Scene,
  input: Exclude<Input, { type: "effect" }>
) {
  if (
    input.type === "cell" &&
    (!Number.isInteger(input.x) ||
      !Number.isInteger(input.y) ||
      input.x < 0 ||
      input.x >= scene.width ||
      input.y < 0 ||
      input.y >= scene.height)
  )
    throw new Error("Cell outside the board");
  if (input.type === "action" && !scene.actions.some(a => a.id === input.id))
    throw new Error("Unknown scene action");
  if (input.type === "tick" && !scene.tickMs)
    throw new Error("No scheduled tick");
}

/** Replay drives the same VM as live play, including view calls, but never invokes a host effect. */
export async function createGameSession(
  opts: SessionOptions
): Promise<GameSession> {
  const { guest, record, seed, controller } = opts;
  const urls = new Map<string, string>();
  const close = () => {
    if (controller.signal.aborted) return;
    controller.abort();
    guest.close();
    for (const url of urls.values()) URL.revokeObjectURL(url);
    urls.clear();
  };
  try {
    const mode = record?.kind === "replay" ? "replay" : "live";
    let state = await guest.initial(seed);
    const initialHash = canonicalHash(state);
    if (record && initialHash !== record.initialHash)
      throw new Error("Initial state no longer matches this record");
    let scene = readScene(await guest.view(state));
    const steps = record?.steps.slice() ?? [];
    const pendingEffects = [...(record ? (scene.effects ?? []) : [])];
    let effectCount = pendingEffects.length;
    let position = 0;
    let busy = false;
    async function exclusive(fn: () => Promise<void>) {
      controller.signal.throwIfAborted();
      if (busy) throw new Error("A session operation is already in progress");
      busy = true;
      try {
        await fn();
      } finally {
        busy = false;
      }
    }
    async function advance(input: Input, expected?: Step) {
      if (!expected && steps.length >= MAX_RECORD_STEPS)
        throw new Error("Session input limit reached");
      try {
        const updated = await guest.update(state, input);
        const hash = canonicalHash(updated);
        if (expected && hash !== expected.hash)
          throw new Error(`Replay diverged at input ${position + 1}`);
        const view = readScene(await guest.view(updated));
        controller.signal.throwIfAborted();
        if (!expected) steps.push({ input, hash });
        state = updated;
        scene = view;
        position++;
      } catch (error) {
        close();
        throw error;
      }
    }
    async function advanceRecorded(step: Step) {
      const input = step.input;
      if (input.type === "effect") {
        if (input.id !== pendingEffects.shift()?.id)
          throw new Error(`Unexpected effect at record input ${position + 1}`);
      } else {
        if (pendingEffects.length)
          throw new Error(`Missing effect before record input ${position + 1}`);
        assertSceneInput(scene, input);
        effectCount = 0;
      }
      await advance(input, step);
      const effects = scene.effects ?? [];
      effectCount += effects.length;
      pendingEffects.push(...effects);
      if (effectCount > MAX_EFFECT_CHAIN)
        throw new Error("Application effect chain exceeds the limit");
      if (position === steps.length && pendingEffects.length)
        throw new Error("Record ends before all effect results");
    }
    async function deliverEffects() {
      // Effects are commands emitted on a transition, not polling subscriptions.
      const queue = [...(scene.effects ?? [])];
      for (let i = 0; i < queue.length; i++) {
        if (queue.length > MAX_EFFECT_CHAIN) {
          close();
          throw new Error("Application effect chain exceeds the limit");
        }
        const effect = queue[i]!;
        const value = await opts.execute(effect);
        controller.signal.throwIfAborted();
        await advance({ type: "effect", id: effect.id, value });
        queue.push(...(scene.effects ?? []));
      }
    }
    if (!record) await deliverEffects();
    else {
      if (steps.length === 0 && pendingEffects.length)
        throw new Error("Record ends before all effect results");
      if (mode === "live")
        for (const step of steps) await advanceRecorded(step);
    }
    const identity = opts.root.manifest.package;
    return {
      mode,
      seed,
      get scene() {
        return scene;
      },
      get position() {
        return position;
      },
      get length() {
        return steps.length;
      },
      close,
      input(value) {
        return exclusive(async () => {
          if (mode !== "live" || value.type === "effect")
            throw new Error("Input is not allowed");
          assertSceneInput(scene, value);
          await advance(value);
          await deliverEffects();
        });
      },
      next() {
        return exclusive(async () => {
          if (mode !== "replay") throw new Error("Session is not a replay");
          const step = steps[position];
          if (!step) return;
          try {
            await advanceRecorded(step);
          } catch (error) {
            close();
            throw error;
          }
        });
      },
      save(kind) {
        return exclusive(async () => {
          if (mode !== "live") throw new Error("Replay is read-only");
          await opts.persist({
            ...RECORD_RUNTIME,
            id: crypto.randomUUID(),
            title: identity.title ?? identity.id,
            kind,
            createdAt: Date.now(),
            packageId: identity.id,
            version: identity.version,
            seed,
            initialHash,
            steps: steps.slice(),
            pins: opts.pins
          });
        });
      },
      assetUrl(ref) {
        if (controller.signal.aborted) return;
        const matches = opts.graph.filter(
          ({ manifest: { package: p } }) =>
            ref.package === p.id || ref.package === `${p.id}@${p.version}`
        );
        const pkg = matches.length === 1 ? matches[0] : undefined;
        const file = pkg?.manifest.files[ref.path];
        const bytes = pkg?.entries[ref.path];
        if (
          !file ||
          !bytes ||
          (file.mediaType !== "image/png" && file.mediaType !== "image/webp")
        )
          return;
        let url = urls.get(file.sha256);
        if (!url) {
          url = URL.createObjectURL(
            new Blob([new Uint8Array(bytes)], { type: file.mediaType })
          );
          urls.set(file.sha256, url);
        }
        return url;
      }
    };
  } catch (error) {
    close();
    throw error;
  }
}
