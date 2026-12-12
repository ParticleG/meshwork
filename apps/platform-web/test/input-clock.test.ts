import { describe, expect, test } from "bun:test";
import { createActiveClock } from "../src/input/clock";

class Page extends EventTarget {
  visibilityState: DocumentVisibilityState = "visible";
  show(visible: boolean): void {
    this.visibilityState = visible ? "visible" : "hidden";
    this.dispatchEvent(new Event("visibilitychange"));
  }
}

function setup(start = 0, visible = true) {
  const page = new Page();
  page.visibilityState = visible ? "visible" : "hidden";
  const source = { now: 1000 };
  const clock = createActiveClock(start, page, () => source.now);
  return { page, source, clock };
}

describe("active session clock", () => {
  test("counts whole milliseconds of visible time from its start offset", () => {
    const { source, clock } = setup();
    expect(clock.now()).toBe(0);
    source.now += 10.7;
    expect(clock.now()).toBe(10);
    source.now += 0.4;
    expect(clock.now()).toBe(11);
    const resumed = setup(5000);
    resumed.source.now += 250;
    expect(resumed.clock.now()).toBe(5250);
  });

  test("pauses while the document is hidden and resumes without a jump", () => {
    const { page, source, clock } = setup();
    source.now += 100;
    page.show(false);
    source.now += 5000;
    expect(clock.now()).toBe(100);
    page.show(true);
    expect(clock.now()).toBe(100);
    source.now += 50;
    expect(clock.now()).toBe(150);
    page.show(false);
    source.now += 1;
    page.show(true);
    source.now += 1;
    expect(clock.now()).toBe(151);
  });

  test("manual pause and visibility must both allow time to advance", () => {
    const { page, source, clock } = setup(500);
    source.now += 36;
    clock.setPaused(true);
    page.show(false);
    source.now += 100;
    page.show(true);
    source.now += 200;
    expect(clock.now()).toBe(536);
    page.show(false);
    clock.setPaused(false);
    source.now += 300;
    page.show(true);
    source.now += 4;
    expect(clock.now()).toBe(540);
    clock.dispose();
    clock.setPaused(false);
    source.now += 50;
    expect(clock.now()).toBe(540);
  });

  test("a clock created while hidden waits for the document to become visible", () => {
    const { page, source, clock } = setup(40, false);
    source.now += 1000;
    expect(clock.now()).toBe(40);
    page.show(true);
    source.now += 60;
    expect(clock.now()).toBe(100);
  });

  test("repeated visibility events neither double count nor reset", () => {
    const { page, source, clock } = setup();
    source.now += 30;
    page.show(true);
    source.now += 30;
    expect(clock.now()).toBe(60);
    page.show(false);
    page.show(false);
    source.now += 30;
    expect(clock.now()).toBe(60);
  });

  test("never decreases when the time source steps backwards", () => {
    const { page, source, clock } = setup();
    source.now += 100;
    expect(clock.now()).toBe(100);
    source.now -= 60;
    expect(clock.now()).toBe(100);
    page.show(false);
    page.show(true);
    expect(clock.now()).toBe(100);
    source.now += 70;
    expect(clock.now()).toBe(110);
    source.now += 20;
    expect(clock.now()).toBe(130);
  });

  test("dispose freezes the clock and stops observing visibility", () => {
    const { page, source, clock } = setup();
    source.now += 100;
    clock.dispose();
    source.now += 500;
    expect(clock.now()).toBe(100);
    page.show(false);
    page.show(true);
    source.now += 500;
    expect(clock.now()).toBe(100);
    clock.dispose();
    expect(clock.now()).toBe(100);
  });

  test("stays within safe integers and rejects invalid start offsets", () => {
    const { source, clock } = setup(Number.MAX_SAFE_INTEGER - 5);
    source.now += 100;
    expect(clock.now()).toBe(Number.MAX_SAFE_INTEGER);
    for (const start of [-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])
      expect(() => createActiveClock(start, new Page(), () => 0)).toThrow(
        RangeError
      );
  });
});
