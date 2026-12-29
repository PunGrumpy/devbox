import type { loadFonts } from "@/world/town/fonts";

/** The marker that everything in Box works is written with. */
export const HAND = '"Box Hand", system-ui, sans-serif';

/** The files of that hand. All of Thai comes only for a name or a sign that has it. */
export const FILES = {
  own: [["Box Hand", new URL("fonts/hand.woff2", import.meta.url)]],
  thai: [["Box Hand", new URL("fonts/hand-thai.woff2", import.meta.url)]],
} satisfies Parameters<typeof loadFonts>[0];
