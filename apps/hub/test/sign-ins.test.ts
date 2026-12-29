import { describe, expect, test } from "bun:test";

import { SIGN_IN_FAILURES } from "@/lib/sign-in-ask";
import {
  accountCalled,
  AGAIN,
  endedWords,
  hasSignedInSibling,
  isForCommand,
  isTooOldToSignIn,
  signInDriver,
  waitingSignIns,
} from "@/lib/sign-ins";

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

const CAN = { copying: { off: [], signsIn: true, unlisted: 0 } };
const WORK = account("claudeAgent_2", "Work", { signedIn: false });

describe("the page signs an account in", () => {
  test("on a machine whose devbox can, with an agent it knows and a home it named", () => {
    const { home: _, ...homeless } = WORK;
    const on = setUp("build-2", {}, CAN);

    expect(signInDriver(on, WORK)).toBe("claudeAgent");
    expect(
      signInDriver(on, account("codex_1", "Night", { driver: "codex" }))
    ).toBe("codex");
    expect(
      signInDriver(on, account("cursor_1", "Editor", { driver: "cursor" }))
    ).toBeNull();
    expect(signInDriver(on, homeless)).toBeNull();
  });

  test("not on one with an older devbox, one it cannot reach, or one it does not trust", () => {
    const old = setUp("build-2", {}, { copying: { off: [], unlisted: 0 } });
    const away = setUp("build-2", {}, { ...CAN, state: "offline" });
    const stranger = setUp("build-2", {}, { ...CAN, spoke: "untrusted" });

    expect(
      [old, away, stranger].map((each) => signInDriver(each, WORK))
    ).toEqual([null, null, null]);
    expect([old, away, stranger].map(isTooOldToSignIn)).toEqual([
      true,
      false,
      false,
    ]);
  });

  test("warns of the account before only once there is one of the same agent", () => {
    const on = setUp(
      "build-2",
      {},
      {
        accounts: [
          WORK,
          account("claudeAgent_3", "Home", { signedIn: false }),
          account("codex_1", "Night shift", { driver: "codex" }),
        ],
      }
    );

    expect(hasSignedInSibling(on, WORK, () => false)).toBe(false);
    expect(hasSignedInSibling(on, WORK, (id) => id === "claudeAgent_3")).toBe(
      true
    );
    expect(hasSignedInSibling(on, WORK, (id) => id === WORK.id)).toBe(false);
  });

  test("calls an account by its name, and by its id too where two have that name", () => {
    const on = setUp(
      "build-2",
      {},
      {
        accounts: [
          WORK,
          account("claudeAgent_3", "Work"),
          account("a1", "Home"),
        ],
      }
    );

    expect(
      ["a1", "claudeAgent_3", "gone_1"].map((id) => accountCalled(on, id))
    ).toEqual(["Home", "Work (claudeAgent_3)", "gone_1"]);
  });
});

const NAMES = { agent: "Codex", machine: "build-2", site: "auth.openai.com" };

describe("a sign-in that ended with nobody signed in", () => {
  const ways = [...SIGN_IN_FAILURES, "gone"] as const;

  test("has its own sentence for each way it ends, and says what to do next", () => {
    const said = ways.map((why) => endedWords(why, NAMES));

    expect(new Set(said).size).toBe(ways.length);

    for (const words of said) {
      expect(words).toEndWith(".");
      expect(words).not.toMatch(/undefined|server|_/u);
    }

    expect(
      ways.filter((why) => AGAIN[why] === null && !isForCommand(why))
    ).toEqual([]);
  });

  test("gets a new link in one press after a wrong code, one that came late, or one taken back", () => {
    expect(
      (["wrong-code", "late", "stopped", "gone"] as const).map(
        (why) => AGAIN[why]
      )
    ).toEqual([
      "Get a new link",
      "Get a new link",
      "Get a new link",
      "Get a new link",
    ]);
  });
});
