import { SecretName } from "@devbox/machine/project.ts";
import { Schema } from "effect";

const SET = /^\s*(?:export\s+)?(?<name>[^\s=#][^\s=]*)\s*=\s*/u;
const SETS_NOTHING_YET = /^\s*(?:export\s+)?[^\s=#][^\s=]*\s*=\s*\$?$/u;

const WHOLE =
  /\\.|(?<quote>["'`])(?:\\.|(?!\k<quote>)[^\\])*\k<quote>|(?<!\S)#.*/gu;

const TRIPLE = /^(?:"""|''')/u;
const NOTHING_MORE = /^(?:\s+#.*|\s*)$/u;
const COMMENT = /^\s*#/u;
const IN_WORD = /[\p{L}\d]$/u;

const BEGIN = "-----BEGIN ";
const END = "-----END ";
const BEGINS_ONLY = /-----BEGIN [^-]*-----\s*$/u;

const PADDED = /^[A-Za-z0-9+/]+={1,2}$/u;
const RUN = /(?:^|[\s=])(?<run>[A-Za-z0-9+/]{16,})$/u;
const HEX = /^[\da-f]+$/iu;
const WRAPPED = 40;

const MAX_NAMES = 100;

type Mark = "none" | "opens" | "restarts" | "either" | "closes";

const isKeyLine = (text: string) =>
  PADDED.test(text) &&
  text.length % 4 === 0 &&
  (text.length >= WRAPPED || /[a-z]/u.test(text));

const isInKey = (line: string, above: string) => {
  const text = line.trim();
  const run = RUN.exec(above.trimEnd())?.groups?.run ?? "";

  if (!PADDED.test(text)) {
    return false;
  }

  if (text.endsWith("==") || text.length >= WRAPPED) {
    return true;
  }

  const isLong = run.length >= WRAPPED && !HEX.test(run);

  return isLong
    ? text.length % 4 === 0
    : isKeyLine(text) && (run !== "" || BEGINS_ONLY.test(above));
};

const valueIn = (line: string) => {
  const [set] = SET.exec(line) ?? [];

  return set === undefined ? null : line.slice(set.length);
};

const quoteLeftOpen = (value: string) => {
  const [triple] = TRIPLE.exec(value) ?? [];

  if (triple !== undefined) {
    return value.includes(triple, triple.length)
      ? null
      : { quote: triple, isWeak: false };
  }

  const left = value.replaceAll(WHOLE, " ");
  const at = left.search(/["'`]/u);
  const quote = left.charAt(at);

  return at === -1
    ? null
    : { quote, isWeak: quote === "'" && IN_WORD.test(left.slice(0, at)) };
};

const quoteMark: (line: string, quote: string, isWeak: boolean) => Mark = (
  line,
  quote,
  isWeak
) => {
  const text = line
    .replaceAll(/\\./gu, "")
    .replaceAll(/(?<=[\p{L}\d])'(?=[\p{L}\d])/gu, "");

  const at = text.indexOf(quote);

  if (at === -1) {
    return "none";
  }

  const before = text.slice(0, at);
  const isLast = NOTHING_MORE.test(text.slice(at + quote.length));

  if (quote.length > 1) {
    return "closes";
  }

  const isWhole = quoteLeftOpen(valueIn(line) ?? quote) === null;

  if (SETS_NOTHING_YET.test(before) && !isKeyLine(before.trim())) {
    if (isLast && !isWeak) {
      return "either";
    }

    return isWhole ? "opens" : "restarts";
  }

  if (isWhole) {
    return "opens";
  }

  const isOdd = text.split(quote).length % 2 === 0;
  const mayClose = !isWeak && !COMMENT.test(line);

  return isLast || (isOdd && mayClose) ? "closes" : "none";
};

const blockMark: (line: string) => Mark = (line) => {
  if (COMMENT.test(line)) {
    return "none";
  }

  if (line.includes(BEGIN)) {
    return "restarts";
  }

  return line.includes(END) ? "closes" : "none";
};

const depthOf = (value: string) => {
  const left = value.replaceAll(WHOLE, " ");

  return left.split(/[[{]/u).length - left.split(/[\]}]/u).length;
};

const opensJson = (value: string) => /^[[{]/u.test(value) && depthOf(value) > 0;

const jsonMark: (line: string) => Mark = (line) => {
  if (/^[\]}]/u.test(line)) {
    return "closes";
  }

  return opensJson(valueIn(line) ?? "") ? "restarts" : "none";
};

const endsIn = (lines: readonly string[], markOf: (line: string) => Mark) => {
  const ends: (number | null)[] = [];
  let end: number | null = null;
  let closing: number | null = null;

  for (const [back, line] of lines.toReversed().entries()) {
    const at = lines.length - 1 - back;
    const mark = markOf(line);
    ends[at] = end;

    if (mark === "closes") {
      end = at;
      closing = at;
    } else if (mark === "either") {
      end = closing ?? at;
      closing = null;
    } else if (mark === "restarts") {
      end = null;
      closing = null;
    } else if (mark === "opens") {
      closing = null;
    }
  }

  return ends;
};

const endingsOf = (lines: readonly string[]) => {
  const known = new Map<string, readonly (number | null)[]>();

  const endOf = (at: number, by: string, markOf: (line: string) => Mark) => {
    const ends = known.get(by) ?? endsIn(lines, markOf);
    known.set(by, ends);

    return ends[at] ?? null;
  };

  return (at: number, line: string) => {
    const value = valueIn(line);
    const open = value === null ? null : quoteLeftOpen(value);

    const json =
      value !== null && opensJson(value) ? endOf(at, "json", jsonMark) : null;

    const quoted =
      open === null
        ? null
        : endOf(at, `${open.quote} ${open.isWeak}`, (each) =>
            quoteMark(each, open.quote, open.isWeak)
          );

    const isBlock =
      !COMMENT.test(line) && line.lastIndexOf(BEGIN) > line.lastIndexOf(END);

    const block = isBlock ? endOf(at, "block", blockMark) : null;

    return json ?? quoted ?? block ?? at;
  };
};

const isSecretName = Schema.is(SecretName);

/**
 * The names an env file sets, never a value: each once, at most 100, without the `PORT` a machine
 * sets. A value goes on to where its quote, its key block or its JSON closes. One that never closes
 * is one line, but for the lines of a key under it. Base64 ends with `=` as a name does, so where a
 * line may be either it is left out: a name that is missing costs less than a part of a secret.
 */
export const namesIn = (envFile: string) => {
  const names = new Set<string>();
  const lines = envFile.split(/\r?\n/u);
  const endOf = endingsOf(lines);
  let end = -1;

  for (const [at, line] of lines.entries()) {
    if (at <= end) {
      continue;
    }

    const name = SET.exec(line)?.groups?.name ?? "";
    end = endOf(at, line);

    const isName = name !== "PORT" && isSecretName(name);

    if (isName && !isInKey(line, lines[at - 1] ?? "")) {
      names.add(name);
    }
  }

  return [...names].slice(0, MAX_NAMES);
};
