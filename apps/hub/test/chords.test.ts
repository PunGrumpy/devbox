import { describe, expect, test } from "bun:test";

import { chordStep, chordTo, keyOf } from "@/lib/chords";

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

    expect(
      press([
        ["g", 0],
        ["n", 400],
      ])
    ).toEqual({ kind: "provision" });

    expect(
      press([
        ["g", 0],
        ["p", 400],
      ])
    ).toEqual({ kind: "projects" });

    expect(
      press([
        ["g", 0],
        ["e", 400],
      ])
    ).toEqual({ kind: "databases" });

    expect(
      press([
        ["g", 0],
        ["l", 400],
      ])
    ).toEqual({ kind: "look" });

    expect(
      press([
        ["g", 0],
        ["r", 400],
      ])
    ).toEqual({ kind: "releases" });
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
    expect(chordTo({ kind: "marketplace" })).toEqual(["G", "I"]);
    expect(chordTo({ kind: "dotfiles" })).toEqual(["G", "F"]);
    expect(chordTo({ kind: "settings", section: "profile" })).toEqual([
      "G",
      "S",
    ]);
    expect(chordTo({ kind: "machines", state: "offline" })).toBeNull();
  });
});

describe("the key a shortcut goes by", () => {
  test.each([
    { code: "KeyK", key: "า", means: "k" },
    { code: "Slash", key: "ฝ", means: "/" },
    { code: "BracketLeft", key: "х", means: "[" },
  ])(
    "is the one in its place when the layout writes no Latin: $key is $means",
    ({ means, ...pressed }) => {
      expect(keyOf(pressed)).toBe(means);
    }
  );

  test.each([
    { code: "KeyV", key: "k", means: "k" },
    { code: "KeyK", key: "T", means: "t" },
    { code: "BracketLeft", key: "å", means: "å" },
    { code: "Slash", key: "-", means: "-" },
    { code: "ArrowDown", key: "ArrowDown", means: "arrowdown" },
  ])(
    "is the one a Latin layout writes, wherever it sits: $key on $code",
    ({ means, ...pressed }) => {
      expect(keyOf(pressed)).toBe(means);
    }
  );
});
