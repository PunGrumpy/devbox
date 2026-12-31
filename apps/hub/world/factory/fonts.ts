import type { loadFonts } from "@/world/town/fonts";

/** What the name on the wall is cut in, and what every plate is lettered in. */
export const FONTS = {
  plate: '"Works Plate", system-ui, sans-serif',
  sign: '"Works Stencil", "Works Plate", system-ui, sans-serif',
};

/** The files of those fonts. All of Thai comes only for a name or a sign that has it. */
export const FILES = {
  own: [
    ["Works Stencil", new URL("fonts/sign.woff2", import.meta.url)],
    ["Works Plate", new URL("fonts/plate.woff2", import.meta.url)],
  ],
  thai: [["Works Plate", new URL("fonts/plate-thai.woff2", import.meta.url)]],
} satisfies Parameters<typeof loadFonts>[0];
