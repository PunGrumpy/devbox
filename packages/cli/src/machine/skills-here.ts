import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import { claudeHomesBeside } from "@devbox/daemon/agents/here.ts";
import { inFrame } from "@devbox/daemon/fit.ts";
import type { SkillsReader } from "@devbox/daemon/skills.ts";
import { named, t3BaseDir } from "@devbox/daemon/t3-reader.ts";
import { MOST_ACCOUNTS } from "@devbox/machine/accounts.ts";
import { lastSetUp } from "@devbox/machine/config.ts";
import { exists, expandHome } from "@devbox/machine/paths.ts";
import {
  MOST_COPIES,
  MOST_DESCRIPTION_CHARS,
  MOST_SKILLS,
  MOST_SOURCE_CHARS,
  SKILLS_PAGE_BYTES,
} from "@devbox/machine/skills-list.ts";
import type {
  Broken,
  SkillRow,
  SkillsAsk,
  SkillsPage,
} from "@devbox/machine/skills-list.ts";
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
import { saidIn } from "./skill-says.ts";
import type { Said } from "./skill-says.ts";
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

const LOGIN_IN_URL = /^(?<scheme>[a-z][a-z0-9+.-]*:\/\/)[^/]*@/u;

const repoOf = (source: string) =>
  source.toLowerCase().replace(LOGIN_IN_URL, "$<scheme>");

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
          NO_REPO.has(sourceType) || source.length > MOST_SOURCE_CHARS
            ? []
            : [name, folderOf(name)].map(
                (each) => [each, repoOf(source)] as const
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

interface BrokenOne {
  readonly why: Broken;
  readonly accounts: Set<string>;
}

const breaking = () => {
  const broken = new Map<string, BrokenOne>();

  const add = (name: string, why: Broken, accounts: readonly string[]) => {
    const one = broken.get(name) ?? { why, accounts: new Set() };
    broken.set(name, one);

    for (const account of accounts) {
      one.accounts.add(account);
    }
  };

  return { add, broken };
};

const placesIn = (folders: readonly Folder[]) => {
  const places: Place[] = [];
  const { add, broken } = breaking();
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
      } else if (ends.failure === "gone") {
        add(name, "gone", accounts);
      } else {
        unread.add(name);
      }
    }
  }

  return { add, broken, places, unread };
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
  readonly copies: Map<string, Said | null>;
}

const skillsIn = (
  folders: readonly Folder[],
  before: ReadonlyMap<string, Held>
) =>
  Effect.gen(function* () {
    const { add, broken, places, unread } = placesIn(folders);
    const own = new Set(folders.map(({ dir }) => realOf(dir)));
    const held = new Map<string, Held>();
    const skills = new Map<string, Skill>();

    for (const [folder, some] of Map.groupBy(places, (each) => each.folder)) {
      yield* Effect.yieldNow;

      const now = heldIn(folder, before.get(folder));
      const name = nameOf(folder, some, own);
      const seenBy = some.flatMap(({ accounts }) => accounts);

      if (Result.isSuccess(now)) {
        held.set(folder, now.success);
      }

      if (Result.isSuccess(now) && now.success.broken === null) {
        const skill = skills.get(name) ?? {
          accounts: new Set(),
          copies: new Map(),
        };

        for (const account of seenBy) {
          skill.accounts.add(account);
        }

        skill.copies.set(now.success.hash, now.success.said);
        skills.set(name, skill);
      } else if (Result.isFailure(now) && now.failure === "unread") {
        unread.add(folder);
      } else {
        const why = Result.isSuccess(now) ? now.success.broken : null;
        add(name, why ?? "gone", seenBy);
      }
    }

    return {
      held,
      skills,
      unread,
      broken: [...broken].filter(([name]) => !skills.has(name)),
    };
  });

const REV_CHARS = 12;

const MOST_LIST_BYTES = 500_000;

interface Row {
  readonly name: string;
  readonly hashes: readonly string[];
  readonly source: string | null;
  readonly accounts: readonly string[];
  readonly broken: Broken | null;
  readonly said: Said | null;
}

interface Listed {
  readonly rows: readonly Row[];
  readonly unread: readonly string[];
  readonly accounts: readonly string[];
  readonly knowsSources: boolean;
}

const revOf = (list: Listed) =>
  createHash("sha256")
    .update(JSON.stringify(list))
    .digest("hex")
    .slice(0, REV_CHARS);

const SAYS_NOTHING = { description: null, isCut: false };

const skillOf = (
  { accounts: seeing, hashes, said, ...row }: Row,
  accounts: readonly string[],
  cutAt: number
) =>
  ({
    ...row,
    hashes: hashes.slice(0, MOST_COPIES),
    seenBy: accounts.flatMap((account, at) =>
      seeing.includes(account) ? [at] : []
    ),
    ...(said === null ? SAYS_NOTHING : saidIn(said, cutAt)),
  }) satisfies SkillRow;

const bytesOf = (skill: SkillRow) => inFrame(JSON.stringify(skill)) + 1;

const cutAtOf = ({ accounts: all, rows: every }: Listed) => {
  const accounts = all.slice(0, MOST_ACCOUNTS);
  const rows = every.slice(0, MOST_SKILLS);

  const fits = (cutAt: number) => {
    let bytes = 0;

    return rows.every((row) => {
      bytes += bytesOf(skillOf(row, accounts, cutAt));

      return bytes <= MOST_LIST_BYTES;
    });
  };

  let [fitting, over] = [0, MOST_DESCRIPTION_CHARS + 1];

  if (fits(MOST_DESCRIPTION_CHARS)) {
    return MOST_DESCRIPTION_CHARS;
  }

  while (over - fitting > 1) {
    const middle = Math.floor((fitting + over) / 2);

    if (fits(middle)) {
      fitting = middle;
    } else {
      over = middle;
    }
  }

  return fitting;
};

const pageOf = (
  { accounts: all, knowsSources, rows }: Listed,
  { cutAt, readAt, rev }: Pick<SkillsPage, "cutAt" | "readAt" | "rev">,
  from: number
) => {
  const accounts = all.slice(0, MOST_ACCOUNTS);
  const listed = rows.slice(0, MOST_SKILLS);

  const head = {
    rev,
    readAt,
    knowsSources,
    cutAt,
    accounts: accounts.map((account) => named(account) ?? ""),
    left: rows.length - listed.length,
  };

  const skills: SkillRow[] = [];

  let bytes = inFrame(
    JSON.stringify({ ...head, next: MOST_SKILLS, skills } satisfies SkillsPage)
  );

  for (const row of listed.slice(from)) {
    const skill = skillOf(row, accounts, cutAt);
    bytes += bytesOf(skill);

    if (bytes > SKILLS_PAGE_BYTES) {
      break;
    }

    skills.push(skill);
  }

  const next = from + skills.length;

  return {
    ...head,
    skills,
    next: next < listed.length ? next : null,
  } satisfies SkillsPage;
};

/**
 * Reads the skills of this machine: in `~/.agents/skills`, and in every Claude home that T3 Code has,
 * that Claude Code uses by itself, or that stands beside it as `~/.claude-<name>`. A skill is named
 * after its own folder, by the real path an entry ends at. It opens a file only when `stat` shows
 * that its skill changed since the read before. `now` counts and names nothing. `page` names them, and
 * reads the folders again for each page, so that a list never holds two states of the machine. Where a
 * list is too long for the hub to fetch and keep, every description in it gives way alike, and names never.
 */
export const newSkillsReader = () => {
  const oneAtATime = Semaphore.makeUnsafe(1);
  let last: ReadonlyMap<string, Held> = new Map();
  let cut = { rev: "", at: MOST_DESCRIPTION_CHARS };

  const readHere = (home: string) =>
    Effect.gen(function* () {
      const homes = yield* claudeHomesHere(home);
      const sources = sourcesHere(home);

      const { broken, held, skills, unread } = yield* skillsIn(
        foldersOf(home, homes),
        last
      );

      last = held;

      const rowOf = (
        name: string,
        accounts: ReadonlySet<string>,
        rest: Pick<Row, "broken" | "hashes" | "said">
      ) =>
        ({
          name,
          ...rest,
          source: sources?.get(name) ?? null,
          accounts: [...accounts].toSorted(),
        }) satisfies Row;

      const rows = [
        ...[...skills].map(([name, { accounts, copies }]) => {
          const hashes = [...copies.keys()].toSorted();

          return rowOf(name, accounts, {
            hashes,
            broken: null,
            said: copies.get(hashes[0] ?? "") ?? null,
          });
        }),
        ...broken.map(([name, { accounts, why }]) =>
          rowOf(name, accounts, { broken: why, hashes: [], said: null })
        ),
      ].toSorted((a, b) => (a.name < b.name ? -1 : 1));

      const list = {
        rows,
        accounts: homes.map(({ account }) => account).toSorted(),
        unread: [...unread].toSorted(),
        knowsSources: sources !== null,
      } satisfies Listed;

      return {
        list,
        rev: revOf(list),
        readAt: DateTime.formatIso(yield* DateTime.now),
      };
    }).pipe(Semaphore.withPermit(oneAtATime));

  const now = (home: string) =>
    Effect.map(
      readHere(home),
      ({ list: { accounts, knowsSources, rows, unread }, readAt, rev }) => {
        const good = rows.filter(({ broken }) => broken === null);

        const from = good.flatMap(({ source }) =>
          source === null ? [] : [source]
        );

        const unseen = accounts.flatMap((account) => {
          const missed = good.filter((row) => !row.accounts.includes(account));

          return missed.length === 0
            ? []
            : [[named(account) ?? "", missed.length] as const];
        });

        return {
          rev,
          readAt,
          count: good.length,
          unsourced: knowsSources ? good.length - from.length : null,
          repos: knowsSources ? new Set(from).size : null,
          broken: rows.length - good.length,
          unread: unread.length,
          unseen: Object.fromEntries(unseen),
          unlisted: 0,
        } satisfies SkillsHere;
      }
    );

  const page = (home: string, { from, rev: goesOn }: SkillsAsk) =>
    Effect.map(readHere(home), ({ list, readAt, rev }) => {
      if (goesOn !== null && goesOn !== rev) {
        return Option.none();
      }

      if (cut.rev !== rev) {
        cut = { rev, at: cutAtOf(list) };
      }

      return Option.some(pageOf(list, { readAt, rev, cutAt: cut.at }, from));
    });

  return { now, page } satisfies SkillsReader;
};
