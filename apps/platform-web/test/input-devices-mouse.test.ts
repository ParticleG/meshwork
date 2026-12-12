import { describe, expect, test } from "bun:test";
import { attachMouse } from "../src/input/devices/mouse";
import type { Control } from "../src/input/types";
import {
  FakeTarget,
  dispatch,
  fakeEnvironment,
  pointer,
  recorder,
  type PointerFields
} from "./input-devices-fixtures";

function setup(
  options: {
    consume?: (control: Control) => boolean;
    ignore?: (event: PointerEvent) => boolean;
  } = {}
) {
  const fake = fakeEnvironment();
  const target = new FakeTarget();
  const record = recorder();
  const dispose = attachMouse(target, {
    emit: record.emit,
    now: fake.now,
    environment: fake.environment,
    ...options
  });
  return { fake, target, ...record, dispose };
}

const mouse = (fields: PointerFields): PointerFields => ({
  pointerType: "mouse",
  ...fields
});
const button = (index: number): Control => ({ device: "mouse", button: index });

describe("mouse adapter", () => {
  test("a press within the target is held until released, with capture", () => {
    const { fake, target, events } = setup();
    fake.advance(2);
    pointer(target, "pointerdown", mouse({ pointerId: 7 }));
    expect(target.captured.has(7)).toBe(true);
    fake.advance(5);
    pointer(target, "pointerup", mouse({ pointerId: 7 }));
    expect(events).toEqual([
      { kind: "down", control: button(0), at: 2 },
      { kind: "up", control: button(0), at: 7 }
    ]);
  });

  test("touch, pen and unknown buttons are not mouse buttons", () => {
    const { target, events } = setup();
    pointer(target, "pointerdown", { pointerType: "touch" });
    pointer(target, "pointerdown", { pointerType: "pen" });
    pointer(target, "pointerdown", mouse({ button: 5, buttons: 32 }));
    expect(events).toEqual([]);
  });

  test("tracks chorded buttons reported by pointermove", () => {
    const { target, take } = setup();
    pointer(target, "pointerdown", mouse({ button: 0, buttons: 1 }));
    pointer(target, "pointermove", mouse({ button: 2, buttons: 3 }));
    pointer(target, "pointermove", mouse({ buttons: 2 }));
    pointer(target, "pointermove", mouse({ button: 0, buttons: 2 }));
    pointer(target, "pointermove", mouse({ button: 1, buttons: 6 }));
    pointer(target, "pointerup", mouse({ button: 2, buttons: 0 }));
    expect(take()).toEqual([
      { kind: "down", control: button(0), at: 0 },
      { kind: "down", control: button(2), at: 0 },
      { kind: "up", control: button(0), at: 0 },
      { kind: "down", control: button(1), at: 0 },
      { kind: "up", control: button(2), at: 0 },
      { kind: "up", control: button(1), at: 0 }
    ]);
  });

  test("cancel and lost capture release; a descendant's capture does not", () => {
    const { target, take } = setup();
    pointer(target, "pointerdown", mouse({ button: 1, buttons: 4 }));
    pointer(target, "pointercancel", mouse({}));
    expect(take().map(event => event.kind)).toEqual(["down", "up"]);
    pointer(target, "pointerdown", mouse({}));
    pointer(target, "lostpointercapture", mouse({}), { tagName: "DIV" });
    expect(take().map(event => event.kind)).toEqual(["down"]);
    pointer(target, "lostpointercapture", { pointerType: "touch" });
    expect(take()).toEqual([]);
    pointer(target, "lostpointercapture", mouse({}));
    expect(take().map(event => event.kind)).toEqual(["up"]);
  });

  test("suppresses defaults of bound buttons except the primary", () => {
    const bound = new Set([0, 1, 3]);
    const { target } = setup({
      consume: control =>
        control.device === "mouse" && bound.has(control.button)
    });
    const primary = pointer(target, "pointerdown", mouse({}));
    pointer(target, "pointerup", mouse({}));
    const middle = pointer(
      target,
      "pointerdown",
      mouse({ button: 1, buttons: 4 })
    );
    pointer(target, "pointerup", mouse({ button: 1, buttons: 0 }));
    const back = pointer(
      target,
      "pointerdown",
      mouse({ button: 3, buttons: 8 })
    );
    const backUp = pointer(
      target,
      "pointerup",
      mouse({ button: 3, buttons: 0 })
    );
    const right = pointer(
      target,
      "pointerdown",
      mouse({ button: 2, buttons: 2 })
    );
    expect(primary.defaultPrevented).toBe(false);
    expect(middle.defaultPrevented).toBe(true);
    expect(back.defaultPrevented).toBe(true);
    expect(backUp.defaultPrevented).toBe(true);
    expect(right.defaultPrevented).toBe(false);
  });

  test("suppresses the context menu only while the right button is bound", () => {
    let rightBound = false;
    const { target } = setup({
      consume: control =>
        rightBound && control.device === "mouse" && control.button === 2
    });
    expect(dispatch(target, "contextmenu", {}).defaultPrevented).toBe(false);
    rightBound = true;
    expect(dispatch(target, "contextmenu", {}).defaultPrevented).toBe(true);
  });

  test("each wheel event is one impulse per moved axis", () => {
    const { fake, target, take } = setup();
    fake.advance(9);
    dispatch(target, "wheel", { deltaX: 0, deltaY: 120 });
    dispatch(target, "wheel", { deltaX: -3, deltaY: -5 });
    dispatch(target, "wheel", { deltaX: 0, deltaY: 0 });
    dispatch(target, "wheel", { deltaX: 4, deltaY: 0 });
    expect(take()).toEqual([
      {
        kind: "impulse",
        control: { device: "wheel", direction: "down" },
        at: 9
      },
      { kind: "impulse", control: { device: "wheel", direction: "up" }, at: 9 },
      {
        kind: "impulse",
        control: { device: "wheel", direction: "left" },
        at: 9
      },
      {
        kind: "impulse",
        control: { device: "wheel", direction: "right" },
        at: 9
      }
    ]);
  });

  test("scrolling is cancelled only for a bound wheel direction", () => {
    const { target } = setup({
      consume: control =>
        control.device === "wheel" && control.direction === "down"
    });
    expect(
      dispatch(target, "wheel", { deltaX: 0, deltaY: 50 }).defaultPrevented
    ).toBe(true);
    expect(
      dispatch(target, "wheel", { deltaX: 0, deltaY: -50 }).defaultPrevented
    ).toBe(false);
  });

  test("presses claimed by `ignore` are left alone until released", () => {
    const control = new EventTarget();
    const { target, take } = setup({
      ignore: event => event.target === control
    });
    pointer(target, "pointerdown", mouse({}), control);
    pointer(target, "pointermove", mouse({ button: 2, buttons: 3 }));
    pointer(target, "pointerup", mouse({ buttons: 0 }));
    expect(take()).toEqual([]);
    expect(target.captured.size).toBe(0);
    pointer(target, "pointerdown", mouse({}));
    expect(take()).toEqual([{ kind: "down", control: button(0), at: 0 }]);
  });

  test("blur, hiding the page and disposal release held buttons", () => {
    const { fake, target, take, dispose } = setup();
    pointer(target, "pointerdown", mouse({}));
    dispatch(fake.window, "blur", {});
    expect(take().map(event => event.kind)).toEqual(["down", "up"]);
    pointer(target, "pointerdown", mouse({}));
    fake.document.setVisibility("hidden");
    expect(take().map(event => event.kind)).toEqual(["down", "up"]);
    fake.document.setVisibility("visible");
    pointer(target, "pointerdown", mouse({ button: 4, buttons: 16 }));
    dispose();
    expect(take()).toEqual([
      { kind: "down", control: button(4), at: 0 },
      { kind: "up", control: button(4), at: 0 }
    ]);
    pointer(target, "pointerdown", mouse({}));
    dispatch(target, "wheel", { deltaX: 0, deltaY: 1 });
    expect(take()).toEqual([]);
    expect(target.listeners).toBe(0);
    expect(fake.window.listeners).toBe(0);
    expect(fake.document.listeners).toBe(0);
  });
});
