import { connectsStore } from "@/lib/connects";
import { meStore } from "@/lib/me-store";
import type { Role } from "@/lib/roles";
import { parseRoute } from "@/lib/route";
import { seal } from "@/lib/seal";
import { getHubState } from "@/lib/store";
import { unwrittenStore } from "@/lib/unwritten";

import { firstBroken } from "../../../../../packages/cli/test/search/search";
import type { Search } from "../../../../../packages/cli/test/search/search";
import { alone, inWindow, openWindow } from "./browser";
import { createLine } from "./line";
import type { LineState, Refused } from "./line";
import { askOf, createModelHub, mayAsk, SEAL_TO } from "./model-hub";
import type { Asked, ModelHub } from "./model-hub";
import {
  fields,
  labelOf,
  looksLike,
  pictureOf,
  pressable,
  writable,
  write,
} from "./reach";
import { stepsAmong } from "./steps";
import type { Doings } from "./steps";

const SECOND = 1000;
const REST_MS = 200 * SECOND;
const TRIES_MS = 12 * SECOND;
const POLL_MS = 16 * SECOND;
const HOME = "#/";

/** What a person, the hub, a machine or somebody else does while a page is open. */
export type PageStep =
  | { readonly do: "answer"; readonly at: number; readonly lost: boolean }
  | { readonly do: "finish"; readonly works: boolean }
  | { readonly do: "go"; readonly to: string }
  | { readonly do: "hub"; readonly now: LineState }
  | {
      readonly do: "machine";
      readonly name: string;
      readonly now: "gone" | "offline" | "online";
    }
  | { readonly do: "press"; readonly name: string }
  | { readonly do: "quiet"; readonly on: boolean }
  | { readonly do: "role"; readonly role: Role }
  | { readonly do: "somebody"; readonly what: string }
  | { readonly do: "type"; readonly label: string; readonly text: string }
  | { readonly do: "wait"; readonly ms: number };

type Words = ReadonlyMap<string, string>;

/** What the page says and holds now, and what the last step did. */
export interface Seen {
  readonly hash: string;
  readonly hub: ModelHub;
  /** The changes the last step sent. */
  readonly sent: readonly Asked[];
  readonly text: string;
  /** What the hub had answered to each read before the last step, by its path. */
  readonly told: Words;
  /** What the person had typed last in each field, by its label. */
  readonly typed: Words;
}

const isGone = ({ hash, hub }: Pick<Seen, "hash" | "hub">) => {
  const route = parseRoute(hash);
  const { databases, projects } = hub.held();

  if (route.kind === "project") {
    return !projects.some(
      ({ machine, name }) => machine === route.machine && name === route.name
    );
  }

  return route.kind === "database"
    ? !(databases.get(route.machine) ?? []).some(
        ({ name }) => name === route.name
      )
    : null;
};

const wrongAboutGone = (seen: Seen) => {
  const gone = isGone(seen);

  if (gone === null || gone === seen.text.includes("No such")) {
    return null;
  }

  return gone
    ? "the page of something that is gone does not say so"
    : "the page says there is no such thing, and there is";
};

const lost = (words: Words) =>
  [...words].some(
    ([label, text]) =>
      !fields().some((each) => labelOf(each) === label && each.value === text)
  );

const stillIn = (typed: Words) =>
  new Map(
    fields().flatMap((each) => {
      const label = labelOf(each);

      return typed.get(label) === each.value ? [[label, each.value]] : [];
    })
  );

const sealOne = async () => {
  await seal(SEAL_TO, { name: "KEY", project: "shop" }, "made-up");
};

type Somebody = Readonly<Record<string, (hub: ModelHub) => void>>;

const createPage = async (somebody: Somebody, seals: boolean) => {
  const hub = createModelHub();
  const typed = new Map<string, string>();

  const line = createLine(hub, ({ body }) => {
    const said = JSON.stringify(body);

    for (const [label, text] of typed) {
      if (said.includes(JSON.stringify(text))) {
        typed.delete(label);
      }
    }
  });

  const { Area } = await import("./area");
  const page = await openWindow(line.request, seals ? sealOne : undefined);

  await page.show(<Area />);

  const readAt = getHubState().snapshot?.generatedAt;

  if (readAt !== new Date(Date.now()).toISOString()) {
    throw new Error("The page shows no hub, or that of an earlier run.");
  }

  const press = async (name: string) => {
    const pressed = pressable(name);

    if (pressed === null) {
      return null;
    }

    const href = pressed.getAttribute("href");

    await page.settle(() => {
      pressed.focus();
    });

    const before = { ...line.at(), picture: pictureOf() };
    const isChosen = pressed.getAttribute("aria-checked") === "true";

    await page.settle(() => {
      pressed.click();

      if (href?.startsWith("#") === true) {
        window.location.hash = href;
      }
    });

    const now = line.at();

    const isIdle =
      href === null &&
      !isChosen &&
      document.activeElement === pressed &&
      pressed.closest("[aria-busy=true]") === null;

    const isSame = before.asks === now.asks && before.told === now.told;

    return isIdle && isSame && looksLike(before.picture)
      ? "a button that can be pressed does nothing"
      : null;
  };

  const type = async (label: string, text: string) => {
    const field = writable(label);

    if (field !== null) {
      await page.settle(() => {
        write(field, text);
      });
      typed.set(label, text);
    }
  };

  const pass = async (ms: number) => {
    await page.advance(ms);
    await page.settle(line.giveUp);
  };

  return {
    hub,
    line,
    pass,
    press,
    typed,
    act: async (step: Exclude<PageStep, { do: "press" }>) => {
      switch (step.do) {
        case "answer": {
          await page.settle(() => {
            line.answer(step.at, step.lost);
          });
          break;
        }

        case "finish": {
          hub.finish(step.works);
          break;
        }

        case "go": {
          await page.settle(() => {
            window.location.hash = step.to;
          });
          break;
        }

        case "hub": {
          line.set(step.now);
          break;
        }

        case "machine": {
          hub.setMachine(step.name, step.now);
          break;
        }

        case "quiet": {
          hub.quiet(step.on);
          break;
        }

        case "role": {
          hub.setRole(step.role);
          break;
        }

        case "somebody": {
          somebody[step.what]?.(hub);
          break;
        }

        case "type": {
          await type(step.label, step.text);
          break;
        }

        case "wait": {
          await pass(step.ms);
          break;
        }

        default: {
          return step satisfies never;
        }
      }

      return null;
    },
    answerAll: async () => {
      line.set("quick");
      await page.settle(line.answerAll);
    },
    stepAway: async () => {
      await page.settle(() => {
        document
          .querySelector<HTMLElement>("section[tabindex='-1']")
          ?.focus({ preventScroll: true });
      });
    },
    close: async () => {
      await page.close();
      await pass(REST_MS);

      for (const each of connectsStore.getConnects()) {
        connectsStore.forget(each);
      }

      for (const each of unwrittenStore.getState()) {
        unwrittenStore.drop(each);
      }

      window.location.hash = HOME;
      window.localStorage.clear();
      page.leave();
    },
  };
};

type Page = Awaited<ReturnType<typeof createPage>>;

const questions = () =>
  document.querySelectorAll("[role=dialog]:not([hidden])").length;

const photo = ({ line, typed }: Page) => ({
  ...line.at(),
  questions: questions(),
  hash: window.location.hash,
  role: meStore.getState().user?.role ?? "owner",
  still: stillIn(typed),
  typed: new Map(typed),
});

type Photo = ReturnType<typeof photo>;

const createVisits = () => {
  let visit = 0;
  let sentOn = 0;

  return (step: PageStep, sent: readonly Asked[], moved: boolean) => {
    if (sent.length > 0) {
      sentOn = visit;
    }

    if (!moved) {
      return null;
    }

    const chose =
      step.do === "go" || (step.do === "press" && sent.length === 0);

    const left = sentOn !== visit;

    visit += 1;

    if (chose) {
      return null;
    }

    sentOn = visit;

    if (left) {
      return "the page went elsewhere by itself after the person had left";
    }

    return document.body.textContent.includes("No such")
      ? "the page went by itself to a page that says there is no such thing"
      : null;
  };
};

interface Aside {
  /** What the page says when it drops what was typed because there is nothing left to type it for. */
  readonly drops: RegExp;
  /** What it says while a form steps aside, which has to come back with all that was typed. */
  readonly hides: RegExp;
}

const unlessTyped = (words: Words | null, step: PageStep) =>
  words === null || step.do !== "type"
    ? words
    : new Map([...words].filter(([label]) => label !== step.label));

const createKeeper = ({ drops, hides }: Aside) => {
  let owed: Words | null = null;

  return (step: PageStep, sent: number, before: Photo, now: Photo) => {
    const mayDrop = sent === 0 && ["go", "press", "type"].includes(step.do);
    const text = document.body.textContent;
    const due = owed ?? (mayDrop ? null : before.still);

    const isElsewhere = now.hash !== before.hash || now.role !== before.role;

    if (isElsewhere || drops.test(text)) {
      owed = null;

      return null;
    }

    if (hides.test(text)) {
      owed = now.taken === before.taken ? unlessTyped(due, step) : null;

      return null;
    }

    owed = null;

    return due !== null && now.taken === before.taken && lost(due)
      ? "what somebody typed is gone, and nothing took it"
      : null;
  };
};

const wrongAsk = (sent: readonly Asked[], { role }: Photo, now: Photo) => {
  if (now.twice) {
    return "the same change was sent again before the first was answered";
  }

  if (now.unreadable) {
    return "the page sent what the hub cannot read";
  }

  return sent.some((each) => askOf(each) !== null && !mayAsk(role, each))
    ? "a button sent what the role of the person may not do"
    : null;
};

const createHearer = ({ drops, hides }: Aside, keeps: RegExp | null) => {
  let owed: readonly string[] = [];
  let sentBefore = 0;

  return (step: PageStep, refused: readonly Refused[], before: Photo) => {
    const text = document.body.textContent;
    const isNews = ["answer", "press"].includes(step.do);
    const isPerson = ["go", "press", "type"].includes(step.do);
    const isElsewhere = window.location.hash !== before.hash;

    const isAside =
      isElsewhere ||
      drops.test(text) ||
      hides.test(text) ||
      keeps?.test(text) === true;

    owed = keeps !== null && !isPerson && !isAside ? owed : [];

    if (isNews && !isAside) {
      owed = [
        ...owed,
        ...refused.flatMap((each) =>
          each.before >= sentBefore ? [each.why] : []
        ),
      ];
    }

    if (isElsewhere) {
      sentBefore = before.sent;
    }

    return owed.every((why) => text.includes(why))
      ? null
      : "the hub refused something, and the page does not say so";
  };
};

const asksByItself = (step: PageStep, before: Photo, now: Photo) =>
  step.do !== "press" && step.do !== "go" && now.questions > before.questions
    ? "a question opened that nobody asked for"
    : null;

const stuck = () =>
  document.querySelector("[aria-busy=true]") === null
    ? null
    : "something still says it is busy once the hub answered it all";

type Oracle = (seen: Seen) => string | null;

interface Promised {
  readonly always: Oracle;
  readonly aside: Aside;
  readonly keepsRefusals: RegExp | null;
}

interface PageSearch extends Partial<Aside> {
  readonly doings: Doings;
  /** Has a refusal stay until the person does something, whatever else is answered, but for while the page says this. */
  readonly keepsRefusals?: RegExp | null;
  /** Whether the page seals secrets, which a browser does off the page's thread. */
  readonly seals?: boolean;
  /** What must hold after every step. */
  readonly always?: Oracle;
  /** What must hold once everything asked for has ended. */
  readonly atRest: Oracle;
  /** What somebody else can do meanwhile, by the names its steps give. */
  readonly somebody?: Somebody;
}

const play = async (
  page: Page,
  steps: readonly PageStep[],
  { always, aside, keepsRefusals }: Promised
) => {
  const visited = createVisits();
  const keeps = createKeeper(aside);
  const hears = createHearer(aside, keepsRefusals);

  return await firstBroken(steps, async (step) => {
    const before = photo(page);

    const dead =
      step.do === "press" ? await page.press(step.name) : await page.act(step);

    const now = photo(page);

    if (now.hash !== before.hash) {
      page.line.leave();
    }

    const sent = page.line.sentSince(before.sent);

    const why =
      dead ??
      wrongAsk(sent, before, now) ??
      asksByItself(step, before, now) ??
      visited(step, sent, now.hash !== before.hash);

    return (
      why ??
      keeps(step, sent.length, before, now) ??
      hears(step, page.line.refusedSince(before.refused), before) ??
      always({
        hash: now.hash,
        hub: page.hub,
        text: document.body.textContent,
        told: before.told,
        typed: before.typed,
        sent,
      })
    );
  });
};

const rest = async (page: Page, atRest: Oracle) => {
  page.hub.quiet(false);
  await page.stepAway();
  await page.answerAll();
  page.hub.finish(true);
  await page.pass(TRIES_MS);
  await page.pass(TRIES_MS);
  await page.pass(REST_MS);
  await page.pass(POLL_MS);

  const { told } = page.line.at();

  const seen = {
    hash: window.location.hash,
    hub: page.hub,
    sent: [],
    text: document.body.textContent,
    typed: page.typed,
    told,
  } satisfies Seen;

  return stuck() ?? wrongAboutGone(seen) ?? atRest(seen);
};

/**
 * Looks for a sequence that breaks what every page promises: nothing is sent twice, nor what the
 * person's role may not do; an answer moves nobody who has left; what was typed stays until the hub
 * takes it; each button does something; no question opens by itself; and once the hub has answered, nothing is left waiting and
 * a page for something that is gone says so. `atRest` and `always` add what one page promises.
 */
export const pageSearch = ({
  always = () => null,
  atRest,
  doings,
  drops = /Signed out/u,
  hides = /^$/u,
  keepsRefusals = null,
  seals = false,
  somebody = {},
}: PageSearch) =>
  ({
    broken: async (played) =>
      await alone(async () => {
        await inWindow();

        const page = await createPage(somebody, seals);

        try {
          const why = await play(page, played, {
            always,
            keepsRefusals,
            aside: { drops, hides },
          });

          return why ?? (await rest(page, atRest));
        } finally {
          await page.answerAll();
          await page.close();
        }
      }),
    steps: (random) => stepsAmong(random, doings, Object.keys(somebody)),
  }) satisfies Search<PageStep>;
