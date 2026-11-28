import type { JsonValue } from "@meshwork/core";
import type { ModuleGraph } from "./module-graph";
import {
  decodeGuestJson,
  encodeGuestArguments,
  GUEST_JSON_MAX_BYTES,
  utf8
} from "./protocol";

type PackageSettings = { readonly [key: string]: JsonValue };

// Settings are host data that the session has validated. Unlike a guest result, a
// JSON setting may use any object key, so the bounded bytes are parsed natively.
function decode(bytes: Uint8Array): unknown {
  if (bytes.byteLength > GUEST_JSON_MAX_BYTES)
    throw new RangeError("Guest JSON exceeds the byte limit");
  return JSON.parse(utf8.decode(bytes));
}

function settingsObject(value: unknown, subject: string): PackageSettings {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(`${subject} must be an object`);
  return value as PackageSettings;
}

/** The worker's current guest-visible settings of every graph package. */
export class GuestSettings {
  readonly #root: string;
  readonly #packages = new Map<string, PackageSettings>();

  constructor(graph: ModuleGraph, snapshot: Uint8Array) {
    this.#root = graph.root.owner.coordinate;
    for (const key of graph.packages.keys()) this.#packages.set(key, {});
    const packages = settingsObject(decode(snapshot), "Guest settings");
    for (const [key, values] of Object.entries(packages)) {
      this.get(key); // Only graph packages have settings.
      this.#packages.set(key, settingsObject(values, `Settings of ${key}`));
    }
  }

  /** A graph package's settings; empty when it declares none. */
  get(coordinate: string): PackageSettings {
    const values = this.#packages.get(coordinate);
    if (!values)
      throw new Error(
        `Unknown guest settings package ${JSON.stringify(coordinate.slice(0, 240))}`
      );
    return values;
  }

  /** The host calls `initial(seed)`; the guest receives `initial(seed, rootSettings)`. */
  initialArguments(args: Uint8Array): Uint8Array<ArrayBuffer> {
    const decoded = decodeGuestJson(args);
    if (!Array.isArray(decoded) || decoded.length !== 1)
      throw new TypeError("Guest initial takes only a seed");
    return encodeGuestArguments([decoded[0], this.get(this.#root)]);
  }

  /**
   * Applies a settings input's changes completely or not at all. Only keys of
   * the boot snapshot can change. Returns the coordinates of changed packages.
   */
  apply(changes: Uint8Array): string[] {
    const updates = Object.entries(
      settingsObject(decode(changes), "Guest settings changes")
    ).map(([key, values]): [string, PackageSettings] => {
      const current = this.get(key);
      const next = settingsObject(values, `Settings changes of ${key}`);
      for (const name of Object.keys(next)) {
        if (!Object.hasOwn(current, name))
          throw new Error(
            `Unknown guest setting ${JSON.stringify(name.slice(0, 240))} of ${key}`
          );
      }
      return [key, { ...current, ...next }];
    });
    for (const [key, values] of updates) this.#packages.set(key, values);
    return updates.map(([key]) => key);
  }
}
