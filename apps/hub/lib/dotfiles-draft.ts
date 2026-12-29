import { aliasesIn } from "@/lib/aliases";
import type { Whole } from "@/lib/dotfiles";

import { secretsIn, visible } from "../../../packages/machine/src/dotfiles";
import type {
  DotFile,
  DotLists,
  DotSet,
} from "../../../packages/machine/src/dotfiles";

/** What a set is, whichever version: its name, its files and its lists. */
export interface Content extends DotSet {
  readonly name: string;
}

export type ListKey = keyof DotLists;

const LIST_KEYS = [
  "agents",
  "tools",
  "skills",
] as const satisfies readonly ListKey[];

/** A set with nothing in it, which one that is not saved yet starts from. */
export const NOTHING: Content = {
  agents: [],
  files: [],
  name: "",
  skills: [],
  tools: [],
};

/**
 * What a person changed and did not save, apart from the version it is about, so a newer version
 * can take that one's place under it. A part they left alone is null, and a file they took out is
 * null under its path.
 */
export interface Edits extends Readonly<
  Record<ListKey, readonly string[] | null>
> {
  readonly files: ReadonlyMap<string, Omit<DotFile, "path"> | null>;
  /** The lines of each file that they said are no secret. */
  readonly fine: ReadonlyMap<string, readonly string[]>;
  readonly name: string | null;
  /** What they wrote that changed, or null while the page says it. */
  readonly what: string | null;
}

export const NO_EDITS: Edits = {
  agents: null,
  files: new Map(),
  fine: new Map(),
  name: null,
  skills: null,
  tools: null,
  what: null,
};

const fileAt = ({ files }: Pick<DotSet, "files">, path: string) =>
  files.find((file) => file.path === path);

const isSameFile = (
  a: Omit<DotFile, "path"> | undefined,
  b: Omit<DotFile, "path"> | null
) => a?.text === b?.text && a?.runs === b?.runs;

const without = (words: readonly string[], others: readonly string[]) => {
  const left = new Set(others);

  return words.filter((word) => !left.has(word));
};

const isSameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && without(a, b).length === 0;

const byPath = (a: DotFile, b: DotFile) => (a.path < b.path ? -1 : 1);

/** `base` with `edits` on it. */
export const applied = (base: Content, edits: Edits) => {
  const files =
    edits.files.size === 0
      ? base.files
      : [
          ...base.files.filter(({ path }) => !edits.files.has(path)),
          ...[...edits.files].flatMap(([path, file]) =>
            file === null ? [] : [{ path, ...file } satisfies DotFile]
          ),
        ].toSorted(byPath);

  return {
    files,
    agents: edits.agents ?? base.agents,
    name: edits.name ?? base.name,
    skills: edits.skills ?? base.skills,
    tools: edits.tools ?? base.tools,
  } satisfies Content;
};

/** How many things of the set are not as its version has them. */
export const editCount = ({ files, name, ...lists }: Edits) =>
  files.size +
  LIST_KEYS.filter((key) => lists[key] !== null).length +
  (name === null ? 0 : 1);

export const isEdited = (edits: Edits) => editCount(edits) > 0;

const withEntry = <Value>(
  map: ReadonlyMap<string, Value>,
  key: string,
  value: Value
) => new Map([...map, [key, value]]);

const withoutEntry = <Value>(map: ReadonlyMap<string, Value>, key: string) =>
  new Map([...map].filter(([each]) => each !== key));

/** `edits` with the file at `path` as `file` has it, or taken out for null. */
export const withFile = (
  base: Content,
  edits: Edits,
  path: string,
  file: Omit<DotFile, "path"> | null
) =>
  ({
    ...edits,
    files: isSameFile(fileAt(base, path), file)
      ? withoutEntry(edits.files, path)
      : withEntry(edits.files, path, file),
  }) satisfies Edits;

export const withList = (
  base: Content,
  edits: Edits,
  key: ListKey,
  words: readonly string[]
) =>
  ({
    ...edits,
    [key]: isSameList(base[key], words) ? null : words,
  }) satisfies Edits;

export const withName = (base: Content, edits: Edits, name: string) =>
  ({ ...edits, name: base.name === name ? null : name }) satisfies Edits;

export const withWhat = (edits: Edits, what: string | null) =>
  ({ ...edits, what }) satisfies Edits;

/** `edits` with the word of the person that `line` of the file at `path` holds no secret. */
export const saidFine = (edits: Edits, path: string, line: string) =>
  ({
    ...edits,
    fine: withEntry(edits.fine, path, [
      ...(edits.fine.get(path) ?? []).filter((each) => each !== line),
      line,
    ]),
  }) satisfies Edits;

const mergedList = (
  was: readonly string[],
  now: readonly string[],
  mine: readonly string[] | null
) => {
  if (mine === null) {
    return null;
  }

  const gone = without(was, mine);

  const merged = [...without(now, gone), ...without(mine, [...now, ...was])];

  return isSameList(now, merged) ? null : merged;
};

/**
 * `edits` that were made on `was`, for `now`, which somebody else saved since. A file only they
 * changed is theirs, and a list has what each of the two added and took off. A file both changed
 * stays as this person has it, and `both` names it, since only they can tell which one is right.
 */
export const rebased = (was: Content, now: Content, edits: Edits) => {
  const files = [...edits.files].filter(
    ([path, file]) => !isSameFile(fileAt(now, path), file)
  );

  return {
    both: files.flatMap(([path]) =>
      isSameFile(fileAt(was, path), fileAt(now, path) ?? null) ? [] : [path]
    ),
    edits: {
      agents: mergedList(was.agents, now.agents, edits.agents),
      files: new Map(files),
      fine: edits.fine,
      name: edits.name === now.name ? null : edits.name,
      skills: mergedList(was.skills, now.skills, edits.skills),
      tools: mergedList(was.tools, now.tools, edits.tools),
      what: edits.what,
    } satisfies Edits,
  };
};

/**
 * The edits that make of `now` what `edits` makes of `was`. A person may go on while their save is on
 * its way, and what they did since then stays, on top of what was saved.
 */
export const carried = (was: Content, now: Content, edits: Edits) => {
  const want = applied(was, edits);

  const paths = new Set([...now.files, ...want.files].map(({ path }) => path));

  let moved: Edits = { ...NO_EDITS, fine: edits.fine };

  for (const path of paths) {
    const file = fileAt(want, path);

    moved = withFile(
      now,
      moved,
      path,
      file === undefined ? null : { runs: file.runs, text: file.text }
    );
  }

  for (const key of LIST_KEYS) {
    moved = withList(now, moved, key, want[key]);
  }

  return withName(now, moved, want.name);
};

const FILE_SAYS = new Map([
  [".config/starship.toml", "changed the prompt"],
  [".config/starship/config.toml", "changed the prompt"],
  ["AGENTS.md", "changed the rules for agents"],
]);

const MOST_NAMED = 3;
const MAX_WHAT = 200;

const listed = (words: readonly string[]) =>
  words.length > MOST_NAMED
    ? `${words.slice(0, MOST_NAMED - 1).join(", ")} and ${words.length - MOST_NAMED + 1} more`
    : words.join(", ").replace(/, (?<last>[^,]*)$/u, " and $<last>");

const said = (words: readonly string[], one: string, many: string) =>
  words.length === 0
    ? []
    : [`${words.length === 1 ? one : many} ${listed(words)}`];

const aliasSays = (was: string, now: string) => {
  const [before, after] = [was, now].map(
    (text) =>
      new Map(aliasesIn(text).map(({ name, runs }) => [name, runs] as const))
  );

  if (before === undefined || after === undefined) {
    return [];
  }

  const added = [...after.keys()].filter((name) => !before.has(name));
  const gone = [...before.keys()].filter((name) => !after.has(name));

  const other = [...after].flatMap(([name, runs]) =>
    before.has(name) && before.get(name) !== runs ? [name] : []
  );

  return [
    ...said(added, "new short command", "new short commands"),
    ...said(other, "changed the short command", "changed the short commands"),
    ...said(gone, "took out the short command", "took out the short commands"),
  ];
};

const besidesAliases = (text: string) => {
  const lines = new Set(aliasesIn(text).map(({ line }) => line));

  return text
    .split("\n")
    .filter((_, index) => !lines.has(index))
    .join("\n");
};

const fileSays = (was: DotFile | undefined, now: DotFile) => {
  if (was === undefined) {
    return [`added ${now.path}`];
  }

  if (now.path === ".zshrc") {
    const short = aliasSays(was.text, now.text);

    if (
      short.length > 0 &&
      besidesAliases(was.text) === besidesAliases(now.text)
    ) {
      return short;
    }
  }

  return [FILE_SAYS.get(now.path) ?? `changed ${now.path}`];
};

const filesSay = (was: Content, now: Content) => {
  const before = new Map(was.files.map((file) => [file.path, file]));
  const after = new Set(now.files.map(({ path }) => path));

  const changed = now.files.filter(
    (file) => !isSameFile(before.get(file.path), file)
  );

  const gone = was.files.flatMap(({ path }) => (after.has(path) ? [] : [path]));

  if (changed.length + gone.length > MOST_NAMED) {
    return [`changed ${changed.length + gone.length} files`];
  }

  return [
    ...changed.flatMap((file) => fileSays(before.get(file.path), file)),
    ...(gone.length === 0 ? [] : [`took out ${listed(gone)}`]),
  ];
};

/** What the person is told a list's word is, such as `review-ui` of `owner/repo@review-ui`. */
export type NameOf = (key: ListKey, word: string) => string;

const listsSay = (was: Content, now: Content, nameOf: NameOf) => {
  const named = (from: Content, to: Content) =>
    LIST_KEYS.flatMap((key) =>
      without(to[key], from[key]).map((word) => nameOf(key, word))
    );

  const [added, gone] = [named(was, now), named(now, was)];

  return [
    ...(added.length === 0 ? [] : [`added ${listed(added)}`]),
    ...(gone.length === 0 ? [] : [`took off ${listed(gone)}`]),
  ];
};

const capped = (text: string) => {
  const letters = text.match(/./gsu) ?? [];

  return letters.length > MAX_WHAT
    ? `${letters.slice(0, MAX_WHAT - 1).join("")}…`
    : text;
};

const capital = (text: string) =>
  text.slice(0, 1).toUpperCase() + text.slice(1);

/** What changed from `was` to `now`, in one line that a version can carry. It is empty where nothing did. */
export const proposeWhat = (was: Content, now: Content, nameOf: NameOf) =>
  capped(
    visible(
      capital(
        [
          ...filesSay(was, now),
          ...listsSay(was, now, nameOf),
          ...(was.name === now.name ? [] : [`renamed to ${now.name}`]),
        ].join(", ")
      )
    )
  );

/** A line that looks like a secret and that nobody said is none. */
export interface Asked {
  readonly kind: string;
  readonly line: number;
  readonly path: string;
  /** Whether it has the shape of a key, which stops a save whatever the person says. */
  readonly sure: boolean;
}

const lineOf = (text: string, line: number) => text.split("\n")[line - 1] ?? "";

const secretsOf = (path: string, text: string, was: Content) =>
  secretsIn(text, fileAt(was, path)?.text).map((secret) => ({
    ...secret,
    path,
    says: lineOf(text, secret.line),
  }));

const isFine = (edits: Edits, path: string, line: string) =>
  new Set(edits.fine.get(path)).has(line);

const everySecret = (was: Content, edits: Edits) =>
  [...edits.files].flatMap(([path, file]) =>
    file === null ? [] : secretsOf(path, file.text, was)
  );

/** The lines of what `edits` changed that still look like a secret. */
export const secretsAsked = (was: Content, edits: Edits) =>
  everySecret(was, edits).flatMap(({ says, ...secret }) =>
    !secret.sure && isFine(edits, secret.path, says)
      ? []
      : [secret satisfies Asked]
  );

/** The lines a save says are no secret, by the word of the person. */
export const secretsFine = (was: Content, edits: Edits) =>
  everySecret(was, edits).flatMap(({ line, path, says, sure }) =>
    !sure && isFine(edits, path, says) ? [{ line, path }] : []
  );

export const contentOf = ({ agents, files, name, skills, tools }: Whole) =>
  ({ agents, files, name, skills, tools }) satisfies Content;
