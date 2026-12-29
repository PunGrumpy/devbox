import { describe, expect, test } from "bun:test";

import { accountTrouble, fleetAccounts, placesText } from "@/lib/accounts";
import type { Account, Machine } from "@/lib/machines";

import { machine } from "./support/machine";

const NOW = Date.parse("2026-12-28T09:00:00Z");
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

const at = (ms: number) => new Date(NOW + ms).toISOString();

const limit = (usedPercent: number, resetsAt: string | null = at(3 * HOUR)) =>
  ({ label: "Weekly", resetsAt, usedPercent }) satisfies Account["limits"][0];

const account = (name: string, over: Partial<Account> = {}) =>
  ({
    checkedAt: at(-3 * MINUTE),
    driver: "claudeAgent",
    id: name,
    limits: [limit(10)],
    name,
    plan: "Claude Max",
    signedIn: true,
    ...over,
  }) satisfies Account;

const noReset = { limits: [limit(10, null)] } satisfies Partial<Account>;

const holding = (
  name: string,
  accounts: readonly Account[],
  over: Partial<Machine> = {}
) => machine(name, { accounts: [...accounts], ...over });

const cards = (...accounts: readonly Account[]) =>
  fleetAccounts([holding("edge-7", accounts)], NOW);

const textOn = (count: number) =>
  fleetAccounts(
    Array.from({ length: count }, (_, index) =>
      holding(`edge-${index + 1}`, [account("work")])
    ),
    NOW
  ).map(placesText);

const orderAt = (one: number, other: number) =>
  cards(
    account("one", { limits: [limit(one)] }),
    account("other", { limits: [limit(other)] })
  ).map(({ account: { name } }) => name);

describe("the accounts the agents run on", () => {
  test("come signed out first, then nearly used up, then by room, and last those that say nothing", () => {
    const order = cards(
      account("silent", { limits: [], signedIn: null }),
      account("half", { limits: [limit(55)] }),
      account("free", { limits: [limit(4)] }),
      account("full", { limits: [limit(12), limit(90)] }),
      account("out", { limits: [], signedIn: false })
    ).map(({ account: { name }, standing }) => `${name} ${standing}`);

    expect(order).toEqual([
      "out signed-out",
      "full nearly-used",
      "free has-room",
      "half has-room",
      "silent unknown",
    ]);
  });

  test("wait for a sign-in too while T3 Code has not looked at them, once their agent is there", () => {
    const unread = account("new", {
      checkedAt: null,
      limits: [],
      signedIn: null,
    });

    const standingWith = (...agents: readonly "claude"[]) =>
      fleetAccounts(
        [
          holding("edge-7", [unread], {
            installed: { agents: [...agents], tools: [] },
          }),
        ],
        NOW
      ).map(({ standing }) => standing);

    expect(standingWith("claude")).toEqual(["signed-out"]);
    expect(standingWith()).toEqual(["unknown"]);
  });

  test("do not change places when one uses a little more than the other", () => {
    expect(orderAt(41, 40)).toEqual(["one", "other"]);
    expect(orderAt(40, 41)).toEqual(["one", "other"]);
  });

  test("come once where two machines are signed in to one, with the newest reading, and leave out an offline machine", () => {
    const [work, ...others] = fleetAccounts(
      [
        holding("edge-7", [
          account("work", {
            checkedAt: at(-2 * HOUR),
            limits: [limit(41)],
            sameAs: 1,
          }),
        ]),
        holding("edge-9", [
          account("claude", { limits: [limit(67)], sameAs: 1 }),
        ]),
        holding("edge-3", [account("work", { sameAs: 1 })], {
          state: "offline",
        }),
        machine("edge-5"),
      ],
      NOW
    );

    expect(others).toEqual([]);
    expect(work).toMatchObject({
      key: "edge-7\nwork",
      limits: [{ percent: 67 }],
      on: [
        { id: "work", machine: "edge-7" },
        { id: "claude", machine: "edge-9" },
      ],
      readAgo: null,
    });
  });

  test.each<[string, Partial<Account>, Partial<Account>, number]>([
    ["the hub says they are one", { sameAs: 1 }, { name: "x", sameAs: 1 }, 1],
    ["the hub says they are two", { sameAs: 1 }, { sameAs: 2 }, 2],
    ["their limits start over together", {}, { limits: [limit(67)] }, 1],
    [
      "only one machine can tell, and their limits start over together",
      { sameAs: 1 },
      {},
      1,
    ],
    [
      "one limit starts over at another time",
      {},
      { limits: [limit(10, at(4 * HOUR))] },
      2,
    ],
    ["neither has a limit", { limits: [] }, { limits: [] }, 2],
    [
      "both limits started over since they were read",
      { limits: [limit(10, at(-HOUR))] },
      { limits: [limit(10, at(-HOUR))] },
      2,
    ],
    ["nothing says when they start over", noReset, noReset, 2],
    ["their plans differ", {}, { plan: "Claude Pro" }, 2],
    ["their names differ", {}, { name: "Personal" }, 2],
    ["their agents differ", { sameAs: 1 }, { driver: "codex", sameAs: 1 }, 2],
    [
      "one waits for its sign-in",
      { sameAs: 1 },
      { sameAs: 1, signedIn: false },
      2,
    ],
  ])("of two machines, when %s", (_when, one, other, count) => {
    expect(
      fleetAccounts(
        [
          holding("edge-7", [account("work", one)]),
          holding("edge-9", [account("work", other)]),
        ],
        NOW
      )
    ).toHaveLength(count);
  });

  test("stay two on one machine, whatever they have in common", () => {
    const twice = [account("work", { sameAs: 1 })];

    expect(cards(...twice, ...twice)).toHaveLength(2);
  });

  test("name the machines they are on while those are few", () => {
    expect(textOn(1)).toEqual(["edge-1"]);
    expect(textOn(2)).toEqual(["edge-1 and edge-2"]);
    expect(textOn(3)).toEqual(["edge-1, edge-2, and edge-3"]);
    expect(textOn(9)).toEqual(["edge-1, edge-2, and 7 more"]);
  });

  test("say what is used, never more than was, and when it starts over", () => {
    const [card] = cards(
      account("work", { limits: [limit(99.6), limit(140), limit(7, null)] })
    );

    expect(card?.limits).toEqual([
      {
        isNearlyUsed: true,
        label: "Weekly",
        percent: 99,
        resets: "resets in 3h",
      },
      {
        isNearlyUsed: true,
        label: "Weekly",
        percent: 140,
        resets: "resets in 3h",
      },
      { isNearlyUsed: false, label: "Weekly", percent: 7, resets: null },
    ]);
  });

  test("give no percent for a limit that has started over since it was read", () => {
    const [card] = cards(
      account("work", { limits: [limit(97, at(-50 * MINUTE))] })
    );

    expect(card?.standing).toBe("has-room");
    expect(card?.limits).toEqual([
      {
        isNearlyUsed: false,
        label: "Weekly",
        percent: null,
        resets: "reset 50m ago",
      },
    ]);
  });

  test("read a date that is none as one they do not know", () => {
    const [card] = cards(account("work", { limits: [limit(20, "soon")] }));

    expect(card?.limits[0]?.resets).toBeNull();
    expect(card?.limits[0]?.percent).toBe(20);
  });

  test("say how old a reading is once it is more than an hour old", () => {
    const ages = [-59 * MINUTE, -HOUR, -61 * MINUTE, -72 * HOUR].map(
      (ms) => cards(account("work", { checkedAt: at(ms) }))[0]?.readAgo
    );

    expect(ages).toEqual([null, null, "1h ago", "3d ago"]);
    expect(cards(account("work", { checkedAt: null }))[0]?.readAgo).toBeNull();
  });
});

describe("why an account stops an agent", () => {
  test("is that it is signed out, or at a limit that has not started over", () => {
    expect(accountTrouble(account("work", { signedIn: false }), NOW)).toBe(
      "Its account is signed out"
    );
    expect(accountTrouble(account("work", { limits: [limit(100)] }), NOW)).toBe(
      "Its account is at its limit, which resets in 3h"
    );
    expect(
      accountTrouble(account("work", { limits: [limit(100, null)] }), NOW)
    ).toBe("Its account is at its limit");
  });

  test.each([
    ["has room", { limits: [limit(99.9)] }],
    ["has started over", { limits: [limit(100, at(-MINUTE))] }],
    ["does not say it is signed in", { signedIn: null }],
    [
      "was full hours ago, and does not say when it starts over",
      { checkedAt: at(-3 * HOUR), limits: [limit(100, null)] },
    ],
  ])("is not guessed where the account %s", (_, over) => {
    expect(accountTrouble(account("work", over), NOW)).toBeNull();
  });
});
