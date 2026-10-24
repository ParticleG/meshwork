import { expect, test } from "bun:test";
import * as core from "../src/index";

test("core loads with browser globals absent", () => {
  expect("window" in globalThis).toBe(false);
  expect("document" in globalThis).toBe(false);
  expect("localStorage" in globalThis).toBe(false);
  expect(core.CORE_SEMANTICS_VERSION).toBe(2);
});
