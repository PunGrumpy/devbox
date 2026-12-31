import path from "node:path";

import { Effect, FileSystem, Option, Result, Schema } from "effect";

import { UsageError } from "./errors.ts";
import { Output } from "./output.ts";
import { exists } from "./paths.ts";
import {
  ALL_SKILLS,
  byRepo,
  covers,
  normalizeRefs,
  refsOfWord,
  refText,
  sameRef,
  uniqueRefs,
} from "./skill-refs.ts";
import type { RepoRefs, SkillRef, SkillRefs } from "./skill-refs.ts";
import { writeWhole } from "./write-whole.ts";

/** A repo `npx skills` adds from, and the skills in it. No skills adds every one, or for a repo `skills` cannot list, the one named after it. */
export interface SkillSource {
  readonly repo: string;
  readonly skills: readonly string[];
}

export const skillsAddArgs = (
  source: SkillSource,
  agents: readonly string[]
) => [
  "npx",
  "-y",
  "skills",
  "add",
  source.repo,
  ...(source.skills.length === 0 ? [] : ["--skill", ...source.skills]),
  "--global",
  "--yes",
  "--copy",
  "--agent",
  ...agents,
];

/** Takes skills off every agent `skills` put them on: each by name, or by `owner/name` every one the lock says came from that repo. */
export const skillsRemoveArgs = (words: readonly string[]) => [
  "npx",
  "-y",
  "skills",
  "remove",
  ...words,
  "--global",
  "--yes",
];

/** Whether a repo's refs are the whole of it. */
export const isWhole = (group: RepoRefs) =>
  group.refs.some((ref) => ref.skill === null);

/** What one `npx skills add` takes for a repo's refs: the repo by its GitHub URL, and the skills named, none for all of them. */
export const addSourceOf = (group: RepoRefs) =>
  ({
    repo: `https://github.com/${group.repo}.git`,
    skills: group.refs.flatMap((ref) =>
      ref.skill === null ? [] : [ref.skill]
    ),
  }) satisfies SkillSource;

/**
 * What one `npx skills remove` takes for a repo's refs: its skills by name. For the whole of it that
 * is `names`, or the repo itself where nothing says which skills devbox put there.
 */
export const removeWordsOf = (
  group: RepoRefs,
  names: Option.Option<readonly string[]> = Option.none()
) =>
  isWhole(group)
    ? Option.getOrElse(names, () => [group.repo])
    : group.refs.flatMap((ref) => (ref.skill === null ? [] : [ref.skill]));

/** What a machine that chose nothing gets. */
export const NO_SKILLS = normalizeRefs([]);

const SKILL_SOURCES = ["flag", "picked", "saved", "kept", "default"] as const;

export interface SkillChoice {
  readonly refs: SkillRefs;
  /** `kept` is a machine devbox put every skill on before they were a choice, which keeps them. */
  readonly from: (typeof SKILL_SOURCES)[number];
  /** What this machine chose before and not now. `--skills pick` offers these again. */
  readonly dropped: readonly SkillRef[];
}

/** A person made the choice, or the machine kept what it had, so it is saved. Choosing nothing is not. */
export const rememberedSkills = (choice: SkillChoice) =>
  choice.from === "flag" || choice.from === "picked" || choice.from === "kept";

const configFile = (data: string, name: string) =>
  path.join(data, ".config", "devbox", name);

/**
 * The choice and what this machine chose before and dropped, `{"skills": [...], "dropped": [...]}`,
 * each a ref as it is written. A file an older devbox saved has no `dropped` and old ids for refs.
 */
export const skillsFile = (data: string) => configFile(data, "skills.json");

export const skillsJson = (choice: Pick<SkillChoice, "refs" | "dropped">) =>
  `${JSON.stringify(
    {
      skills: choice.refs.map(refText),
      dropped: choice.dropped.map(refText),
    },
    null,
    2
  )}\n`;

/**
 * What devbox may have put on the machine and not taken off yet, as `{"skills": [...]}`. It is not
 * the choice: that changes before anything is removed, and this list loses a ref only once its
 * removal finished, so a removal that failed is still owed. For a whole repo, `repos` says which
 * skills devbox put there, as a `RepoNames`.
 */
export const installedSkillsFile = (data: string) =>
  configFile(data, "installed-skills.json");

/**
 * The stamp devbox wrote once it put the whole list from its author's dotfiles on a machine. It is
 * read only to tell such a machine apart, and `devbox up` deletes it once it has recorded the skills
 * as installed.
 */
export const oldSkillsStamp = (data: string) =>
  path.join(data, ".devbox-skills");

/**
 * Which agents `installSkills` added skills for, on its first line, then one ref per line for each
 * it added. The next run adds only what that does not name.
 */
export const skillsAddedFile = (data: string) =>
  configFile(data, "skills-added");

/** Which skills a press on the hub linked, and into which Claude homes. */
export const skillLinksFile = (data: string) =>
  configFile(data, "skill-links.json");

const ListsFile = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Unknown)
);

const Words = Schema.Array(Schema.String);

const refsOfWords = (words: readonly string[]) =>
  words.flatMap((word) => Result.getOrElse(refsOfWord(word), () => []));

const readRefsFile = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const text = yield* fs.readFileString(file).pipe(Effect.option);

    if (Option.isNone(text)) {
      return Option.none<{ skills: SkillRef[]; dropped: SkillRef[] }>();
    }

    const saved = Schema.decodeUnknownOption(ListsFile)(text.value);

    const listOf = (key: string) =>
      Option.flatMap(saved, (lists) =>
        Schema.decodeUnknownOption(Words)(lists[key])
      );

    const skills = listOf("skills");

    if (Option.isNone(skills)) {
      yield* out.warn(`${file} is not {"skills": [...]}, ignoring it`);

      return Option.none<{ skills: SkillRef[]; dropped: SkillRef[] }>();
    }

    const dropped = Option.getOrElse(listOf("dropped"), () => []);

    const bad = [...skills.value, ...dropped].filter((word) =>
      Result.isFailure(refsOfWord(word))
    );

    if (bad.length > 0) {
      yield* out.warn(
        `${file} names skills that are not owner/repo or owner/repo@skill, ignoring ${bad.join(", ")}`
      );
    }

    return Option.some({
      skills: refsOfWords(skills.value),
      dropped: refsOfWords(dropped),
    });
  });

/**
 * What this machine chose, and what it chose before and dropped. Each word saved is a ref or an id
 * devbox took before refs, which reads as the refs it meant. A word that is neither is left out
 * with a warning, and a file with no `skills` list counts as absent.
 */
export interface SavedSkills {
  readonly refs: SkillRefs;
  readonly dropped: readonly SkillRef[];
}

export const readSavedSkills = (data: string) =>
  Effect.map(
    readRefsFile(skillsFile(data)),
    Option.map(
      ({ skills, dropped }) =>
        ({
          refs: normalizeRefs(skills),
          dropped: uniqueRefs(dropped),
        }) satisfies SavedSkills
    )
  );

/** Whether devbox put every skill on this machine before they were a choice. */
export const hadEverySkill = (data: string) => exists(oldSkillsStamp(data));

const savedOrKept = (saved: Option.Option<SavedSkills>, hadAll: boolean) =>
  Option.match(saved, {
    onNone: () => (hadAll ? ALL_SKILLS : NO_SKILLS),
    onSome: ({ refs }) => refs,
  });

/** Saved, else every skill on a machine that had them all, else none. `serve` uses this; it never asks. */
export const currentSkills = (data: string) =>
  Effect.gen(function* () {
    const saved = yield* readSavedSkills(data);

    return savedOrKept(saved, yield* hadEverySkill(data));
  });

/**
 * The skills a machine had before this run, when devbox kept no list of what it installed: every
 * one on a machine that had them all, else the saved ones, else none.
 */
export const skillsBefore = (
  saved: Option.Option<SavedSkills>,
  hadAll: boolean
) => (hadAll ? ALL_SKILLS : savedOrKept(saved, false));

const EXAMPLE = "mattpocock/skills@grilling,vercel/turborepo";

const pickSkills = (offered: readonly SkillRef[], ticked: SkillRefs) =>
  Effect.gen(function* () {
    const out = yield* Output;

    if (offered.length === 0) {
      return yield* new UsageError({
        message:
          "--skills pick has nothing to offer: this machine has chosen no skill before",
        hint: `name them instead, owner/repo for every skill in a repo and owner/repo@skill for one, for example --skills ${EXAMPLE}. \`npx skills find <word>\` searches for skills`,
      });
    }

    const picked = yield* out
      .pick(
        "Which agent skills should this machine install?",
        offered.map((ref) => ({
          title: refText(ref),
          value: ref,
          selected: ticked.some((chosen) => sameRef(chosen, ref)),
        }))
      )
      .pipe(
        Effect.catchTag("NotATerminal", () =>
          Effect.fail(
            new UsageError({
              message: "--skills pick needs a terminal",
              hint: `name them instead, for example --skills ${EXAMPLE}`,
            })
          )
        )
      );

    return normalizeRefs(picked);
  });

/**
 * The flag wins, then the saved choice, then every skill on a machine that had them all, then none.
 * Only `--skills pick` asks, offering what this machine chose now or before, with what a run without
 * the flag would install ticked.
 */
export const chooseSkills = (
  flag: Option.Option<"pick" | SkillRefs>,
  saved: Option.Option<SavedSkills>,
  hadAll: boolean
) =>
  Effect.gen(function* () {
    const current = savedOrKept(saved, hadAll);

    const known = uniqueRefs([
      ...current,
      ...Option.match(saved, {
        onNone: () => [],
        onSome: ({ dropped }) => dropped,
      }),
    ]);

    const choice = (refs: SkillRefs, from: SkillChoice["from"]) =>
      ({
        refs,
        from,
        dropped: known.filter((ref) => !refs.some((r) => sameRef(r, ref))),
      }) satisfies SkillChoice;

    if (Option.isSome(flag)) {
      return flag.value === "pick"
        ? choice(yield* pickSkills(known, current), "picked")
        : choice(flag.value, "flag");
    }

    if (Option.isSome(saved)) {
      return choice(saved.value.refs, "saved");
    }

    return choice(current, hadAll ? "kept" : "default");
  });

/**
 * Which skills of a whole repo devbox put on the machine, by the names `npx skills` gives them. An
 * older devbox kept no such names, and what it wrote has none.
 */
export const RepoNames = Schema.Struct({
  /** What an install put there. */
  added: Schema.Array(Schema.String),
  /** What a person had from that repo before an install. */
  before: Schema.Array(Schema.String),
  /** Whether an install began that nothing says ended. */
  isAdding: Schema.Boolean,
});

export type RepoNames = typeof RepoNames.Type;

type NamesByRepo = ReadonlyMap<string, RepoNames>;

const NamesFile = Schema.fromJsonString(
  Schema.Struct({ repos: Schema.Record(Schema.String, RepoNames) })
);

const readRepoNames = (data: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(installedSkillsFile(data))
      .pipe(Effect.option);

    return Option.match(
      Option.flatMap(text, Schema.decodeUnknownOption(NamesFile)),
      {
        onNone: () => new Map<string, RepoNames>(),
        onSome: ({ repos }) => new Map(Object.entries(repos)),
      }
    );
  });

const inOrder = ({ added, before, isAdding }: RepoNames) => ({
  added: added.toSorted(),
  before: before.toSorted(),
  isAdding,
});

const writeInstalled = (data: string, refs: SkillRefs, names: NamesByRepo) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = installedSkillsFile(data);

    const repos = Object.fromEntries(
      refs.flatMap((ref) => {
        const key = ref.repo.toLowerCase();
        const known = names.get(key);

        return ref.skill === null && known !== undefined
          ? [[key, inOrder(known)]]
          : [];
      })
    );

    const list = { skills: refs.map(refText) };

    const content = `${JSON.stringify(
      Object.keys(repos).length === 0 ? list : { ...list, repos },
      null,
      2
    )}\n`;

    const current = yield* fs.readFileString(file).pipe(Effect.option);

    if (!Option.contains(current, content)) {
      yield* writeWhole(file, content);
    }
  });

interface Refs {
  readonly chosen: SkillRefs;
  /** What the machine had when devbox kept no list of it, the choice before this run. */
  readonly before: SkillRefs;
}

/** What `installedSkillsFile` names, else `before`. */
export const installedSkills = (data: string, before: SkillRefs) =>
  Effect.map(
    readRefsFile(installedSkillsFile(data)),
    Option.match({
      onNone: () => before,
      onSome: ({ skills }) => normalizeRefs(skills),
    })
  );

/** The names devbox keeps of the whole `repo`. None where it chose that before it kept any. */
export const repoNames = (data: string, repo: string) =>
  Effect.map(readRepoNames(data), (names) =>
    Option.fromUndefinedOr(names.get(repo.toLowerCase()))
  );

/** Keeps `names` for the whole `repo`, which `installedSkillsFile` lists. */
export const writeRepoNames = (data: string, repo: string, names: RepoNames) =>
  Effect.gen(function* () {
    const all = new Map(yield* readRepoNames(data));
    const refs = yield* installedSkills(data, NO_SKILLS);
    yield* writeInstalled(data, refs, all.set(repo.toLowerCase(), names));
  });

const putFrom = (had: SkillRefs, repo: string) =>
  had.flatMap((ref) =>
    ref.skill !== null && ref.repo.toLowerCase() === repo ? [ref.skill] : []
  );

/**
 * Adds the chosen refs to `installedSkillsFile`, before anything installs them. A whole repo that is
 * new there gets names from now on, and a skill chosen by its own name counts as put there by devbox.
 * A machine that takes over what `from` had there gets its names too.
 */
export const recordChosenSkills = (
  data: string,
  refs: Refs,
  from: string = data
) =>
  Effect.gen(function* () {
    const had = yield* installedSkills(data, refs.before);
    const names = new Map(yield* readRepoNames(data));
    const known = yield* readRepoNames(from);

    const elsewhere =
      from === data ? NO_SKILLS : yield* installedSkills(from, refs.before);

    const all = normalizeRefs([...had, ...elsewhere, ...refs.chosen]);

    for (const { repo, skill } of all) {
      const key = repo.toLowerCase();
      const whole = { repo, skill: null };

      const isHad = covers(had, whole);

      if (skill !== null || (isHad && names.has(key))) {
        continue;
      }

      const there = known.get(key);

      if (there !== undefined) {
        names.set(key, there);
      } else if (isHad || covers(elsewhere, whole)) {
        names.delete(key);
      } else {
        names.set(key, {
          added: putFrom(had, key),
          before: [],
          isAdding: false,
        });
      }
    }

    for (const [key, { added, ...rest }] of names) {
      const chosen = putFrom(refs.chosen, key);
      names.set(key, { ...rest, added: [...new Set([...added, ...chosen])] });
    }

    yield* writeInstalled(data, all, names);
  });

/**
 * Takes off what the machine has and no longer chooses, one `remove` per repo, and keeps count of
 * what is on it. A ref a chosen whole repo covers stays. `installedSkillsFile` names everything
 * chosen before anything is installed (`recordChosenSkills`), and loses a repo's refs only after
 * `remove` for them succeeded, so a run that stops halfway, or a removal that fails, leaves the
 * next run the same work. A removal that fails runs `failed` and the rest go on. Returns how many
 * things changed and the repos taken off.
 */
export const removeUnchosenSkills = <E, R>(
  data: string,
  refs: Refs,
  remove: (group: RepoRefs) => Effect.Effect<number, E, R>,
  failed: (group: RepoRefs, error: E) => Effect.Effect<void, never, Output>
) =>
  Effect.gen(function* () {
    const had = yield* installedSkills(data, refs.before);

    const dropped = normalizeRefs(
      had.filter((ref) => !covers(refs.chosen, ref))
    );

    let changes = 0;
    const stuck: SkillRef[] = [];
    const taken: RepoRefs[] = [];

    for (const group of byRepo(dropped)) {
      changes += yield* remove(group).pipe(
        Effect.tap(() => Effect.sync(() => taken.push(group))),
        Effect.catch((error) =>
          Effect.as(
            Effect.andThen(
              Effect.sync(() => stuck.push(...group.refs)),
              failed(group, error)
            ),
            0
          )
        )
      );
    }

    yield* writeInstalled(
      data,
      normalizeRefs([...refs.chosen, ...stuck]),
      yield* readRepoNames(data)
    );

    return { changes, taken };
  });

/** Why `npx skills` did not take a repo's skills off. It never fails `devbox up`; the next run tries again. */
export class SkillRemovalFailed extends Schema.TaggedError<SkillRemovalFailed>()(
  "SkillRemovalFailed",
  {
    message: Schema.String,
    hint: Schema.optional(Schema.String),
  }
) {}

const AGENTS_LINE = "agents ";

const refsOfOldLine = (line: string) => {
  const [source = "", ...skills] = line.split(" ");

  const repo = source
    .replace(/^https:\/\/github\.com\//u, "")
    .replace(/\.git$/u, "");

  return refsOfWords(skills.map((skill) => `${repo}@${skill}`));
};

/**
 * What `skillsAddedFile` says was added: for which agents, null when it says nothing, and which
 * refs. An older devbox wrote one line per catalog entry, its repo, shorthand or as a GitHub URL,
 * then the skills it added from it, and such a line reads as a ref per skill.
 */
export const readAddedSkills = (data: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const lines = Option.match(
      yield* fs.readFileString(skillsAddedFile(data)).pipe(Effect.option),
      { onNone: () => [], onSome: (text) => text.trim().split("\n") }
    );

    const [head = "", ...rest] = lines;

    return {
      agents: head.startsWith(AGENTS_LINE)
        ? head.slice(AGENTS_LINE.length)
        : null,
      refs: normalizeRefs(
        rest.flatMap((line) =>
          line.includes(" ") ? refsOfOldLine(line) : refsOfWords([line])
        )
      ),
    };
  });

const saveAdded = (data: string, agents: string, refs: readonly SkillRef[]) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = skillsAddedFile(data);

    yield* fs.makeDirectory(path.dirname(file), { recursive: true });
    yield* fs.writeFileString(
      file,
      [AGENTS_LINE + agents, ...refs.map(refText), ""].join("\n")
    );
  });

/** Records that `refs` were added for `agents`, and nothing else. */
export const writeAddedSkills = (
  data: string,
  agents: string,
  refs: readonly SkillRef[]
) => saveAdded(data, agents, refs).pipe(Effect.ignore);

/**
 * Takes what `refs` cover out of `skillsAddedFile`. Run it before they come off the machine, and
 * leave them on when it fails: a file that still named them would keep them from going back on.
 */
export const forgetAddedSkills = (data: string, refs: readonly SkillRef[]) =>
  Effect.gen(function* () {
    const added = yield* readAddedSkills(data);
    const left = added.refs.filter((ref) => !covers(refs, ref));

    if (added.agents !== null && left.length < added.refs.length) {
      yield* saveAdded(data, added.agents, left);
    }
  });

/** The skills of `npx skills`, each with the repo it came from, or null where they cannot be read. */
type Locked = ReadonlyMap<string, string | null> | null;

const othersOf = (
  repo: string,
  isNamed: (skill: string) => boolean,
  locked: Locked,
  names: RepoNames | undefined
) => {
  const from =
    locked === null
      ? null
      : [...locked].flatMap(([name, source]) =>
          source === repo.toLowerCase() ? [name] : []
        );

  const put =
    names === undefined || names.isAdding
      ? (from ?? []).filter((name) => names?.before.includes(name) !== true)
      : names.added;

  if (![...put, ...(from ?? [])].some(isNamed)) {
    return Option.none();
  }

  const others = put
    .filter((name) => !isNamed(name) && from?.includes(name) !== false)
    .map((skill) => ({ repo, skill }) satisfies SkillRef);

  return others.every((ref) => Result.isSuccess(refsOfWord(refText(ref))))
    ? Option.some(others)
    : Option.none();
};

/**
 * Takes the skill `isNamed` finds out of what this machine chose and what devbox put on it, so that no
 * `devbox up` adds it again. A whole repo becomes its other skills by name, but stays whole where
 * nothing says which those are. `first` runs before anything is written, with what stays added.
 */
export const chooseWithout = <A, E, R>(
  data: string,
  isNamed: (skill: string) => boolean,
  locked: Locked,
  first: (added: SkillRefs) => Effect.Effect<A, E, R>
) =>
  Effect.gen(function* () {
    const saved = yield* readSavedSkills(data);
    const hadAll = yield* hadEverySkill(data);
    const names = yield* readRepoNames(data);
    const chosen = savedOrKept(saved, hadAll);
    const installed = yield* installedSkills(data, skillsBefore(saved, hadAll));
    const added = yield* readAddedSkills(data);

    const without = (refs: SkillRefs) => {
      const left = refs.flatMap((ref) => {
        if (ref.skill !== null) {
          return isNamed(ref.skill) ? [] : [ref];
        }

        return Option.getOrElse(
          othersOf(
            ref.repo,
            isNamed,
            locked,
            names.get(ref.repo.toLowerCase())
          ),
          () => [ref]
        );
      });

      const isSame =
        left.length === refs.length &&
        left.every((ref, at) => ref === refs[at]);

      return isSame ? null : normalizeRefs(left);
    };

    const [nowChosen, nowInstalled, nowAdded] = [
      without(chosen),
      without(installed),
      without(added.refs),
    ];

    yield* first(nowAdded ?? added.refs);

    if (nowChosen !== null) {
      const gone = chosen.filter((ref) => !covers(nowChosen, ref));

      yield* writeWhole(
        skillsFile(data),
        skillsJson({
          refs: nowChosen,
          dropped: uniqueRefs([
            ...Option.match(saved, {
              onNone: () => [],
              onSome: ({ dropped }) => dropped,
            }),
            ...gone,
          ]),
        })
      );
    }

    if (nowAdded !== null && added.agents !== null) {
      yield* saveAdded(data, added.agents, nowAdded);
    }

    if (nowInstalled !== null) {
      yield* writeInstalled(data, nowInstalled, names);
    }
  });
