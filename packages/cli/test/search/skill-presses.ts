import { readdirSync, rmSync } from "node:fs";
import path from "node:path";

import type { LinkAct } from "@devbox/machine/skill-link.ts";
import type { SkillsList } from "@devbox/machine/skills-list.ts";

import { itself, orNull } from "../../src/clean/folder.ts";
import { linkedByOldDevbox } from "../support/old-skill-links.ts";
import { pressAsk } from "../support/skill-presses.ts";
import { saysAt } from "../support/skills-aside.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";
import {
  ACCOUNTS,
  CHOICES,
  CHOSEN,
  DIRS,
  HOMES,
  NAMES,
  PUTS,
  World,
} from "./skills-world.ts";
import type { Put } from "./skills-world.ts";

type Step =
  | {
      readonly do: "press";
      readonly act: LinkAct;
      readonly skills: readonly string[] | "all";
      readonly accounts: readonly string[] | "all";
      readonly old: boolean;
    }
  | { readonly do: "up"; readonly skills: readonly string[] }
  | { readonly do: "start" }
  | { readonly do: "old devbox" }
  | ({ readonly do: "put" } & Put)
  | { readonly do: "move skills"; readonly dir: (typeof ACCOUNTS)[number] };

const some = <A>(random: Random, from: readonly A[]) =>
  random.chance(0.7) ? "all" : from.filter(() => random.chance(0.5));

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  press: (random) => ({
    do: "press",
    act: random.pick(["link", "link", "unlink"]),
    accounts: some(random, ACCOUNTS),
    old: random.chance(0.1),
    skills: some(random, NAMES),
  }),
  up: (random) => ({ do: "up", skills: random.pick(CHOICES) }),
  start: () => ({ do: "start" }),
  "old devbox": () => ({ do: "old devbox" }),
  put: (random) => ({
    do: "put",
    dir: random.pick(DIRS),
    name: random.pick(NAMES),
    what: random.pick(PUTS),
  }),
  "move skills": (random) => ({
    do: "move skills",
    dir: random.pick(ACCOUNTS),
  }),
};

const DOES = [
  "press",
  "press",
  "press",
  "press",
  "up",
  "up",
  "start",
  "old devbox",
  "put",
  "put",
  "put",
  "put",
  "move skills",
] as const;

const isFolderAt = (file: string) => {
  const there = orNull(() => readdirSync(file));

  return there !== null;
};

export const changesTheirs = (world: World) => {
  for (const [file, says] of world.theirs) {
    if (saysAt(file) !== says) {
      return "devbox changed what a person made";
    }
  }

  return null;
};

export const missesPressed = (world: World) => {
  for (const [file, to] of world.pressed) {
    const isTheirs = itself(file) !== null && world.theirs.has(file);
    const isMoved = itself(path.dirname(file))?.isSymbolicLink() === true;
    const isGone = itself(file) === null && isFolderAt(to);

    if (isGone && !isTheirs && !isMoved) {
      return "a link a person pressed is gone while its skill is there";
    }
  }

  return null;
};

const linksIn = (tree: ReadonlyMap<string, string>) =>
  new Map(
    [...tree].flatMap(([file, says]) =>
      says.startsWith("link ") ? [[file, says.slice(5)] as const] : []
    )
  );

export const isSameTree = (
  a: ReadonlyMap<string, string>,
  b: ReadonlyMap<string, string>
) => a.size === b.size && [...a].every(([file, says]) => b.get(file) === says);

type Named = readonly string[] | "all";

const namedIn = ({ skills }: SkillsList, names: Named) =>
  (names === "all"
    ? names
    : names.filter((name) =>
        skills.some((each) => each.name === name)
      )) satisfies Named;

type Press = Extract<Step, { readonly do: "press" }>;

const madeWrong = (world: World, { act }: Press, file: string, to: string) => {
  if (act === "unlink") {
    return "taking back made a link";
  }

  const real = path.dirname(path.resolve(to));

  if (
    [world.dir("claudeAgent_client"), world.dir("claudeAgent_work")].includes(
      real
    )
  ) {
    return "a press linked a skill out of an account's own folder";
  }

  world.pressed.set(file, to);

  return null;
};

const tookWrong = (world: World, { act }: Press, file: string, to: string) => {
  if (act === "link") {
    return "a press to link changed a link";
  }

  return world.pressed.get(file) === to
    ? null
    : "a press took back a link no press made";
};

const leftWrong = (world: World, { accounts, act }: Press, names: Named) => {
  if (act === "link") {
    return null;
  }

  for (const [file, to] of world.pressed) {
    const id = world.homeOf(file) ?? "";
    const isAsked = accounts === "all" || accounts.includes(id);

    if (isAsked && (names === "all" || names.includes(path.basename(file)))) {
      if (saysAt(file) === `link ${to}`) {
        return "taking back left a link that a press made";
      }

      world.pressed.delete(file);
    }
  }

  return null;
};

const doneWrong = (
  world: World,
  step: Press,
  names: Named,
  before: ReadonlyMap<string, string>
) => {
  const [was, now] = [linksIn(before), linksIn(world.tree())];

  const made = [...now].map(([file, to]) =>
    was.has(file) ? null : madeWrong(world, step, file, to)
  );

  const taken = [...was].map(([file, to]) =>
    now.get(file) === to ? null : tookWrong(world, step, file, to)
  );

  return (
    [...made, ...taken].find((why) => why !== null) ??
    leftWrong(world, step, names)
  );
};

export const presses = async (world: World, step: Press) => {
  const list = await world.list();
  const names = namedIn(list, step.skills);

  if (names.length === 0 || step.accounts.length === 0) {
    return null;
  }

  const send = async (rev: string | null) => {
    const now = await world.list();
    const skills = namedIn(now, names);

    return skills.length === 0
      ? null
      : await world.link(
          pressAsk({ ...now, rev: rev ?? now.rev }, step.act, {
            accounts: step.accounts,
            skills,
          })
        );
  };

  const before = world.tree();

  if (step.old) {
    const why = await send("0123456789ab");

    return why === "changed" && isSameTree(world.tree(), before)
      ? null
      : "a press on an old list did something";
  }

  const why = await send(null);

  if (why !== null) {
    return `a press did nothing: ${why}`;
  }

  const wrong = doneWrong(world, step, names, before);

  if (wrong !== null) {
    return wrong;
  }

  const after = world.tree();
  const again = await send(null);

  return again === null && isSameTree(world.tree(), after)
    ? null
    : "the same press twice is not that press once";
};

export const setsUp = async (world: World, skills: readonly string[]) => {
  const had = [...world.pressed].filter(([, to]) => isFolderAt(to));
  world.chosen = skills;
  await world.up();

  for (const [file, to] of had) {
    if (!isFolderAt(to)) {
      if (saysAt(file) === `link ${to}`) {
        return "devbox took a skill off and left a link to it that a press made";
      }

      world.pressed.delete(file);
    }
  }

  const once = world.tree();
  await world.up();

  return isSameTree(world.tree(), once)
    ? null
    : "a second devbox up changed something";
};

const runsOld = (world: World) => {
  const before = [...world.pressed].filter(
    ([file, to]) => saysAt(file) === `link ${to}`
  );

  const dir = path.join(world.m.home, ".claude", "skills");

  const chosen = CHOSEN.filter(
    (name) =>
      (world.chosen.includes("all") || world.chosen.includes(name)) &&
      itself(path.join(dir, name))?.isDirectory() === true
  );

  for (const id of ["claudeAgent_client", "claudeAgent_work"] as const) {
    linkedByOldDevbox(world.m.home, path.join(world.m.home, HOMES[id]), chosen);
  }

  return [...before].every(([file, to]) => saysAt(file) === `link ${to}`)
    ? null
    : "an older devbox took a pressed link off";
};

const does = async (world: World, step: Step) => {
  if (step.do === "press") {
    return await presses(world, step);
  }

  if (step.do === "up") {
    return await setsUp(world, step.skills);
  }

  if (step.do === "start") {
    await world.start();
  } else if (step.do === "old devbox") {
    return runsOld(world);
  }

  return null;
};

const play = async (steps: readonly Step[]) => {
  const world = new World();

  try {
    return await firstBroken(steps, async (step) => {
      if (step.do === "put") {
        world.put(step);

        return null;
      }

      if (step.do === "move skills") {
        world.moveSkills(step.dir);

        return null;
      }

      const why = (await does(world, step)) ?? changesTheirs(world);

      return (
        why ??
        (step.do === "up" || step.do === "start" ? missesPressed(world) : null)
      );
    });
  } finally {
    rmSync(world.m.base, { force: true, recursive: true });
  }
};

/**
 * Presses that link skills or take links back, runs of `devbox up` that choose and drop skills, starts of
 * T3 Code, an older devbox, and a person who changes the folders by hand. What the person made is there as
 * they made it, a link they pressed is there while its skill is, and a second `devbox up` changes nothing.
 */
export const skillPresses: Search<Step> = {
  steps: (random) => [
    STEPS.up(random),
    ...Array.from({ length: 4 + random.int(14) }, () =>
      STEPS[random.pick(DOES)](random)
    ),
  ],
  broken: play,
};
