/** A short command in a `.zshrc`, and which line it is on, counted from 0. */
export interface Alias {
  readonly line: number;
  readonly name: string;
  readonly runs: string;
}

const NAME = /^[\w.:@%][\w.:@%+-]*$/u;

const STARTS = /^[ \t]*alias[ \t]+(?<name>[^\s=]+)=/u;

const VALUES = [
  /'[^']*(?:'\\''[^']*)*'/uy,
  /"[^"\\$`!]*"/uy,
  /[\w./:@%+,-]+/uy,
] as const;

const ENDS = /^(?:[ \t]+#.*|[ \t]*)\r?$/u;

const HIDDEN = /[\p{Cc}\p{Zl}\p{Zp}]/u;

/** What git and `ls` do most, for a set with next to no short commands. */
export const ALIAS_IDEAS = [
  { name: "gs", runs: "git status -sb" },
  { name: "gd", runs: "git diff" },
  { name: "gl", runs: "git log --oneline -20" },
  { name: "ll", runs: "ls -lah" },
] as const;

const QUOTE = String.raw`'\''`;

const quoted = (runs: string) => `'${runs.replaceAll("'", QUOTE)}'`;

const plain = (value: string) => {
  if (value.startsWith("'")) {
    return value.slice(1, -1).replaceAll(QUOTE, "'");
  }

  return value.startsWith('"') ? value.slice(1, -1) : value;
};

const valueAt = (says: string, at: number) => {
  for (const looks of VALUES) {
    looks.lastIndex = at;
    const value = looks.exec(says)?.[0];

    if (value !== undefined && ENDS.test(says.slice(at + value.length))) {
      return value;
    }
  }

  return null;
};

const aliasOn = (says: string) => {
  const starts = STARTS.exec(says);
  const name = starts?.groups?.name ?? "";
  const from = starts?.[0].length ?? 0;
  const value = NAME.test(name) ? valueAt(says, from) : null;

  return value === null ? null : { from, name, value };
};

/**
 * The short commands of a `.zshrc`, one for each line that is nothing else. A line that a control could
 * not write back as it was, such as one with two of them, is left out.
 */
export const aliasesIn = (text: string) =>
  text.split("\n").flatMap((says, line) => {
    const on = aliasOn(says);

    return on === null
      ? []
      : [{ line, name: on.name, runs: plain(on.value) } satisfies Alias];
  });

/** Why a short command may not be called `name`, or null where it may. */
export const aliasNameTrouble = (name: string) =>
  NAME.test(name)
    ? null
    : "A short command is letters, numbers and . _ - : @ % +, with no space.";

/** Why a short command may not run `runs`, or null where it may. */
export const aliasRunsTrouble = (runs: string) =>
  runs.trim() === "" || HIDDEN.test(runs)
    ? "Say what it runs, on one line."
    : null;

const withLine = (text: string, line: number, says: string | null) =>
  text
    .split("\n")
    .toSpliced(line, 1, ...(says === null ? [] : [says]))
    .join("\n");

/** `text` with the short command on `line` changed. What stands beside it on the line stays. */
export const withAlias = (text: string, { line, name, runs }: Alias) => {
  const says = text.split("\n")[line] ?? "";
  const on = aliasOn(says);

  if (on === null) {
    return text;
  }

  const before = says.slice(0, on.from - on.name.length - 1);
  const after = says.slice(on.from + on.value.length);
  const value = plain(on.value) === runs ? on.value : quoted(runs);

  return withLine(text, line, `${before}${name}=${value}${after}`);
};

export const withoutAlias = (text: string, line: number) =>
  withLine(text, line, null);

/** `text` with one more short command: under the last, or above the line that starts the prompt. */
export const withNewAlias = (
  text: string,
  { name, runs }: Omit<Alias, "line">
) => {
  const lines = text.split("\n");
  const last = lines.findLastIndex((line) => line.startsWith("alias "));

  const starts = lines.findIndex(
    (line) => /^[^\s#]/u.test(line) && line.includes("starship init")
  );

  const end = lines.at(-1) === "" ? lines.length - 1 : lines.length;
  const at = last === -1 ? starts : last + 1;
  const isWindows = lines[0]?.endsWith("\r") === true && lines.length > 1;

  const next = lines.toSpliced(
    at === -1 ? end : at,
    0,
    `alias ${name}=${quoted(runs)}${isWindows ? "\r" : ""}`
  );

  return `${next.join("\n")}${at === -1 && end === lines.length ? "\n" : ""}`;
};
