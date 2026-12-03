import { describe, expect, test } from "bun:test";

import { SPIN_MS, spinLeft } from "@/lib/spin";

describe("a spinner that stops", () => {
  test("turns once in full when the answer comes at once", () => {
    expect(spinLeft(0)).toBe(SPIN_MS);
    expect(spinLeft(40)).toBe(SPIN_MS - 40);
  });

  test("finishes the turn it is in", () => {
    expect(spinLeft(1300)).toBe(2 * SPIN_MS - 1300);
  });

  test("stops at once on the end of a turn", () => {
    expect(spinLeft(2 * SPIN_MS)).toBe(0);
  });
});
