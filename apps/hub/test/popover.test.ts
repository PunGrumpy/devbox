import { describe, expect, test } from "bun:test";

import { centerOf, placeOf, sampleAt } from "@/lib/popover";
import type { Layout } from "@/lib/popover";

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
});
