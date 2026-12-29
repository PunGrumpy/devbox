import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";

import { z } from "zod";

const HUB = new URL("../", import.meta.url);
const NOTICE = readFileSync(new URL("NOTICE.md", HUB), "utf-8");
const LICENCE = /licenses\/OFL-1\.1-[a-z]+\.txt/u;

const { dependencies } = z
  .object({ dependencies: z.object({ three: z.string() }) })
  .parse(JSON.parse(readFileSync(new URL("package.json", HUB), "utf-8")));

test("every font the market loads is named in NOTICE.md, beside the licence that allows it", () => {
  const fonts = readdirSync(new URL("world/market/fonts/", HUB));
  const rows = NOTICE.split("\n").filter((line) => line.startsWith("| `"));

  expect(fonts.length).toBeGreaterThan(0);

  for (const font of fonts) {
    const row = rows.find((line) => line.includes(`\`${font}\``)) ?? "";
    const [licence = ""] = LICENCE.exec(row) ?? [];

    expect([font, licence]).not.toEqual([font, ""]);
    expect(existsSync(new URL(licence, HUB))).toBe(true);
  }
});

test("the three.js NOTICE.md names is the exact one the page is built with", () => {
  expect(dependencies.three).toMatch(/^\d+\.\d+\.\d+$/u);
  expect(NOTICE).toContain(
    `[three.js](https://github.com/mrdoob/three.js) ${dependencies.three},`
  );
});
