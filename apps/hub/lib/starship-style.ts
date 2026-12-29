import { valueIn } from "@/lib/toml";
import type { Toml } from "@/lib/toml";

/** What a style can say beside its colors. */
export const MARKS = [
  "blink",
  "bold",
  "dimmed",
  "hidden",
  "inverted",
  "italic",
  "strikethrough",
  "underline",
] as const;

export type Mark = (typeof MARKS)[number];

/** How a piece of a prompt looks. A color is one the page made, never the words of the file. */
export interface Look {
  readonly ground: string | null;
  readonly ink: string | null;
  readonly marks: readonly Mark[];
}

/** What the terminal of the picture draws each of its own colors as. */
export const INKS = {
  black: "#5b554d",
  blue: "#7db1f0",
  "bright-black": "#928b80",
  "bright-blue": "#a5caf7",
  "bright-cyan": "#a2e3e4",
  "bright-green": "#a8e4c1",
  "bright-purple": "#dac6fa",
  "bright-red": "#ffa79c",
  "bright-white": "#ffffff",
  "bright-yellow": "#f2d596",
  cyan: "#74cfd0",
  green: "#7fd1a0",
  purple: "#c5a5f3",
  red: "#ff7b6b",
  white: "#d9d4ca",
  yellow: "#e6bd66",
} as const satisfies Record<string, string>;

export type Ink = keyof typeof INKS;

/** What the terminal of the picture is drawn on, and with, where a prompt says no color. */
export const PAPER = { ground: "#171513", ink: "#e9e5dd" } as const;

const INK_OF: ReadonlyMap<string, string> = new Map(Object.entries(INKS));

const NUMBERED = [
  INKS.black,
  INKS.red,
  INKS.green,
  INKS.yellow,
  INKS.blue,
  INKS.purple,
  INKS.cyan,
  INKS.white,
  INKS["bright-black"],
  INKS["bright-red"],
  INKS["bright-green"],
  INKS["bright-yellow"],
  INKS["bright-blue"],
  INKS["bright-purple"],
  INKS["bright-cyan"],
  INKS["bright-white"],
] as const;

const HEX = 16;
const CUBE_FROM = 16;
const CUBE_SIDE = 6;
const GRAYS_FROM = 232;
const MOST_NUMBER = 255;
const CUBE_STEPS = [0, 95, 135, 175, 215, 255] as const;

const hexOf = (parts: readonly number[]) =>
  `#${parts.map((part) => part.toString(HEX).padStart(2, "0")).join("")}`;

const numbered = (number: number) => {
  if (number >= GRAYS_FROM) {
    const gray = 8 + (number - GRAYS_FROM) * 10;

    return hexOf([gray, gray, gray]);
  }

  const at = number - CUBE_FROM;

  return (
    NUMBERED[number] ??
    hexOf(
      [
        Math.floor(at / CUBE_SIDE ** 2),
        Math.floor(at / CUBE_SIDE) % CUBE_SIDE,
        at % CUBE_SIDE,
      ].map((step) => CUBE_STEPS[step] ?? 0)
    )
  );
};

type Palette = ReadonlyMap<string, string>;

type ColorNamed = (word: string, palette: Palette | null) => string | null;

const colorNamed: ColorNamed = (word, palette) => {
  if (word.startsWith("#")) {
    return /^#[0-9a-f]{6}$/u.test(word) ? word : null;
  }

  if (/^\d{1,3}$/u.test(word) && Number(word) <= MOST_NUMBER) {
    return numbered(Number(word));
  }

  const own = palette?.get(word);

  return own === undefined
    ? (INK_OF.get(word) ?? null)
    : colorNamed(own.toLowerCase(), null);
};

const PALETTES = `palettes\u0000`;

/** The colors the file names itself, in the palette it says it uses. */
export const paletteOf = (toml: Toml) => {
  const under = `${PALETTES}${String(valueIn(toml, "palette") ?? "")}\u0000`;

  return new Map(
    [...toml.entries].flatMap(([key, { value }]) =>
      key.startsWith(under) ? [[key.slice(under.length), String(value)]] : []
    )
  ) satisfies Palette;
};

const BEFORE = new Set(["prev_bg", "prev_fg"]);

const MARK_OF: ReadonlyMap<string, Mark> = new Map(
  MARKS.map((mark) => [mark, mark])
);

export const PLAIN: Look = { ground: null, ink: null, marks: [] };

/**
 * How a style string looks, by Starship's own rules: one word that is no color or `none` takes the
 * whole style away, which is null, and then what is around the piece gives it its look.
 */
export const lookOf = (style: string, palette: Palette) => {
  const marks = new Set<Mark>();
  let { ground, ink } = PLAIN;

  for (const word of style.toLowerCase().split(/\s+/u).filter(Boolean)) {
    const mark = MARK_OF.get(word);
    const name = word.replace(/^(?:fg|bg):/u, "");
    const color = BEFORE.has(name) ? name : colorNamed(name, palette);

    if (mark !== undefined) {
      marks.add(mark);
    } else if (word.startsWith("bg:")) {
      ground = color;
    } else if (color === null) {
      return null;
    } else {
      ink = color;
    }
  }

  return { ground, ink, marks: [...marks] } satisfies Look;
};

/** `look` after a piece that looks like `before`, with no color left to be looked up. */
export const settled = (look: Look, before: Look) => {
  const colorOf = (color: string | null) => {
    if (color === "prev_fg") {
      return before.ink;
    }

    return color === "prev_bg" ? before.ground : color;
  };

  return {
    ...look,
    ground: colorOf(look.ground),
    ink: colorOf(look.ink),
  } satisfies Look;
};
