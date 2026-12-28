import { describe, expect, test } from "bun:test";

import { waitingSignIns } from "@/lib/sign-ins";

import { account, setUp } from "./support/copying";

const waiting = (
  accounts: readonly ReturnType<typeof account>[],
  agents: readonly ("claude" | "codex")[] = ["claude", "codex"]
) =>
  waitingSignIns(
    setUp("build-2", { agents, apps: ["t3"] }, { accounts: [...accounts] })
  ).map(({ id }) => id);

describe("an account waits for a sign-in", () => {
  test("when its machine says that it is not signed in, whatever the agent", () => {
    expect(
      waiting([
        account("claudeAgent_2", "Work", { signedIn: false }),
        account("claudeAgent_3", "Home"),
        account("cursor_1", "Editor", { driver: "cursor", signedIn: false }),
      ])
    ).toEqual(["claudeAgent_2", "cursor_1"]);
  });

  test("when T3 Code has not looked at it yet and its agent is there to sign in with", () => {
    const unread = { checkedAt: null, signedIn: null };

    const accounts = [
      account("claudeAgent_2", "Work", unread),
      account("codex_1", "Night shift", { ...unread, driver: "codex" }),
    ];

    expect(waiting(accounts)).toEqual(["claudeAgent_2", "codex_1"]);
    expect(waiting(accounts, ["claude"])).toEqual(["claudeAgent_2"]);
  });

  test("not when T3 Code looked and could not tell, as for one that runs on a key", () => {
    expect(
      waiting([account("claudeAgent_2", "Work", { signedIn: null })])
    ).toEqual([]);
  });

  test("not on a machine that names no accounts", () => {
    expect(waitingSignIns(setUp("build-2", {}, {}))).toEqual([]);
  });
});
