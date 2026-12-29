import { describe, expect, test } from "bun:test";

import { glyphsOf, hasOddSymbol } from "@/lib/nerd-font";

const BRANCH = String.fromCodePoint(0xe0_a0);
const FOLDER = String.fromCodePoint(0xf0_7b);
const FAR = String.fromCodePoint(0xf_02_4b);

describe("what a prompt says", () => {
  test("is its words, with each symbol of a Nerd Font apart", () => {
    expect(glyphsOf(`on ${BRANCH} main`)).toEqual([
      { at: 0, kind: "text", says: "on " },
      { at: 3, kind: "symbol", outline: "branch" },
      { at: 4, kind: "text", says: " main" },
    ]);
  });

  test("is nothing where it says nothing", () => {
    expect(glyphsOf("")).toEqual([]);
  });

  test("has a box for a symbol the page has no drawing of", () => {
    expect(glyphsOf(`${FOLDER}${FAR}`)).toEqual([
      { at: 0, kind: "symbol", outline: null },
      { at: 1, kind: "symbol", outline: null },
    ]);
    expect(hasOddSymbol(`${FOLDER} shop`)).toBe(true);
    expect(hasOddSymbol(`${BRANCH} main`)).toBe(false);
  });

  test("shows a character that turns the line around by its number", () => {
    const said = glyphsOf("a\u{202E}b").flatMap((glyph) =>
      glyph.kind === "text" ? [glyph.says] : []
    );

    expect(said.join("")).not.toContain("\u{202E}");
    expect(said.join("")).toContain("202e");
  });
});
