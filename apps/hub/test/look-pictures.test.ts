import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { isNight, PRESETS } from "@/lib/factory-look";
import { CHOICES } from "@/world/every";

const COMPONENTS = new URL("../components/", import.meta.url);
const css = readFileSync(new URL("look.css", COMPONENTS), "utf-8");

const pictureAt = (selector: string) => {
  const rule = css.slice(css.indexOf(selector));

  const path = /url\("(?<path>[^"]+)"\)/u.exec(rule.slice(0, rule.indexOf("}")))
    ?.groups?.path;

  if (!css.includes(selector) || path === undefined) {
    throw new Error(`Nothing draws ${selector}.`);
  }

  const bytes = readFileSync(new URL(path, COMPONENTS));

  return {
    high: bytes.readUIntLE(27, 3) + 1,
    kind: bytes.toString("latin1", 12, 16),
    wide: bytes.readUIntLE(24, 3) + 1,
  };
};

const PEOPLE = Object.entries(CHOICES).flatMap(([world, choices]) =>
  choices === null
    ? []
    : [
        [`${world}-cast`, choices.characters.length] as const,
        [`${world}-pets`, choices.pets.length - 1] as const,
      ]
);

test.each(PEOPLE)("%s has a drawing for each of its %i", (sheet, count) => {
  const { high, kind, wide } = pictureAt(`[data-sheet="${sheet}"]`);

  expect(kind).toBe("VP8X");
  expect(wide).toBe(high * count);
});

const LIT = PRESETS.filter(({ look }) => CHOICES[look.world] !== null).flatMap(
  ({ id, look }) =>
    [
      ...new Set(
        [false, true].map((isDark) => isNight(look.light, isDark, 12))
      ),
    ].map((isLate) => `${id}-${isLate ? "night" : "day"}`)
);

test.each(LIT)("the card of %s has its picture", (picture) => {
  expect(pictureAt(`[data-picture="${picture}"]`).kind).toStartWith("VP8");
});
