import { describe, expect, test } from "bun:test";

import { LOOP_MS, RESTING, phaseAt, reached } from "@/lib/sequence";

describe("the hero's story", () => {
  test("starts on the finished run the page's HTML shows", () => {
    expect(RESTING).toBe("finished");
    expect(phaseAt(0)).toBe(RESTING);
    expect(phaseAt(5000)).toBe(RESTING);
  });

  test("then unticks Board, ticks it, runs, and finishes", () => {
    expect(phaseAt(6000)).toBe("before");
    expect(phaseAt(8000)).toBe("ticked");
    expect(phaseAt(10_000)).toBe("running");
    expect(phaseAt(LOOP_MS)).toBe("finished");
  });

  test("loops", () => {
    expect(phaseAt(LOOP_MS + 10_000)).toBe("running");
  });

  test("counts a phase as reached once the story is at it or past it", () => {
    expect(reached("ticked", "ticked")).toBe(true);
    expect(reached("ticked", "running")).toBe(false);
    expect(reached(RESTING, "running")).toBe(true);
  });
});
