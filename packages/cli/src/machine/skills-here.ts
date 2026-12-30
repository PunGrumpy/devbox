import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import { claudeHomesBeside } from "@devbox/daemon/agents/here.ts";
import type { SkillsReader } from "@devbox/daemon/skills.ts";
import { named, t3BaseDir } from "@devbox/daemon/t3-reader.ts";
import { lastSetUp } from "@devbox/machine/config.ts";
import { exists, expandHome } from "@devbox/machine/paths.ts";
import type { SkillsHere } from "@devbox/machine/vitals.ts";
import {
  DateTime,
  Effect,
  FileSystem,
  Option,
  Result,
  Schema,
  Semaphore,
} from "effect";

import { isFolder, realOf } from "../clean/folder.ts";
import { claudeHomes, defaultClaudeHome } from "./instructions.ts";
import { t3SettingsPath } from "./plan.ts";
import { attempt, entriesIn, heldIn } from "./skill-folders.ts";
import type { Held } from "./skill-folders.ts";
import { skillsDir } from "./skill-links.ts";
import { t3Reader } from "./t3-reader.ts";

const USUAL = "claudeAgent";

interface Home {
  readonly account: string;
  readonly dir: string;
}

const once = (homes: readonly Home[], also: readonly Home[]) => {
  const all = [...homes];

  for (const home of also) {
    if (!all.some(({ dir }) => realOf(dir) === realOf(home.dir))) {
      all.push(home);
    }
  }

  return all;
};

const claudeHomesHere = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const baseDir = yield* t3BaseDir(home);
    const setUp = yield* lastSetUp(home);

    const data = Option.match(setUp, {
      onNone: () => home,
      onSome: (each) => each.data,
    });

    const usual = defaultClaudeHome(data);

    const settings = yield* fs
      .readFileString(t3SettingsPath(baseDir))
      .pipe(Effect.option);

    const places = yield* t3Reader.places(baseDir);

    const inT3 = places.flatMap((place) =>
      place.driver !== "claudeAgent" ||
      (place.dir === null && place.home === "own")
        ? []
        : [
            {
              account: place.id,
              dir:
                place.dir === null
                  ? usual
                  : path.resolve(expandHome(place.dir, home)),
            },
          ]
    );

    const known = new Set(claudeHomes(settings, home, data).map(realOf));

    const beside = yield* Effect.filter(
      yield* claudeHomesBeside(home),
      ({ dir }) =>
        known.has(realOf(dir))
          ? Effect.succeed(false)
          : exists(path.join(dir, ".claude.json"))
    );

    return once(inT3, [{ account: USUAL, dir: usual }, ...beside]).filter(
      ({ dir }) => isFolder(realOf(dir))
    );
  });

const Lock = Schema.fromJsonString(
  Schema.Struct({
    skills: Schema.Record(
      Schema.String,
      Schema.Struct({
        source: Schema.String,
        sourceType: Schema.optional(Schema.String),
      })
    ),
  })
);

const NO_LOCK = JSON.stringify({ skills: {} });

const NO_REPO = new Set(["local", "node_modules"]);

const FOLDER = /[a-z0-9_](?:.*[a-z0-9_])?/u;

const folderOf = (skill: string) =>
  FOLDER.exec(
    skill
      .toLowerCase()
      .normalize("NFC")
      .replaceAll(/[^a-z0-9._]+/gu, "-")
  )?.at(0) ?? "";

const sourcesHere = (home: string) => {
  const file = path.join(home, ".agents", ".skill-lock.json");

  const text = Result.getOrElse(
    attempt(() => (statSync(file).isFile() ? readFileSync(file, "utf-8") : "")),
    (why) => (why === "gone" ? NO_LOCK : "")
  );

  return Option.match(Schema.decodeUnknownOption(Lock)(text), {
    onNone: () => null,
    onSome: ({ skills }) =>
      new Map(
        Object.entries(skills).flatMap(([name, { source, sourceType = "" }]) =>
          NO_REPO.has(sourceType)
            ? []
            : [name, folderOf(name)].map(
                (each) => [each, source.toLowerCase()] as const
              )
        )
      ),
  });
};

interface Folder {
  readonly dir: string;
  readonly accounts: readonly string[];
}

const foldersOf = (home: string, homes: readonly Home[]) => {
  const byFolder = Map.groupBy(homes, ({ dir }) => skillsDir(dir));

  return [
    { dir: path.join(home, ".agents", "skills"), accounts: [] },
    ...[...byFolder].map(([dir, some]) => ({
      dir,
      accounts: some.map(({ account }) => account),
    })),
  ] satisfies readonly Folder[];
};

interface Place {
  readonly folder: string;
  readonly name: string;
  readonly accounts: readonly string[];
}

const placesIn = (folders: readonly Folder[]) => {
  const places: Place[] = [];
  const gone = new Set<string>();
  const unread = new Set<string>();

  for (const { accounts, dir } of folders) {
    const entries = entriesIn(dir);

    if (Result.isFailure(entries)) {
      if (entries.failure === "unread") {
        unread.add(realOf(dir));
      }

      continue;
    }

    for (const { ends, name } of entries.success) {
      if (Result.isSuccess(ends)) {
        places.push({ accounts, name, folder: ends.success });
      } else {
        (ends.failure === "gone" ? gone : unread).add(name);
      }
    }
  }

  return { gone, places, unread };
};

const nameOf = (
  folder: string,
  places: readonly Place[],
  own: ReadonlySet<string>
) =>
  own.has(path.dirname(folder))
    ? path.basename(folder)
    : (places
        .map(({ name }) => name)
        .toSorted()
        .at(0) ?? "");

interface Skill {
  readonly accounts: Set<string>;
  readonly hashes: Set<string>;
}

const skillsIn = (
  folders: readonly Folder[],
  before: ReadonlyMap<string, Held>
) =>
  Effect.gen(function* () {
    const { gone, places, unread } = placesIn(folders);
    const own = new Set(folders.map(({ dir }) => realOf(dir)));
    const held = new Map<string, Held>();
    const skills = new Map<string, Skill>();
    const broken = new Set(gone);

    for (const [folder, some] of Map.groupBy(places, (each) => each.folder)) {
      yield* Effect.yieldNow;

      const now = heldIn(folder, before.get(folder));
      const name = nameOf(folder, some, own);

      if (Result.isSuccess(now)) {
        held.set(folder, now.success);
      }

      if (Result.isSuccess(now) && now.success.isSkill) {
        const skill = skills.get(name) ?? {
          accounts: new Set(),
          hashes: new Set(),
        };

        for (const account of some.flatMap(({ accounts }) => accounts)) {
          skill.accounts.add(account);
        }

        skill.hashes.add(now.success.hash);
        skills.set(name, skill);
      } else if (Result.isFailure(now) && now.failure === "unread") {
        unread.add(folder);
      } else {
        broken.add(name);
      }
    }

    return {
      held,
      skills,
      unread,
      broken: [...broken].filter((name) => !skills.has(name)).toSorted(),
    };
  });

const REV_CHARS = 12;

interface Row {
  readonly name: string;
  readonly hashes: readonly string[];
  readonly source: string | null;
  readonly accounts: readonly string[];
}

interface Listed {
  readonly rows: readonly Row[];
  readonly broken: readonly string[];
  readonly unread: readonly string[];
  readonly accounts: readonly string[];
  readonly knowsSources: boolean;
}

const revOf = (list: Listed) =>
  createHash("sha256")
    .update(JSON.stringify(list))
    .digest("hex")
    .slice(0, REV_CHARS);

/**
 * Reads the skills of this machine: in `~/.agents/skills`, and in every Claude home that T3 Code has,
 * that Claude Code uses by itself, or that stands beside it as `~/.claude-<name>`. A skill is named
 * after its own folder, by the real path an entry ends at. It opens a file only when `stat` shows
 * that its skill changed since the read before, and names nothing in what it gives.
 */
export const newSkillsReader = () => {
  const oneAtATime = Semaphore.makeUnsafe(1);
  let last: ReadonlyMap<string, Held> = new Map();

  const now = (home: string) =>
    Effect.gen(function* () {
      const homes = yield* claudeHomesHere(home);
      const sources = sourcesHere(home);

      const { broken, held, skills, unread } = yield* skillsIn(
        foldersOf(home, homes),
        last
      );

      last = held;

      const rows = [...skills]
        .toSorted(([a], [b]) => (a < b ? -1 : 1))
        .map(
          ([name, { accounts, hashes }]) =>
            ({
              name,
              hashes: [...hashes].toSorted(),
              source: sources?.get(name) ?? null,
              accounts: [...accounts].toSorted(),
            }) satisfies Row
        );

      const from = rows.flatMap(({ source }) =>
        source === null ? [] : [source]
      );

      const accounts = homes.map(({ account }) => account).toSorted();

      const unseen = accounts.flatMap((account) => {
        const missed = rows.filter((row) => !row.accounts.includes(account));

        return missed.length === 0
          ? []
          : [[named(account) ?? "", missed.length] as const];
      });

      return {
        rev: revOf({
          rows,
          broken,
          accounts,
          unread: [...unread].toSorted(),
          knowsSources: sources !== null,
        }),
        count: rows.length,
        unsourced: sources === null ? null : rows.length - from.length,
        repos: sources === null ? null : new Set(from).size,
        broken: broken.length,
        unread: unread.size,
        unseen: Object.fromEntries(unseen),
        unlisted: 0,
        readAt: DateTime.formatIso(yield* DateTime.now),
      } satisfies SkillsHere;
    }).pipe(Semaphore.withPermit(oneAtATime));

  return { now } satisfies SkillsReader;
};
