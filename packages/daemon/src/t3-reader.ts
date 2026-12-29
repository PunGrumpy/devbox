import path from "node:path";

import { MOST_ACCOUNTS } from "@devbox/machine/accounts.ts";
import type { AccountDriver } from "@devbox/machine/accounts.ts";
import { t3EnvHere } from "@devbox/machine/config.ts";
import type {
  Account,
  AccountHome,
  Copying,
  T3Thread,
  T3Work,
} from "@devbox/machine/vitals.ts";
import { Effect, Option } from "effect";
import type { FileSystem } from "effect";

import { sendable } from "./redact.ts";

/** The most threads a report carries. The counts by status cover the rest. */
export const MOST_THREADS = 50;

const MOST_LIMITS = 8;

/** The most characters of a title a report carries. */
export const TITLE_CHARS = 120;
const NAME_CHARS = 64;

/** The agent accounts in T3 Code's settings: the ones in use, and the ids of those turned off. */
export interface T3Accounts {
  readonly on: readonly Account[];
  readonly off: readonly string[];
}

/** Where an account's login is and which program holds it. It stays on the machine. */
export interface AccountPlace {
  readonly id: string;
  readonly driver: AccountDriver;
  /** `own` is a home somebody chose themselves. */
  readonly home: AccountHome | "own";
  /** The folder T3 Code's settings name, `~/` for the home, or null for the agent's usual one. */
  readonly dir: string | null;
  readonly program: string;
}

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
  ) => Effect.Effect<Option.Option<T3Accounts>, never, FileSystem.FileSystem>;
  /** The accounts that are on and keep a login of their own, in the order of `accounts`. */
  readonly places: (
    baseDir: string
  ) => Effect.Effect<readonly AccountPlace[], never, FileSystem.FileSystem>;
}

/** `text` as a name a report may carry. */
export const named = (text: string | null) =>
  text === null ? null : sendable(text, NAME_CHARS);

/** The last part of a path, or `name` where it has one part. */
export const lastPart = (name: string) =>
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
  readonly copying: Copying;
}

/** Where T3 Code keeps its data for the user whose home is `home`. */
export const t3BaseDir = (home: string) =>
  Effect.map(
    t3EnvHere(home),
    ({ T3CODE_HOME: baseDir = path.join(home, ".t3") }) => baseDir
  );

/** What `reader` finds in this machine's T3 Code, as a report may carry it. */
export const t3Said = (reader: T3Reader, home: string) =>
  Effect.gen(function* () {
    const baseDir = yield* t3BaseDir(home);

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
        onNone: () => ({ copying: { off: [], unlisted: 0, signsIn: true } }),
        onSome: ({ off, on }) => ({
          accounts: on.slice(0, MOST_ACCOUNTS).map(accountToSend),
          copying: {
            off: off
              .slice(0, MOST_ACCOUNTS)
              .map((id) => sendable(id, NAME_CHARS)),
            unlisted: Math.max(0, on.length - MOST_ACCOUNTS),
            signsIn: true,
          },
        }),
      }),
    } satisfies T3Said;
  });

/**
 * The first of `items` that take no more than `most` by `sizeOf`, up to the first that does not fit,
 * and what is left of `most`.
 */
export const within = <T>(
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

const bare = (account: Account) =>
  ({ ...account, plan: null, limits: [] }) satisfies Account;

const fitAccounts = (
  accounts: readonly Account[],
  most: number,
  sizeOf: (json: string) => number
) => {
  const all = within(accounts.map(bare), most, sizeOf);
  let { left } = all;

  const kept = all.kept.map((account, i) => {
    const whole = accounts[i] ?? account;

    const more =
      sizeOf(JSON.stringify(whole)) - sizeOf(JSON.stringify(account));

    if (more > left) {
      return account;
    }

    left -= more;

    return whole;
  });

  return { kept, left };
};

/**
 * As much of `said` as takes no more than `most` by `sizeOf`: the accounts first, then the threads
 * in their order. The accounts go without their plan and limits before any is left out, since a copy
 * of the machine needs each by name. The counts by status stay whole, so they still tell how many
 * threads there are, and `copying` says how many accounts were left out.
 */
export const fitT3 = (
  { accounts, copying, t3Work }: T3Said,
  most: number,
  sizeOf: (json: string) => number
) => {
  const fitted = fitAccounts(accounts ?? [], most, sizeOf);

  const some: T3Said =
    accounts === undefined
      ? { copying }
      : {
          accounts: fitted.kept,
          copying: {
            ...copying,
            unlisted: copying.unlisted + accounts.length - fitted.kept.length,
          },
        };

  if (t3Work === undefined) {
    return some;
  }

  const { kept } = within(t3Work.threads, fitted.left, sizeOf);

  return { ...some, t3Work: { ...t3Work, threads: kept } } satisfies T3Said;
};
