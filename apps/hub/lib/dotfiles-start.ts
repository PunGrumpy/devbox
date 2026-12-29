import type { SetRow } from "@/lib/dotfiles";
import { NO_EDITS } from "@/lib/dotfiles-draft";
import type { Content } from "@/lib/dotfiles-draft";
import { NEW_SET } from "@/lib/dotfiles-kept";
import type { Drafts } from "@/lib/dotfiles-kept";

import {
  isSameName,
  MAX_FILE_BYTES,
  textTrouble,
} from "../../../packages/machine/src/dotfiles";
import type { DotFile } from "../../../packages/machine/src/dotfiles";

const FIRST_NAME = "My dotfiles";

/** A name for a new set that no set has yet. */
export const freeName = (
  sets: readonly Pick<SetRow, "name">[],
  first = FIRST_NAME
) => {
  const isTaken = (name: string) =>
    sets.some((set) => isSameName(set.name, name));

  const names = [first, ...sets.map((_, index) => `${first} ${index + 2}`)];

  return names.find((name) => !isTaken(name)) ?? first;
};

/** Starts a set the hub does not have yet, with `content` in it. */
export const startSet = (
  drafts: Drafts,
  { agents, files, name, skills, tools }: Content,
  what: string | null
) => {
  drafts.set(NEW_SET, {
    from: null,
    edits: {
      ...NO_EDITS,
      name,
      what,
      agents: agents.length === 0 ? null : agents,
      files: new Map(
        files.map(({ path, runs, text }) => [path, { runs, text }])
      ),
      skills: skills.length === 0 ? null : skills,
      tools: tools.length === 0 ? null : tools,
    },
  });
};

const PLACES: ReadonlyMap<string, string> = new Map([
  ["agents.md", "AGENTS.md"],
  ["bashrc", ".bashrc"],
  ["claude.md", "AGENTS.md"],
  ["gitconfig", ".gitconfig"],
  ["starship.toml", ".config/starship.toml"],
  ["tmux.conf", ".tmux.conf"],
  ["vimrc", ".vimrc"],
  ["zprofile", ".zprofile"],
  ["zshenv", ".zshenv"],
  ["zshrc", ".zshrc"],
]);

/** Where a file called `name` most likely goes under home, for a person to say yes to. */
export const placeOf = (name: string) =>
  PLACES.get(name.toLowerCase()) ??
  (name.startsWith(".") ? name : `.config/${name}`);

/** A file a person chose or dropped, before they said where it goes. */
export interface Dropped extends DotFile {
  /** What it is called where it came from. */
  readonly name: string;
  /** Why no set may hold it, or null. */
  readonly why: string | null;
}

type Chosen = Pick<File, "arrayBuffer" | "name" | "size">;

const textIn = async (file: Chosen) => {
  try {
    const bytes = await file.arrayBuffer();

    try {
      const text = new TextDecoder("utf-8", {
        fatal: true,
        ignoreBOM: true,
      }).decode(bytes);

      return { text, why: textTrouble(text) };
    } catch {
      return { text: "", why: "it is not text" };
    }
  } catch {
    return {
      text: "",
      why: "the browser could not read it. Choose files, and no folder",
    };
  }
};

/** What `files` say and where each most likely goes. One too large for a set is not read. */
export const readDropped = async (files: readonly Chosen[]) =>
  await Promise.all(
    files.map(async (file) => {
      const { text, why } =
        file.size > MAX_FILE_BYTES
          ? { text: "", why: "it is over 256 KB" }
          : await textIn(file);

      return {
        text,
        why,
        name: file.name,
        path: placeOf(file.name),
        runs: text.startsWith("#!"),
      } satisfies Dropped;
    })
  );
