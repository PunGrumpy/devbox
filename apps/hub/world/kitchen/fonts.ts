import type { loadFonts } from "@/world/town/fonts";

/** What everything in the restaurant is written in. */
export const SIGN = '"Kitchen Sign", system-ui, sans-serif';

/** The files of that font. All of Thai comes only for a name or a sign that has it. */
export const FILES = {
  own: [["Kitchen Sign", new URL("fonts/chonburi.woff2", import.meta.url)]],
  thai: [
    ["Kitchen Sign", new URL("fonts/chonburi-thai.woff2", import.meta.url)],
  ],
} satisfies Parameters<typeof loadFonts>[0];
