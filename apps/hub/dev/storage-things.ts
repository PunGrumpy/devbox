import type { Storage } from "@/lib/machines";

import type { Dataset } from "./datasets";

type Kept = Storage["stays"][number];

/** One thing a made-up machine can clear. `own` is what comes back when only it goes. */
export interface Thing {
  readonly kind: string;
  readonly merged: string | null;
  readonly name: string;
  readonly own: number | null;
  readonly pull: number | null;
  readonly repo: string | null;
  readonly thread: string | null;
}

/** What a made-up machine holds, and how it takes what a person asks of it. */
export interface Scene {
  /** How the run of a clear ends. */
  readonly code?: number;
  /** How many of the worktrees that were to go come into use first, and stay. */
  readonly comesIntoUse?: number;
  readonly hoursAgo?: number;
  /** Whether its list is a newer one by the time a person first clears. */
  readonly looksFirst?: boolean;
  readonly partial?: boolean;
  /** Bytes a kind gives back only with the last thing of it, since its things share them. */
  readonly shared?: ReadonlyMap<string, number>;
  /** `new` for a machine that never looked, or a state for one that says nothing else. */
  readonly state?: string;
  readonly stays: readonly Kept[];
  readonly things: readonly Thing[];
  /** Bytes that come back only when all of it goes. */
  readonly together?: number;
}

const TITLES = [
  "Add gift cards to the cart",
  "Fix the total when a coupon ends",
  "Move the menu to the side",
  "Ask before a refund",
  "Show stock on the product page",
  "Speed up the search",
  "Read prices in one query",
  "Drop the old mailer",
  "Test the checkout on a phone",
  "Name each step of the import",
  "Keep the filter after a reload",
  "Round taxes the way the bank does",
  "Say why a payment failed",
  "Sort orders by day",
  "Retry a webhook that failed",
  "Remove the beta flag",
  "Write the release notes",
  "Draw the empty page",
  "Send receipts as text",
  "Split the settings page",
];

const REPOS = ["shop", "atlas", "handbook"];

const MERGED = ["squashed", "squashed", "ancestor", "squashed", "rebased"];

const named = (from: readonly string[], index: number) =>
  from[index % from.length] ?? "";

const worktrees = (count: number, bytes: number, from = 0) => {
  const weights = Array.from(
    { length: count },
    (_, index) => 6 + ((index * 37 + from * 11) % 19)
  );

  let weight = 0;

  for (const each of weights) {
    weight += each;
  }

  const made = weights.map((each, index) => {
    const round = Math.floor(index / TITLES.length);
    const title = named(TITLES, index * 7 + from);

    return {
      kind: "worktrees",
      merged: index % 13 === 12 ? "no-commits" : named(MERGED, index),
      name: round === 0 ? title : `${title}, part ${round + 1}`,
      own: Math.floor((each / weight) * bytes),
      pull: index % 13 === 12 ? null : 940 - index * 3 - from,
      repo: named(REPOS, index + from),
      thread: null,
    } satisfies Thing;
  });

  const [first, ...others] = made.toSorted((a, b) => b.own - a.own);
  let left = bytes;

  for (const { own } of others) {
    left -= own;
  }

  return first === undefined ? [] : [{ ...first, own: left }, ...others];
};

const cache = (kind: string, own: number | null) =>
  ({
    kind,
    own,
    merged: null,
    name: kind,
    pull: null,
    repo: null,
    thread: null,
  }) satisfies Thing;

const alone = (kind: string, why: string, size: number | null) =>
  ({
    kind,
    size,
    count: 1,
    reasons: [{ count: 1, why }],
  }) satisfies Kept;

const kept = (reasons: Readonly<Record<string, number>>, count: number) =>
  ({
    count,
    kind: "worktrees",
    reasons: Object.entries(reasons)
      .map(([why, held]) => ({ count: held, why }))
      .toSorted((a, b) => b.count - a.count),
    size: null,
  }) satisfies Kept;

const FOLDERS = alone("cache-folders", "nobody-knows", 40.2e9);
const SESSIONS = alone("sessions", "needed", 6.8e9);
const DOCKER = alone("docker", "not-yet", 3.2e9);
const APT = alone("apt", "not-yet", 0.8e9);
const JOURNAL = alone("journal", "not-yet", 0.4e9);

const BIG = {
  comesIntoUse: 1,
  hoursAgo: 2,
  shared: new Map([["worktrees", 0.6e9]]),
  stays: [
    kept({ "own-files": 1, "in-use": 2, unmerged: 3 }, 6),
    alone("bun", "needed", 4.2e9),
    FOLDERS,
    SESSIONS,
    DOCKER,
    APT,
    JOURNAL,
  ],
  things: [
    ...worktrees(63, 11.4e9),
    cache("bun", 2.9e9),
    cache("npm", 0.9e9),
    cache("go", 0.7e9),
  ],
  together: 0.7e9,
} satisfies Scene;

const PART = {
  hoursAgo: 9,
  looksFirst: true,
  partial: true,
  stays: [kept({ changed: 1, "thread-open": 1 }, 2), SESSIONS],
  things: [...worktrees(11, 2.2e9, 3), cache("pnpm", 2e9), cache("npm", 3.4e9)],
} satisfies Scene;

const NOTHING = {
  hoursAgo: 0.2,
  stays: [
    kept({ recent: 2 }, 2),
    alone("uv", "in-use", null),
    alone("browsers", "needed", 1.3e9),
    FOLDERS,
  ],
  things: [],
} satisfies Scene;

const NEW = {
  state: "new",
  stays: [FOLDERS],
  things: [...worktrees(4, 0.9e9, 5), cache("uv", 1.3e9)],
} satisfies Scene;

const UNSIZED = {
  hoursAgo: 14,
  stays: [alone("browsers", "needed", 1.1e9), JOURNAL],
  things: [cache("npm", 0.6e9), cache("pip", null)],
} satisfies Scene;

const ONE = {
  hoursAgo: 1,
  stays: [kept({ "own-files": 1 }, 1)],
  things: worktrees(1, 0.2e9),
} satisfies Scene;

const HOME = {
  hoursAgo: 3,
  stays: [
    kept(
      {
        recent: 48,
        unmerged: 31,
        changed: 14,
        "thread-open": 9,
        "in-use": 5,
        stashed: 3,
      },
      110
    ),
    FOLDERS,
    SESSIONS,
    DOCKER,
    JOURNAL,
  ],
  things: [
    ...worktrees(62, 5.6e9),
    cache("bun", 1.1e9),
    cache("npm", 0.6e9),
    cache("go", 0.4e9),
  ],
} satisfies Scene;

const CLOUD = {
  comesIntoUse: 1,
  hoursAgo: 5,
  stays: [
    kept(
      {
        unmerged: 22,
        recent: 15,
        changed: 6,
        "thread-open": 4,
        "in-use": 2,
        stashed: 1,
      },
      50
    ),
    alone("cache-folders", "nobody-knows", 7.5e9),
    alone("sessions", "needed", 2.2e9),
  ],
  things: [...worktrees(28, 2.4e9, 9), cache("npm", 0.7e9), cache("uv", 0.6e9)],
} satisfies Scene;

const LONG_TITLES = [
  "Investigate_why_the_nightly_import_of_supplier_price_lists_s",
  "ย้ายฐานข้อมูลของทีมบัญชีไปที่เครื่องใหม่โดยไม่ให้ร้านหยุดขาย",
  "修正購物車在優惠券過期後的總金額",
  "x",
];

const LONG_REPO = "international-commerce-platform-monorepo-for-every-region";

const FULL = {
  comesIntoUse: 12,
  hoursAgo: 9 * 24,
  partial: true,
  stays: [
    kept(
      {
        unmerged: 1180,
        "own-files": 20,
        recent: 19,
        "mid-merge": 7,
        "no-default-branch": 6,
        submodules: 5,
        mounted: 4,
        "held-by-a-lease": 3,
        unsure: 1,
      },
      1204
    ),
    alone("bun", "needed", 212.4e9),
    alone("a-kind-this-page-does-not-know", "a-reason-nobody-wrote", 1.2e12),
    FOLDERS,
    SESSIONS,
    DOCKER,
    APT,
    JOURNAL,
  ],
  things: [
    ...worktrees(200, 98.7e9).map((each, index) => ({
      ...each,
      name: LONG_TITLES[index] ?? each.name,
      own: index === 199 ? 0 : each.own,
      pull: index < LONG_TITLES.length ? 100_412 : each.pull,
      repo: index % 9 === 0 ? LONG_REPO : each.repo,
    })),
    cache("bun", 2.9e9),
    cache("pnpm", 0),
    cache("npm", null),
    cache("go", 0.7e9),
    cache("a-cache-of-a-newer-devbox", 5e9),
  ],
  together: 1.4e9,
} satisfies Scene;

const EMPTY_THINGS = {
  stays: [],
  things: [...worktrees(1, 0), cache("bun", null)],
} satisfies Scene;

const SCENES: Partial<Record<Dataset, ReadonlyMap<string, Scene>>> = {
  demo: new Map<string, Scene>([
    ["build-2", PART],
    ["edge-7", BIG],
    ["node-10", NEW],
    ["node-11", UNSIZED],
    ["node-8", NOTHING],
  ]),
  few: new Map<string, Scene>([
    ["build-2", PART],
    ["edge-7", BIG],
  ]),
  one: new Map<string, Scene>([["edge-7", ONE]]),
  worst: new Map<string, Scene>([
    ["build-2", EMPTY_THINGS],
    ["core-4", { ...NOTHING, state: "looking" }],
    ["edge-7", FULL],
    ["node-10", { ...PART, comesIntoUse: 11, looksFirst: false }],
    ["node-11", { ...BIG, code: 1 }],
    ["node-8", { ...NOTHING, state: "mending" }],
  ]),
  yours: new Map<string, Scene>([
    ["edge-7", HOME],
    ["node-10", CLOUD],
  ]),
};

const DIGITS = /\d/gu;

const fleetScene = (name: string) => {
  const number = Number(name.match(DIGITS)?.join("") ?? "0");
  const count = (number * 7) % 90;

  if (number % 8 === 0) {
    return NOTHING;
  }

  return {
    comesIntoUse: number % 5 === 0 ? 2 : 0,
    hoursAgo: 1 + (number % 23),
    partial: number % 6 === 1,
    stays: [kept({ recent: 2, unmerged: 5 }, 7), FOLDERS],
    things: [
      ...worktrees(count, count * 0.21e9, number),
      cache("bun", (1 + (number % 9)) * 0.8e9),
      cache("npm", (1 + (number % 4)) * 0.3e9),
    ],
  } satisfies Scene;
};

/** What the machine the demo calls `demoName` holds in `dataset`. */
export const sceneOf = (dataset: Dataset, demoName: string) => {
  const scene = dataset === "many" ? fleetScene(demoName) : NOTHING;

  return SCENES[dataset]?.get(demoName) ?? scene;
};
