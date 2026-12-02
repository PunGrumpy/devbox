import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const css = readFileSync(
  new URL("../app/globals.css", import.meta.url),
  "utf-8"
);

const themes = (token: string) => {
  const found = new RegExp(
    `--${token}: light-dark\\((#[0-9a-f]{6}), (#[0-9a-f]{6})\\);`,
    "u"
  ).exec(css);

  if (found?.[1] === undefined || found[2] === undefined) {
    throw new Error(`--${token} is not light-dark of two hex colours`);
  }

  return { dark: found[2], light: found[1] };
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
  const [low, high] = [luminance(a), luminance(b)].toSorted((x, y) => x - y);

  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
};

const NON_TEXT = 3;

describe("the severity marks", () => {
  test.each(["destructive", "severity-warning", "severity-info"])(
    "%s stands out 3:1 from the surface and the paper in both themes",
    (mark) => {
      for (const theme of ["light", "dark"] as const) {
        for (const ground of ["surface", "paper"]) {
          expect(
            ratio(themes(mark)[theme], themes(ground)[theme])
          ).toBeGreaterThanOrEqual(NON_TEXT);
        }
      }
    }
  );
});
