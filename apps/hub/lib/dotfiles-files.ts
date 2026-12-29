import type { VersionRow } from "@/lib/dotfiles";
import type { Content, Edits } from "@/lib/dotfiles-draft";

import { visible } from "../../../packages/machine/src/dotfiles";
import type { DotFile } from "../../../packages/machine/src/dotfiles";

const SAYS: ReadonlyMap<string, string> = new Map([
  [".config/git/ignore", "What Git never adds"],
  [".config/starship.toml", "The prompt"],
  [".config/starship/config.toml", "The prompt"],
  [".gitconfig", "Your name, and how Git works"],
  [".tmux.conf", "tmux"],
  [".zprofile", "A shell you sign in to"],
  [".zshenv", "Where programs are found"],
  [".zshrc", "Every shell you open"],
  ["AGENTS.md", "Rules for your agents"],
]);

/** What a file is for, where the page knows, or null. */
export const saysOf = (path: string) => SAYS.get(path) ?? null;

/** Where a file goes on a machine, as a person writes it. */
export const homePath = (path: string) =>
  path === "AGENTS.md" ? path : `~/${path}`;

const KB = 1024;
const LINES_UNTIL = 64 * KB;

/** How large a file is, in lines or, for a long one, in KB. */
export const sizeText = (text: string) => {
  if (text.length > LINES_UNTIL) {
    return `${Math.round(new Blob([text]).size / KB)} KB`;
  }

  const lines = text.split("\n").length - (text.endsWith("\n") ? 1 : 0);

  if (text === "") {
    return "Empty";
  }

  return `${lines} ${lines === 1 ? "line" : "lines"}`;
};

const STANDINGS = ["changed", "gone", "new", "same"] as const;

/** A file of a set as its list shows it. */
export interface FileRow {
  readonly file: DotFile;
  /** How it differs from the version the person started from. */
  readonly standing: (typeof STANDINGS)[number];
}

const standingIn = (base: Content, edits: Edits, path: string) => {
  if (!edits.files.has(path)) {
    return "same";
  }

  return base.files.some((file) => file.path === path) ? "changed" : "new";
};

/** The files of a set, with the ones a person took out and did not save, by their path. */
export const fileRows = (base: Content, content: Content, edits: Edits) =>
  [
    ...content.files.map(
      (file) =>
        ({
          file,
          standing: standingIn(base, edits, file.path),
        }) satisfies FileRow
    ),
    ...base.files.flatMap((file) =>
      edits.files.get(file.path) === null
        ? [{ file, standing: "gone" } satisfies FileRow]
        : []
    ),
  ].toSorted((a, b) => (a.file.path < b.file.path ? -1 : 1));

/** What a version says of itself, or that it says nothing. */
export const whatOf = ({ what }: Pick<VersionRow, "what">) =>
  what === "" ? "Nothing said" : visible(what);

/** What a version says of itself as one sentence, whether or not its author ended it. */
export const sentenceOf = (version: Pick<VersionRow, "what">) => {
  const said = whatOf(version);

  return /[.!?…]$/u.test(said) ? said : `${said}.`;
};

/** How many of `count` rows a list shows at first. One more alone shows too: a button for it takes its room. */
export const firstOf = (count: number, first: number) =>
  count > first + 1 ? first : count;
