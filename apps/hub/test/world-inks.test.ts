import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import { ALARM, channelsOf, inkAt } from "@/world/town/ink";

const WORLD = new URL("../world/", import.meta.url);
const INK = /0x[\da-f]{2}(?:_[\da-f]{2}){2}\b/gu;
const NEEDS = Object.values(ALARM);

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

const inksIn = (folder: string) => {
  const from = new URL(`${folder}/`, WORLD);

  return readdirSync(from).flatMap((file) =>
    file.endsWith(".ts")
      ? [...readFileSync(new URL(file, from), "utf-8").matchAll(INK)].map(
          ([ink]) => ({ file, ink: Number(ink.replaceAll("_", "")) })
        )
      : []
  );
};

test("red and pink say in every world that somebody needs you or failed, and nothing else", () => {
  const inks = ["town", "market", "hq", "factory", "kitchen", "launch"].flatMap(
    inksIn
  );

  expect(inks.length).toBeGreaterThan(150);
  expect(NEEDS.every((ink) => isAlarm(inkAt(ink, true)))).toBe(true);
  expect(
    inks.flatMap(({ file, ink }) =>
      isAlarm(ink) && !NEEDS.includes(ink)
        ? [`${file} ${ink.toString(16)}`]
        : []
    )
  ).toEqual([]);
});
