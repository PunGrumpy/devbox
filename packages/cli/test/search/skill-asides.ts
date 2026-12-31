import { readFileSync, realpathSync, rmSync } from "node:fs";
import path from "node:path";

import { Disk } from "@devbox/machine/safe-folder.ts";
import type { AsideAct } from "@devbox/machine/skill-aside.ts";
import type { LinkAct } from "@devbox/machine/skill-link.ts";
import { skillsFile } from "@devbox/machine/skills.ts";
import { Effect, Result, Schema } from "effect";

import { isIn, orNull } from "../../src/clean/folder.ts";
import { readPressed } from "../../src/machine/pressed-links.ts";
import { newSkillsReader } from "../../src/machine/skills-here.ts";
import { clockAt } from "../support/clock.ts";
import { dyingDisk, fullDisk } from "../support/dying-disk.ts";
import { skillText } from "../support/host.ts";
import { readJson } from "../support/json.ts";
import { runWith } from "../support/run.ts";
import {
  asideDir,
  asideIds,
  listNow,
  move,
  saysAt,
  settle,
  treeOf,
  twoDisks,
} from "../support/skills-aside.ts";
import type { Under } from "../support/skills-aside.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";
import {
  changesTheirs,
  isSameTree,
  missesPressed,
  presses,
  setsUp,
} from "./skill-presses.ts";
import { CHOICES, CHOSEN, DIRS, NAMES, PUTS, World } from "./skills-world.ts";
import type { Put } from "./skills-world.ts";

const DAY = 24 * 60 * 60 * 1000;

const KEPT_DAYS = 30;

const usual = Effect.runSync(Disk);

const START = Date.parse("2026-12-01T09:00:00.000Z");

interface Stop {
  readonly kind: "full" | "killed";
  readonly at: number;
}

type Step =
  | { readonly do: "disks"; readonly apart: boolean }
  | {
      readonly do: "off";
      readonly name: string;
      readonly stop: Stop | null;
      readonly andBack: boolean;
    }
  | { readonly do: "back"; readonly nth: number; readonly stop: Stop | null }
  | { readonly do: "forget"; readonly works: boolean }
  | { readonly do: "link"; readonly act: LinkAct; readonly name: string }
  | { readonly do: "up"; readonly skills: readonly string[] | null }
  | { readonly do: "start" }
  | { readonly do: "days"; readonly days: number }
  | { readonly do: "off for"; readonly days: number }
  | { readonly do: "clock"; readonly days: number }
  | ({ readonly do: "put" } & Put);

const stopping = (random: Random) =>
  random.chance(0.35)
    ? ({
        at: random.int(24),
        kind: random.pick(["full", "killed"]),
      } satisfies Stop)
    : null;

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  back: (random) => ({
    do: "back",
    nth: random.int(3),
    stop: stopping(random),
  }),
  clock: (random) => ({
    do: "clock",
    days: random.pick([-400, -40, -3, 3, 40, 400]),
  }),
  days: (random) => ({ do: "days", days: 1 + random.int(16) }),
  disks: (random) => ({ do: "disks", apart: random.chance(0.4) }),
  forget: (random) => ({ do: "forget", works: random.chance(0.7) }),
  link: (random) => ({
    do: "link",
    act: random.pick(["link", "link", "unlink"]),
    name: random.pick(NAMES),
  }),
  off: (random) => ({
    do: "off",
    andBack: random.chance(0.3),
    name: random.pick(NAMES),
    stop: stopping(random),
  }),
  "off for": (random) => ({ do: "off for", days: random.pick([0, 0, 2, 45]) }),
  put: (random) => ({
    do: "put",
    dir: random.pick(DIRS),
    name: random.pick(NAMES),
    what: random.pick(PUTS),
  }),
  start: () => ({ do: "start" }),
  up: (random) => ({
    do: "up",
    skills: random.chance(0.5) ? random.pick(CHOICES) : null,
  }),
};

const DOES = [
  "off",
  "off",
  "off",
  "off",
  "back",
  "back",
  "forget",
  "link",
  "link",
  "link",
  "up",
  "up",
  "start",
  "days",
  "days",
  "off for",
  "off for",
  "clock",
  "put",
  "put",
  "put",
] as const;

const Chosen = Schema.Struct({ skills: Schema.Array(Schema.String) });

const Lock = Schema.Struct({
  skills: Schema.Record(Schema.String, Schema.Unknown),
});

interface Held {
  readonly name: string;
  readonly tree: ReadonlyMap<string, string>;
  readonly pressed: ReadonlyMap<string, string>;
  readonly theirs: ReadonlyMap<string, string>;
  days: number;
}

class Machine {
  readonly world = new World();
  readonly time = clockAt(START);
  readonly held = new Map<string, Held>();
  apart = false;
  private boot = 1;
  private started = START;

  how(stop: Stop | null = null) {
    const { m } = this.world;
    const real = this.apart ? twoDisks(m) : usual;

    const disks = {
      full: () => fullDisk(stop?.at ?? 0, real).disk,
      killed: () => dyingDisk(stop?.at, undefined, real).disk,
    } satisfies Record<Stop["kind"], () => Under["disk"]>;

    return {
      clock: this.time.clock,
      disk: stop === null ? real : disks[stop.kind](),
      up: { boot: `boot-${this.boot}`, ms: this.time.steady() - this.started },
    } satisfies Under;
  }

  counts(days: number) {
    for (const held of this.held.values()) {
      held.days += days;
    }
  }

  lives(ms: number) {
    this.time.skip(ms);
    this.counts(1);
  }

  restarts() {
    this.boot += 1;
    this.started = this.time.steady();
    this.counts(1);
  }

  async list() {
    return await listNow(this.world.m, this.how());
  }

  async names() {
    const { skills } = await this.list();

    return new Set(skills.map(({ name }) => name));
  }

  async settles() {
    await settle(this.world.m, this.how());
  }
}

const homeFolders = ({ world }: Machine) =>
  DIRS.map((id) => [id, world.dir(id)] as const);

const tops = (machine: Machine, tree: ReadonlyMap<string, string>) =>
  [...tree].filter(([file]) =>
    homeFolders(machine).some(([, dir]) => path.dirname(file) === dir)
  );

const isDevboxs = (file: string, text: string) =>
  CHOSEN.some(
    (name) =>
      path.basename(path.dirname(file)) === name &&
      (text === `file ${skillText("acme/skills", name)}` ||
        text.includes("Boil water."))
  );

const skillsMade = ({ world }: Machine) => {
  const kept = [...treeOf(asideDir(world.m))].filter(
    ([file]) => !file.includes(".gone")
  );

  const here = [...world.tree()].flatMap(([file, says]) =>
    path.basename(file) === "SKILL.md" && !isDevboxs(file, says) ? [says] : []
  );

  const aside = kept.flatMap(([file, says]) =>
    path.basename(file) === "SKILL.md" &&
    !CHOSEN.some((name) => says.includes(`name: ${name}\n`))
      ? [says]
      : []
  );

  const theirsOfChosen = kept.flatMap(([file, says]) =>
    path.basename(file) === "SKILL.md" &&
    CHOSEN.some((name) => says.includes(`${name} of `))
      ? [says]
      : []
  );

  return [...here, ...aside, ...theirsOfChosen].toSorted();
};

const lostOf = (before: readonly string[], after: readonly string[]) => {
  const left = [...after];

  return before.filter((says) => {
    const at = left.indexOf(says);

    if (at !== -1) {
      left.splice(at, 1);
    }

    return at === -1;
  });
};

const goneFrom = (
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>
) => new Map([...before].filter(([file]) => !after.has(file)));

const endsIn = (before: ReadonlyMap<string, string>, ends: Ends) =>
  new Map(
    [...before.keys()].map((file) => [file, ends.get(file) ?? null] as const)
  );

type Ends = ReadonlyMap<string, string | null>;

const endsOf = (tree: ReadonlyMap<string, string>) =>
  new Map(
    [...tree].flatMap(([file, says]) =>
      says.startsWith("link ")
        ? [[file, orNull(() => realpathSync(file))] as const]
        : []
    )
  ) satisfies Ends;

const wrongGone = (
  machine: Machine,
  name: string,
  before: ReadonlyMap<string, string>,
  ends: Ends,
  gone: ReadonlyMap<string, string>
) => {
  const all = endsIn(before, ends);
  const top = tops(machine, gone);

  const folders = top.flatMap(([file, says]) =>
    says === "folder" ? [file] : []
  );

  const named = top.flatMap(([file, says]) =>
    says !== "folder" && path.basename(file) === name ? [file] : []
  );

  if (folders.some((folder) => path.basename(folder) !== name)) {
    const isLinked = named.some((link) =>
      folders.some((folder) => isIn(all.get(link) ?? "", folder))
    );

    if (!isLinked) {
      return "a press took off a folder of another name";
    }
  }

  const goesWith = (to: string | null) =>
    to !== null &&
    (path.basename(to) === name ||
      folders.some((folder) => isIn(to, folder)) ||
      named.some((link) => all.get(link) === to));

  const strays = top.filter(
    ([file, says]) =>
      says.startsWith("link ") &&
      !named.includes(file) &&
      !goesWith(all.get(file) ?? null)
  );

  if (strays.length > 0) {
    return "a press took off a link that leads somewhere else";
  }

  return top.some(([, says]) => says.startsWith("file "))
    ? "a press took off a file"
    : null;
};

const isSkillLists = (file: string) =>
  file.endsWith("skill-links.json") || file.endsWith(".skill-lock.json");

const changedBeside = (
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>
) =>
  [...after].some(
    ([file, says]) => !isSkillLists(file) && before.get(file) !== says
  );

const withoutLists = (tree: ReadonlyMap<string, string>) =>
  new Map([...tree].filter(([file]) => !isSkillLists(file)));

const meant = (file: string, says: string) =>
  says.startsWith("link ")
    ? `link ${path.resolve(path.dirname(file), says.slice(5))}`
    : says;

const isAsBefore = (
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>
) => {
  const [was, now] = [withoutLists(before), withoutLists(after)];

  return (
    was.size === now.size &&
    [...was].every(
      ([file, says]) =>
        meant(file, says) === meant(file, now.get(file) ?? "nothing")
    )
  );
};

const letGo = <A>(all: Map<string, A>, gone: ReadonlyMap<string, unknown>) => {
  const went = new Map([...all].filter(([file]) => gone.has(file)));

  for (const file of went.keys()) {
    all.delete(file);
  }

  return went;
};

const learnsPressed = ({ m, pressed }: World) => {
  for (const [home, links] of Result.getOrThrow(readPressed(m.home))) {
    for (const [name, to] of links) {
      const file = path.join(home, "skills", name);

      if (saysAt(file) === `link ${to}`) {
        pressed.set(file, to);
      }
    }
  }
};

const moves = async (
  machine: Machine,
  act: AsideAct,
  name: string,
  stop: Stop | null
) => {
  const { m } = machine.world;

  const why = await move(m, act, name, machine.how(stop)).catch(
    () => "killed" as const
  );

  if (stop !== null) {
    await machine.settles();
  }

  learnsPressed(machine.world);

  return why;
};

const takesOff = async (
  machine: Machine,
  { name, stop }: Extract<Step, { readonly do: "off" }>
) => {
  const { world } = machine;
  const list = await machine.list();
  const row = list.skills.find((each) => each.name === name);

  if (row === undefined) {
    return null;
  }

  const before = world.tree();
  const ends = endsOf(before);
  const ids = asideIds(world.m);
  const why = await moves(machine, "off", name, stop);
  const after = world.tree();
  const id = asideIds(world.m).find((each) => !ids.includes(each));

  if (id === undefined) {
    if (stop === null) {
      return `a press took nothing off: ${why ?? "and said it did"}`;
    }

    return isSameTree(before, after)
      ? null
      : "a press that took nothing off changed something";
  }

  const gone = goneFrom(before, after);

  machine.held.set(id, {
    name,
    days: 0,
    pressed: letGo(world.pressed, gone),
    theirs: letGo(world.theirs, gone),
    tree: gone,
  });

  const wrong =
    wrongGone(machine, name, before, ends, gone) ??
    (changedBeside(before, after)
      ? "a press changed what it did not take off"
      : null);

  if (wrong !== null) {
    return wrong;
  }

  const now = await machine.list();

  const still = now.skills.find(
    (each) =>
      each.name === name && !(each.broken === "gone" && row.broken === null)
  );

  if (!Bun.deepEquals(still?.seenBy ?? [], row.keptBy ?? [])) {
    return "an account sees a skill that was taken off, and the list did not say so";
  }

  return still !== undefined && (row.keptBy ?? []).length === 0
    ? "a skill that was taken off is in the list still"
    : null;
};

const isBackAt = (now: string | null, file: string, says: string) =>
  now !== null && meant(file, now) === meant(file, says);

const cameBack = (
  { world }: Machine,
  held: Held,
  before: ReadonlyMap<string, string>
) => {
  for (const [file, says] of held.tree) {
    const now = saysAt(file);
    const isFree = !before.has(file) && saysAt(path.dirname(file)) !== null;

    if (isFree && !isBackAt(now, file, says)) {
      return "a skill came back with something missing";
    }

    if (now === says && !before.has(file)) {
      if (held.pressed.has(file)) {
        world.pressed.set(file, held.pressed.get(file) ?? "");
      } else if (held.theirs.has(file)) {
        world.theirs.set(file, says);
      }
    }
  }

  return [...before].some(
    ([file, says]) => !isSkillLists(file) && saysAt(file) !== says
  )
    ? "putting a skill back changed something else"
    : null;
};

const putsBack = async (
  machine: Machine,
  { nth, stop }: Extract<Step, { readonly do: "back" }>
) => {
  const { world } = machine;
  const { aside } = await machine.list();
  const name = aside[nth % Math.max(1, aside.length)]?.name;

  if (name === undefined) {
    return null;
  }

  const before = world.tree();
  const ids = asideIds(world.m);
  const why = await moves(machine, "back", name, stop);
  const left = asideIds(world.m);
  const id = ids.find((each) => !left.includes(each));

  if (id === undefined) {
    if (why === null) {
      return "a skill was put back, and it is aside still";
    }

    return stop !== null || why === "taken"
      ? leftAside(before, world.tree())
      : `a press put nothing back: ${why}`;
  }

  const held = machine.held.get(id);
  machine.held.delete(id);

  return held === undefined ? null : cameBack(machine, held, before);
};

const leftAside = (
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>
) =>
  isAsBefore(before, after)
    ? null
    : "a press that put nothing back changed something";

const forgets = async (machine: Machine, works: boolean) => {
  const { m } = machine.world;
  const { respond } = m;

  if (!works) {
    m.respond = (argv) =>
      argv[0] === "npx" ? { code: 1, stderr: "", stdout: "" } : undefined;
  }

  const before = machine.world.tree();
  const { value: isDone } = await runWith(m, newSkillsReader().forget(m.home));
  m.respond = respond;

  if (!isAsBefore(before, machine.world.tree())) {
    return "forgetting a skill changed a folder or a link";
  }

  const text = orNull(() =>
    readFileSync(path.join(m.home, ".agents/.skill-lock.json"), "utf-8")
  );

  const names = text === null ? [] : Object.keys(readJson(Lock, text).skills);
  const { aside } = await machine.list();

  const isKept = aside.some(
    ({ name }) =>
      names.includes(name) &&
      saysAt(path.join(machine.world.dir("shared"), name)) === null
  );

  return isDone && isKept
    ? "the lock names a skill that was taken off, and nothing is left to do"
    : null;
};

const chosenNow = ({ m }: World) => {
  const text = orNull(() => readFileSync(skillsFile(m.home), "utf-8"));

  return text === null
    ? []
    : readJson(Chosen, text).skills.map((ref) => ref.split("@")[1] ?? "all");
};

const upAgain = async (machine: Machine, skills: readonly string[] | null) => {
  const { world } = machine;
  await machine.settles();
  const had = await machine.names();
  const chosen = chosenNow(world);
  const why = await setsUp(world, skills ?? chosen);

  if (why !== null || skills !== null) {
    return why;
  }

  const has = await machine.names();

  const isNew = [...has].some(
    (name) =>
      !had.has(name) &&
      !chosen.includes(name) &&
      [...machine.held.values()].some((held) => held.name === name)
  );

  return isNew ? "devbox up brought back a skill that was taken off" : null;
};

const lives = async (machine: Machine, days: number) => {
  await Array.fromAsync({ length: days }, async () => {
    machine.lives(DAY);
    await machine.settles();
  });

  return null;
};

const takesOffAndBack = async (
  machine: Machine,
  step: Extract<Step, { readonly do: "off" }>
) => {
  const { world } = machine;
  const before = world.tree();
  const ids = asideIds(world.m);
  const why = await takesOff(machine, step);
  const id = asideIds(world.m).find((each) => !ids.includes(each));

  if (why !== null || !step.andBack || id === undefined) {
    return why;
  }

  const { aside } = await machine.list();
  const nth = aside.findIndex(({ name }) => name === step.name);
  const wrong = await putsBack(machine, { nth, do: "back", stop: null });

  return (
    wrong ??
    (isAsBefore(before, world.tree()) || asideIds(world.m).includes(id)
      ? null
      : "a skill that was put back at once is not as it was")
  );
};

const passes = async (machine: Machine, step: Step) => {
  const { time, world } = machine;

  if (step.do === "days") {
    return await lives(machine, step.days);
  }

  if (step.do === "off for") {
    time.skip(step.days * DAY);
    machine.restarts();
  } else if (step.do === "clock") {
    time.setTo(time.now() + step.days * DAY);
  }

  await machine.settles();

  if (step.do === "start") {
    await world.start();
  }

  return null;
};

const does = async (machine: Machine, step: Step) => {
  const { world } = machine;

  if (step.do === "disks") {
    machine.apart = step.apart;

    return null;
  }

  if (step.do === "put") {
    world.put(step);

    return null;
  }

  if (step.do === "off") {
    return await takesOffAndBack(machine, step);
  }

  if (step.do === "back") {
    return await putsBack(machine, step);
  }

  if (step.do === "forget") {
    return await forgets(machine, step.works);
  }

  if (step.do === "link") {
    const { act, name } = step;

    return await presses(world, {
      act,
      accounts: "all",
      do: "press",
      old: false,
      skills: [name],
    });
  }

  return step.do === "up"
    ? await upAgain(machine, step.skills)
    : await passes(machine, step);
};

const wentTooSoon = (machine: Machine) => {
  const ids = asideIds(machine.world.m);

  for (const [id, { days }] of machine.held) {
    if (!ids.includes(id)) {
      if (days < KEPT_DAYS) {
        return "a skill was deleted before its 30 days were over";
      }

      machine.held.delete(id);
    }
  }

  return null;
};

const isLost = (
  machine: Machine,
  step: Step,
  before: readonly string[],
  count: number
) =>
  step.do !== "put" &&
  machine.held.size >= count &&
  lostOf(before, skillsMade(machine)).length > 0;

const ends = async (machine: Machine) => {
  const { time } = machine;
  time.setTo(Math.max(time.now(), time.steady()) + 400 * DAY);
  await lives(machine, KEPT_DAYS + 1);

  return asideIds(machine.world.m).length > 0
    ? "a skill is aside long after its 30 days"
    : null;
};

const play = async (steps: readonly Step[]) => {
  const machine = new Machine();

  try {
    const why = await firstBroken(steps, async (step) => {
      const before = skillsMade(machine);
      const count = machine.held.size;
      const wrong = (await does(machine, step)) ?? wentTooSoon(machine);

      if (wrong !== null) {
        return wrong;
      }

      if (isLost(machine, step, before, count)) {
        return "a skill a person made is nowhere";
      }

      const changed = changesTheirs(machine.world);
      const isSetUp = step.do === "up" || step.do === "start";

      return changed ?? (isSetUp ? missesPressed(machine.world) : null);
    });

    return why ?? (await ends(machine));
  } finally {
    rmSync(machine.world.m.base, { force: true, recursive: true });
  }
};

/**
 * Presses that take a skill off or put one back, on a disk that fills or a machine that stops between two
 * steps, among links, runs of `devbox up`, starts, restarts, days that pass, a clock that jumps both ways,
 * and a person who changes the folders by hand. A press takes off what it says and nothing beside it, what
 * a person made is somewhere until its 30 days are over, no `devbox up` brings back what was taken off,
 * and in the end nothing stays aside.
 */
export const skillAsides: Search<Step> = {
  steps: (random) => [
    STEPS.disks(random),
    { do: "up", skills: random.pick(CHOICES) },
    ...Array.from({ length: 4 + random.int(14) }, () =>
      STEPS[random.pick(DOES)](random)
    ),
  ],
  broken: play,
};
