import { stripVTControlCharacters } from "node:util";

import { printable } from "./enroll-check.ts";
import { redactLines } from "./redact.ts";

const NOT_SECRET = new Set([
  "AWS_DEFAULT_REGION",
  "RESTIC_HOST",
  "RESTIC_PASSWORD_FILE",
]);

const ADDRESS = /\b(?:[a-z0-9]+:)?https?:\/\/[^\s"']+/giu;

const IP = /\b\d{1,3}(?:\.\d{1,3}){3}\b|\[[0-9a-f:]+\]/giu;

const KIND = /^(?:azure|b2|rest|s3|swift):/u;

const SCHEME = /^https?:\/\//iu;

const USER = /^[^/@]*@/u;

const HIDDEN = "[hidden]";

const REASON_CHARS = 400;

type Env = Readonly<Record<string, string>>;

const HOST_AND_BUCKET = 2;

const placesIn = (repository: string) =>
  KIND.test(repository)
    ? repository
        .replace(KIND, "")
        .replace(SCHEME, "")
        .replace(USER, "")
        .split(/[/:]/u)
        .filter((each) => !/^\d*$/u.test(each))
        .slice(0, HOST_AND_BUCKET)
    : [];

const hiddenIn = (env: Env) => {
  const values = Object.entries(env).flatMap(([name, value]) =>
    NOT_SECRET.has(name) || value === "" ? [] : [value]
  );

  return [...values, ...placesIn(env.RESTIC_REPOSITORY ?? "")].toSorted(
    (a, b) => b.length - a.length
  );
};

/** Why a backup failed, on one line, without the repository's address or anything else `env` holds. */
export const whyOf = (
  {
    hint,
    message,
  }: { readonly message: string; readonly hint?: string | undefined },
  env: Env
) => {
  const said = hint === undefined ? message : `${message}: ${hint}`;

  let without = said.replaceAll(ADDRESS, HIDDEN).replaceAll(IP, HIDDEN);

  for (const value of hiddenIn(env)) {
    without = without.replaceAll(value, HIDDEN);
  }

  const [shown = ""] = redactLines(
    [{ text: printable(without), opensBefore: false }],
    false
  );

  return shown.slice(0, REASON_CHARS);
};

const FATAL = /^Fatal: (?<said>.+)$/mu;

const READ_CHARS = 4000;

const FILE_THEN_WHY = /(?<![\w/])(?:~|\.{1,2})?\/[^"'`,\n]{0,1000}?(?=: )/gu;

const FILE =
  /(?<![\w/])(?:~|\.{1,2})?\/[^\s"'`:,;()[\]]*(?:\s[^\s"'`:,;()[\]/]+\/[^\s"'`:,;()[\]]*)*/gu;

const withoutFiles = (text: string) =>
  stripVTControlCharacters(text)
    .replaceAll(ADDRESS, HIDDEN)
    .replaceAll(FILE_THEN_WHY, HIDDEN)
    .replaceAll(FILE, HIDDEN);

/**
 * Why a backup of what the agents of a machine remember failed, as `whyOf` says it, and without any
 * path either. Of much that restic said it keeps the line restic gave up with.
 */
export const whyWithoutPaths = (
  { hint, message }: { readonly message: string; readonly hint?: string },
  env: Env
) => {
  const said = hint?.slice(0, READ_CHARS);

  return whyOf(
    {
      message: withoutFiles(message),
      hint:
        said === undefined
          ? undefined
          : withoutFiles(FATAL.exec(said)?.groups?.said ?? said),
    },
    env
  );
};
