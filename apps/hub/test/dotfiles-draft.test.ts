import { describe, expect, test } from "bun:test";

import {
  applied,
  carried,
  editCount,
  isEdited,
  NO_EDITS,
  NOTHING,
  proposeWhat,
  rebased,
  saidFine,
  secretsAsked,
  secretsFine,
  withFile,
  withList,
  withName,
} from "@/lib/dotfiles-draft";
import type { Content, Edits, ListKey } from "@/lib/dotfiles-draft";

import { seeded } from "../../../packages/cli/test/search/search";
import type { Random } from "../../../packages/cli/test/search/search";
import { whatTrouble } from "../../../packages/machine/src/dotfiles";

const PATHS = [
  ".zshrc",
  ".gitconfig",
  ".config/starship.toml",
  "AGENTS.md",
  "__proto__",
  "constructor",
] as const;

const TEXTS = ["", "one\n", "two\nlines\n", "alias gs='git status'\n"] as const;

const WORDS = ["claude", "codex", "opencode", "grok"] as const;

const LISTS = ["agents", "skills", "tools"] as const;

const NAMES = ["Everyday", "Work", "งาน"] as const;

const file = (path: string, text: string, runs = false) => ({
  path,
  runs,
  text,
});

const nameOf = (_: ListKey, word: string) => word;

const some = <Word>(random: Random, words: readonly Word[]) =>
  words.filter(() => random.chance(0.5));

const contentFrom = (random: Random) =>
  ({
    agents: some(random, WORDS),
    files: some(random, PATHS)
      .map((path) => file(path, random.pick(TEXTS), random.chance(0.2)))
      .toSorted((a, b) => (a.path < b.path ? -1 : 1)),
    name: random.pick(NAMES),
    skills: some(random, WORDS),
    tools: some(random, WORDS),
  }) satisfies Content;

const editedFrom = (random: Random, base: Content, times: number) => {
  let edits: Edits = NO_EDITS;

  for (let step = 0; step < times; step += 1) {
    const path = random.pick(PATHS);

    const changed = random.chance(0.3)
      ? null
      : { runs: random.chance(0.2), text: random.pick(TEXTS) };

    const isThere = applied(base, edits).files.some(
      (each) => each.path === path
    );

    if (changed !== null || isThere) {
      edits = withFile(base, edits, path, changed);
    }

    edits = withList(base, edits, random.pick(LISTS), some(random, WORDS));
    edits = withName(base, edits, random.pick(NAMES));
  }

  return edits;
};

const sorted = ({ agents, files, name, skills, tools }: Content) => ({
  files,
  name,
  agents: agents.toSorted(),
  skills: skills.toSorted(),
  tools: tools.toSorted(),
});

const at = (content: Content, path: string) =>
  content.files.find((each) => each.path === path);

const SEEDS = Array.from({ length: 200 }, (_, seed) => [seed] as const);

describe("what a person changed", () => {
  test.each(SEEDS)("is nothing once all of it is put back, seed %d", (seed) => {
    const random = seeded(seed);
    const base = contentFrom(random);
    let edits = editedFrom(random, base, 6);

    for (const { path, runs, text } of base.files) {
      edits = withFile(base, edits, path, { runs, text });
    }

    for (const { path } of applied(base, edits).files) {
      if (!base.files.some((each) => each.path === path)) {
        edits = withFile(base, edits, path, null);
      }
    }

    for (const key of LISTS) {
      edits = withList(base, edits, key, base[key]);
    }

    edits = withName(base, edits, base.name);

    expect(isEdited(edits)).toBe(false);
    expect(applied(base, edits)).toEqual(base);
  });

  test.each(SEEDS)("counts each thing that differs, seed %d", (seed) => {
    const random = seeded(seed);
    const base = contentFrom(random);
    const edits = editedFrom(random, base, 4);
    const now = applied(base, edits);

    const paths = new Set(
      [...base.files, ...now.files].map(({ path }) => path)
    );

    const files = [...paths].filter(
      (path) =>
        !Bun.deepEquals(
          base.files.find((each) => each.path === path),
          now.files.find((each) => each.path === path)
        )
    );

    const lists = LISTS.filter(
      (key) => !Bun.deepEquals(base[key].toSorted(), now[key].toSorted())
    );

    expect(editCount(edits)).toBe(
      files.length + lists.length + Number(base.name !== now.name)
    );
  });
});

describe("a version somebody else saved meanwhile", () => {
  test.each(SEEDS)("keeps what each of the two did, seed %d", (seed) => {
    const random = seeded(seed);
    const was = contentFrom(random);
    const now = applied(was, editedFrom(random, was, 2));
    const edits = editedFrom(random, was, 2);
    const mine = applied(was, edits);
    const { both, edits: onTop } = rebased(was, now, edits);
    const together = applied(now, onTop);

    const wrong = PATHS.filter((path) => {
      const wanted = Bun.deepEquals(at(mine, path), at(was, path))
        ? at(now, path)
        : at(mine, path);

      return !Bun.deepEquals(at(together, path), wanted);
    });

    const clashes = PATHS.filter(
      (path) =>
        !Bun.deepEquals(at(mine, path), at(was, path)) &&
        !Bun.deepEquals(at(now, path), at(was, path)) &&
        !Bun.deepEquals(at(now, path), at(mine, path))
    );

    const lists = LISTS.filter((key) =>
      WORDS.some((word) => {
        const [had, theirs, ours, has] = [was, now, mine, together].map(
          (content) => new Set<string>(content[key]).has(word)
        );

        return has !== (theirs === had ? ours : theirs);
      })
    );

    expect(wrong).toEqual([]);
    expect(both.toSorted()).toEqual(clashes.toSorted());
    expect(lists).toEqual([]);
  });

  test.each(SEEDS)("on the same version changes nothing, seed %d", (seed) => {
    const random = seeded(seed);
    const was = contentFrom(random);
    const edits = editedFrom(random, was, 3);
    const { both, edits: onTop } = rebased(was, was, edits);

    expect(both).toEqual([]);
    expect(sorted(applied(was, onTop))).toEqual(sorted(applied(was, edits)));
  });
});

describe("what a person changed while their save was on its way", () => {
  test.each(SEEDS)("stays on top of what was saved, seed %d", (seed) => {
    const random = seeded(seed);
    const was = contentFrom(random);
    const saved = applied(was, editedFrom(random, was, 2));
    const edits = editedFrom(random, was, 4);

    expect(sorted(applied(saved, carried(was, saved, edits)))).toEqual(
      sorted(applied(was, edits))
    );
  });

  test.each(SEEDS)(
    "is nothing where they did nothing more, seed %d",
    (seed) => {
      const random = seeded(seed);
      const was = contentFrom(random);
      const edits = editedFrom(random, was, 4);

      expect(isEdited(carried(was, applied(was, edits), edits))).toBe(false);
    }
  );
});

const EVERYDAY = {
  ...NOTHING,
  agents: ["claude"],
  files: [
    file(".config/starship.toml", 'format = "$all"\n'),
    file(".zshrc", "alias gs='git status'\nalias gd='git diff'\ntrue\n"),
  ],
  name: "Everyday",
} satisfies Content;

const zshrc = (text: string) =>
  withFile(EVERYDAY, NO_EDITS, ".zshrc", { runs: false, text });

describe("what changed, in one line", () => {
  test.each([
    ["", NO_EDITS],
    [
      "New short command gl",
      zshrc(
        "alias gs='git status'\nalias gd='git diff'\nalias gl='git log'\ntrue\n"
      ),
    ],
    ["Took out the short commands gs and gd", zshrc("true\n")],
    [
      "Changed the short command gd",
      zshrc("alias gs='git status'\nalias gd='git diff --stat'\ntrue\n"),
    ],
    [
      "Changed .zshrc",
      zshrc("alias gs='git status'\nalias gd='git diff'\nfalse\n"),
    ],
    [
      "Changed .zshrc",
      zshrc("alias gs='git status'\nalias gl='git log'\nfalse\n"),
    ],
    [
      "Changed the prompt",
      withFile(EVERYDAY, NO_EDITS, ".config/starship.toml", {
        runs: false,
        text: "",
      }),
    ],
    ["Took out .zshrc", withFile(EVERYDAY, NO_EDITS, ".zshrc", null)],
    [
      "Added codex and grok, took off claude, renamed to Work",
      withName(
        EVERYDAY,
        withList(EVERYDAY, NO_EDITS, "agents", ["codex", "grok"]),
        "Work"
      ),
    ],
  ] as const)("says %p", (says, edits) => {
    expect(proposeWhat(EVERYDAY, applied(EVERYDAY, edits), nameOf)).toBe(says);
  });

  test("names no more files than a line takes", () => {
    const many = {
      ...EVERYDAY,
      files: Array.from({ length: 60 }, (_, index) =>
        file(`.config/${"long-".repeat(30)}${index}`, "x")
      ),
    } satisfies Content;

    expect(proposeWhat(EVERYDAY, many, nameOf)).toBe("Changed 62 files");
  });

  test.each(SEEDS)("is one the hub takes, seed %d", (seed) => {
    const random = seeded(seed);
    const was = contentFrom(random);

    const now = {
      ...contentFrom(random),
      name: random.pick(["a", "ง", "🧵", "\u202E"]).repeat(1 + random.int(300)),
    };

    expect(whatTrouble(proposeWhat(was, now, nameOf))).toBeNull();
  });
});

const LINE = "export API_TOKEN=made-up-words";
const KEY = ["ghp", "A1b2C3d4".repeat(4)].join("_");

describe("a line that looks like a secret", () => {
  const typed = zshrc(`true\n${LINE}\nexport GH=${KEY}\n`);

  test("is asked about until a person says that it is none", () => {
    const said = saidFine(typed, ".zshrc", LINE);

    expect(secretsAsked(EVERYDAY, typed)).toEqual([
      {
        kind: "a plain value beside the word token",
        line: 2,
        path: ".zshrc",
        sure: false,
      },
      { kind: "a GitHub token", line: 3, path: ".zshrc", sure: true },
    ]);

    expect(secretsAsked(EVERYDAY, said).map(({ line }) => line)).toEqual([3]);
    expect(secretsFine(EVERYDAY, said)).toEqual([{ line: 2, path: ".zshrc" }]);
  });

  test("with the shape of a key is one whatever a person says", () => {
    const said = saidFine(typed, ".zshrc", `export GH=${KEY}`);

    expect(secretsAsked(EVERYDAY, said).map(({ line }) => line)).toEqual([
      2, 3,
    ]);
    expect(secretsFine(EVERYDAY, said)).toEqual([]);
  });

  test("keeps the word of the person when lines above it move", () => {
    const said = saidFine(typed, ".zshrc", LINE);

    const moved = withFile(EVERYDAY, said, ".zshrc", {
      runs: false,
      text: `# one\n# two\ntrue\n${LINE}\n`,
    });

    expect(secretsAsked(EVERYDAY, moved)).toEqual([]);
    expect(secretsFine(EVERYDAY, moved)).toEqual([{ line: 4, path: ".zshrc" }]);
  });
});
