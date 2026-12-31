import type { loadFonts } from "@/world/town/fonts";

/** What everything on the launch site is written in. */
export const SIGN = '"Launch Sign", system-ui, sans-serif';

/** The files of that font. All of Thai comes only for a name or a sign that has it. */
export const FILES = {
  own: [["Launch Sign", new URL("fonts/chakra.woff2", import.meta.url)]],
  thai: [["Launch Sign", new URL("fonts/chakra-thai.woff2", import.meta.url)]],
} satisfies Parameters<typeof loadFonts>[0];
