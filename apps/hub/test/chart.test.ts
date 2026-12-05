import { describe, expect, test } from "bun:test";

import { linePath, niceMax, stepPaths } from "@/lib/chart";
import { sampleAt } from "@/lib/popover";

const scale = { height: 100, max: 10, min: 0, width: 300 };

describe("linePath", () => {
  test("spreads the values across the width and puts the top of the scale at the top", () => {
    expect(linePath([0, 5, 10, 5], scale)).toBe("M0 100L100 50L200 0L300 50");
  });

  test("an empty value breaks the line in two", () => {
    expect(linePath([0, null, 10, 10], scale)).toBe("M0 100L0 100M200 0L300 0");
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

const heightAt = (line: string, x: number) => {
  let from = 0;
  let y = Number.NaN;
  let found = Number.NaN;

  for (const step of line.split(/(?=[MHV])/u)) {
    const command = step.charAt(0);
    const [first = 0, second = 0] = step.slice(1).split(" ").map(Number);

    if (command === "M") {
      [from, y] = [first, second];
    } else if (command === "V") {
      y = first;
    } else {
      if (x >= from && x < first) {
        found = y;
      }

      from = first;
    }
  }

  return found;
};

describe("stepPaths", () => {
  test("holds each value across its own slot of the width, the last one included", () => {
    expect(stepPaths([10, 10, 5], scale).line).toBe("M0 0H100V0H200V50H300");
  });

  test("closes the area along the bottom", () => {
    expect(stepPaths([10, 5], scale).area).toBe("M0 0H150V50H300V100H0Z");
  });

  test("leaves a gap where a value is missing", () => {
    expect(stepPaths([10, null, 5], scale).line).toBe("M0 0H100M200 50H300");
  });

  test("draws under every point of the width the value its popover reads there", () => {
    const values = [3, 3, 5, 0, 8, 8, 2];
    const { line } = stepPaths(values, { ...scale, max: 8 });

    for (let x = 0; x < scale.width; x += 1) {
      const value = values[sampleAt(x / scale.width, values.length, "bars")];

      expect(heightAt(line, x)).toBe(
        scale.height - ((value ?? 0) / 8) * scale.height
      );
    }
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
