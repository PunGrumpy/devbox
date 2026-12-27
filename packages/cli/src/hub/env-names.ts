import { SecretName } from "@devbox/machine/project.ts";
import { Schema } from "effect";

const SET = /^\s*(?:export\s+)?(?<name>[^\s=#][^\s=]*)\s*=\s*/u;
const SETS_QUOTED = /^[^"'`]*=\s*(?<quote>["'`])(?:\k<quote>|\s*[^\s"'`])/u;
const COMMENT = /^\s*#/u;
const BASE64 = /^\s*(?:[A-Za-z0-9+/]{39,}=|[A-Za-z0-9+/]+==)\s*$/u;
const BEGIN = "-----BEGIN ";
const END = "-----END ";

const MAX_NAMES = 100;

const holds = (text: string, close: string) =>
  text.replaceAll(/\\./gu, "").includes(close);

const closeOf = (line: string, value: string) => {
  const quote = /^["'`]/u.exec(value)?.at(0);

  if (quote !== undefined && !holds(value.slice(1), quote)) {
    return quote;
  }

  return line.includes(BEGIN) ? END : null;
};

const endOf = (lines: readonly string[], at: number, close: string) => {
  for (let next = at + 1; next < lines.length; next += 1) {
    const line = lines[next] ?? "";

    if (close === END ? line.includes(BEGIN) : SETS_QUOTED.test(line)) {
      return at;
    }

    if (holds(line, close)) {
      return next;
    }
  }

  return at;
};

const isSecretName = Schema.is(SecretName);

/**
 * The names an env file sets: each once, at most 100, without the `PORT` a machine sets.
 *
 * A value that opens with a quote, and a key block, go on to the line that closes them. One that
 * never closes, or whose quote the next quoted value would close, is a placeholder of one line.
 * A line of any other value over many lines may come out as a name, so this is for a file anybody
 * may read.
 */
export const namesIn = (envFile: string) => {
  const names = new Set<string>();
  const lines = envFile.split(/\r?\n/u);
  let end = -1;

  for (const [at, line] of lines.entries()) {
    if (at <= end || COMMENT.test(line)) {
      continue;
    }

    const [set = "", name = ""] = SET.exec(line) ?? [];
    const close = closeOf(line, line.slice(set.length));
    end = close === null ? at : endOf(lines, at, close);

    if (name !== "PORT" && isSecretName(name) && !BASE64.test(line)) {
      names.add(name);
    }
  }

  return [...names].slice(0, MAX_NAMES);
};
