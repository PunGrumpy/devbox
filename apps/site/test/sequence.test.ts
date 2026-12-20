import { describe, expect, test } from "bun:test";

import { LOOP_MS, RESTING, phaseAt, reached } from "@/lib/sequence";

describe("the hero's story", () => {
  test("starts before Board is ticked, and runs, then finishes", () => {
    expect(phaseAt(0)).toBe("before");
    expect(phaseAt(2000)).toBe("ticked");
    expect(phaseAt(4000)).toBe("running");
    expect(phaseAt(8000)).toBe("finished");
  });

  test("rests on its end, then starts again", () => {
    expect(phaseAt(LOOP_MS - 1)).toBe("finished");
    expect(phaseAt(LOOP_MS)).toBe("before");
    expect(phaseAt(LOOP_MS + 4000)).toBe("running");
  });

  test("rests on the finished run for less motion", () => {
    expect(RESTING).toBe("finished");
    expect(reached(RESTING, "running")).toBe(true);
  });

  test("counts a phase as reached once the story is at it or past it", () => {
    expect(reached("ticked", "ticked")).toBe(true);
    expect(reached("ticked", "running")).toBe(false);
  });
});
