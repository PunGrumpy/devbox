import type { Random } from "../../../../packages/cli/test/search/search";
import { LONG_DATABASE } from "../../dev/databases";
import { calledIn, DATASETS } from "../../dev/datasets";
import type { Dataset } from "../../dev/datasets";
import { LONG_PROJECT } from "../../dev/projects";
import type { Look } from "./screen";
import { SPOTS } from "./side";
import type { Spot } from "./side";
import { FATES, ROLES_PLAYED } from "./stage";
import type { Fate, Scene } from "./stage";
import {
  ADDRESSES,
  FITTING,
  KEYS,
  NASTY_WORDS,
  PASTED,
  PASTED_TIMES,
  PLAIN_WORDS,
  REMOVABLE,
  SETS,
  SETUP_TURNS,
  SETUPS,
  WIDTHS,
} from "./words";

const DEPLOY_MS = 25_000;
const LONG_CHANCE = 0.002;
const MOST_STOPS = 14;

const SHOP = [
  "projects/edge-7/shop",
  "projects/edge-7/shop/change",
  "projects/edge-7/shop/change",
  "projects/edge-7/shop/settings",
] as const;

/** How a run starts. */
export interface Opening {
  readonly at: string;
  /** Whether the person asked for less motion. */
  readonly calm: boolean;
  readonly dark: boolean;
  readonly data: Dataset;
  readonly docker: Scene["docker"];
  /** The pages the person took out of the sidebar before, as the browser keeps them. */
  readonly hidden: string;
  /** Whether somebody else's deploy of shop is on its way by then. */
  readonly isDeploying: boolean;
  readonly role: Scene["role"];
  readonly width: number;
}

/** A step on what is on the screen. */
export type Touch =
  | { readonly do: "hold"; readonly on: string }
  | { readonly do: "click" | "double"; readonly on: string }
  | { readonly do: "key"; readonly key: string }
  | { readonly do: "point"; readonly at: Spot }
  | {
      readonly do: "walk";
      readonly key: "Shift+Tab" | "Tab";
      /** How many times the key is pressed, with a look at where that is each time. */
      readonly times: number;
    }
  | {
      readonly do: "paste" | "type";
      readonly on: string;
      readonly text: string;
      /** How many times over the text stands, or once when it is left out. */
      readonly times?: number;
    };

/**
 * A step on the hub behind the page, which the page has yet to notice. A deploy is of shop, a clear of
 * the first machine that has something to clear, and a save of dotfiles or a change of a setup, all by
 * somebody else.
 */
export type Turn =
  | { readonly do: "clear" }
  | { readonly do: "deploy" }
  | { readonly do: "dotfiles"; readonly set: string }
  | { readonly do: "fate"; readonly fate: Fate; readonly way: "read" | "write" }
  | { readonly do: "remove"; readonly what: string }
  | { readonly do: "role"; readonly role: Scene["role"] }
  | { readonly do: "session-ends" }
  | { readonly do: "setup"; readonly turn: (typeof SETUP_TURNS)[number] };

/** A step on the browser around the page. */
export type Move =
  | { readonly dark: boolean; readonly do: "theme" }
  | { readonly do: "back" }
  | { readonly do: "forward" }
  | { readonly do: "reload" }
  | { readonly do: "resize"; readonly width: number }
  | { readonly do: "sign-in" }
  | { readonly do: "tab" }
  | { readonly do: "wait"; readonly ms: number };

/** One thing a bot does, as plain data, so a run plays again from its JSON. */
export type Step = Move | Touch | Turn;

const TURNS: ReadonlySet<string> = new Set([
  "clear",
  "deploy",
  "dotfiles",
  "fate",
  "remove",
  "role",
  "session-ends",
  "setup",
] satisfies Turn["do"][]);

export const isTurn = (step: Step): step is Turn => TURNS.has(step.do);

const HIDDEN = [
  "",
  "",
  "#/topology #/agents",
  "#/machines #/setups #/agents #/backups #/storage #/topology",
] as const;

const LONG_THINGS = new Map([
  ["shop", LONG_PROJECT],
  ["shop-db", LONG_DATABASE],
]);

/** The demo's `address` as `dataset` writes it, which has other names for some machines and the shop. */
export const addressIn = (dataset: Dataset, address: string) =>
  address.replaceAll(/[^/?&=]+/gu, (word) => {
    const called =
      (dataset === "worst" ? LONG_THINGS.get(word) : undefined) ??
      calledIn(dataset, word);

    return called === word ? word : encodeURIComponent(called);
  });

type Place = Pick<Opening, "at" | "data">;

const placing = (random: Random, isDeploying: boolean, isSetups: boolean) => {
  if (isSetups) {
    return random.pick<Place>(SETUPS);
  }

  return {
    at: isDeploying ? random.pick(SHOP) : random.pick(ADDRESSES),
    data: isDeploying
      ? "demo"
      : random.pick(["demo", "demo", "demo", ...DATASETS]),
  } satisfies Place;
};

/**
 * Where a run opens the hub, as whom and on what screen. `isSetups` has every run open at the setups,
 * and one in six does without it.
 */
export const opening = (random: Random, isSetups = false) => {
  const isDeploying = !isSetups && random.chance(0.15);
  const isThere = isSetups || (!isDeploying && random.chance(0.17));

  return {
    ...placing(random, isDeploying, isThere),
    isDeploying,
    calm: random.chance(0.2),
    dark: random.chance(0.3),
    docker: isDeploying
      ? "there"
      : random.pick(["there", "there", "late", "none"]),
    role: random.chance(0.8) ? "owner" : random.pick(ROLES_PLAYED),
    width: random.pick(WIDTHS),
    hidden: random.pick(HIDDEN),
  } satisfies Opening;
};

const typing = (random: Random, on: string) => {
  const [, fitting] = FITTING.find(([about]) => about.test(on)) ?? [];

  if (fitting !== undefined && random.chance(0.5)) {
    return { on, do: "type", text: fitting } satisfies Touch;
  }

  if (random.chance(0.15)) {
    return {
      on,
      do: "paste",
      text: random.pick(PASTED),
      times: PASTED_TIMES,
    } satisfies Touch;
  }

  return {
    on,
    do: random.pick(["type", "type", "paste"]),
    text: random.pick(random.chance(0.6) ? PLAIN_WORDS : NASTY_WORDS),
  } satisfies Touch;
};

const clicking = (random: Random, on: string, double: number) =>
  ({ on, do: random.chance(double) ? "double" : "click" }) satisfies Touch;

const pressing = (random: Random, { targets }: Look) => {
  const main = targets.find(({ isMain }) => isMain);

  if (main !== undefined && random.chance(0.2)) {
    return clicking(random, main.key, 0.3);
  }

  const near = targets.filter(({ isNear }) => isNear);
  const from = near.length > 0 && random.chance(0.85) ? near : targets;
  const fields = from.filter(({ kind }) => kind === "field");
  const chosen = fields.length > 0 && random.chance(0.45) ? fields : from;
  const target = chosen[random.int(chosen.length)];

  if (target === undefined) {
    return { do: "key", key: "Tab" } satisfies Touch;
  }

  return target.kind === "field"
    ? typing(random, target.key)
    : clicking(random, target.key, 0.2);
};

const pointing = (random: Random) => () => ({
  at: random.pick(SPOTS),
  do: "point" as const,
});

const crossing = ({ targets }: Look) => {
  const way = targets.find(
    ({ isNear, key }) => !isNear && /^a (?:Back|Settings)/u.test(key)
  );

  return way === undefined
    ? ({ do: "key", key: "[" } satisfies Touch)
    : ({ do: "click", on: way.key } satisfies Touch);
};

const holding = (random: Random, { targets }: Look) => {
  const rows = targets.filter(({ isRow }) => isRow);
  const row = rows[random.int(rows.length)];

  return row === undefined
    ? ({ do: "key", key: "Tab" } satisfies Touch)
    : ({ do: "hold", on: row.key } satisfies Touch);
};

const keying = (random: Random) => () => ({
  do: "key" as const,
  key: random.pick(KEYS),
});

const walking = (random: Random) => () =>
  ({
    do: "walk",
    key: random.pick(["Shift+Tab", "Tab"]),
    times: 1 + random.int(MOST_STOPS),
  }) satisfies Touch;

const waiting = (random: Random) => () => ({
  do: "wait" as const,
  ms: random.pick([300, 900, 2500]),
});

const LOOK = "button Look";
const DONE = "button Done";

const looking = (random: Random, { targets }: Look) => {
  if (targets.some(({ key }) => key === DONE)) {
    return random.chance(0.25) ? walking(random)() : null;
  }

  return targets.some(({ key }) => key === LOOK) && random.chance(0.1)
    ? ({ do: "click", on: LOOK } satisfies Touch)
    : null;
};

const around = (random: Random, look: Look) =>
  random.pick<() => Step>([
    () => crossing(look),
    () => holding(random, look),
    pointing(random),
    pointing(random),
    pointing(random),
    keying(random),
    keying(random),
    keying(random),
    walking(random),
    walking(random),
    () => ({ do: "back" }),
    () => ({ do: "back" }),
    () => ({ do: "forward" }),
    () => ({ do: "reload" }),
    () => ({ do: "tab" }),
    () => ({ do: "resize", width: random.pick(WIDTHS) }),
    () => ({ dark: random.chance(0.5), do: "theme" }),
    waiting(random),
    waiting(random),
  ])();

const trouble = (random: Random) =>
  random.pick<() => Step>([
    () => ({ do: "clear" }),
    () => ({ do: "deploy" }),
    () => ({ do: "dotfiles", set: random.pick(SETS) }),
    () => ({ do: "fate", fate: random.pick(FATES), way: "read" }),
    () => ({ do: "fate", fate: random.pick(FATES), way: "write" }),
    () => ({ do: "fate", fate: random.pick(FATES), way: "write" }),
    () => ({ do: "remove", what: random.pick(REMOVABLE) }),
    () => ({ do: "role", role: random.pick(ROLES_PLAYED) }),
    () => ({ do: "session-ends" }),
    () => ({ do: "setup", turn: random.pick(SETUP_TURNS) }),
  ])();

/** Whether the page shows no part of the hub, such as while nobody is signed in. */
export const isBare = ({ place }: Look) => / \| devbox hub \| /u.test(place);

/** What a bot does next, from what it sees and from its seed. It starts by watching a deploy out. */
export const nextStep = (random: Random, look: Look, watches: boolean) => {
  if (watches || random.chance(LONG_CHANCE)) {
    return { do: "wait", ms: DEPLOY_MS } satisfies Move;
  }

  if (isBare(look)) {
    return random.chance(0.5)
      ? ({ do: "sign-in" } satisfies Move)
      : pressing(random, look);
  }

  if (random.chance(0.1)) {
    return trouble(random);
  }

  return (
    looking(random, look) ??
    (random.chance(0.34) ? around(random, look) : pressing(random, look))
  );
};
