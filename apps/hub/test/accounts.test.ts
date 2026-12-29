import { describe, expect, test } from "bun:test";

import { accountTrouble, fleetAccounts } from "@/lib/accounts";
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

const holding = (
  name: string,
  accounts: readonly Account[],
  over: Partial<Machine> = {}
) => machine(name, { accounts: [...accounts], ...over });

const cards = (...accounts: readonly Account[]) =>
  fleetAccounts([holding("edge-7", accounts)], NOW);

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

  test("are two where two machines have one of the same name, and none on an offline machine", () => {
    const accounts = [account("work")];

    expect(
      fleetAccounts(
        [
          holding("edge-7", accounts),
          holding("edge-9", accounts),
          holding("edge-3", accounts, { state: "offline" }),
          machine("edge-5"),
        ],
        NOW
      ).map(({ machine: name }) => name)
    ).toEqual(["edge-7", "edge-9"]);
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
