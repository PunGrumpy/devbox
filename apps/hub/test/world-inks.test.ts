import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import { channelsOf, inkAt, MARKET } from "@/world/market/palette";

const FOLDER = new URL("../world/market/", import.meta.url);
const INK = /0x[\da-f]{2}(?:_[\da-f]{2}){2}\b/gu;
const NEEDS = [MARKET.signal, MARKET.failed];

const isAlarm = (ink: number) => {
  const [red, green, blue] = channelsOf(ink);
  const most = Math.max(red, green, blue);
  const least = Math.min(red, green, blue);

  if (red < most || most < 90 || (most - least) / most < 0.34) {
    return false;
  }

  const hue = ((green - blue) / (most - least)) * 60;

  return hue < 16 && hue > -48;
};

test("red and pink say in the market that somebody needs you or failed, and nothing else", () => {
  const inks = readdirSync(FOLDER)
    .filter((file) => file.endsWith(".ts"))
    .flatMap((file) =>
      [...readFileSync(new URL(file, FOLDER), "utf-8").matchAll(INK)].map(
        ([ink]) => ({ file, ink: Number(ink.replaceAll("_", "")) })
      )
    );

  expect(inks.length).toBeGreaterThan(150);
  expect(NEEDS.every((ink) => isAlarm(inkAt(ink, true)))).toBe(true);
  expect(
    inks
      .filter(({ ink }) => isAlarm(ink) && !NEEDS.includes(ink))
      .map(({ file, ink }) => `${file} ${ink.toString(16)}`)
  ).toEqual([]);
});
