import { mkdir } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

import { chromium } from "playwright-core";
import type { Browser } from "playwright-core";

import { seeded, shrink } from "../../../../packages/cli/test/search/search";
import { DATASETS } from "../../dev/datasets";
import { play } from "./bot";
import { addressIn, nextStep, opening } from "./steps";
import type { Opening } from "./steps";

const { values } = parseArgs({
  options: {
    at: { type: "string" },
    browsers: { default: "3", type: "string" },
    data: { type: "string" },
    from: { default: "1", type: "string" },
    out: { default: ".next/bots", type: "string" },
    seeds: { default: "20", type: "string" },
    setups: { default: false, type: "boolean" },
    shrink: { default: false, type: "boolean" },
    steps: { default: "40", type: "string" },
  },
});

const from = Number(values.from);
const end = from + Number(values.seeds);
const count = Number(values.steps);
const ways = new Map<string, number>();
const started = performance.now();
let next = from;
let seeds = 0;
let steps = 0;

const report = () => {
  for (const [why, times] of ways) {
    console.error(`${times} times: ${why}`);
  }

  const seconds = Math.round((performance.now() - started) / 1000);

  console.error(
    `${ways.size} ways it broke in ${seeds} seeds from ${from}, ${steps} steps, ${seconds} s`
  );
};

const isKnown = (why: string) => {
  const times = ways.get(why);

  if (times !== undefined) {
    ways.set(why, times + 1);
  }

  return times !== undefined;
};

const asked = DATASETS.find((each) => each === values.data);

if (values.data !== undefined && asked === undefined) {
  throw new Error(`--data takes one of ${DATASETS.join(", ")}`);
}

const startOf = (start: Opening) => {
  const data = asked ?? start.data;

  return {
    ...start,
    data,
    at: addressIn(data, values.at ?? start.at),
    isDeploying:
      start.isDeploying && values.at === undefined && data === "demo",
  } satisfies Opening;
};

const playSeed = async (browser: Browser, seed: number) => {
  const random = seeded(seed);
  const start = startOf(opening(random, values.setups));

  const { played, why } = await play(
    browser,
    start,
    (look, at) =>
      at < count ? nextStep(random, look, start.isDeploying && at === 0) : null,
    { isKnown, picture: path.join(values.out, `${seed}.png`) }
  );

  seeds += 1;
  steps += played.length;

  if (why === null) {
    return;
  }

  ways.set(why, 1);

  const fewest = values.shrink
    ? await shrink(
        async (fewer) => {
          const again = await play(
            browser,
            start,
            (_, at) => fewer[at] ?? null,
            { isKnown: (each) => each !== why }
          );

          return again.why;
        },
        played,
        why
      )
    : played;

  console.log(JSON.stringify({ seed, start, why, steps: fewest }));
};

const playOn = async (browser: Browser) => {
  if (next === end) {
    return;
  }

  next += 1;
  await playSeed(browser, next - 1);
  await playOn(browser);
};

const work = async () => {
  const browser = await chromium.launch({
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
    channel: "chrome",
    chromiumSandbox: true,
  });

  await playOn(browser);
  await browser.close();
};

process.setMaxListeners(0);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    report();
    process.exit(1);
  });
}

await mkdir(values.out, { recursive: true });

await Promise.all(Array.from({ length: Number(values.browsers) }, work));

report();

process.exit(ways.size === 0 ? 0 : 1);
