import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import { MOST_SOURCE_CHARS } from "@devbox/machine/skills-list.ts";
import { Option, Predicate, Result, Schema } from "effect";

import { attempt } from "./skill-folders.ts";

const Lock = Schema.fromJsonString(
  Schema.Struct({
    skills: Schema.Record(
      Schema.String,
      Schema.Struct({
        source: Schema.String,
        sourceType: Schema.optional(Schema.String),
        skillFolderHash: Schema.optional(Schema.Unknown),
      })
    ),
  })
);

const NO_LOCK = JSON.stringify({ skills: {} });

const NO_REPO = new Set(["local", "node_modules"]);

const FOLDER = /[a-z0-9_](?:.*[a-z0-9_])?/u;

/** The name of the folder `npx skills` keeps a skill in that it calls `skill`. */
export const folderOf = (skill: string) =>
  FOLDER.exec(
    skill
      .toLowerCase()
      .normalize("NFC")
      .replaceAll(/[^a-z0-9._]+/gu, "-")
  )?.at(0) ?? "";

const LOGIN_IN_URL = /^(?<scheme>[a-z][a-z0-9+.-]*:\/\/)[^/]*@/u;

const repoOf = (source: string) =>
  source.toLowerCase().replace(LOGIN_IN_URL, "$<scheme>");

/** The folder that holds the lock of `npx skills`. */
export const lockDir = (home: string) => path.join(home, ".agents");

/** What the lock of `npx skills` says of a skill. */
export interface Locked {
  /** The repo it came from, in lower case, or null for one from a folder. */
  readonly repo: string | null;
  /** The source as the lock spells it. */
  readonly source: string;
  /** The hash of its text as it was added, for `isAsAdded`, or null where the lock has none. */
  readonly text: string | null;
}

/** The skills `npx skills` keeps track of, each by its own name. Null where the lock cannot be read. */
export const lockHere = (home: string) => {
  const file = path.join(lockDir(home), ".skill-lock.json");

  const text = Result.getOrElse(
    attempt(() => (statSync(file).isFile() ? readFileSync(file, "utf-8") : "")),
    (why) => (why === "gone" ? NO_LOCK : "")
  );

  return Option.match(Schema.decodeUnknownOption(Lock)(text), {
    onNone: () => null,
    onSome: ({ skills }) =>
      new Map(
        Object.entries(skills).map(
          ([name, { skillFolderHash, source, sourceType = "" }]) => [
            name,
            {
              source,
              repo:
                NO_REPO.has(sourceType) || source.length > MOST_SOURCE_CHARS
                  ? null
                  : repoOf(source),
              text:
                Predicate.isString(skillFolderHash) && skillFolderHash !== ""
                  ? skillFolderHash
                  : null,
            } satisfies Locked,
          ]
        )
      ),
  });
};

/** `lockHere` with the repo of each skill alone. */
export const lockedHere = (home: string) => {
  const locked = lockHere(home);

  return locked === null
    ? null
    : new Map([...locked].map(([name, { repo }]) => [name, repo]));
};

/** The names of the skills that came from `repo`. */
export const namesFrom = (
  locked: ReadonlyMap<string, string | null>,
  repo: string
) =>
  [...locked].flatMap(([name, source]) =>
    source === repo.toLowerCase() ? [name] : []
  );

/**
 * `lockedHere` by the name of a skill and by that of its folder. A name that is missing is one the lock
 * says nothing of, and null is one it says came from no repo.
 */
export const sourcesHere = (home: string) => {
  const locked = lockedHere(home);

  return locked === null
    ? null
    : new Map(
        [...locked].flatMap(([name, source]) =>
          [name, folderOf(name)].map((each) => [each, source] as const)
        )
      );
};
