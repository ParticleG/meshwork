import { mock } from "bun:test";

let current: Readonly<Record<string, unknown>> = Object.freeze({});

// The host resolves `meshwork:settings` per package. Tests stand in for it
// with one shared value set, so packages under test must load after this
// module (dynamic `import()` in the test file).
await mock.module("meshwork:settings", () => ({ get: () => current }));

/** Replaces the values `get()` returns to every package under test. */
export function setSettings(values: Readonly<Record<string, unknown>>): void {
  current = Object.freeze({ ...values });
}
