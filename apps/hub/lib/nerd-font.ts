import { visible } from "../../../packages/machine/src/dotfiles";

const SYMBOL =
  /(?<symbol>[\u{E000}-\u{F8FF}\u{F0000}-\u{FFFFD}\u{100000}-\u{10FFFD}])/u;

const OUTLINES = new Map([
  ["\u{E0A0}", "branch"],
  ["\u{E0B0}", "right"],
  ["\u{E0B2}", "left"],
  ["\u{E0B4}", "right-round"],
  ["\u{E0B6}", "left-round"],
] as const);

/** A piece of what a prompt says: text, or a symbol that only a Nerd Font has. */
export type Glyph =
  | { readonly at: number; readonly kind: "text"; readonly says: string }
  | {
      readonly at: number;
      readonly kind: "symbol";
      /** What the page draws for it, or null for one it has no drawing of. */
      readonly outline: string | null;
    };

/**
 * `text` as a page draws it: a character that does not show by its number, and a symbol of a Nerd Font,
 * which the page's own font has not, apart from the words around it.
 */
export const glyphsOf = (text: string) => {
  let at = 0;

  return visible(text)
    .split(SYMBOL)
    .flatMap((says) => {
      const from = at;
      at += says.length;

      if (says === "") {
        return [];
      }

      return [
        SYMBOL.test(says)
          ? ({
              at: from,
              kind: "symbol",
              outline: new Map<string, string>(OUTLINES).get(says) ?? null,
            } satisfies Glyph)
          : ({ says, at: from, kind: "text" } satisfies Glyph),
      ];
    });
};

/** Whether `text` has a symbol the page has no drawing of. */
export const hasOddSymbol = (text: string) =>
  glyphsOf(text).some(
    (glyph) => glyph.kind === "symbol" && glyph.outline === null
  );
