import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";

import type {
  SignInAnswer,
  SignInAsk,
  SignInState,
} from "@/lib/sign-in-request";
import { createSigningIn, isDoneHere, turnOf } from "@/lib/signing-in";
import type { Who } from "@/lib/signing-in";

import { account } from "./support/copying";
import { machine } from "./support/machine";

const NOW = Date.parse("2026-12-29T09:00:00Z");
const SECOND = 1000;
const LINK = "https://claude.ai/oauth/authorize?code=true&state=made-up";
const PAGE = "https://auth.openai.com/codex/device";
const CODE = "made-up-code#made-up-state";

const HOME = {
  account: "claudeAgent_2",
  driver: "claudeAgent",
  machine: "build-2",
} satisfies Who;

const WORK = { ...HOME, account: "claudeAgent_3" } satisfies Who;
const NIGHT = { ...HOME, account: "codex_1", driver: "codex" } satisfies Who;

const said = (state: SignInState) =>
  ({ kind: "state", state }) satisfies SignInAnswer;

const linked = (secondsLeft = 900) =>
  said({ at: "waiting", driver: "claudeAgent", link: LINK, secondsLeft });

const coded = said({
  at: "waiting",
  code: "ABCD-12345",
  driver: "codex",
  link: PAGE,
  secondsLeft: 900,
});

const unsure = (message: string) =>
  ({ kind: "unsure", message }) satisfies SignInAnswer;

const gone = {
  kind: "gone",
  message: "That sign-in no longer waits on build-2. Start it again.",
} satisfies SignInAnswer;

interface Asked extends Pick<Who, "account" | "machine"> {
  readonly act: SignInAsk["act"];
}

const tabWith = (
  answers: (SignInAnswer | Promise<SignInAnswer>)[],
  kept = new Map<string, string>()
) => {
  const asked: Asked[] = [];
  const left: string[] = [];

  const store = createSigningIn({
    ask: async (to, { account: id, act }) => {
      asked.push({ act, account: id, machine: to });

      return act === "stop"
        ? said({ at: "failed", why: "stopped" })
        : await (answers.shift() ?? unsure("Nothing more was planned."));
    },
    onSignedOut: () => {
      left.push("signed out");
    },
    storage: () => ({
      getItem: (key) => kept.get(key) ?? null,
      removeItem: (key) => {
        kept.delete(key);
      },
      setItem: (key, value) => {
        kept.set(key, value);
      },
    }),
  });

  const acts = () => asked.map(({ account: id, act }) => `${act} ${id}`);

  return { acts, kept, left, store, turn: () => store.getState().open?.turn };
};

const settled = async (turns = 20) => {
  await Promise.resolve();

  if (turns > 1) {
    await settled(turns - 1);
  }
};

const pass = async (seconds: number) => {
  jest.advanceTimersByTime(seconds * SECOND);
  await settled();
};

const passing = async (seconds: number, times: number) => {
  await pass(seconds);

  if (times > 1) {
    await passing(seconds, times - 1);
  }
};

const linkedTab = async (...answers: SignInAnswer[]) => {
  const tab = tabWith([linked(), ...answers]);

  tab.store.start(HOME);
  await settled();

  return tab;
};

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
});

afterEach(() => {
  jest.useRealTimers();
});

describe("a sign-in this page has open", () => {
  test("goes from asking to the link, the code and signed in, and then closes", async () => {
    const { acts, kept, store, turn } = tabWith([
      said({ at: "asking" }),
      linked(),
      said({ at: "checking" }),
      said({ at: "signed-in" }),
    ]);

    store.start(HOME);
    expect(turn()).toEqual({ phase: "asking" });

    await settled();
    await pass(0.5);
    expect(turn()).toMatchObject({
      offer: { driver: "claudeAgent", link: LINK },
      phase: "waiting",
      trouble: null,
    });
    expect([...kept.values()]).toEqual([JSON.stringify(HOME)]);

    store.send(CODE);
    expect(turn()).toMatchObject({ phase: "checking" });

    await settled();
    await pass(0.5);
    expect(store.getState().open).toBeNull();
    expect(isDoneHere(store.getState(), "build-2", HOME.account)).toBe(true);
    expect(isDoneHere(store.getState(), "build-3", HOME.account)).toBe(false);
    expect(kept.size).toBe(0);
    expect(acts()).toEqual([
      "start claudeAgent_2",
      "look claudeAgent_2",
      "code claudeAgent_2",
      "look claudeAgent_2",
    ]);
  });

  test("never keeps the code, in what the page shows or in the tab", async () => {
    const { kept, store } = await linkedTab(said({ at: "checking" }));

    store.send(CODE);
    expect(JSON.stringify([store.getState(), ...kept])).not.toContain(CODE);
    await settled();
    expect(JSON.stringify([store.getState(), ...kept])).not.toContain(CODE);
  });

  test("asks nothing while a person has only the link, and every ten seconds with Codex", async () => {
    const claude = await linkedTab();

    await pass(60);
    expect(claude.acts()).toEqual(["start claudeAgent_2"]);

    const codex = tabWith([coded, coded, said({ at: "signed-in" })]);

    codex.store.start(NIGHT);
    await settled();
    await pass(9);
    expect(codex.acts()).toHaveLength(1);

    await pass(1);
    await pass(10);
    expect(codex.acts()).toEqual([
      "start codex_1",
      "look codex_1",
      "look codex_1",
    ]);
    expect(isDoneHere(codex.store.getState(), "build-2", "codex_1")).toBe(true);
  });

  test("is one at most, and opening another ends the one before", async () => {
    const { acts, store } = await linkedTab(linked());

    store.start(WORK);
    await settled();

    const now = store.getState();

    expect(turnOf(now, "build-2", HOME.account)).toBeNull();
    expect(turnOf(now, "build-2", WORK.account)?.phase).toBe("waiting");
    expect(acts()).toEqual([
      "start claudeAgent_2",
      "stop claudeAgent_2",
      "start claudeAgent_3",
    ]);
  });

  test("is not left for another while its code is checked", async () => {
    const { acts, store } = await linkedTab(said({ at: "checking" }));

    store.send(CODE);
    store.start(WORK);
    await settled();

    expect(store.getState().open?.who.account).toBe(HOME.account);
    expect(acts()).not.toContain("start claudeAgent_3");
  });

  test("starts again only once the machine has ended the one before", async () => {
    const slow = Promise.withResolvers<SignInAnswer>();
    const { acts, store } = tabWith([slow.promise, linked()]);

    store.start(HOME);
    await settled();
    store.takeBack();
    store.start(HOME);
    await settled();
    expect(acts()).toEqual(["start claudeAgent_2"]);

    slow.resolve(linked());
    await settled();
    expect(acts()).toEqual([
      "start claudeAgent_2",
      "stop claudeAgent_2",
      "start claudeAgent_2",
    ]);
    expect(store.getState().open?.turn.phase).toBe("waiting");
  });

  test("ends on the machine when it is taken back, and has nothing to end once it failed", async () => {
    const { acts, kept, store } = await linkedTab(
      said({ at: "failed", why: "wrong-code" })
    );

    store.takeBack();
    await settled();
    expect(store.getState().open).toBeNull();
    expect(kept.size).toBe(0);

    store.start(HOME);
    await settled();
    expect(store.getState().open?.turn).toEqual({
      phase: "failed",
      why: "wrong-code",
    });

    store.takeBack();
    await settled();
    expect(acts()).toEqual([
      "start claudeAgent_2",
      "stop claudeAgent_2",
      "start claudeAgent_2",
    ]);
  });

  test("says which other account has the same login, though it is signed in", async () => {
    const { store, turn } = await linkedTab(
      said({ at: "signed-in", same: "claudeAgent_3" })
    );

    store.send(CODE);
    await settled();

    expect(turn()).toEqual({ phase: "same", same: "claudeAgent_3" });
    expect(isDoneHere(store.getState(), "build-2", HOME.account)).toBe(true);
  });
});

describe("a sign-in that goes wrong", () => {
  test("ends here when its time is over, though the machine says nothing", async () => {
    const { store, turn } = tabWith([linked(20)]);

    store.start(HOME);
    await settled();
    await pass(19);
    expect(turn()?.phase).toBe("waiting");

    await pass(2);
    expect(turn()).toEqual({ phase: "failed", why: "late" });
  });

  test.each([
    ["leads elsewhere", { kind: "elsewhere" } satisfies SignInAnswer],
    ["is another agent's", coded],
  ])("is ended when its link %s", async (_, answer) => {
    const { acts, store, turn } = tabWith([answer]);

    store.start(HOME);
    await settled();

    expect(turn()).toEqual({ phase: "failed", why: "wrong-link" });
    expect(acts()).toEqual(["start claudeAgent_2", "stop claudeAgent_2"]);
  });

  test("keeps the link when the machine did not answer about the code, and takes it again", async () => {
    const { acts, store, turn } = await linkedTab(
      unsure("build-2 did not answer in time. Try again."),
      said({ at: "signed-in" })
    );

    store.send(CODE);
    await settled();
    expect(turn()).toMatchObject({
      offer: { link: LINK },
      phase: "waiting",
      trouble: "build-2 did not answer in time. Try again.",
    });

    store.send(CODE);
    await settled();
    expect(store.getState().open).toBeNull();
    expect(acts().filter((act) => act.startsWith("code"))).toHaveLength(2);
  });

  test("says why it never started", async () => {
    const { store, turn } = tabWith([
      unsure("build-2 runs an older devbox. Update it, then try again."),
    ]);

    store.start(HOME);
    await settled();

    expect(turn()).toEqual({
      message: "build-2 runs an older devbox. Update it, then try again.",
      phase: "refused",
    });
  });

  test("is over when the machine knows nothing of it any more", async () => {
    const { store, turn } = await linkedTab(gone);

    store.send(CODE);
    await settled();

    expect(turn()).toEqual({ phase: "failed", why: "gone" });
  });

  test("gives up on a machine that never says what came of the code", async () => {
    const lost = unsure("build-2 is offline.");

    const { store, turn } = await linkedTab(
      said({ at: "checking" }),
      ...Array.from({ length: 6 }, () => lost)
    );

    store.send(CODE);
    await settled();
    await pass(1);
    expect(turn()).toMatchObject({
      phase: "checking",
      trouble: "build-2 is offline.",
    });

    await passing(4, 5);

    expect(turn()).toEqual({
      message: "build-2 is offline.",
      phase: "refused",
    });
  });

  test("closes for a person the hub signed out", async () => {
    const { kept, left, store } = await linkedTab({ kind: "signed-out" });

    store.send(CODE);
    await settled();

    expect(left).toEqual(["signed out"]);
    expect(store.getState()).toEqual({ done: new Set(), open: null });
    expect(kept.size).toBe(0);
  });
});

const KEPT = "devbox-signing-in";

const reloaded = async (kept: string, ...answers: SignInAnswer[]) => {
  const tab = tabWith(answers, new Map([[KEPT, kept]]));

  tab.store.subscribe(() => {
    tab.acts();
  });
  await settled();

  return tab;
};

describe("a page loaded again", () => {
  test("goes on with the sign-in that its tab had open", async () => {
    const { acts, store } = await reloaded(JSON.stringify(HOME), linked(300));

    expect(acts()).toEqual(["look claudeAgent_2"]);
    expect(store.getState().open?.turn).toMatchObject({
      offer: { endsAt: NOW + 300 * SECOND, link: LINK },
      phase: "waiting",
    });
  });

  test("goes on with one whose start it never heard back from, as when it was loaded again too soon", async () => {
    const { kept, store } = tabWith([unsure("The hub did not answer.")]);

    store.start(HOME);
    await settled();
    expect(store.getState().open?.turn.phase).toBe("refused");

    const again = await reloaded([...kept.values()].join(""), linked());

    expect(again.store.getState().open?.turn.phase).toBe("waiting");
  });

  test("shows nothing when the machine no longer has it, or the tab held nothing it can read", async () => {
    const over = await reloaded(JSON.stringify(HOME), gone);

    expect(over.store.getState().open).toBeNull();
    expect(over.kept.size).toBe(0);

    const strange = await reloaded('{"account":1}');

    expect(strange.store.getState().open).toBeNull();
    expect(strange.acts()).toEqual([]);
  });
});

describe("an account this page saw signed in", () => {
  test("counts until its machine says so itself", async () => {
    const { store } = await linkedTab(said({ at: "signed-in" }));

    store.send(CODE);
    await settled();

    const reports = (signedIn: boolean | null) =>
      machine("build-2", {
        accounts: [account(HOME.account, "Home", { signedIn })],
      });

    store.settle(reports(null));
    store.settle(machine("build-2"));
    expect(isDoneHere(store.getState(), "build-2", HOME.account)).toBe(true);

    store.settle(reports(true));
    expect(isDoneHere(store.getState(), "build-2", HOME.account)).toBe(false);
  });
});
