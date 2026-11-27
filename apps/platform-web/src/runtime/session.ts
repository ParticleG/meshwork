import { canonicalHash, type JsonValue } from "@meshwork/core";
import type { ValidatedNmeshPackage } from "@meshwork/package-format";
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
export type Pin = { id: string; version: string; digest: string };
type Step = { input: Input; hash: string };
export type SessionRecord = StoredRecord & {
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
      if (!expected && steps.length >= 100000)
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
    async function deliverEffects() {
      // Effects are commands emitted on a transition, not polling subscriptions.
      const queue = [...(scene.effects ?? [])];
      for (let i = 0; i < queue.length; i++) {
        if (queue.length > 32) {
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
    else if (mode === "live")
      for (const step of steps) await advance(step.input, step);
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
          if (
            value.type === "cell" &&
            (!Number.isInteger(value.x) ||
              !Number.isInteger(value.y) ||
              value.x < 0 ||
              value.x >= scene.width ||
              value.y < 0 ||
              value.y >= scene.height)
          )
            throw new Error("Cell outside the board");
          if (
            value.type === "action" &&
            !scene.actions.some(a => a.id === value.id)
          )
            throw new Error("Unknown scene action");
          if (value.type === "tick" && !scene.tickMs)
            throw new Error("No scheduled tick");
          await advance(value);
          await deliverEffects();
        });
      },
      next() {
        return exclusive(async () => {
          if (mode !== "replay") throw new Error("Session is not a replay");
          const step = steps[position];
          if (step) await advance(step.input, step);
        });
      },
      save(kind) {
        return exclusive(async () => {
          if (mode !== "live") throw new Error("Replay is read-only");
          await opts.persist({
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
