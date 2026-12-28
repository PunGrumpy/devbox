import path from "node:path";

import { t3EnvHere } from "@devbox/machine/config.ts";
import type { Account, T3Thread, T3Work } from "@devbox/machine/vitals.ts";
import { Effect, Option } from "effect";
import type { FileSystem } from "effect";

import { plain, redact } from "./redact.ts";

/** The most threads a report carries. The counts by status cover the rest. */
export const MOST_THREADS = 50;

const MOST_ACCOUNTS = 32;
const MOST_LIMITS = 8;
const TITLE_CHARS = 120;
const NAME_CHARS = 64;

/**
 * Reads T3 Code's own files under `baseDir`, and writes none. It is the command line's, since that
 * is what holds the SQL.
 */
export interface T3Reader {
  /** None while no T3 server runs there. At most `MOST_THREADS`, those that need a person first. */
  readonly work: (
    baseDir: string
  ) => Effect.Effect<Option.Option<T3Work>, never, FileSystem.FileSystem>;
  /** None where T3 Code has never run. */
  readonly accounts: (
    baseDir: string
  ) => Effect.Effect<
    Option.Option<readonly Account[]>,
    never,
    FileSystem.FileSystem
  >;
}

const EMAIL =
  /[^\s@<>()"',;:]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){0,8}\.[a-z]{2,24}/giu;

const sendable = (text: string, most: number) => {
  const clean = redact(plain(text.replaceAll(/\s+/gu, " ")), false)
    .text.replaceAll(EMAIL, "[redacted]")
    .trim();

  const chars = clean.match(/./gsu) ?? [];

  return chars.length > most ? `${chars.slice(0, most - 1).join("")}…` : clean;
};

const named = (text: string | null) =>
  text === null ? null : sendable(text, NAME_CHARS);

const lastPart = (name: string) =>
  name.split(/[\\/]/u).findLast((part) => part.trim() !== "") ?? name;

const threadToSend = (thread: T3Thread) =>
  ({
    ...thread,
    title: sendable(thread.title, TITLE_CHARS),
    project: thread.project === null ? null : named(lastPart(thread.project)),
    account: named(thread.account),
    model: named(thread.model),
  }) satisfies T3Thread;

const accountToSend = (account: Account) =>
  ({
    ...account,
    id: sendable(account.id, NAME_CHARS),
    driver: sendable(account.driver, NAME_CHARS),
    name: sendable(account.name, NAME_CHARS),
    plan: named(account.plan),
    limits: account.limits.slice(0, MOST_LIMITS).map((limit) => ({
      ...limit,
      label: sendable(limit.label, NAME_CHARS),
    })),
  }) satisfies Account;

/** What a report says of T3 Code's threads and accounts. */
export interface T3Said {
  readonly t3Work?: T3Work;
  readonly accounts?: readonly Account[];
}

/** What `reader` finds in this machine's T3 Code, as a report may carry it. */
export const t3Said = (reader: T3Reader, home: string) =>
  Effect.gen(function* () {
    const { T3CODE_HOME: baseDir = path.join(home, ".t3") } =
      yield* t3EnvHere(home);

    const [work, accounts] = yield* Effect.all(
      [reader.work(baseDir), reader.accounts(baseDir)],
      { concurrency: 2 }
    );

    return {
      ...Option.match(work, {
        onNone: () => ({}),
        onSome: (t3Work) => ({
          t3Work: { ...t3Work, threads: t3Work.threads.map(threadToSend) },
        }),
      }),
      ...Option.match(accounts, {
        onNone: () => ({}),
        onSome: (all) => ({
          accounts: all.slice(0, MOST_ACCOUNTS).map(accountToSend),
        }),
      }),
    } satisfies T3Said;
  });

const within = <T>(
  items: readonly T[],
  most: number,
  sizeOf: (json: string) => number
) => {
  const kept: T[] = [];
  let left = most;

  for (const item of items) {
    left -= sizeOf(JSON.stringify(item));

    if (left < 0) {
      break;
    }

    kept.push(item);
  }

  return { kept, left: Math.max(0, left) };
};

/**
 * As much of `said` as takes no more than `most` by `sizeOf`: the accounts first, then the threads
 * in their order. The counts by status stay whole, so they still tell how many threads there are.
 */
export const fitT3 = (
  { accounts, t3Work }: T3Said,
  most: number,
  sizeOf: (json: string) => number
) => {
  const fitted = within(accounts ?? [], most, sizeOf);

  const some: T3Said = accounts === undefined ? {} : { accounts: fitted.kept };

  if (t3Work === undefined) {
    return some;
  }

  const { kept } = within(t3Work.threads, fitted.left, sizeOf);

  return { ...some, t3Work: { ...t3Work, threads: kept } } satisfies T3Said;
};
