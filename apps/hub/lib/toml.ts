/** A value of a TOML file that a control of the page can set. */
export type TomlValue = boolean | number | string;

type Quote = '"' | "'" | '"""' | "'''";

/** A value of the file, and the characters it takes there. */
export interface TomlEntry {
  readonly from: number;
  /** Which table of {@link Toml.tables} it is written in. */
  readonly home: number;
  readonly quote: Quote | null;
  readonly to: number;
  /** Null for what no control sets: a list, a date, a table on one line. */
  readonly value: TomlValue | null;
}

interface Table {
  /** Where a first key would go: after the header, or after the brace of a table on one line. */
  readonly inside: number;
  readonly isInline: boolean;
  readonly key: string;
}

export interface Toml {
  /** By {@link keyOf} of the path. The first of two that say the same. */
  readonly entries: ReadonlyMap<string, TomlEntry>;
  readonly tables: readonly Table[];
  readonly text: string;
  /** The first line that is not TOML, counted from 1. */
  readonly trouble: number | null;
}

/** What stands between two names of a path in {@link keyOf}, which no name of a prompt holds. */
export const JOIN = "\u0000";

export const keyOf = (path: readonly string[]) => path.join(JOIN);

const BLANK = /[ \t]*/uy;
const SPACE = /(?:[ \t\r\n]+|#[^\n]*)*/uy;
const BARE_KEY = /[A-Za-z0-9_-]+/uy;
const BARE_VALUE = /[^\s,#[\]{}"'=]+(?: \d[^\s,#[\]{}"'=]*)?/uy;
const LINE_REST = /[ \t]*(?:#[^\n]*)?(?:\r?\n|$)/uy;
const NUMBER = /^[+-]?\d[\d_]*(?:\.\d[\d_]*)?(?:e[+-]?\d+)?$/iu;

const QUOTES = ['"""', "'''", '"', "'"] as const;

const ESCAPES: ReadonlyMap<string, string> = new Map([
  ['"', '"'],
  ["\\", "\\"],
  ["b", "\b"],
  ["e", "\u001B"],
  ["f", "\f"],
  ["n", "\n"],
  ["r", "\r"],
  ["t", "\t"],
]);

const HEX = 16;

const HEX_DIGITS: ReadonlyMap<string, number> = new Map([
  ["U", 8],
  ["u", 4],
  ["x", 2],
]);

const MOST_DEPTH = 16;

const eat = (text: string, looks: RegExp, at: number) => {
  looks.lastIndex = at;

  return looks.exec(text)?.[0] ?? null;
};

const quoteAt = (text: string, at: number) =>
  QUOTES.find((quote) => text.startsWith(quote, at)) ?? null;

const longClose = (text: string, at: number, [mark = ""]: string) =>
  [5, 4].find((most) => text.startsWith(mark.repeat(most), at)) ?? 3;

const stringEnd = (text: string, at: number, quote: Quote) => {
  const isBasic = quote.startsWith('"');
  const isLong = quote.length > 1;

  for (let i = at + quote.length; i < text.length; i += 1) {
    if (isBasic && text[i] === "\\") {
      i += 1;
    } else if (!isLong && text[i] === "\n") {
      return null;
    } else if (text.startsWith(quote, i)) {
      return i + (isLong ? longClose(text, i, quote) : 1);
    }
  }

  return null;
};

interface Letter {
  readonly from: number;
  readonly says: string;
  readonly to: number;
}

const FOLDED = /\\[ \t]*\r?\n[ \t\r\n]*/uy;

const escapedAt = (text: string, at: number) => {
  const folded = eat(text, FOLDED, at);

  if (folded !== null) {
    return { from: at, says: "", to: at + folded.length } satisfies Letter;
  }

  const name = text[at + 1] ?? "";
  const digits = HEX_DIGITS.get(name);

  if (digits === undefined) {
    return {
      from: at,
      says: ESCAPES.get(name) ?? name,
      to: at + 2,
    } satisfies Letter;
  }

  const to = at + 2 + digits;
  const code = Number.parseInt(text.slice(at + 2, to), HEX);

  return {
    to,
    from: at,
    says: code >= 0 && code <= 0x10_ff_ff ? String.fromCodePoint(code) : "",
  } satisfies Letter;
};

const letterAt = (text: string, at: number) => {
  const isBreak = text.startsWith("\r\n", at);

  return {
    from: at,
    says: isBreak ? "\n" : (text[at] ?? ""),
    to: at + (isBreak ? 2 : 1),
  } satisfies Letter;
};

const lettersIn = (
  text: string,
  { from, quote, to }: Pick<TomlEntry, "from" | "quote" | "to">
) => {
  if (quote === null) {
    return [];
  }

  const end = to - quote.length;
  const letters: Letter[] = [];
  let at = from + quote.length;

  if (quote.length > 1) {
    at += /^\r?\n/u.exec(text.slice(at, at + 2))?.[0].length ?? 0;
  }

  while (at < end) {
    const letter =
      quote.startsWith('"') && text[at] === "\\"
        ? escapedAt(text, at)
        : letterAt(text, at);

    letters.push(letter);
    at = letter.to;
  }

  return letters;
};

/**
 * Where each character of a string of the file is written there, and then where the string ends. What
 * a control takes out of a format, or puts in it, is cut at these.
 */
export const placesIn = (text: string, entry: TomlEntry) => {
  const letters = lettersIn(text, entry);
  const end = entry.to - (entry.quote?.length ?? 0);

  return [
    ...letters.flatMap(({ from, says }) =>
      Array.from({ length: says.length }, () => from)
    ),
    end,
  ];
};

const saidBy = (text: string, from: number, to: number, quote: Quote) =>
  lettersIn(text, { from, quote, to })
    .map(({ says }) => says)
    .join("");

const bareValue = (word: string) => {
  if (word === "true" || word === "false") {
    return word === "true";
  }

  return NUMBER.test(word) ? Number(word.replaceAll("_", "")) : null;
};

const stepIn = (text: string, at: number) => {
  const quote = quoteAt(text, at);

  if (quote !== null) {
    return stringEnd(text, at, quote);
  }

  const end = text[at] === "#" ? text.indexOf("\n", at) : at + 1;

  return end === -1 ? null : end;
};

const listEnd = (text: string, from: number) => {
  let depth = 0;

  for (let at: number | null = from; at !== null && at < text.length;) {
    const letter = text[at] ?? "";

    depth += Number("[{".includes(letter)) - Number("]}".includes(letter));

    if (depth === 0) {
      return at + 1;
    }

    at = stepIn(text, at);
  }

  return null;
};

type ReadPart = (
  from: number,
  path: readonly string[],
  depth: number
) => number | null;

type ReadIn = (
  from: number,
  path: readonly string[],
  home: number,
  depth: number
) => number | null;

const readerOf = (text: string) => {
  const entries = new Map<string, TomlEntry>();
  const tables: Table[] = [{ inside: 0, isInline: false, key: "" }];

  const keep = (path: readonly string[], entry: TomlEntry) => {
    const key = keyOf(path);

    if (!entries.has(key)) {
      entries.set(key, entry);
    }
  };

  const past = (at: number) => at + (eat(text, BLANK, at)?.length ?? 0);

  const readKey = (from: number) => {
    const path: string[] = [];
    let at = from;

    for (;;) {
      at = past(at);
      const quote = quoteAt(text, at);
      const bare = eat(text, BARE_KEY, at);

      const end =
        quote === null || quote.length > 1 ? null : stringEnd(text, at, quote);

      if (quote !== null && end !== null) {
        path.push(saidBy(text, at, end, quote));
        at = past(end);
      } else if (bare === null) {
        return null;
      } else {
        path.push(bare);
        at = past(at + bare.length);
      }

      if (text[at] !== ".") {
        return { at, path };
      }

      at += 1;
    }
  };

  const readInline: ReadPart = (from, base, depth) => {
    const home =
      tables.push({ inside: from + 1, isInline: true, key: keyOf(base) }) - 1;

    let at = from + 1;

    for (;;) {
      at += eat(text, SPACE, at)?.length ?? 0;

      if (text[at] === "}") {
        return at + 1;
      }

      const end = readPair(at, base, home, depth + 1);

      if (end === null) {
        return null;
      }

      at = end + (eat(text, SPACE, end)?.length ?? 0);

      if (text[at] === ",") {
        at += 1;
      } else if (text[at] !== "}") {
        return null;
      }
    }
  };

  const readValue: ReadIn = (from, path, home, depth) => {
    const quote = quoteAt(text, from);

    if (quote !== null) {
      const to = stringEnd(text, from, quote);

      if (to !== null) {
        keep(path, {
          from,
          home,
          quote,
          to,
          value: saidBy(text, from, to, quote),
        });
      }

      return to;
    }

    if (text[from] === "[") {
      const to = listEnd(text, from);

      if (to !== null) {
        keep(path, { from, home, quote, to, value: null });
      }

      return to;
    }

    if (text[from] === "{") {
      const to = depth > MOST_DEPTH ? null : readInline(from, path, depth);

      if (to !== null) {
        keep(path, { from, home, quote, to, value: null });
      }

      return to;
    }

    const word = eat(text, BARE_VALUE, from);

    if (word === null) {
      return null;
    }

    const to = from + word.length;
    keep(path, { from, home, quote, to, value: bareValue(word) });

    return to;
  };

  const readPair: ReadIn = (from, base, home, depth) => {
    const key = readKey(from);

    return key === null || text[key.at] !== "="
      ? null
      : readValue(past(key.at + 1), [...base, ...key.path], home, depth);
  };

  const readHeader = (from: number) => {
    const isList = text.startsWith("[[", from);
    const key = readKey(from + (isList ? 2 : 1));
    const close = isList ? "]]" : "]";

    if (key === null || !text.startsWith(close, key.at)) {
      return null;
    }

    const inside = key.at + close.length;
    const nth = tables.length;
    const path = isList ? [...key.path, `[${nth}]`] : key.path;
    const home = tables.push({ inside, isInline: false, key: keyOf(path) }) - 1;

    return { home, inside, path };
  };

  return { entries, readHeader, readPair, tables };
};

const lineAt = (text: string, at: number) => {
  let line = 1;

  for (let i = text.indexOf("\n"); i !== -1 && i < at;) {
    line += 1;
    i = text.indexOf("\n", i + 1);
  }

  return line;
};

/**
 * Reads a TOML file and where each value of it is written. A line that is not TOML is stepped over,
 * so one that is half typed does not blank what is drawn from the others.
 */
export const readToml = (text: string) => {
  const reader = readerOf(text);
  let base: readonly string[] = [];
  let home = 0;
  let trouble: number | null = null;
  let at = 0;

  for (;;) {
    at += eat(text, SPACE, at)?.length ?? 0;

    if (at >= text.length) {
      break;
    }

    const header = text[at] === "[" ? reader.readHeader(at) : null;

    const end =
      text[at] === "["
        ? (header?.inside ?? null)
        : reader.readPair(at, base, home, 0);

    const rest = end === null ? null : eat(text, LINE_REST, end);

    if (header !== null) {
      ({ home, path: base } = header);
    }

    if (end === null || rest === null) {
      trouble ??= lineAt(text, at);
      const next = text.indexOf("\n", end ?? at);
      at = next === -1 ? text.length : next + 1;
    } else {
      at = end + rest.length;
    }
  }

  return {
    text,
    trouble,
    entries: reader.entries,
    tables: reader.tables,
  } satisfies Toml;
};

export const entryIn = ({ entries }: Toml, ...path: readonly string[]) =>
  entries.get(keyOf(path));

export const valueIn = (toml: Toml, ...path: readonly string[]) =>
  entryIn(toml, ...path)?.value ?? undefined;

const NEEDS_BASIC = /'|[^\P{Cc}\t]/u;

const written = (value: TomlValue, quote: Quote | null) => {
  const said = String(value);

  if (said !== value) {
    return said;
  }

  const isLiteral =
    !NEEDS_BASIC.test(said) &&
    (quote === null ? /["\\]/u.test(said) : quote.startsWith("'"));

  return isLiteral
    ? `'${said}'`
    : JSON.stringify(said).replaceAll("\u007F", String.raw`\u007F`);
};

const spliced = (text: string, from: number, to: number, put: string) =>
  `${text.slice(0, from)}${put}${text.slice(to)}`;

const lineEnd = (text: string, at: number) => {
  const next = text.indexOf("\n", at);
  const end = next === -1 ? text.length : next;

  return text[end - 1] === "\r" ? end - 1 : end;
};

const indentAt = (text: string, at: number) =>
  /^[ \t]*/u.exec(text.slice(text.lastIndexOf("\n", at - 1) + 1, at))?.[0] ??
  "";

const lastOf = (entries: Iterable<TomlEntry>) =>
  [...entries].toSorted((a, b) => a.to - b.to).at(-1) ?? null;

const lastIn = ({ entries }: Toml, table: number) =>
  lastOf(entries.values().filter(({ home }) => home === table));

const underLine = (text: string, at: number, line: string, breaks: string) => {
  const end = lineEnd(text, at);

  return spliced(text, end, end, `${breaks}${line}`);
};

const withRootKey = (toml: Toml, line: string, breaks: string) => {
  const { text } = toml;
  const last = lastIn(toml, 0);

  if (last !== null) {
    return underLine(text, last.to, line, breaks);
  }

  return text === "" ? `${line}\n` : `${line}${breaks}${breaks}${text}`;
};

const withInlineKey = (toml: Toml, home: number, pair: string) => {
  const { tables, text } = toml;
  const last = lastIn(toml, home);
  const inside = tables[home]?.inside ?? 0;

  return last === null
    ? spliced(text, inside, text.indexOf("}", inside), ` ${pair} `)
    : spliced(text, last.to, last.to, `, ${pair}`);
};

const withTableKey = (
  toml: Toml,
  [table = "", key = ""]: readonly string[],
  put: string,
  breaks: string
) => {
  const { entries, tables, text } = toml;
  const pair = `${key} = ${put}`;
  const home = tables.findIndex((each) => each.key === table);
  const has = tables[home];

  if (has?.isInline === true) {
    return withInlineKey(toml, home, pair);
  }

  if (has !== undefined) {
    const last = lastIn(toml, home);

    return underLine(
      text,
      last?.to ?? has.inside,
      `${last === null ? "" : indentAt(text, last.from)}${pair}`,
      breaks
    );
  }

  if (entries.has(table)) {
    return text;
  }

  const dotted = lastOf(
    entries
      .entries()
      .filter(
        ([path, entry]) => entry.home === 0 && path.startsWith(table + JOIN)
      )
      .map(([, entry]) => entry)
  );

  if (dotted !== null) {
    return underLine(text, dotted.to, `${table}.${pair}`, breaks);
  }

  const before = text.trimEnd();
  const gap = before === "" ? "" : `${before}${breaks}${breaks}`;

  return `${gap}[${table}]${breaks}${pair}${breaks}`;
};

/**
 * The text of the file with the key at `path` set to `value`: a key of the file itself, or a table and
 * a key in it. Where the file has the key, its value alone is replaced. Every other character stays,
 * so comments, order and what the page does not know do too.
 */
export const withValue = (
  toml: Toml,
  path: readonly [string] | readonly [string, string],
  value: TomlValue
) => {
  const { text } = toml;
  const has = entryIn(toml, ...path);

  if (has !== undefined) {
    return spliced(text, has.from, has.to, written(value, has.quote));
  }

  const breaks = text.includes("\r\n") ? "\r\n" : "\n";
  const put = written(value, null);

  return path.length === 1
    ? withRootKey(toml, `${path[0]} = ${put}`, breaks)
    : withTableKey(toml, path, put, breaks);
};
