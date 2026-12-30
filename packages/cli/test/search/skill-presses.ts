import {
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import path from "node:path";

import { absolutePath } from "@devbox/machine/paths.ts";
import type { LinkAct, LinkAsk } from "@devbox/machine/skill-link.ts";
import { normalizeRefs } from "@devbox/machine/skill-refs.ts";
import type { SkillsList } from "@devbox/machine/skills-list.ts";
import {
  currentSkills,
  recordChosenSkills,
  skillLinksFile,
  skillsFile,
  skillsJson,
} from "@devbox/machine/skills.ts";
import { writeWhole } from "@devbox/machine/write-whole.ts";
import { Effect, Option, Result } from "effect";
import { constVoid } from "effect/Function";

import { isFolder, itself, orNull } from "../../src/clean/folder.ts";
import {
  installAddedSkills,
  linkAddedSkills,
  postStart,
  removeDroppedSkills,
} from "../../src/machine/setup.ts";
import { newSkillsReader } from "../../src/machine/skills-here.ts";
import { write } from "../support/files.ts";
import { makeMachine } from "../support/host.ts";
import { linkedByOldDevbox } from "../support/old-skill-links.ts";
import { runWith } from "../support/run.ts";
import {
  sharedSkills,
  withClaudeHomes,
  writeSkill,
} from "../support/skill-homes.ts";
import { pressAsk } from "../support/skill-presses.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const CHOSEN = ["one", "two"] as const;
const OWN = ["kettle", "tea", "pot", "harbour"] as const;
const NAMES = [...CHOSEN, ...OWN] as const;

const HOMES = {
  claudeAgent: ".claude",
  claudeAgent_client: ".claude-client",
  claudeAgent_work: ".claude-work",
  spare: ".claude-spare",
} as const;

const ACCOUNTS = [
  "claudeAgent",
  "claudeAgent_client",
  "claudeAgent_work",
  "spare",
] as const;

const DIRS = ["shared", ...ACCOUNTS] as const;

const PUTS = [
  "skill",
  "skill",
  "skill",
  "file",
  "link",
  "link to the client's",
  "broken link",
  "alias",
  "nothing",
  "nothing",
] as const;

const CHOICES: readonly [readonly string[], ...(readonly string[])[]] = [
  [],
  ["one"],
  ["one", "two"],
  ["two"],
  ["all"],
];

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
  | {
      readonly do: "put";
      readonly what: (typeof PUTS)[number];
      readonly name: string;
      readonly dir: (typeof DIRS)[number];
    }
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

const saysAt = (file: string) => {
  const there = itself(file);

  if (there === null) {
    return null;
  }

  if (there.isSymbolicLink()) {
    return `link ${readlinkSync(file)}`;
  }

  return there.isDirectory() ? "folder" : `file ${readFileSync(file, "utf-8")}`;
};

const treeOf = (dir: string) => {
  const tree = new Map<string, string>();
  const left = [dir];

  for (const each of left) {
    for (const name of isFolder(each) ? readdirSync(each) : []) {
      const file = path.join(each, name);
      tree.set(file, saysAt(file) ?? "");
      left.push(file);
    }
  }

  return tree;
};

class World {
  readonly m = makeMachine({ userBus: true });
  readonly reader = newSkillsReader();
  readonly pressed = new Map<string, string>();
  readonly theirs = new Map<string, string>();
  readonly outside = path.join(this.m.base, "outside");
  chosen: readonly string[] = [];

  constructor() {
    this.m.repos.set("acme/skills", [...CHOSEN]);

    withClaudeHomes(
      this.m,
      Object.fromEntries(
        Object.entries(HOMES).flatMap(([id, dir]) =>
          id === "spare" ? [] : [[id, path.join(this.m.home, dir)] as const]
        )
      )
    );

    write(path.join(this.m.home, HOMES.spare, ".claude.json"), "{}");

    write(
      path.join(this.m.home, ".config/devbox/agents.json"),
      '{"agents":["claude"]}\n'
    );

    writeSkill(sharedSkills(this.m), "kettle");
    writeSkill(sharedSkills(this.m), "tea");
    writeSkill(this.outside, "elsewhere");
    writeSkill(this.dir("claudeAgent"), "pot");
    writeSkill(this.dir("claudeAgent_client"), "harbour");
  }

  dir(of: (typeof DIRS)[number]) {
    return of === "shared"
      ? sharedSkills(this.m)
      : path.join(this.m.home, HOMES[of], "skills");
  }

  tree() {
    return new Map([
      ...treeOf(path.join(this.m.home, ".agents")),
      ...ACCOUNTS.flatMap((id) => [...treeOf(this.dir(id))]),
      ...treeOf(this.outside),
      [
        skillLinksFile(this.m.home),
        saysAt(skillLinksFile(this.m.home)) ?? "none",
      ],
    ]);
  }

  async list() {
    const { value } = await runWith(
      this.m,
      this.reader.page(this.m.home, { from: 0, rev: null })
    );

    return Option.getOrThrow(value);
  }

  async link(asked: LinkAsk) {
    const { value } = await runWith(
      this.m,
      this.reader.link(this.m.home, asked)
    );

    return Result.match(value, {
      onFailure: (why) => why,
      onSuccess: () => null,
    });
  }

  private readAgain() {
    for (const name of CHOSEN) {
      const file = path.join(this.dir("claudeAgent"), name, "SKILL.md");

      if (orNull(() => readFileSync(file, "utf-8")) === `# ${name}\n`) {
        writeSkill(this.dir("claudeAgent"), name);
      }
    }
  }

  async up() {
    const { home } = this.m;
    const data = absolutePath(home);
    const config = { data, baseDir: absolutePath(path.join(home, ".t3")) };

    const refs = normalizeRefs(
      this.chosen.map((skill) => ({
        repo: "acme/skills",
        skill: skill === "all" ? null : skill,
      }))
    );

    const { err } = await runWith(
      this.m,
      Effect.gen(function* () {
        const before = yield* currentSkills(home);
        yield* recordChosenSkills(home, { before, chosen: refs });
        yield* writeWhole(skillsFile(home), skillsJson({ refs, dropped: [] }));
        const all = { ...config, setup: true };
        yield* installAddedSkills(all, home, ["claude-code"], refs, false);

        yield* removeDroppedSkills(
          all,
          home,
          ["claude-code"],
          { before, chosen: refs },
          false
        );

        yield* linkAddedSkills(all, home, true, false);
      })
    );

    this.readAgain();

    return err;
  }

  async start() {
    const data = absolutePath(this.m.home);

    await runWith(
      this.m,
      postStart(
        {
          data,
          baseDir: absolutePath(path.join(data, ".t3")),
          host: "0.0.0.0",
          port: 3773,
          publicUrl: Option.none(),
          setup: true,
          workspace: data,
        },
        data
      )
    );

    this.readAgain();
  }

  put({ dir, name, what }: Extract<Step, { readonly do: "put" }>) {
    const into = this.dir(dir);
    const file = path.join(into, name);
    const isChosen = CHOSEN.some((each) => each === name);

    if (
      (isChosen && dir === "claudeAgent") ||
      itself(into)?.isSymbolicLink() === true
    ) {
      return;
    }

    rmSync(file, { force: true, recursive: true });
    mkdirSync(into, { recursive: true });

    for (const each of this.theirs.keys()) {
      if (each === file || each.startsWith(`${file}/`)) {
        this.theirs.delete(each);
      }
    }

    const puts = {
      alias: () => {
        symlinkSync(`${sharedSkills(this.m)}/../skills/${name}`, file);
      },
      "broken link": () => {
        symlinkSync(path.join(this.m.base, "nowhere"), file);
      },
      file: () => {
        write(file, "a note");
      },
      link: () => {
        symlinkSync(path.join(this.outside, "elsewhere"), file);
      },
      "link to the client's": () => {
        symlinkSync(path.join(this.dir("claudeAgent_client"), "harbour"), file);
      },
      nothing: constVoid,
      skill: () => {
        writeSkill(into, name, `${name} of ${dir}`);
      },
    } satisfies Record<typeof what, () => void>;

    puts[what]();
    const says = saysAt(file);

    if (says !== null) {
      this.theirs.set(file, says);
    }

    if (says === "folder") {
      for (const [each, saysThere] of treeOf(file)) {
        this.theirs.set(each, saysThere);
      }
    }
  }

  moveSkills(dir: (typeof ACCOUNTS)[number]) {
    const into = this.dir(dir);

    if (dir === "claudeAgent" || itself(into) !== null) {
      return;
    }

    const to = path.join(this.outside, dir);
    mkdirSync(to, { recursive: true });
    symlinkSync(to, into);
    this.theirs.set(into, `link ${to}`);
  }

  homeOf(file: string) {
    return ACCOUNTS.find((id) => this.dir(id) === path.dirname(file));
  }
}

const isFolderAt = (file: string) => {
  const there = orNull(() => readdirSync(file));

  return there !== null;
};

const changesTheirs = (world: World) => {
  for (const [file, says] of world.theirs) {
    if (saysAt(file) !== says) {
      return "devbox changed what a person made";
    }
  }

  return null;
};

const missesPressed = (world: World) => {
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

const isSameTree = (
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

const presses = async (world: World, step: Press) => {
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

const setsUp = async (world: World, skills: readonly string[]) => {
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
