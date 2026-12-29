/** What a piece of a line is, for its color. */
export type CodeKind = "head" | "note" | "plain" | "text" | "word";

export interface CodeToken {
  readonly at: number;
  readonly kind: CodeKind;
  readonly says: string;
}

const LONG_LINE = 2000;

const STRING = String.raw`(?<text>'[^']*'|"(?:\\.|[^"\\])*")`;
const NOTE = String.raw`(?<note>(?:^|(?<=\s))#.*$)`;
const HEAD = String.raw`(?<head>^\s*\[[^\]]+\]\s*$)`;

const WORD =
  "(?<word>\\b(?:alias|autoload|bindkey|case|do|done|elif|else|esac|eval|export|false|fi|for|if|in|return|set|setopt|source|then|true|typeset|unset|while|zle|zstyle)\\b)";

const SHELL = new RegExp(`${NOTE}|${STRING}|${WORD}`, "gu");
const SETTINGS = new RegExp(`${NOTE}|${STRING}|${HEAD}`, "gu");

const isShell = (path: string) =>
  /(?:^|\/)\.?(?:zshenv|zprofile|zshrc|zlogin|bashrc|bash_profile|profile)$|\.(?:zsh|sh|bash)$|^\.local\/bin\//u.test(
    path
  );

const isSettings = (path: string) =>
  /\.(?:toml|conf|ini)$|(?:^|\/)\.?gitconfig$|(?:^|\/)git\/config$/u.test(path);

const looksOf = (path: string) => {
  if (isShell(path)) {
    return SHELL;
  }

  return isSettings(path) ? SETTINGS : null;
};

const KINDS = ["note", "text", "head", "word"] as const;

/** The pieces of one line of the file at `path`. A very long one, and a kind of file it does not know, is one piece. */
export const tokensOf = (path: string, line: string) => {
  const looks = line.length > LONG_LINE ? null : looksOf(path);

  if (looks === null) {
    return [{ at: 0, kind: "plain", says: line }] satisfies CodeToken[];
  }

  const tokens: CodeToken[] = [];
  let at = 0;

  for (const { 0: says, groups, index } of line.matchAll(looks)) {
    if (index > at) {
      tokens.push({ at, kind: "plain", says: line.slice(at, index) });
    }

    tokens.push({
      says,
      at: index,
      kind: KINDS.find((kind) => groups?.[kind] !== undefined) ?? "plain",
    });
    at = index + says.length;
  }

  return [
    ...tokens,
    { at, kind: "plain", says: line.slice(at) },
  ] satisfies CodeToken[];
};
