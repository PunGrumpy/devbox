import type { Machine } from "@/lib/machines";

type Sent<Whole> = Whole extends undefined ? never : Whole;

export type FakeAccount = Sent<Machine["accounts"]>[number];

type Thread = Sent<Machine["t3Work"]>["threads"][number];

/** A machine's T3 Code threads as it sends them, before the page counts what it left out. */
export interface FakeWork {
  readonly counts: Readonly<Record<string, number>>;
  readonly threads: readonly Thread[];
  readonly unread?: string;
}

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

const at = (ms: number) => new Date(ms).toISOString();

const limitsOf = (now: number, session: number, weekly: number) => [
  {
    label: "Session",
    resetsAt: at(now + 140 * MINUTE),
    usedPercent: session,
  },
  { label: "Weekly", resetsAt: at(now + 4 * DAY), usedPercent: weekly },
];

const claude = (now: number, n: number, session: number, weekly: number) =>
  ({
    checkedAt: at(now - 3 * MINUTE),
    driver: "claudeAgent",
    home: "account",
    id: `claudeAgent_${n}`,
    limits: limitsOf(now, session, weekly),
    name: `Claude ${n}`,
    plan: n % 3 === 0 ? "Claude Pro" : "Claude Max",
    signedIn: true,
  }) satisfies FakeAccount;

const codex = (now: number, n: number, session: number, weekly: number) =>
  ({
    ...claude(now, n, session, weekly),
    driver: "codex",
    id: `codex_${n}`,
    name: `Codex ${n}`,
    plan: "ChatGPT Plus",
  }) satisfies FakeAccount;

/** Ten Claude accounts and two Codex: the third has used 96 percent, and the seventh is signed out. */
export const manyAccounts = (now: number) =>
  [
    claude(now, 1, 12, 31),
    claude(now, 2, 44, 58),
    claude(now, 3, 96, 71),
    claude(now, 4, 0, 4),
    claude(now, 5, 27, 40),
    claude(now, 6, 61, 82),
    { ...claude(now, 7, 0, 0), limits: [], plan: null, signedIn: false },
    claude(now, 8, 5, 19),
    claude(now, 9, 33, 66),
    claude(now, 10, 18, 9),
    codex(now, 1, 22, 35),
    codex(now, 2, 0, 88),
  ] satisfies readonly FakeAccount[];

export const oneAccount = (now: number) => [claude(now, 1, 12, 31)];

const thread = (
  now: number,
  id: string,
  title: string,
  status: Thread["status"],
  minutes: number,
  over: Partial<Thread> = {}
) =>
  ({
    account: "claudeAgent_1",
    id,
    model: "claude-opus-5-6",
    parent: null,
    project: "devbox",
    pullRequest: null,
    status,
    title,
    updatedAt: at(now - minutes * MINUTE),
    ...over,
  }) satisfies Thread;

/** A thread at every status, one started by another, and seven idle ones left out. */
export const threadsAtWork = (now: number) =>
  ({
    counts: { failed: 1, idle: 9, running: 3, waiting: 2 },
    threads: [
      thread(now, "thread-1", "Choose how invites expire", "waiting", 2, {
        pullRequest: { number: 214, state: "open" },
      }),
      thread(now, "thread-2", "Sign the staging box in", "waiting", 41, {
        account: "codex_1",
        model: "gpt-5.5",
        project: "infra",
      }),
      thread(now, "thread-3", "Show every agent on one page", "running", 0, {
        account: "claudeAgent_3",
        pullRequest: { number: 219, state: "open" },
      }),
      thread(now, "thread-4", "Review the agents page", "running", 1, {
        account: "codex_2",
        model: "gpt-5.5",
        parent: "thread-3",
      }),
      thread(now, "thread-5", "Test the agents page", "running", 1, {
        account: "claudeAgent_5",
        parent: "thread-3",
      }),
      thread(now, "thread-6", "Move the site to the new domain", "failed", 95, {
        account: "claudeAgent_7",
        project: "site",
      }),
      thread(now, "thread-7", "Cut the bundle in half", "idle", 180, {
        account: "claudeAgent_2",
        project: "site",
        pullRequest: { number: 58, state: "merged" },
      }),
      thread(now, "thread-8", "New thread", "idle", 26 * 60, {
        model: null,
        project: null,
      }),
    ],
  }) satisfies FakeWork;

/** Threads at rest, each in a pull request that is open or a draft. */
export const threadsInReview = (now: number) =>
  [
    ["Show the balance in euro", 221, "open"],
    ["Say why a card was refused", 218, "open"],
    ["Keep the cart for a week", 209, "draft"],
  ].map(([title, number, state], index) =>
    thread(
      now,
      `thread-${51 + index}`,
      String(title),
      "idle",
      70 + index * 90,
      {
        account: "claudeAgent_4",
        project: "shop",
        pullRequest: { number: Number(number), state: String(state) },
      }
    )
  );

/** Two threads that are done for now. */
export const quietThreads = (now: number) =>
  ({
    counts: { failed: 0, idle: 2, running: 0, waiting: 0 },
    threads: [
      thread(now, "thread-21", "Tidy the dotfiles", "idle", 320, {
        project: "dotfiles",
      }),
      thread(now, "thread-22", "Upgrade to Node 26", "idle", 2 * 24 * 60, {
        project: "api",
      }),
    ],
  }) satisfies FakeWork;

const called = (accounts: readonly FakeAccount[], names: readonly string[]) =>
  accounts.map((account, index) => ({
    ...account,
    name: names[index] ?? account.name,
  }));

/** The twelve accounts of `manyAccounts` as a person names them. */
export const namedAccounts = (now: number) =>
  called(manyAccounts(now), [
    "Work",
    "Personal",
    "Team A",
    "Team B",
    "Nights",
    "Docs",
    "Old laptop",
    "Spare",
    "Trial",
    "Side project",
    "Work",
    "Personal",
  ]);

/**
 * Four accounts of a second machine, two by a name the first has too. The first is the same account,
 * read hours ago, and its session has started over since. The last is another account, as its limits
 * say, and the third has no room left this week.
 */
export const otherAccounts = (now: number) => {
  const read = claude(now, 1, 64, 22);
  const own = codex(now + DAY, 1, 40, 13);

  return called(
    [
      {
        ...read,
        checkedAt: at(now - 3 * 60 * MINUTE),
        limits: read.limits.map((limit, index) =>
          index === 0 ? { ...limit, resetsAt: at(now - 50 * MINUTE) } : limit
        ),
      },
      claude(now, 2, 8, 51),
      claude(now, 3, 34, 100),
      { ...own, checkedAt: read.checkedAt },
    ],
    ["Work", "Batch", "Research", "Work"]
  );
};

/**
 * A second machine's threads: one with two helpers, one of them waiting, one that rests while its
 * helper works, one that failed on an account with no room left, and more at rest than show at first.
 */
export const otherThreads = (now: number) =>
  ({
    counts: { failed: 1, idle: 8, running: 3, waiting: 1 },
    threads: [
      thread(now, "thread-31", "Move the queue to Valkey", "running", 6, {
        project: "shop",
        pullRequest: { number: 88, state: "draft" },
      }),
      thread(
        now,
        "thread-32",
        "Check the queue keeps its order",
        "waiting",
        9,
        {
          account: "codex_1",
          parent: "thread-31",
          project: "shop",
        }
      ),
      thread(now, "thread-33", "Write the way back", "running", 3, {
        parent: "thread-31",
        project: "shop",
      }),
      thread(now, "thread-34", "Index the support pages", "failed", 200, {
        account: "claudeAgent_3",
        project: "search",
      }),
      thread(now, "thread-35", "Plan the next release", "idle", 12, {
        account: "claudeAgent_2",
        project: "api",
      }),
      thread(now, "thread-36", "Write the release notes", "running", 0, {
        account: "claudeAgent_2",
        parent: "thread-35",
        project: "api",
      }),
      ...[
        "Cache the product list",
        "Drop the old webhook",
        "Tidy the log lines",
        "Name the backup jobs",
        "Raise the upload limit",
        "Pin the base image",
        "Sort the open issues",
      ].map((title, index) =>
        thread(now, `thread-${41 + index}`, title, "idle", 300 * (index + 1), {
          account: "claudeAgent_2",
          project: index % 2 === 0 ? "shop" : "api",
          pullRequest:
            index < 2 ? { number: 80 + index, state: "merged" } : null,
        })
      ),
    ],
  }) satisfies FakeWork;

/** What a machine says whose T3 Code keeps its threads in a way its devbox does not know. */
export const UNKNOWN_DATABASE: FakeWork = {
  counts: {},
  threads: [],
  unread: "unknown-database",
};
