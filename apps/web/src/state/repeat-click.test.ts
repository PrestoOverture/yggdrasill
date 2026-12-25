import { describe, expect, test } from "bun:test";
import { createRepeatClickCheck } from "./repeat-click.js";

const click = (timeStamp: number, at: Partial<{ detail: number; clientX: number; clientY: number }> = {}) =>
  ({ detail: 1, clientX: 100, clientY: 200, timeStamp, ...at });

describe("a double click on something that moved", () => {
  for (const gap of [80, 300, 500]) {
    test(`does nothing ${gap} ms after the first`, () => {
      const isRepeat = createRepeatClickCheck();
      expect(isRepeat(click(0), "confirm")).toBe(false);
      expect(isRepeat(click(gap, { clientX: 103 }), "allow once")).toBe(true);
    });
  }

  test("a later click works, also after clicks that were held back", () => {
    const isRepeat = createRepeatClickCheck();
    isRepeat(click(0), "confirm");
    expect(isRepeat(click(300), "allow once")).toBe(true);
    expect(isRepeat(click(500), "allow once")).toBe(true);
    expect(isRepeat(click(900), "allow once")).toBe(false);
  });

  test("the same control, another place and the keyboard are left alone", () => {
    const isRepeat = createRepeatClickCheck();
    isRepeat(click(0), "confirm");
    expect(isRepeat(click(80, { detail: 2 }), "confirm")).toBe(false);
    expect(isRepeat(click(160, { clientY: 260 }), "allow once")).toBe(false);
    expect(isRepeat(click(200, { detail: 0, clientX: 0, clientY: 0 }), "reject")).toBe(false);
    // A keyboard click does not count as the first one either.
    expect(isRepeat(click(240, { clientY: 260 }), "allow once")).toBe(false);
  });

  test("a system with a slower double click still counts it", () => {
    const isRepeat = createRepeatClickCheck();
    isRepeat(click(0), "confirm");
    expect(isRepeat(click(900, { detail: 2 }), "allow once")).toBe(true);
  });
});
