import { canonicalHash, type JsonValue } from "@meshwork/core";
import type { ValidatedNmeshPackage } from "@meshwork/package-format";
import { coordinate } from "./engine/protocol";
import {
  readScene,
  type Effect,
  type ImageRef,
  type Input,
  type Scene
} from "./scene";
import {
  applySettingsChanges,
  blobContent,
  toGuestSettings,
  type BlobSettingValue,
  type HostSettingsChanges,
  type SettingsSnapshot
} from "./settings";

export type StoredRecord = {
  id: string;
  title: string;
  kind: "save" | "replay";
  createdAt: number;
  packageId: string;
  version: string;
};
export type Pin = { id: string; version: string; digest: string };
/** What the host sends and records; the guest receives `settings` changes as references. */
export type HostInput =
  | Exclude<Input, { type: "settings" }>
  | { type: "settings"; at: number; changes: HostSettingsChanges };
type Step = { input: HostInput; hash: string };
export type SessionRecord = StoredRecord & {
  seed: number;
  pins: Pin[];
  /** Settings when the session began; later changes are recorded inputs. */
  settings: SettingsSnapshot;
  initialHash: string;
  steps: Step[];
};
export interface GameSession {
  readonly mode: "live" | "replay";
  readonly scene: Scene;
  readonly position: number;
  readonly seed: number;
  readonly length: number;
  /** `at` of the latest input, 0 before the first; no input may be earlier. */
  readonly lastAt: number;
  /** `at` of the next recorded input while a replay has one. */
  readonly nextAt: number | undefined;
  /** Actions pressed and not yet released. */
  readonly pressed: ReadonlySet<string>;
  /** Current settings, including changes made during the session. */
  readonly settings: SettingsSnapshot;
  input(value: HostInput): Promise<void>;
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
  /** The snapshot the guest was created with: a record's own snapshot when opening one. */
  settings: SettingsSnapshot;
  record?: SessionRecord;
  execute(effect: Effect): Promise<JsonValue>;
  persist(record: SessionRecord): Promise<void>;
  controller: AbortController;
}
/** An accepted input and the session state it leads to once the guest has applied it. */
type Transition = {
  input: HostInput;
  delivered: Input;
  pressed: ReadonlySet<string>;
  settings: SettingsSnapshot;
};

/** Replay drives the same VM as live play, including view calls, but never invokes a host effect. */
export async function createGameSession(
  opts: SessionOptions
): Promise<GameSession> {
  const { guest, graph, record, seed, controller } = opts;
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
    let lastAt = 0;
    let pressed: ReadonlySet<string> = new Set<string>();
    let settings = opts.settings;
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
    /** Checks an input against the current session; nothing changes until the guest applies it. */
    function transition(value: HostInput): Transition {
      const { at } = value;
      if (!Number.isSafeInteger(at) || at < lastAt)
        throw new Error("Input time must be an integer that never decreases");
      switch (value.type) {
        case "press": {
          if (!scene.actions.some(a => a.id === value.id))
            throw new Error("Unknown scene action");
          if (pressed.has(value.id))
            throw new Error("Action is already pressed");
          const input = { type: "press", id: value.id, at } as const;
          return {
            input,
            delivered: input,
            pressed: new Set(pressed).add(value.id),
            settings
          };
        }
        case "release": {
          // A pressed action may have left the scene; its release still belongs to the guest.
          if (!pressed.has(value.id)) throw new Error("Action is not pressed");
          const released = new Set(pressed);
          released.delete(value.id);
          const input = { type: "release", id: value.id, at } as const;
          return { input, delivered: input, pressed: released, settings };
        }
        case "cell": {
          if (
            !Number.isInteger(value.x) ||
            !Number.isInteger(value.y) ||
            value.x < 0 ||
            value.x >= scene.width ||
            value.y < 0 ||
            value.y >= scene.height
          )
            throw new Error("Cell outside the board");
          const input = { type: "cell", x: value.x, y: value.y, at } as const;
          return { input, delivered: input, pressed, settings };
        }
        case "tick": {
          // `lastAt` is the time of the input that produced the current scene.
          if (scene.wakeMs === undefined || at < lastAt + scene.wakeMs)
            throw new Error("No wake is due");
          const input = { type: "tick", at } as const;
          return { input, delivered: input, pressed, settings };
        }
        case "effect": {
          if (at !== lastAt)
            throw new Error("An effect result keeps the time of its input");
          const input = {
            type: "effect",
            id: value.id,
            value: value.value,
            at
          } as const;
          return { input, delivered: input, pressed, settings };
        }
        case "settings": {
          const next = applySettingsChanges(graph, settings, value.changes);
          return {
            input: { type: "settings", at, changes: value.changes },
            delivered: {
              type: "settings",
              at,
              changes: toGuestSettings(value.changes, graph)
            },
            pressed,
            settings: next
          };
        }
        default:
          throw new Error("Input is not allowed");
      }
    }
    async function advance(change: Transition, expected?: Step) {
      if (!expected && steps.length >= 100000)
        throw new Error("Session input limit reached");
      try {
        const updated = await guest.update(state, change.delivered);
        const hash = canonicalHash(updated);
        if (expected && hash !== expected.hash)
          throw new Error(`Replay diverged at input ${position + 1}`);
        const view = readScene(await guest.view(updated));
        controller.signal.throwIfAborted();
        if (!expected) steps.push({ input: change.input, hash });
        state = updated;
        scene = view;
        position++;
        lastAt = change.input.at;
        pressed = change.pressed;
        settings = change.settings;
      } catch (error) {
        close();
        throw error;
      }
    }
    /** Recorded inputs pass the same checks as live ones; a record that fails them is corrupt. */
    async function replay(step: Step) {
      try {
        await advance(transition(step.input), step);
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
        await advance(
          transition({ type: "effect", id: effect.id, value, at: lastAt })
        );
        queue.push(...(scene.effects ?? []));
      }
    }
    if (!record) await deliverEffects();
    else if (mode === "live") {
      for (const step of steps) await replay(step);
      // Nothing is physically held after a reload: release what the save left pressed.
      // Transitions replace `pressed` rather than mutate it, so this walks the saved set.
      for (const id of pressed) {
        await advance(transition({ type: "release", id, at: lastAt }));
        await deliverEffects();
      }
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
      get lastAt() {
        return lastAt;
      },
      get nextAt() {
        return steps[position]?.input.at;
      },
      get pressed() {
        return pressed;
      },
      get settings() {
        return settings;
      },
      close,
      input(value) {
        return exclusive(async () => {
          if (mode !== "live" || value.type === "effect")
            throw new Error("Input is not allowed");
          await advance(transition(value));
          await deliverEffects();
        });
      },
      next() {
        return exclusive(async () => {
          if (mode !== "replay") throw new Error("Session is not a replay");
          const step = steps[position];
          if (step) await replay(step);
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
            settings: opts.settings,
            initialHash,
            steps: steps.slice(),
            pins: opts.pins
          });
        });
      },
      assetUrl(ref) {
        if (controller.signal.aborted) return;
        const matches = graph.filter(
          ({ manifest: { package: p } }) =>
            ref.package === p.id || ref.package === coordinate(p.id, p.version)
        );
        const pkg = matches.length === 1 ? matches[0] : undefined;
        if (!pkg) return;
        let source: { sha256: string; mediaType: string } | undefined;
        let bytes: Uint8Array | undefined;
        if ("setting" in ref) {
          const { id, version } = pkg.manifest.package;
          const specs = pkg.manifest.settings;
          const declared =
            specs !== undefined &&
            Object.hasOwn(specs, ref.setting) &&
            specs[ref.setting]?.type === "image";
          // Image setting values are blobs, or null for no image.
          const value = declared
            ? (settings[coordinate(id, version)]?.[ref.setting] as
                | BlobSettingValue
                | null
                | undefined)
            : undefined;
          if (value) {
            source = value;
            bytes = blobContent(pkg, value);
          }
        } else if (Object.hasOwn(pkg.manifest.files, ref.path)) {
          source = pkg.manifest.files[ref.path];
          bytes = pkg.entries[ref.path];
        }
        if (
          !source ||
          !bytes ||
          (source.mediaType !== "image/png" &&
            source.mediaType !== "image/webp")
        )
          return;
        let url = urls.get(source.sha256);
        if (!url) {
          url = URL.createObjectURL(
            new Blob([new Uint8Array(bytes)], { type: source.mediaType })
          );
          urls.set(source.sha256, url);
        }
        return url;
      }
    };
  } catch (error) {
    close();
    throw error;
  }
}
