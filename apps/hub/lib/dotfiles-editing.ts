import { carried, withFile, withList } from "@/lib/dotfiles-draft";
import type { Content, Edits, ListKey } from "@/lib/dotfiles-draft";
import { drafts } from "@/lib/dotfiles-store";

import type { DotFile } from "../../../packages/machine/src/dotfiles";

/** A set as a person changes it: what its version holds, what they changed, and the two as one. */
export interface Editing {
  readonly base: Content;
  /** Whether it takes a change at all, which devbox's own does not. */
  readonly canChange: boolean;
  readonly content: Content;
  /** What devbox's own set has, which a machine keeps wherever this one has no file. */
  readonly devbox: readonly DotFile[];
  readonly edits: Edits;
  /** The version it starts from, or null for a set the hub does not have yet. */
  readonly from: number | null;
  readonly id: string;
}

export const changeSet = (
  { from, id }: Editing,
  how: (edits: Edits) => Edits
) => {
  drafts.change(id, from, how);
};

export const changeFile = (
  editing: Editing,
  path: string,
  file: Omit<DotFile, "path"> | null
) => {
  changeSet(editing, (edits) => withFile(editing.base, edits, path, file));
};

export const changeList = (
  editing: Editing,
  key: ListKey,
  words: readonly string[]
) => {
  changeSet(editing, (edits) => withList(editing.base, edits, key, words));
};

export const fileAt = (files: readonly DotFile[], path: string) =>
  files.find((file) => file.path === path);

/** Writes `text` in the file at `path`, which keeps whether it is one to run. */
export const writeFile = (editing: Editing, path: string, text: string) => {
  changeFile(editing, path, {
    text,
    runs: fileAt(editing.content.files, path)?.runs ?? false,
  });
};

/**
 * Lets go of what `editing` changed once the hub has it as version `n` of the set `id`. What the
 * person changed since they saved is kept, on top of that version.
 */
export const letGo = (editing: Editing, id: string, n: number) => {
  const { base, content, edits, from } = editing;
  const draft = drafts.get(editing.id);

  if (draft !== null && draft.from !== from) {
    return;
  }

  drafts.set(editing.id, null);

  if (draft !== null && draft.edits !== edits) {
    drafts.set(id, { edits: carried(base, content, draft.edits), from: n });
  }
};
