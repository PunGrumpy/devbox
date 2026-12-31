import { mkdirSync, rmSync, symlinkSync } from "node:fs";
import path from "node:path";

import { absolutePath } from "@devbox/machine/paths.ts";
import type { LinkAsk } from "@devbox/machine/skill-link.ts";
import { normalizeRefs } from "@devbox/machine/skill-refs.ts";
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

import { itself } from "../../src/clean/folder.ts";
import {
  installAddedSkills,
  withoutTaken,
} from "../../src/machine/install-skills.ts";
import {
  linkAddedSkills,
  postStart,
  removeDroppedSkills,
} from "../../src/machine/setup.ts";
import { newSkillsReader } from "../../src/machine/skills-here.ts";
import { write } from "../support/files.ts";
import { makeMachine } from "../support/host.ts";
import { runWith } from "../support/run.ts";
import {
  sharedSkills,
  withClaudeHomes,
  writeSkill,
} from "../support/skill-homes.ts";
import { saysAt, treeOf } from "../support/skills-aside.ts";

export const CHOSEN = ["one", "two"] as const;
export const OWN = ["kettle", "tea", "pot", "harbour"] as const;
export const NAMES = [...CHOSEN, ...OWN] as const;

export const HOMES = {
  claudeAgent: ".claude",
  claudeAgent_client: ".claude-client",
  claudeAgent_work: ".claude-work",
  spare: ".claude-spare",
} as const;

export const ACCOUNTS = [
  "claudeAgent",
  "claudeAgent_client",
  "claudeAgent_work",
  "spare",
] as const;

export const DIRS = ["shared", ...ACCOUNTS] as const;

export const PUTS = [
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

export const CHOICES: readonly [readonly string[], ...(readonly string[])[]] = [
  [],
  ["one"],
  ["one", "two"],
  ["two"],
  ["all"],
];

/** What a person puts at a name in a folder of skills. */
export interface Put {
  readonly what: (typeof PUTS)[number];
  readonly name: string;
  readonly dir: (typeof DIRS)[number];
}

/**
 * A fake machine with skills of a repo that can be chosen, skills a person made, and the homes of four
 * Claude accounts. `theirs` is what the person made and what it says, and `pressed` each link a press made.
 */
export class World {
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

  async up() {
    const { home } = this.m;
    const data = absolutePath(home);
    const config = { data, baseDir: absolutePath(path.join(home, ".t3")) };

    const wanted = normalizeRefs(
      this.chosen.map((skill) => ({
        repo: "acme/skills",
        skill: skill === "all" ? null : skill,
      }))
    );

    const { err, value } = await runWith(
      this.m,
      Effect.gen(function* () {
        const before = yield* currentSkills(home);

        const { refs } = yield* withoutTaken(
          { data, setup: true },
          home,
          ["claude-code"],
          { dropped: [], from: "flag", refs: wanted },
          before
        );

        yield* recordChosenSkills(home, { before, chosen: refs });
        yield* writeWhole(skillsFile(home), skillsJson({ refs, dropped: [] }));
        const all = { ...config, setup: true };
        yield* removeDroppedSkills(
          all,
          home,
          ["claude-code"],
          { before, chosen: refs },
          false
        );

        yield* installAddedSkills(all, home, ["claude-code"], refs, false);

        yield* linkAddedSkills(all, home, true, false);

        return refs;
      })
    );

    this.chosen = value.map(({ skill }) => skill ?? "all");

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
  }

  put({ dir, name, what }: Put) {
    const into = this.dir(dir);
    const file = path.join(into, name);
    const isDevboxs = this.chosen.includes(name) || this.chosen.includes("all");
    const isChosen = CHOSEN.some((each) => each === name);

    const isClearedByName =
      isChosen && (dir === "claudeAgent" || (isDevboxs && dir === "shared"));

    if (isClearedByName || itself(into)?.isSymbolicLink() === true) {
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
