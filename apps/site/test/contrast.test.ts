import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const css = readFileSync(
  new URL("../app/globals.css", import.meta.url),
  "utf-8"
);

const token = (name: string) => {
  const found = new RegExp(`--color-${name}: (#[0-9a-f]{6});`, "u").exec(css);

  if (found?.[1] === undefined) {
    throw new Error(`--color-${name} is not a hex colour`);
  }

  return found[1];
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

describe("text contrast", () => {
  const grounds = ["page", "card", "raised"] as const;

  for (const text of ["fg", "fg-2"] as const) {
    for (const ground of grounds) {
      test(`${text} on ${ground} reads at 4.5 to 1 or more`, () => {
        expect(ratio(token(text), token(ground))).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  test("fg-3 reads on the page and on cards", () => {
    expect(ratio(token("fg-3"), token("page"))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(token("fg-3"), token("card"))).toBeGreaterThanOrEqual(4.5);
  });

  test("the accent, which marks a running run, reads on the page", () => {
    expect(ratio(token("accent"), token("page"))).toBeGreaterThanOrEqual(4.5);
  });

  test("page text on the white pill reads", () => {
    expect(ratio(token("page"), token("fg"))).toBeGreaterThanOrEqual(4.5);
  });
});
