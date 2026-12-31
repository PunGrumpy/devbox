import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  byRepo,
  covers,
  normalizeRefs,
  refsOfWord,
} from "@devbox/machine/skill-refs.ts";
import type { RepoRefs, SkillRefs } from "@devbox/machine/skill-refs.ts";
import { installedSkillsFile, RepoNames } from "@devbox/machine/skills.ts";
import { Option, Result, Schema } from "effect";

import { orNull } from "../../src/clean/folder.ts";
import type { FakeMachine } from "./host.ts";

const Lock = Schema.fromJsonString(
  Schema.Struct({
    skills: Schema.Record(
      Schema.String,
      Schema.Struct({ source: Schema.String })
    ),
  })
);

const Installed = Schema.fromJsonString(
  Schema.Struct({
    repos: Schema.optional(Schema.Record(Schema.String, RepoNames)),
    skills: Schema.Array(Schema.String),
  })
);

/** Folders of skills that `npx skills remove` clears a name in, as it did for real, of about 25 in all. */
export const CLEARED = [".claude", ".agents", ".continue"] as const;

/** The repo that the lock of `m` says each skill is from, as it spells it. Null where it cannot be read. */
export const sourcesOf = (m: FakeMachine) => {
  const file = path.join(m.home, ".agents", ".skill-lock.json");

  if (!existsSync(file)) {
    return new Map<string, string>();
  }

  return Option.match(
    Schema.decodeUnknownOption(Lock)(readFileSync(file, "utf-8")),
    {
      onNone: () => null,
      onSome: ({ skills }) =>
        new Map(
          Object.entries(skills).map(([name, { source }]) => [name, source])
        ),
    }
  );
};

/**
 * What a devbox from before it looked at a skill it takes off gave to `npx skills remove`, now that `m`
 * chooses `chosen`: the names, or the repo, of each repo it dropped skills of.
 */
export const wordsOfOldDevbox = (m: FakeMachine, chosen: SkillRefs) => {
  const sources = sourcesOf(m);

  const { repos = {}, skills } = Option.getOrElse(
    Schema.decodeUnknownOption(Installed)(
      orNull(() => readFileSync(installedSkillsFile(m.home), "utf-8"))
    ),
    () => ({ repos: {}, skills: [] })
  );

  const had = normalizeRefs(
    skills.flatMap((word) => Result.getOrElse(refsOfWord(word), () => []))
  );

  const wordsOf = ({ refs, repo }: RepoRefs) => {
    if (refs.some(({ skill }) => skill !== null)) {
      return refs.flatMap(({ skill }) => skill ?? []);
    }

    const names = new Map(Object.entries(repos)).get(repo.toLowerCase());

    return names === undefined
      ? [repo]
      : [...(sources ?? [])].flatMap(([name, source]) =>
          source.toLowerCase() === repo.toLowerCase() &&
          (names.isAdding
            ? !names.before.includes(name)
            : names.added.includes(name))
            ? [name]
            : []
        );
  };

  return byRepo(normalizeRefs(had.filter((ref) => !covers(chosen, ref)))).map(
    (group) => ({ repo: group.repo, words: wordsOf(group) })
  );
};

/** The folders of `m` that such a devbox had `npx skills` delete, once it chooses `chosen`. */
export const clearedByOldDevbox = (m: FakeMachine, chosen: SkillRefs) => {
  const sources = sourcesOf(m);
  const dirs = CLEARED.map((dir) => path.join(m.home, dir, "skills"));

  const isHeld = (name: string) =>
    dirs.some((dir) => existsSync(path.join(dir, name, "SKILL.md")));

  if (sources === null) {
    return new Set<string>();
  }

  const names = wordsOfOldDevbox(m, chosen).flatMap(({ words }) =>
    words.flatMap((word) =>
      sources.has(word) || isHeld(word)
        ? [word]
        : [...sources].flatMap(([name, from]) => (from === word ? [name] : []))
    )
  );

  return new Set(
    names.flatMap((name) => dirs.map((dir) => path.join(dir, name)))
  );
};

/** What stands in the folders that `npx skills remove` clears names in. */
export const standingIn = (m: FakeMachine) =>
  CLEARED.flatMap((dir) => {
    const into = path.join(m.home, dir, "skills");

    return (orNull(() => readdirSync(into)) ?? []).map((name) =>
      path.join(into, name)
    );
  });
