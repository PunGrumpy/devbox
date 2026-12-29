import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const css = readFileSync(
  new URL("../app/globals.css", import.meta.url),
  "utf-8"
);

const themes = (token: string) => {
  const found = new RegExp(
    `--${token}: light-dark\\((#[0-9a-f]{6}(?:[0-9a-f]{2})?), (#[0-9a-f]{6}(?:[0-9a-f]{2})?)\\);`,
    "u"
  ).exec(css);

  if (found?.[1] === undefined || found[2] === undefined) {
    throw new Error(`--${token} is not light-dark of two hex colours`);
  }

  return { dark: found[2], light: found[1] };
};

const byte = (hex: string, at: number) =>
  Number.parseInt(hex.slice(at, at + 2), 16) / 255;

const rgbOf = (hex: string) => [byte(hex, 1), byte(hex, 3), byte(hex, 5)];

const alphaOf = (hex: string) => (hex.length === 9 ? byte(hex, 7) : 1);

const over = (top: string, ground: readonly number[]) => {
  const alpha = alphaOf(top);

  return rgbOf(top).map(
    (value, index) => value * alpha + (ground[index] ?? 0) * (1 - alpha)
  );
};

const linear = (value: number) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;

const luminance = ([red = 0, green = 0, blue = 0]: readonly number[]) =>
  0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);

const contrast = (a: readonly number[], b: readonly number[]) => {
  const [low, high] = [luminance(a), luminance(b)].toSorted((x, y) => x - y);

  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
};

const ratio = (a: string, b: string) => contrast(rgbOf(a), rgbOf(b));

const THEMES = ["light", "dark"] as const;

type Theme = (typeof THEMES)[number];

const washOf = (theme: Theme) => `${themes("fg")[theme]}14`;

const GROUNDS = {
  page: (theme: Theme) => rgbOf(themes("page")[theme]),
  surface: (theme: Theme) => rgbOf(themes("surface")[theme]),
  "wash over surface": (theme: Theme) =>
    over(washOf(theme), rgbOf(themes("surface")[theme])),
};

const TEXT = 4.5;

const NON_TEXT = 3;

describe("the severity marks", () => {
  test.each(["destructive", "severity-warning"])(
    "%s stands out 3:1 from the surface and the page in both themes",
    (mark) => {
      for (const theme of THEMES) {
        for (const ground of ["surface", "page"]) {
          expect(
            ratio(themes(mark)[theme], themes(ground)[theme])
          ).toBeGreaterThanOrEqual(NON_TEXT);
        }
      }
    }
  );
});

describe("the text the page says facts in", () => {
  test.each(["fg", "muted"])(
    "%s reads 4.5:1 on the surface, the page and a washed row, in both themes",
    (token) => {
      for (const theme of THEMES) {
        for (const ground of Object.values(GROUNDS)) {
          const behind = ground(theme);

          expect(
            contrast(over(themes(token)[theme], behind), behind)
          ).toBeGreaterThanOrEqual(TEXT);
        }
      }
    }
  );
});

describe("a reading said in the colour of its level", () => {
  test.each(["destructive", "severity-warning"])(
    "%s reads 4.5:1 on the surface, the page and a washed row, in both themes",
    (token) => {
      for (const theme of THEMES) {
        for (const ground of Object.values(GROUNDS)) {
          expect(
            contrast(rgbOf(themes(token)[theme]), ground(theme))
          ).toBeGreaterThanOrEqual(TEXT);
        }
      }
    }
  );
});

const sidebar = readFileSync(
  new URL("../components/sidebar.tsx", import.meta.url),
  "utf-8"
);

const WASHED = /^(?:bg-(?<wash>[a-z]+)\/(?<share>\d+) )?text-(?<ink>[a-z]+)$/u;

describe("a count in the sidebar", () => {
  test.each(["calm", "urgent"])(
    "reads 4.5:1 while it is %s, over the page, over the page it peeks at and over the current row, in both themes",
    (tone) => {
      const [, drawn = ""] =
        new RegExp(`${tone}: "(?<drawn>[^"]+)"`, "u").exec(sidebar) ?? [];

      const {
        ink = "",
        share = "0",
        wash = "fg",
      } = WASHED.exec(drawn)?.groups ?? {};

      const alpha = Math.round((Number(share) / 100) * 255)
        .toString(16)
        .padStart(2, "0");

      for (const theme of THEMES) {
        const page = GROUNDS.page(theme);

        for (const row of [
          page,
          over(washOf(theme), page),
          ...Object.values(GROUNDS).map((ground) => ground(theme)),
        ]) {
          const behind = over(`${themes(wash)[theme]}${alpha}`, row);

          expect(
            contrast(over(themes(ink)[theme], behind), behind)
          ).toBeGreaterThanOrEqual(TEXT);
        }
      }
    }
  );

  test("is a plain number until some of what it counts is urgent", () => {
    expect(sidebar).toContain('calm: "text-muted"');
    expect(sidebar).toContain('urgent: "bg-destructive/12 text-fg"');
  });
});
