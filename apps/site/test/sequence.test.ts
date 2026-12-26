import { describe, expect, test } from "bun:test";

import { LOOP_MS, RESTING, phaseAt, reached } from "@/lib/sequence";

describe("the hero's story", () => {
  test("starts on the machine the page's HTML shows on the hub", () => {
    expect(RESTING).toBe("finished");
    expect(phaseAt(0)).toBe(RESTING);
    expect(phaseAt(3000)).toBe(RESTING);
  });

  test("then takes it away, types the command, makes the machine and has it join", () => {
    const seen = Array.from({ length: LOOP_MS / 100 }, (_, tick) =>
      phaseAt(tick * 100)
    );

    expect([...new Set(seen)]).toEqual([
      "finished",
      "before",
      "typing",
      "making",
      "made",
      "joined",
    ]);
    expect(phaseAt(LOOP_MS)).toBe(RESTING);
  });

  test("loops", () => {
    expect(phaseAt(LOOP_MS + 5000)).toBe(phaseAt(5000));
  });

  test("counts a phase as reached once the story is at it or past it", () => {
    expect(reached("typing", "typing")).toBe(true);
    expect(reached("typing", "making")).toBe(false);
    expect(reached(RESTING, "joined")).toBe(true);
  });
});
