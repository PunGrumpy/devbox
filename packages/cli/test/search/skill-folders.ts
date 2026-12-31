import { readFileSync, renameSync, rmSync } from "node:fs";
import path from "node:path";

import { absolutePath } from "@devbox/machine/paths.ts";
import {
  normalizeRefs,
  refsOfWord,
  refText,
} from "@devbox/machine/skill-refs.ts";
import {
  currentSkills,
  recordChosenSkills,
  skillsFile,
  skillsJson,
} from "@devbox/machine/skills.ts";
import { writeWhole } from "@devbox/machine/write-whole.ts";
import { Effect, Result, Schema } from "effect";

import { itself, orNull } from "../../src/clean/folder.ts";
import {
  installAddedSkills,
  withoutTaken,
} from "../../src/machine/install-skills.ts";
import {
  linkAddedSkills,
  removeDroppedSkills,
} from "../../src/machine/setup.ts";
import { write } from "../support/files.ts";
import { makeMachine, skillText } from "../support/host.ts";
import { readJson } from "../support/json.ts";
import { runWith } from "../support/run.ts";
import { withClaudeHomes } from "../support/skill-homes.ts";
import { treeOf } from "../support/skills-aside.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const ACME = "acme/skills";
const NAMES = ["one", "two", "three"] as const;
const DIRS = [".claude", ".agents", ".claude-work"] as const;

const LOCK = ".agents/.skill-lock.json";

const CHOICES: readonly [readonly string[], ...(readonly string[])[]] = [
  [`${ACME}@one`],
  [`${ACME}@one`, `${ACME}@two`],
  [`${ACME}@one`, "other/skills@two"],
  [ACME],
  [ACME],
  [ACME, "other/skills@four"],
];

const AGENTS: readonly [readonly string[], ...(readonly string[])[]] = [
  ["claude-code"],
  ["codex"],
  ["claude-code", "codex"],
  ["claude-code", "codex"],
];

const HOLDS: readonly [readonly string[], ...(readonly string[])[]] = [
  ["one", "two", "three"],
  ["one", "three"],
  ["two", "three"],
];

const PUTS = ["skill", "skill", "notes", "empty", "file"] as const;

interface At {
  readonly dir: (typeof DIRS)[number];
  readonly name: (typeof NAMES)[number];
}

type Step =
  | {
      readonly do: "up";
      readonly skills: readonly string[] | null;
      readonly agents: readonly string[];
      readonly trouble: "offline" | "killed" | null;
    }
  | ({ readonly do: "put"; readonly what: (typeof PUTS)[number] } & At)
  | ({ readonly do: "delete" } & At)
  | ({ readonly do: "rename"; readonly to: At["name"] } & At)
  | { readonly do: "npx"; readonly name: At["name"] }
  | { readonly do: "lock"; readonly how: "gone" | "broken" }
  | { readonly do: "holds"; readonly names: readonly string[] };

const at = (random: Random) =>
  ({ dir: random.pick(DIRS), name: random.pick(NAMES) }) satisfies At;

const upStep = (random: Random) =>
  ({
    agents: random.pick(AGENTS),
    do: "up",
    skills: random.chance(0.4) ? random.pick(CHOICES) : null,
    trouble: random.chance(0.25) ? random.pick(["offline", "killed"]) : null,
  }) satisfies Step;

const STEPS: readonly [
  (random: Random) => Step,
  ...((random: Random) => Step)[],
] = [
  upStep,
  upStep,
  upStep,
  (random) => ({ ...at(random), do: "put", what: random.pick(PUTS) }),
  (random) => ({ ...at(random), do: "put", what: random.pick(PUTS) }),
  (random) => ({ ...at(random), do: "delete" }),
  (random) => ({ ...at(random), do: "delete" }),
  (random) => ({ ...at(random), do: "rename", to: random.pick(NAMES) }),
  (random) => ({ do: "npx", name: random.pick(NAMES) }),
  (random) => ({ do: "lock", how: random.pick(["gone", "broken"]) }),
  (random) => ({ do: "holds", names: random.pick(HOLDS) }),
];

const Lock = Schema.Struct({
  skills: Schema.Record(Schema.String, Schema.Json),
});

const refsOf = (words: readonly string[]) =>
  normalizeRefs(
    words.flatMap((word) => Result.getOrElse(refsOfWord(word), () => []))
  );

const isSame = (
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>
) =>
  before.size === after.size &&
  [...before].every(([file, says]) => after.get(file) === says);

class World {
  readonly m = makeMachine({ userBus: true });
  readonly byHand = new Set<string>();
  readonly halves = new Set<string>();
  chosen: readonly string[] = [];
  known = new Set<string>();
  edits = 0;
  isLockLost = false;

  constructor() {
    this.m.repos.set(ACME, [...NAMES]);
    this.m.repos.set("other/skills", ["one", "two", "three", "four"]);

    withClaudeHomes(this.m, {
      claudeAgent: path.join(this.m.home, ".claude"),
      claudeAgent_work: path.join(this.m.home, ".claude-work"),
    });
  }

  at({ dir, name }: At) {
    return path.join(this.m.home, dir, "skills", name);
  }

  tree() {
    return new Map(
      DIRS.flatMap((dir) => [...treeOf(path.join(this.m.home, dir, "skills"))])
    );
  }

  texts() {
    return new Map(
      [...this.tree()].filter(
        ([file, says]) =>
          says.startsWith("file ") &&
          says !== "file " &&
          [...this.byHand].some((own) => isIn(file, own))
      )
    );
  }

  forget() {
    for (const folder of this.byHand) {
      if (itself(folder) === null) {
        this.byHand.delete(folder);
      }
    }
  }

  puts({ what, ...place }: Extract<Step, { readonly do: "put" }>) {
    const folder = this.at(place);
    const { name } = place;
    this.edits += 1;
    this.deletes(folder);

    if (what === "file") {
      write(folder, `A note, ${this.edits}.`);
    } else {
      const texts = {
        empty: "",
        notes: `Notes, ${this.edits}.\n`,
        skill: `---\nname: ${name}\ndescription: By hand, ${this.edits}.\n---\n`,
      };

      write(path.join(folder, "SKILL.md"), texts[what]);
    }

    this.byHand.add(folder);
  }

  deletes(folder: string) {
    rmSync(folder, { force: true, recursive: true });
    this.byHand.delete(folder);
  }

  renames(from: string, to: string) {
    if (itself(from) === null || itself(to) !== null) {
      return;
    }

    renameSync(from, to);
    this.byHand.delete(from);
    this.byHand.add(to);
  }

  adds(name: At["name"]) {
    if (this.sourceOf(name) === "broken") {
      return;
    }

    for (const dir of [".claude", ".agents"] as const) {
      const folder = this.at({ dir, name });
      this.deletes(folder);
      write(path.join(folder, "SKILL.md"), skillText("other/skills", name));
      this.byHand.add(folder);
    }

    const file = path.join(this.m.home, LOCK);
    const text = orNull(() => readFileSync(file, "utf-8"));
    const lock = text === null ? { skills: {} } : readJson(Lock, text);

    write(
      file,
      JSON.stringify({
        skills: {
          ...lock.skills,
          [name]: { source: "other/skills", sourceType: "github" },
        },
        version: 3,
      })
    );
  }

  lockIs(how: "gone" | "broken") {
    this.isLockLost = true;
    const file = path.join(this.m.home, LOCK);

    if (how === "gone") {
      rmSync(file, { force: true });
    } else {
      write(file, "{");
    }
  }

  sourceOf(name: string) {
    const text = orNull(() =>
      readFileSync(path.join(this.m.home, LOCK), "utf-8")
    );

    if (text === null) {
      return "none";
    }

    if (text === "{") {
      return "broken";
    }

    return text.includes(`"${name}":{"source":"${ACME}"`) ? ACME : "other";
  }
}

const isIn = (file: string, folder: string) =>
  file === folder || file.startsWith(`${folder}/`);

const isSkill = (folder: string) => {
  const text = orNull(() =>
    readFileSync(path.join(folder, "SKILL.md"), "utf-8")
  );

  return text?.startsWith("---\nname:") === true;
};

const isTroubled = (
  world: World,
  trouble: Extract<Step, { readonly do: "up" }>["trouble"]
) => {
  const { m } = world;

  m.respond = (argv) => {
    if (argv[0] !== "npx" || argv[3] !== "add" || trouble === null) {
      return;
    }

    if (trouble === "offline") {
      return { code: 1, stderr: "", stdout: "[SKILLS_GIT_AUTH_FAILED] No." };
    }

    if (argv.includes("--skill")) {
      const name = argv[argv.indexOf("--skill") + 1] ?? "";
      const source = argv[4]?.replace("https://github.com/", "") ?? "";
      const dir = argv.includes("claude-code") ? ".claude" : ".agents";
      const folder = path.join(m.home, dir, "skills", name);
      rmSync(folder, { force: true, recursive: true });

      write(
        path.join(folder, "SKILL.md"),
        skillText(source.replace(".git", ""), name)
      );

      world.halves.add(name);
      throw new Error("killed");
    }
  };
};

const sets = async (
  world: World,
  { agents, skills, trouble }: Extract<Step, { readonly do: "up" }>
) => {
  const { m } = world;
  const { home } = m;
  const data = absolutePath(home);
  const config = { baseDir: absolutePath(path.join(home, ".t3")), data };
  const wanted = refsOf(skills ?? world.chosen);
  const from = m.calls.length;
  isTroubled(world, trouble);

  write(
    path.join(home, ".config/devbox/agents.json"),
    JSON.stringify({
      agents: agents.map((id) => (id === "claude-code" ? "claude" : id)),
    })
  );

  const ran = await runWith(
    m,
    Effect.gen(function* () {
      const all = { ...config, setup: true };
      const before = yield* currentSkills(home);

      const { refs } = yield* withoutTaken(
        all,
        home,
        agents,
        { dropped: [], from: "flag", refs: wanted },
        before
      );

      yield* recordChosenSkills(home, { before, chosen: refs });
      yield* writeWhole(skillsFile(home), skillsJson({ dropped: [], refs }));
      world.chosen = refs.map(refText);
      yield* removeDroppedSkills(
        all,
        home,
        agents,
        { before, chosen: refs },
        false
      );

      yield* installAddedSkills(all, home, agents, refs, false);

      yield* linkAddedSkills(all, home, agents.includes("claude-code"), false);
    })
  ).catch(() => null);

  const npx = m.calls
    .slice(from)
    .filter((argv) => argv[0] === "npx")
    .map((argv) => argv.slice(3));

  const isFetched = npx.some(
    (argv) => argv.includes("--project") && argv[1]?.includes(ACME) === true
  );

  if (!world.chosen.includes(ACME)) {
    world.known.clear();
  } else if (isFetched && trouble === null) {
    world.known = new Set(m.repos.get(ACME));
  }

  return {
    adds: npx.filter(([verb]) => verb === "add").length,
    err: ran?.err ?? "",
    removed: new Set(
      npx.flatMap(([verb, ...rest]) => (verb === "remove" ? rest : []))
    ),
  };
};

const mustHave = (world: World) => {
  const held = world.m.repos.get(ACME) ?? [];

  return world.chosen.flatMap((ref) => {
    if (ref === ACME) {
      return [...world.known].filter((name) => held.includes(name));
    }

    const [repo, name = ""] = ref.split("@");

    return repo !== ACME || held.includes(name) ? [name] : [];
  });
};

const dirsOf = (agents: readonly string[]) => [
  ...(agents.includes("claude-code") ? [".claude"] : []),
  ...(agents.includes("codex") ? [".agents"] : []),
];

const lacks = (world: World, agents: readonly string[], err: string) =>
  mustHave(world).some(
    (name) =>
      !new RegExp(`left out (?:\\S+@)?${name}\\b`, "u").test(err) &&
      dirsOf(agents).some(
        (dir) => !isSkill(path.join(world.m.home, dir, "skills", name))
      )
  );

const wronglyLeftOut = (
  world: World,
  standing: ReadonlySet<string>,
  err: string
) =>
  NAMES.some(
    (name) =>
      new RegExp(`left out (?:\\S+@)?${name}\\b`, "u").test(err) &&
      !world.halves.has(name) &&
      ![...standing].some((folder) => path.basename(folder) === name)
  );

const changed = (
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
  removed: ReadonlySet<string>
) =>
  [...before].some(
    ([file, says]) =>
      after.get(file) !== says &&
      ![...removed].some((name) => file.includes(`/skills/${name}`))
  );

const setsUp = async (
  world: World,
  step: Extract<Step, { readonly do: "up" }>
) => {
  const standing = new Set(world.byHand);
  const before = world.texts();
  const { err, removed } = await sets(world, step);

  if (changed(before, world.texts(), removed)) {
    return "devbox changed a skill a person made";
  }

  world.forget();

  if (step.trouble !== null) {
    return null;
  }

  if (world.sourceOf("") !== "broken") {
    if (lacks(world, step.agents, err)) {
      return "a chosen skill is not in the folder, and nothing says so";
    }

    if (!world.isLockLost && wronglyLeftOut(world, standing, err)) {
      return "a skill is left out though nobody has its name";
    }
  }

  const tree = world.tree();
  const again = await sets(world, { ...step, skills: null });

  if (!isSame(tree, world.tree())) {
    return "a second run changed a skill";
  }

  return again.adds > 0 && !again.err.includes("did not install")
    ? "a second run adds again"
    : null;
};

const byHand = (world: World, step: Exclude<Step, { readonly do: "up" }>) => {
  if (step.do === "holds") {
    world.m.repos.set(ACME, step.names);
  } else if (step.do === "lock") {
    world.lockIs(step.how);
  } else if (step.do === "npx") {
    world.adds(step.name);
  } else if (step.do === "put") {
    world.puts(step);
  } else if (step.do === "delete") {
    world.deletes(world.at(step));
  } else {
    world.renames(world.at(step), world.at({ ...step, name: step.to }));
  }

  return null;
};

const play = async (steps: readonly Step[]) => {
  const world = new World();

  try {
    return await firstBroken(steps, async (step) =>
      step.do === "up" ? await setsUp(world, step) : byHand(world, step)
    );
  } finally {
    rmSync(world.m.base, { force: true, recursive: true });
  }
};

/**
 * Runs of `devbox up` that choose skills and whole repos for one agent or two, some offline or killed
 * between two steps, among a person who adds, deletes and renames skills by hand, a lock of `npx skills`
 * that goes or breaks, and a repo that gains and loses skills. After each run that nothing stopped, a
 * chosen skill that can be fetched is in the folder of each agent, or the run says what has its name. No
 * run changes what a person made, and a second run adds nothing. A name is left out only while something
 * a person made has it, unless the lock went at some point: then nothing tells a skill of a repo that is
 * chosen no more from a person's. What a run takes off is not looked at:
 * `npx skills remove` goes by name, whoever made the skill.
 */
export const skillFolders: Search<Step> = {
  steps: (random) => [
    { ...upStep(random), skills: random.pick(CHOICES) },
    ...Array.from({ length: 4 + random.int(12) }, () =>
      random.pick(STEPS)(random)
    ),
  ],
  broken: play,
};
