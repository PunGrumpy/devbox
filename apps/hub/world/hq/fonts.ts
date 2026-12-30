import type { loadFonts } from "@/world/town/fonts";

/** What everything in the headquarters is written in. */
export const SIGN = '"HQ Sign", system-ui, sans-serif';

/** The files of that font. All of Thai comes only for a name or a sign that has it. */
export const FILES = {
  own: [["HQ Sign", new URL("fonts/sign.woff2", import.meta.url)]],
  thai: [["HQ Sign", new URL("fonts/sign-thai.woff2", import.meta.url)]],
} satisfies Parameters<typeof loadFonts>[0];
