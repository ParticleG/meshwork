import { describe, expect, test } from "bun:test";
import { attachKeyboard } from "../src/input/devices/keyboard";
import type { Control } from "../src/input/types";
import {
  FakeTarget,
  dispatch,
  fakeEnvironment,
  key,
  recorder
} from "./input-devices-fixtures";

function setup(consume?: (control: Control) => boolean) {
  const fake = fakeEnvironment();
  const target = new FakeTarget();
  const { events, emit } = recorder();
  const dispose = attachKeyboard(target, {
    emit,
    now: fake.now,
    environment: fake.environment,
    ...(consume ? { consume } : {})
  });
  return { fake, target, events, dispose };
}

const keyControl = (code: string): Control => ({ device: "key", code });

describe("keyboard adapter", () => {
  test("reports physical key codes held from keydown to keyup", () => {
    const { fake, target, events } = setup();
    fake.advance(5);
    key(target, "keydown", "KeyZ", { key: "y" });
    fake.advance(10);
    // A keyup passes the window in its capture phase wherever focus is.
    key(fake.window, "keyup", "KeyZ", { key: "y" });
    expect(events).toEqual([
      { kind: "down", control: keyControl("KeyZ"), at: 5 },
      { kind: "up", control: keyControl("KeyZ"), at: 15 }
    ]);
  });

  test("ignores auto-repeat and duplicate presses", () => {
    const { fake, target, events } = setup();
    key(target, "keydown", "ArrowLeft");
    key(target, "keydown", "ArrowLeft", { repeat: true });
    key(target, "keydown", "ArrowLeft");
    key(fake.window, "keyup", "ArrowLeft");
    expect(events.map(event => event.kind)).toEqual(["down", "up"]);
  });

  test("a key held before attaching never presses", () => {
    const { fake, target, events } = setup();
    key(target, "keydown", "KeyA", { repeat: true });
    key(fake.window, "keyup", "KeyA");
    expect(events).toEqual([]);
  });

  test("suppresses browser defaults only for bound keys, repeats included", () => {
    const { fake, target } = setup(
      control => control.device === "key" && control.code === "ArrowDown"
    );
    expect(key(target, "keydown", "ArrowDown").defaultPrevented).toBe(true);
    expect(
      key(target, "keydown", "ArrowDown", { repeat: true }).defaultPrevented
    ).toBe(true);
    expect(key(fake.window, "keyup", "ArrowDown").defaultPrevented).toBe(true);
    expect(key(target, "keydown", "Tab").defaultPrevented).toBe(false);
    expect(key(fake.window, "keyup", "Tab").defaultPrevented).toBe(false);
  });

  test("without a consume predicate nothing is suppressed", () => {
    const { target } = setup();
    expect(key(target, "keydown", "Space").defaultPrevented).toBe(false);
  });

  test("ignores IME composition and codes a binding cannot name", () => {
    const { target, events } = setup(() => true);
    const composing = key(target, "keydown", "KeyA", { isComposing: true });
    const processed = key(target, "keydown", "KeyA", { key: "Process" });
    key(target, "keydown", "");
    key(target, "keydown", "Key-A");
    expect(events).toEqual([]);
    expect(composing.defaultPrevented).toBe(false);
    expect(processed.defaultPrevented).toBe(false);
  });

  test("typing into a text field is neither reported nor suppressed", () => {
    const { target, events } = setup(() => true);
    const fields = [
      { tagName: "INPUT", type: "text" },
      { tagName: "INPUT", type: "search" },
      { tagName: "TEXTAREA" },
      { tagName: "SELECT" },
      { tagName: "DIV", isContentEditable: true }
    ];
    for (const field of fields)
      expect(key(target, "keydown", "KeyA", {}, field).defaultPrevented).toBe(
        false
      );
    expect(events).toEqual([]);
    key(target, "keydown", "Space", {}, { tagName: "INPUT", type: "checkbox" });
    key(target, "keydown", "KeyB", { key: "b" }, { tagName: "BUTTON" });
    expect(events.map(event => event.control)).toEqual([
      keyControl("Space"),
      keyControl("KeyB")
    ]);
  });

  test("window blur releases every held key once", () => {
    const { fake, target, events } = setup();
    key(target, "keydown", "KeyA");
    key(target, "keydown", "KeyB");
    fake.advance(3);
    dispatch(fake.window, "blur", {});
    key(fake.window, "keyup", "KeyA");
    expect(events.slice(2)).toEqual([
      { kind: "up", control: keyControl("KeyA"), at: 3 },
      { kind: "up", control: keyControl("KeyB"), at: 3 }
    ]);
  });

  test("hiding the page releases held keys; showing it presses nothing", () => {
    const { fake, target, events } = setup();
    key(target, "keydown", "KeyA");
    fake.document.setVisibility("hidden");
    fake.document.setVisibility("visible");
    key(target, "keydown", "KeyA", { repeat: true });
    expect(events.map(event => event.kind)).toEqual(["down", "up"]);
  });

  test("disposing releases held keys and detaches every listener", () => {
    const { fake, target, events, dispose } = setup();
    key(target, "keydown", "KeyA");
    dispose();
    dispose();
    key(target, "keydown", "KeyB");
    key(fake.window, "keyup", "KeyA");
    dispatch(fake.window, "blur", {});
    expect(events.map(event => event.kind)).toEqual(["down", "up"]);
    expect(target.listeners).toBe(0);
    expect(fake.window.listeners).toBe(0);
    expect(fake.document.listeners).toBe(0);
  });
});
