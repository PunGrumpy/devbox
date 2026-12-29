import path from "node:path";

import { MOST_ACCOUNTS } from "@devbox/machine/accounts.ts";
import type { AccountDriver } from "@devbox/machine/accounts.ts";
import { t3EnvHere } from "@devbox/machine/config.ts";
import type {
  Account,
  AccountHome,
  Copying,
  ShortAccount,
  T3Thread,
  T3Work,
} from "@devbox/machine/vitals.ts";
import { Effect, Option } from "effect";
import type { FileSystem } from "effect";

import { sendable } from "./redact.ts";

/** The most threads a report carries. The counts by status cover the rest. */
export const MOST_THREADS = 50;

const MOST_LIMITS = 8;

const MOST_REST = 96;

/** The most characters of a title a report carries. */
export const TITLE_CHARS = 120;
const NAME_CHARS = 64;

/** The agent accounts in T3 Code's settings: the ones in use, and the ids of those turned off. */
export interface T3Accounts {
  readonly on: readonly Account[];
  readonly off: readonly string[];
  /** As `Copying` has it, where an account in `on` has a tag. */
  readonly sameFor?: string;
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

const shortOf = ({ driver, id, name, same, signedIn }: Account) => {
  const short = { id, driver, name, signedIn } satisfies ShortAccount;

  return (
    same === undefined ? short : { ...short, same }
  ) satisfies ShortAccount;
};

const copyingOf = ({ off, on, sameFor }: T3Accounts) => {
  const copying = {
    off: off.slice(0, MOST_ACCOUNTS).map((id) => sendable(id, NAME_CHARS)),
    unlisted: Math.max(0, on.length - MOST_ACCOUNTS),
    signsIn: true,
  } satisfies Copying;

  const known = sameFor === undefined ? copying : { ...copying, sameFor };

  const rest = on
    .slice(MOST_ACCOUNTS, MOST_ACCOUNTS + MOST_REST)
    .map((account) => shortOf(accountToSend(account)));

  return (rest.length === 0 ? known : { ...known, rest }) satisfies Copying;
};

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
        onSome: (found) => ({
          accounts: found.on.slice(0, MOST_ACCOUNTS).map(accountToSend),
          copying: copyingOf(found),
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

const fullestOnly = (account: Account) =>
  ({
    ...account,
    limits: account.limits
      .toSorted((a, b) => b.usedPercent - a.usedPercent)
      .slice(0, 1),
  }) satisfies Account;

type SizeOf = (json: string) => number;

const sizeOfAll = (
  items: readonly (ShortAccount | T3Thread)[],
  sizeOf: SizeOf
) => items.reduce((sum, item) => sum + sizeOf(JSON.stringify(item)), 0);

const grown = (
  from: readonly Account[],
  to: readonly Account[],
  most: number,
  sizeOf: SizeOf
) => {
  let left = most - sizeOfAll(from, sizeOf);

  const stop = from.findIndex((small, i) => {
    left -= sizeOfAll([to[i] ?? small], sizeOf) - sizeOfAll([small], sizeOf);

    return left < 0;
  });

  const count = stop === -1 ? from.length : stop;

  return [...to.slice(0, count), ...from.slice(count)];
};

const LEFT_BY_NAMES = 1 / 4;

const LEFT_BY_FULLEST = 1 / 3;

const LEFT_BY_LIMITS = 1 / 2;

/** The least that `fitT3` needs to name every account of `said` and still have room for threads. */
export const roomToName = (
  { accounts = [], copying: { rest = [] } }: T3Said,
  sizeOf: SizeOf
) => sizeOfAll([...accounts.map(bare), ...rest], sizeOf) / (1 - LEFT_BY_NAMES);

/**
 * As much of `said` as takes no more than `most` by `sizeOf`. Each account by its name comes first,
 * since a copy of the machine and a setup need them all, and those after `MOST_ACCOUNTS` go in short.
 * Then come the plan and the fullest limit of each, and then its other limits. The names leave the
 * threads a quarter of the room, the fullest limits a third, and the others half. The counts by
 * status stay whole, so they still tell how many threads there are, and `copying` says how many
 * accounts `accounts` leaves out.
 */
export const fitT3 = (
  { accounts, copying, t3Work }: T3Said,
  most: number,
  sizeOf: SizeOf
) => {
  const wanted = sizeOfAll(t3Work?.threads ?? [], sizeOf);
  const leaving = (share: number) => most - Math.min(wanted, most * share);
  const { rest = [], ...known } = copying;
  const all = accounts ?? [];

  const names = within(all.map(bare), leaving(LEFT_BY_NAMES), sizeOf);
  const { kept: short } = within(rest, names.left, sizeOf);
  const shortBytes = sizeOfAll(short, sizeOf);

  const fuller = grown(
    names.kept,
    all.map(fullestOnly),
    leaving(LEFT_BY_FULLEST) - shortBytes,
    sizeOf
  );

  const kept = grown(fuller, all, leaving(LEFT_BY_LIMITS) - shortBytes, sizeOf);

  const listed = {
    ...known,
    unlisted: copying.unlisted + all.length - kept.length,
  };

  const some = {
    copying: short.length === 0 ? listed : { ...listed, rest: short },
  } satisfies T3Said;

  const told: T3Said =
    accounts === undefined ? some : { ...some, accounts: kept };

  if (t3Work === undefined) {
    return told;
  }

  const { kept: threads } = within(
    t3Work.threads,
    most - sizeOfAll(kept, sizeOf) - shortBytes,
    sizeOf
  );

  return { ...told, t3Work: { ...t3Work, threads } } satisfies T3Said;
};
