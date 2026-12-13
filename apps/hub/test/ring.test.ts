import { describe, expect, test } from "bun:test";

import { RING_SIZES, ringOf } from "@/lib/gauge";
import { levelOf } from "@/lib/machines";

describe("a ring gauge", () => {
  test("covers as much of its circle as the share, inside its box", () => {
    const ring = ringOf(25, "large");

    expect(ring.radius + ring.stroke / 2).toBe(RING_SIZES.large.size / 2);
    expect(ring.center).toBe(62);
    expect(ring.arc / ring.circumference).toBeCloseTo(0.25);
  });

  test("draws nothing at 0 and the whole circle from 100, past either end", () => {
    for (const [percent, share] of [
      [-5, 0],
      [0, 0],
      [100, 1],
      [240, 1],
    ] as const) {
      const ring = ringOf(percent, "small");

      expect(ring.arc / ring.circumference).toBe(share);
    }
  });

  test.each([
    [42, "ok"],
    [79, "ok"],
    [80, "warning"],
    [94, "warning"],
    [95, "high"],
    [100, "high"],
  ] as const)(
    "at %d%% is coloured %s, by the page's one rule for a reading",
    (percent, level) => {
      expect(levelOf("disk", percent)).toBe(level);
    }
  );

  test("is coloured high for load only past all the cores", () => {
    expect(levelOf("load", 100)).toBe("warning");
    expect(levelOf("load", 101)).toBe("high");
  });
});
