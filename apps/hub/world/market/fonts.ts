import type { loadFonts } from "@/world/town/fonts";

/** The three hands the signs are written in, each with what a browser has where a letter is missing. */
export const FONTS = {
  brush: '"Market Brush", "Market Sign", sans-serif',
  hand: '"Market Hand", "Market Sign", sans-serif',
  sign: '"Market Sign", system-ui, sans-serif',
};

/** The files of those hands. All of Thai comes only for a name or a sign that has it. */
export const FILES = {
  own: [
    ["Market Sign", new URL("fonts/sign.woff2", import.meta.url)],
    ["Market Brush", new URL("fonts/brush.woff2", import.meta.url)],
    ["Market Hand", new URL("fonts/hand.woff2", import.meta.url)],
  ],
  thai: [["Market Sign", new URL("fonts/sign-thai.woff2", import.meta.url)]],
} satisfies Parameters<typeof loadFonts>[0];
