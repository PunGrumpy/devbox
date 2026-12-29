import type { Content, ListKey, NameOf } from "@/lib/dotfiles-draft";
import { entryName } from "@/lib/market-ids";
import type { EntryId } from "@/lib/market-ids";
import { AGENTS, TOOLS } from "@/lib/recipe";
import { refWords, skillRefOf } from "@/lib/skills";

import { visible } from "../../../packages/machine/src/dotfiles";
import type { DotFile } from "../../../packages/machine/src/dotfiles";

/** A file that two versions do not have alike. One of the two may not have it at all. */
export interface FileChange {
  readonly now: DotFile | null;
  readonly path: string;
  readonly was: DotFile | null;
}

const byPath = (files: readonly DotFile[]) =>
  new Map(files.map((file) => [file.path, file]));

/** The files that are not alike in `was` and `now`, by their path. */
export const fileChanges = (was: Content, now: Content) => {
  const [before, after] = [byPath(was.files), byPath(now.files)];

  return [...new Set([...before.keys(), ...after.keys()])]
    .toSorted()
    .flatMap((path) => {
      const change = {
        path,
        now: after.get(path) ?? null,
        was: before.get(path) ?? null,
      } satisfies FileChange;

      return change.was?.text === change.now?.text &&
        change.was?.runs === change.now?.runs
        ? []
        : [change];
    });
};

/** A word that one version has in a list and the other has not. */
export interface ListChange {
  readonly isNew: boolean;
  readonly kind: "Agent" | "Skill" | "Tool";
  readonly name: string;
}

const KINDS = {
  agents: "Agent",
  skills: "Skill",
  tools: "Tool",
} as const satisfies Record<ListKey, ListChange["kind"]>;

const LIST_KEYS = ["agents", "tools", "skills"] as const satisfies ListKey[];

const NAMED: ReadonlyMap<string, EntryId> = new Map(
  [...AGENTS, ...TOOLS].map(({ id }) => [id, id])
);

/** What the page calls a word of a list. */
export const nameOf: NameOf = (key, word) => {
  if (key === "skills") {
    const ref = skillRefOf(word);

    return ref === null ? visible(word) : refWords(ref);
  }

  const id = NAMED.get(word);

  return id === undefined ? visible(word) : entryName(id);
};

/** What the lists of `now` have and those of `was` have not, and the other way round. */
export const listChanges = (was: Content, now: Content) =>
  LIST_KEYS.flatMap((key) => {
    const [before, after] = [new Set(was[key]), new Set(now[key])];

    const change = (word: string, isNew: boolean) =>
      ({
        isNew,
        kind: KINDS[key],
        name: nameOf(key, word),
      }) satisfies ListChange;

    return [
      ...now[key].flatMap((word) =>
        before.has(word) ? [] : [change(word, true)]
      ),
      ...was[key].flatMap((word) =>
        after.has(word) ? [] : [change(word, false)]
      ),
    ];
  });
