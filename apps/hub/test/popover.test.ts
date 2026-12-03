import { describe, expect, test } from "bun:test";

import {
  centerOf,
  isCut,
  nextPeek,
  placeOf,
  sampleAt,
  SHUT,
  TIP_DELAY_MS,
  TIP_WARM_MS,
  tipDelay,
} from "@/lib/popover";
import type { Layout, PeekEvent } from "@/lib/popover";

const COUNT = 48;
const LAYOUTS: readonly Layout[] = ["bars", "points"];

describe("sampleAt", () => {
  test("finds the bar under a point, from the left edge to the right one", () => {
    expect(sampleAt(0, COUNT, "bars")).toBe(0);
    expect(sampleAt(0.5, COUNT, "bars")).toBe(24);
    expect(sampleAt(0.999, COUNT, "bars")).toBe(47);
  });

  test("finds the nearest point on a line", () => {
    expect(sampleAt(0, COUNT, "points")).toBe(0);
    expect(sampleAt(0.01, COUNT, "points")).toBe(0);
    expect(sampleAt(1, COUNT, "points")).toBe(47);
  });

  test("keeps to the chart when the pointer sits on or past an edge", () => {
    for (const layout of LAYOUTS) {
      expect(sampleAt(-0.2, COUNT, layout)).toBe(0);
      expect(sampleAt(1, COUNT, layout)).toBe(47);
      expect(sampleAt(1.3, COUNT, layout)).toBe(47);
    }
  });

  test("finds every sample again at the spot a popover points to", () => {
    for (const layout of LAYOUTS) {
      for (let sample = 0; sample < COUNT; sample += 1) {
        expect(sampleAt(centerOf(sample, COUNT, layout), COUNT, layout)).toBe(
          sample
        );
      }
    }
  });
});

describe("centerOf", () => {
  test("points at the middle of a bar, and at a line's own point", () => {
    expect(centerOf(0, 4, "bars")).toBe(0.125);
    expect(centerOf(3, 4, "bars")).toBe(0.875);
    expect(centerOf(0, 4, "points")).toBe(0);
    expect(centerOf(3, 4, "points")).toBe(1);
  });
});

const PHONE = { height: 800, width: 360 };
const POPOVER = { height: 50, width: 100 };

describe("placeOf", () => {
  test("sits centred above what it points at, with a gap", () => {
    expect(placeOf({ bottom: 400, top: 300, x: 200 }, POPOVER, PHONE)).toEqual({
      left: 150,
      top: 242,
    });
  });

  test("moves in from the left and right edges of a 360 pixel viewport", () => {
    expect(placeOf({ bottom: 400, top: 300, x: 4 }, POPOVER, PHONE).left).toBe(
      8
    );

    expect(
      placeOf({ bottom: 400, top: 300, x: 358 }, POPOVER, PHONE).left
    ).toBe(252);
  });

  test("goes below when there is no room above", () => {
    expect(placeOf({ bottom: 60, top: 20, x: 200 }, POPOVER, PHONE).top).toBe(
      68
    );
  });

  test("keeps a popover wider than the viewport at its left margin", () => {
    expect(
      placeOf(
        { bottom: 400, top: 300, x: 200 },
        { height: 50, width: 400 },
        PHONE
      ).left
    ).toBe(8);
  });

  test("sits below what it points at when it prefers to and there is room", () => {
    expect(
      placeOf({ bottom: 400, top: 300, x: 200 }, POPOVER, PHONE, "below").top
    ).toBe(408);
  });

  test("goes above instead when there is no room below", () => {
    expect(
      placeOf({ bottom: 770, top: 700, x: 200 }, POPOVER, PHONE, "below").top
    ).toBe(642);
  });
});

const after = (...events: [PeekEvent, number?][]) => {
  let peek = SHUT;

  for (const [event, sample = null] of events) {
    peek = nextPeek(peek, event, sample);
  }

  return peek.shown;
};

describe("a popover", () => {
  test("follows a mouse across the chart and shuts when it leaves the chart", () => {
    expect(after(["point", 3])).toBe(3);
    expect(after(["point", 3], ["point", 5])).toBe(5);
    expect(after(["point", 3], ["point"])).toBeNull();
    expect(after(["point", 3], ["leave"])).toBeNull();
  });

  test("opens on a tap, moves on a tap elsewhere, and shuts on a tap on the same sample", () => {
    expect(after(["tap", 3])).toBe(3);
    expect(after(["tap", 3], ["tap", 7])).toBe(7);
    expect(after(["tap", 3], ["tap", 3])).toBeNull();
  });

  test("follows a sliding finger only once a tap has opened it", () => {
    expect(after(["slide", 4])).toBeNull();
    expect(after(["tap", 3], ["slide", 4])).toBe(4);
  });

  test("shows the newest sample when focus arrives, unless the pointer already shows one", () => {
    expect(after(["focus", 47])).toBe(47);
    expect(after(["point", 10], ["focus", 47])).toBe(10);
    expect(after(["focus", 47], ["pick", 46])).toBe(46);
  });

  test("stays shut after Escape while the pointer stays, until it leaves", () => {
    expect(after(["point", 3], ["escape"], ["point", 4])).toBeNull();
    expect(after(["point", 3], ["escape"], ["leave"], ["point", 4])).toBe(4);
    expect(after(["escape"], ["pick", 2])).toBe(2);
  });

  test("shuts when focus leaves, a press lands elsewhere, or its chart moves on the page", () => {
    expect(after(["tap", 3], ["shut"])).toBeNull();
    expect(after(["shut"], ["tap", 3])).toBe(3);
  });
});

describe("a tooltip on cut text", () => {
  test("opens only when the text is wider than the box that shows it", () => {
    expect(isCut(300, 144)).toBe(true);
    expect(isCut(144, 144)).toBe(false);
  });

  test("waits for a resting pointer the first time", () => {
    expect(tipDelay(10_000, null)).toBe(TIP_DELAY_MS);
    expect(tipDelay(10_000, 10_000 - TIP_WARM_MS)).toBe(TIP_DELAY_MS);
  });

  test("opens at once while the last one has only just shut", () => {
    expect(tipDelay(10_000, 10_000 - TIP_WARM_MS + 1)).toBe(0);
  });
});
