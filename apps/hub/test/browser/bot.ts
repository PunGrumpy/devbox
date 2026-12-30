import path from "node:path";

import type { Browser, BrowserContext, Page } from "playwright-core";

import type { Look } from "./screen";
import { openStage } from "./stage";
import type { Stage } from "./stage";
import { isBare, isTurn } from "./steps";
import type { Move, Opening, Step, Touch, Turn } from "./steps";
import { watchPage } from "./watch";

const HEIGHT = 900;
const QUICK_MS = 90;
const STEADY_MS = 700;
const FREE_MS = 14_000;
const LOAD_MS = 8000;

const { outputs } = await Bun.build({
  entrypoints: [path.join(import.meta.dir, "in-page.ts")],
  format: "iife",
  target: "browser",
});

const inPage = (await outputs[0]?.text()) ?? "";

const ready = async (page: Page) => {
  await page
    .waitForFunction(() => bot.isReady(), null, { timeout: LOAD_MS })
    .catch(() => null);
  await page
    .evaluate(() => {
      bot.endOpening();
    })
    .catch(() => null);
};

const lookOnce = async (page: Page) =>
  await page.evaluate(async () => {
    await bot.painted();

    return bot.look();
  });

const lookAt = async (page: Page) =>
  await lookOnce(page).catch(async () => {
    await page.waitForLoadState();
    await ready(page);

    return await lookOnce(page);
  });

const reload = async (page: Page) => {
  await page.reload().catch(async () => {
    await page.waitForLoadState();
  });
};

const catchUp = async (page: Page) => {
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
};

const freeOnFreshPage = async (page: Page, waits: readonly string[]) => {
  await reload(page);
  await ready(page);
  const { busy } = await lookAt(page);

  return waits.filter((each) => !busy.includes(each));
};

const hold = async (page: Page, key: string) => {
  const point = await page.evaluate((each) => bot.pointAt(each), key);
  const away = await page.evaluate(() => bot.spotAt("page"));

  if (point === null || away === null) {
    return null;
  }

  const url = page.url();

  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  const lit = await page.evaluate(() => bot.litRows());

  await page.mouse.move(away.x, away.y);
  await page.mouse.up();

  if (lit.join(", ") !== key) {
    return "a row that is held does not look like the current one";
  }

  return page.url() === url ? null : "a press that slid off its row opens it";
};

const walk = async (
  page: Page,
  { key, times }: Extract<Touch, { do: "walk" }>
) =>
  await Array.fromAsync({ length: times }, async () => {
    await page.keyboard.press(key);
    await Bun.sleep(QUICK_MS);

    return await page.evaluate(() => bot.hiddenFocus()).catch(() => null);
  });

const touch = async (
  page: Page,
  step: Exclude<Touch, { do: "hold" | "walk" }>
) => {
  if (step.do === "key") {
    await page.keyboard.press(step.key);

    return null;
  }

  if (step.do === "point") {
    const spot = await page.evaluate((at) => bot.spotAt(at), step.at);

    if (spot !== null) {
      await page.mouse.move(spot.x, spot.y, { steps: 4 });
    }

    return null;
  }

  const point = await page.evaluate((key) => bot.pointAt(key), step.on);

  if (point === null) {
    return null;
  }

  await page.mouse.click(point.x, point.y, {
    clickCount: step.do === "double" ? 2 : 1,
  });

  if (!("text" in step)) {
    const isHeld = await page
      .evaluate((key) => bot.holds(key), step.on)
      .catch(() => false);

    return isHeld ? step.on : null;
  }

  const text = step.text.repeat(step.times ?? 1);

  await page.keyboard.press("Control+a");

  if (step.do === "type") {
    await page.keyboard.type(text);
  } else if (await page.evaluate((said) => bot.paste(said), text)) {
    await page.keyboard.insertText(text);
  }

  return null;
};

const turn = async (stage: Stage, step: Turn) => {
  switch (step.do) {
    case "clear": {
      await stage.clear();
      break;
    }

    case "deploy": {
      await stage.deploy();
      break;
    }

    case "dotfiles": {
      await stage.saveDotfiles(step.set);
      break;
    }

    case "fate": {
      stage.setFate(step.way, step.fate);
      break;
    }

    case "remove": {
      await stage.remove(`/api/${step.what}`);
      break;
    }

    case "role": {
      stage.scene.role = step.role;
      break;
    }

    case "session-ends": {
      await stage.endSession();
      break;
    }

    case "setup": {
      await stage.changeSetup(step.turn);
      break;
    }

    default: {
      step satisfies never;
    }
  }
};

const closeAtOnce = async (opened: Page) => {
  await opened.close();
};

const openTabs = (context: BrowserContext, stage: Stage) => {
  const tabs: { page: Page; watch: ReturnType<typeof watchPage> }[] = [];
  let at = 0;

  const add = async (url: string) => {
    const page = await context.newPage();

    page.on("popup", closeAtOnce);

    at = tabs.push({ page, watch: watchPage(page) }) - 1;
    await page.goto(url);
    await ready(page);
  };

  const current = () => {
    const tab = tabs[at];

    if (tab === undefined) {
      throw new Error("no tab is open");
    }

    return tab;
  };

  const samePlace = async (load: () => Promise<void>) => {
    stage.clearFates();
    await catchUp(current().page);
    await Bun.sleep(STEADY_MS);
    const before = await lookAt(current().page);

    await load();
    await ready(current().page);
    await Bun.sleep(STEADY_MS);

    const isSame = ({ place }: Look) =>
      place === before.place || isBare(before) || !stage.isSignedIn();

    if (isSame(await lookAt(current().page))) {
      return null;
    }

    await Bun.sleep(3 * STEADY_MS);
    const later = await lookAt(current().page);

    return isSame(later)
      ? null
      : `another place after a load: ${before.place} became ${later.place}`;
  };

  const leave = async () => {
    await current().page.evaluate(() => {
      bot.onDeed();
    });
  };

  const swap = async () => {
    if (tabs.length === 1) {
      return await samePlace(async () => {
        await leave();
        await add(current().page.url());
      });
    }

    await leave();
    at = 1 - at;
    await current().page.bringToFront();

    return null;
  };

  return { add, current, samePlace, swap, tabs };
};

type Tabs = ReturnType<typeof openTabs>;

const move = async (tabs: Tabs, stage: Stage, step: Move) => {
  const { page } = tabs.current();

  switch (step.do) {
    case "back": {
      await page.evaluate(() => {
        if (navigation.canGoBack) {
          history.back();
        }
      });

      return null;
    }

    case "forward": {
      await page.evaluate(() => {
        history.forward();
      });

      return null;
    }

    case "reload": {
      return await tabs.samePlace(async () => {
        await reload(page);
      });
    }

    case "resize": {
      await page.setViewportSize({ height: HEIGHT, width: step.width });

      return null;
    }

    case "sign-in": {
      await stage.signIn();
      await reload(page);
      await ready(page);

      return null;
    }

    case "tab": {
      return await tabs.swap();
    }

    case "theme": {
      await page.emulateMedia({ colorScheme: step.dark ? "dark" : "light" });

      return null;
    }

    case "wait": {
      await Bun.sleep(step.ms);

      return null;
    }

    default: {
      return step satisfies never;
    }
  }
};

const isStill = (step: Step) =>
  step.do === "point" ||
  step.do === "wait" ||
  (step.do === "key" && !step.key.endsWith("Tab"));

interface PlayOptions {
  /** Whether a break is one to play on past. */
  readonly isKnown?: (why: string) => boolean;
  /** Where to save what the page looked like once it broke. */
  readonly picture?: string;
}

/**
 * Opens the hub on a stage of its own and plays the steps `choose` gives until it gives null. It
 * says the first thing that broke, in words that two runs share, and the steps until then.
 */
export const play = async (
  browser: Browser,
  start: Opening,
  choose: (look: Look, at: number) => Step | null,
  { isKnown = () => false, picture }: PlayOptions = {}
) => {
  const stage = await openStage();
  const played: Step[] = [];

  const context = await browser.newContext({
    colorScheme: start.dark ? "dark" : "light",
    reducedMotion: start.calm ? "reduce" : "no-preference",
    viewport: { height: HEIGHT, width: start.width },
  });

  await context.addInitScript({ content: inPage });
  await context.addInitScript((hidden) => {
    if (localStorage.getItem("devbox.hidden") === null) {
      localStorage.setItem("devbox.hidden", hidden);
    }
  }, start.hidden);

  const tabs = openTabs(context, stage);

  const newIn = (whys: readonly (string | null)[]) =>
    whys.find((why) => why !== null && !isKnown(why)) ?? null;

  const wrongIn = (seen: Look, held: string | null) => {
    const isFallen =
      held !== null &&
      seen.focus === null &&
      seen.busy.length === 0 &&
      !isBare(seen);

    return newIn([
      ...seen.faults,
      ...(isFallen ? [`focus fell to the page from ${held}`] : []),
    ]);
  };

  const check = async (held: string | null) => {
    const { page, watch } = tabs.current();
    const error = newIn(watch.takeErrors());
    const seen = await lookAt(page);

    if (error !== null || wrongIn(seen, held) === null) {
      return { seen, why: error };
    }

    await Bun.sleep(STEADY_MS);
    const again = await lookAt(page);

    return { seen: again, why: wrongIn(again, held) };
  };

  const act = async (step: Step, held: string | null) => {
    if (isTurn(step)) {
      await turn(stage, step);

      return { held, why: null };
    }

    switch (step.do) {
      case "click":
      case "double":
      case "key":
      case "paste":
      case "point":
      case "type": {
        const pressed = await touch(tabs.current().page, step);

        return { held: isStill(step) ? held : pressed, why: null };
      }

      case "walk": {
        const whys = await walk(tabs.current().page, step);

        return { held: null, why: newIn(whys) };
      }

      case "hold": {
        const why = await hold(tabs.current().page, step.on);

        return { held: null, why: newIn([why]) };
      }

      case "back":
      case "forward":
      case "reload":
      case "resize":
      case "sign-in":
      case "tab":
      case "theme":
      case "wait": {
        const why = await move(tabs, stage, step);

        return {
          held: isStill(step) ? held : null,
          why: newIn([why]),
        };
      }

      default: {
        return step satisfies never;
      }
    }
  };

  const goOn = async (
    seen: Look,
    under: string | null,
    owed: string | null
  ): Promise<string | null> => {
    const step = choose(seen, played.length);

    if (step === null) {
      return null;
    }

    const below = seen.isOver ? under : seen.focus;

    played.push(step);

    const { held, why } = await act(
      step,
      below === null && owed === null ? null : (seen.focus ?? owed)
    );

    if (why !== null) {
      return why;
    }

    await Bun.sleep(QUICK_MS);
    const now = await check(held);

    return (
      now.why ??
      (await goOn(now.seen, below, now.seen.busy.length > 0 ? held : null))
    );
  };

  const staysBusy = async ({ page, watch }: Tabs["tabs"][number]) => {
    await page
      .waitForFunction(() => bot.isFree(), null, { timeout: FREE_MS })
      .catch(() => null);
    const { busy } = await lookAt(page);
    const waits = watch.isWaiting() ? [] : busy;
    const errors = watch.takeErrors();

    return newIn([
      ...errors,
      ...(waits.length === 0 ? [] : await freeOnFreshPage(page, waits)).map(
        (each) => `stays busy after its answer: ${each}`
      ),
    ]);
  };

  const run = async () => {
    const { at, data, docker, role } = start;

    Object.assign(stage.scene, { data, docker, role });

    if (start.isDeploying) {
      await stage.deploy();
    }

    await tabs.add(`${stage.url}/#/${at}`);

    const { seen, why } = await check(null);

    if (why !== null) {
      return why;
    }

    const broke = await goOn(seen, null, null);

    if (broke !== null) {
      return broke;
    }

    const stuck = await Promise.all(tabs.tabs.map(staysBusy));

    return stuck.find((each) => each !== null) ?? null;
  };

  try {
    const why = await run();

    if (why !== null && picture !== undefined) {
      await tabs.current().page.screenshot({ path: picture });
    }

    return { played, why };
  } catch (error) {
    const said = error instanceof Error ? error.message.slice(0, 120) : "";

    return { played, why: `the bot stopped: ${said}` };
  } finally {
    await context.close();
    await stage.close();
  }
};
