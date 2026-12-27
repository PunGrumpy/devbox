import { describe, expect, test } from "bun:test";

import { BEATS, RESTING, covers, during } from "@/lib/story";

const every = BEATS.map((_, beat) => beat);

describe("the hero's story", () => {
  test("covers its two ends and what is between them, over the loop's end too", () => {
    for (const from of every) {
      for (const to of every) {
        const length = ((to - from + BEATS.length) % BEATS.length) + 1;

        const within = every.filter((now) => covers(from, to, now));

        expect(within).toHaveLength(length);

        for (let step = 0; step < length; step += 1) {
          expect(within).toContain((from + step) % BEATS.length);
        }
      }
    }
  });

  test("rests on the live project first and longest", () => {
    expect(BEATS[RESTING].name).toBe("live");
    expect(Math.max(...BEATS.map(({ ms }) => ms))).toBe(BEATS[RESTING].ms);
    expect(during("live")["data-on"]).toBe("");
    expect(during("build")["data-on"]).toBeUndefined();
  });

  test("tells itself in under twenty seconds", () => {
    expect(BEATS.reduce((sum, { ms }) => sum + ms, 0)).toBeLessThan(20_000);
  });
});
