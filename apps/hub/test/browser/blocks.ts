import { mkdir } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

import { chromium } from "playwright-core";
import type { Browser, Page } from "playwright-core";

import { ROWS } from "../../bones/bone";
import { DRAWN } from "../../bones/pages";
import { DATASETS } from "../../dev/datasets";
import { openStage } from "./stage";
import type { Stage } from "./stage";
import { watchPage } from "./watch";

interface Seen {
  height: number;
  isWider: boolean;
  words: readonly (readonly [string, number])[];
}

const { values } = parseArgs({
  options: {
    at: { type: "string" },
    data: { type: "string" },
    out: { type: "string" },
    pages: { default: "6", type: "string" },
    theme: { default: "light", type: "string" },
  },
});

const WIDTHS = [1440, 768, 390];
const HEIGHT = 900;
const LINE_PX = 24;
const REST_MS = 500;
const BLOCKS = "main [data-bones] > :last-child";
const PAGE = "main#content > :last-child";
const WAITING = "main [aria-busy=true] [data-bones]";
const WAIT_MS = 5000;
const EVENING = 20;
const DAY_HOURS = 24;
const EAST_MOST = 12;

const ALIKE = `
  *, *::before, *::after { animation: none !important; transition: none !important }
  :is(ul, tbody) > :is(li, tr):nth-child(n + ${ROWS + 1}) { display: none !important }
  :is(tbody ~ tbody, [data-line-group] ~ [data-line-group]) { display: none !important }
`;

const zoneAt = (hour: number) => {
  const ahead = hour - new Date().getUTCHours();
  const east = ahead > EAST_MOST ? ahead - DAY_HOURS : ahead;

  return `Etc/GMT${east > 0 ? "-" : "+"}${Math.abs(east)}`;
};

const measured: (at: string) => Seen | null = (at) => {
  const part = document.querySelector(at);

  if (part === null) {
    return null;
  }

  const { height, top } = part.getBoundingClientRect();

  return {
    height,
    isWider: document.documentElement.scrollWidth > window.innerWidth,
    words: [
      ...part.querySelectorAll("h2:not([data-line-title]), thead th"),
    ].flatMap((word) =>
      word.checkVisibility()
        ? [[word.textContent, word.getBoundingClientRect().top - top] as const]
        : []
    ),
  };
};

const see = async (page: Page, at: string, name: string) => {
  const seen = new Map<number, Seen | null>();

  const seeFrom = async ([width, ...rest]: readonly number[]) => {
    if (width === undefined) {
      return;
    }

    await page.setViewportSize({ height: HEIGHT, width });
    await Bun.sleep(REST_MS);
    seen.set(width, await page.evaluate(measured, at));

    if (values.out !== undefined) {
      await page.screenshot({
        fullPage: true,
        path: path.join(values.out, `${name}-${width}.png`),
      });
    }

    await seeFrom(rest);
  };

  await seeFrom(WIDTHS);

  return seen;
};

const troubleOf = (blocks: Seen | null, page: Seen | null) => {
  if (blocks === null || page === null) {
    return blocks === null ? ["no blocks"] : ["no page"];
  }

  const seen = [blocks, page].map(({ height }) => Math.min(height, HEIGHT));
  const off = Math.round((seen[0] ?? 0) - (seen[1] ?? 0));

  const moved = blocks.words.flatMap(([word, top]) => {
    const now = page.words.find(([each]) => each === word)?.[1];

    return now !== undefined &&
      Math.min(now, top) < HEIGHT &&
      Math.abs(now - top) > LINE_PX
      ? [`"${word}" moves ${Math.round(now - top)} px`]
      : [];
  });

  return [
    ...(Math.abs(off) > LINE_PX ? [`${off} px off ${page.height}`] : []),
    ...moved.slice(0, 2),
    ...(blocks.isWider ? ["wider than the window"] : []),
  ];
};

const compare = async (browser: Browser, stage: Stage, at: string) => {
  const name = at === "" ? "home" : at.replaceAll("/", "_");

  const context = await browser.newContext({
    colorScheme: values.theme === "dark" ? "dark" : "light",
    reducedMotion: "reduce",
    timezoneId: zoneAt(EVENING),
    viewport: { height: HEIGHT, width: WIDTHS[0] ?? HEIGHT },
  });

  const open = async (selector: string, part: string) => {
    const page = await context.newPage();
    const { takeErrors } = watchPage(page);

    if (part === "blocks") {
      await page.route("**/api/**", () => null);
    }

    await page.goto(`${stage.url}/#/${at}`);
    await page.addStyleTag({ content: ALIKE });

    await page
      .waitForSelector(selector, { state: "attached", timeout: WAIT_MS })
      .catch(() => null);

    await page
      .waitForFunction(
        (waiting) => document.querySelector(waiting) === null,
        WAITING,
        {
          timeout: part === "blocks" ? 1 : WAIT_MS,
        }
      )
      .catch(() => null);
    await Bun.sleep(REST_MS);
    const seen = await see(page, selector, `${name}-${part}`);

    return { errors: takeErrors(), seen };
  };

  const [real, blocks] = [
    await open(PAGE, "page"),
    await open(BLOCKS, "blocks"),
  ];

  await context.close();

  return [
    ...WIDTHS.flatMap((width) =>
      troubleOf(
        blocks.seen.get(width) ?? null,
        real.seen.get(width) ?? null
      ).map((trouble) => `#/${at} at ${width}: ${trouble}`)
    ),
    ...[...real.errors, ...blocks.errors].map((error) => `#/${at}: ${error}`),
  ];
};

const data = DATASETS.find((each) => each === values.data);

if (values.out !== undefined) {
  await mkdir(values.out, { recursive: true });
}

const browser = await chromium.launch({
  args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
  channel: "chrome",
  chromiumSandbox: true,
});

const wrong: string[] = [];

const compareAll = async (stage: Stage, addresses: string[]) => {
  const at = addresses.shift();

  if (at !== undefined) {
    wrong.push(...(await compare(browser, stage, at)));
    await compareAll(stage, addresses);
  }
};

const work = async ([set, all]: readonly [string, readonly string[]]) => {
  const stage = await openStage();

  const addresses = all.filter(
    (at) => values.at === undefined || at === values.at
  );

  stage.scene.data = data ?? DATASETS.find((each) => each === set) ?? "demo";
  await stage.signIn();

  await Promise.all(
    Array.from({ length: Number(values.pages) }, async () => {
      await compareAll(stage, addresses);
    })
  );

  await stage.close();
};

await Promise.all(Object.entries(DRAWN).map(work));

await browser.close();

console.log(
  [
    ...wrong.toSorted(),
    `${wrong.length} blocks that are not as their page`,
  ].join("\n")
);

process.exit(wrong.length === 0 ? 0 : 1);
