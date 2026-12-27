import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const css = readFileSync(
  new URL("../app/globals.css", import.meta.url),
  "utf-8"
);

const THEMES = ["light", "dark"] as const;

type Theme = (typeof THEMES)[number];

const token = (name: string, theme: Theme) => {
  const found = new RegExp(
    `--${name}: light-dark\\((?<light>#[0-9a-f]{6}), (?<dark>#[0-9a-f]{6})\\);`,
    "u"
  ).exec(css)?.groups?.[theme];

  if (found === undefined) {
    throw new Error(`--${name} has no hex colour for each theme`);
  }

  return found;
};

const channel = (hex: string, at: number) => {
  const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255;

  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};

const luminance = (hex: string) =>
  0.2126 * channel(hex, 1) +
  0.7152 * channel(hex, 3) +
  0.0722 * channel(hex, 5);

const ratio = (a: string, b: string) => {
  const [low = 0, high = 0] = [luminance(a), luminance(b)].toSorted(
    (x, y) => x - y
  );

  return (high + 0.05) / (low + 0.05);
};

describe.each([...THEMES])("contrast in the %s theme", (theme) => {
  for (const text of ["fg", "muted"] as const) {
    for (const ground of ["page", "surface"] as const) {
      test(`${text} on ${ground} reads at 4.5 to 1 or more`, () => {
        expect(
          ratio(token(`color-${text}`, theme), token(`color-${ground}`, theme))
        ).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  test("page text on the filled pill reads", () => {
    expect(
      ratio(token("color-page", theme), token("color-fg", theme))
    ).toBeGreaterThanOrEqual(4.5);
  });

  test("a state's dot stands out from its card at 3 to 1 or more", () => {
    for (const state of ["state-warn", "state-bad"]) {
      expect(
        ratio(token(state, theme), token("color-surface", theme))
      ).toBeGreaterThanOrEqual(3);
    }
  });
});
