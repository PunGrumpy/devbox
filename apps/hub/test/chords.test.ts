import { describe, expect, test } from "bun:test";

import { chordStep, chordTo } from "@/lib/chords";

const press = (keys: readonly (readonly [string, number])[]) => {
  let chord: number | null = null;
  let opened = null;

  for (const [key, at] of keys) {
    const step = chordStep(chord, key, at);
    ({ chord } = step);
    opened = step.to;
  }

  return opened;
};

describe("G then a key", () => {
  test("opens the page that key names", () => {
    expect(
      press([
        ["g", 0],
        ["m", 400],
      ])
    ).toEqual({ kind: "machines", state: null });

    expect(
      press([
        ["G", 0],
        ["H", 400],
      ])
    ).toEqual({ kind: "overview" });
  });

  test("opens nothing when the second key comes too late", () => {
    expect(
      press([
        ["g", 0],
        ["m", 1501],
      ])
    ).toBeNull();
  });

  test("opens nothing for a page key on its own, or after another key", () => {
    expect(press([["m", 0]])).toBeNull();

    expect(
      press([
        ["g", 0],
        ["x", 100],
        ["m", 200],
      ])
    ).toBeNull();
  });

  test("opens one page for one chord, so a page key pressed again does nothing", () => {
    expect(
      press([
        ["g", 0],
        ["a", 100],
        ["s", 200],
      ])
    ).toBeNull();
  });

  test("says which keys open a page, and none for a page without them", () => {
    expect(chordTo({ kind: "agents", machine: null })).toEqual(["G", "A"]);
    expect(chordTo({ kind: "integrations" })).toEqual(["G", "I"]);
    expect(chordTo({ kind: "machines", state: "offline" })).toBeNull();
  });
});
