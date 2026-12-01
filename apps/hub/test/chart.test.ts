import { describe, expect, test } from "bun:test";

import { linePath, niceMax, rangeOf, stepPaths } from "@/lib/chart";

const scale = { height: 100, max: 10, min: 0, width: 300 };

describe("linePath", () => {
  test("spreads the values across the width and puts the top of the scale at the top", () => {
    expect(linePath([0, 5, 10, 5], scale)).toBe("M0 100L100 50L200 0L300 50");
  });

  test("an empty value breaks the line in two", () => {
    expect(linePath([0, null, 10, 10], scale)).toBe("M0 100M200 0L300 0");
  });

  test("draws nothing when no value is known", () => {
    expect(linePath([null, null], scale)).toBe("");
  });

  test("a scale that does not start at zero puts its lowest value at the bottom", () => {
    expect(
      linePath([20, 30], { height: 10, max: 30, min: 20, width: 10 })
    ).toBe("M0 10L10 0");
  });
});

describe("stepPaths", () => {
  test("holds each value until the next one, then steps to it", () => {
    expect(stepPaths([10, 10, 5], scale).line).toBe("M0 0H150V0H300V50");
  });

  test("closes the area along the bottom", () => {
    expect(stepPaths([10, 5], scale).area).toBe("M0 0H300V50V100H0Z");
  });
});

describe("niceMax", () => {
  test("rounds up to a top whose half is a round number", () => {
    expect(niceMax(108)).toBe(120);
    expect(niceMax(100)).toBe(100);
    expect(niceMax(74)).toBe(80);
    expect(niceMax(7)).toBe(8);
    expect(niceMax(1200)).toBe(1200);
  });

  test("has no top for no latency", () => {
    expect(niceMax(0)).toBe(0);
  });
});

describe("rangeOf", () => {
  test("spans every known value across all series", () => {
    expect(
      rangeOf([
        [40, null, 36],
        [77, 80],
      ])
    ).toEqual({ max: 80, min: 36 });
  });

  test("has no range when nothing is known", () => {
    expect(rangeOf([[null], []])).toBeNull();
  });

  test("a single value still gets a range to draw in", () => {
    expect(rangeOf([[5, 5]])).toEqual({ max: 6, min: 5 });
  });
});
