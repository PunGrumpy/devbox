import { describe, expect, test } from "bun:test";
import path from "node:path";

import {
  ANSWER_MS,
  CHECK_MS,
  LINK_MS,
  MOST_AT_ONCE,
} from "@devbox/daemon/sign-in.ts";
import {
  NO_ACCOUNT_TO_SIGN_IN,
  NO_SIGN_IN,
  SIGN_IN_MS,
  SIGN_IN_REFUSED,
} from "@devbox/machine/sign-in.ts";
import type { SignInFailure, SignInState } from "@devbox/machine/sign-in.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { Effect, Fiber, Option, Schedule } from "effect";

import {
  CLAUDE_LINK,
  CODEX_CODE,
  CODEX_LINK,
  GOOD_CODE,
  leftIn,
  machineToSignInOn,
  setMode,
  setNext,
  signingInOn,
  stillRuns,
} from "./support/agent-sign-in.ts";
import type { FakeAccount, Mode } from "./support/agent-sign-in.ts";
import { clockAt } from "./support/clock.ts";
import { waitFor } from "./support/run.ts";
import { signedOutCache, T3_AT } from "./support/t3.ts";

const WORK = {
  id: "claude_work",
  driver: "claudeAgent",
  next: "work@example.com",
} satisfies FakeAccount;

const TEAM = { id: "codex_team", driver: "codex" } satisfies FakeAccount;

const failed = (why: SignInFailure) =>
  ({ at: "failed", why }) satisfies SignInState;

const refused = (status: number, error: string) => ({
  status,
  body: { error },
});

const start = { act: "start", name: WORK.id } satisfies Fields;

const code = { act: "code", name: WORK.id, token: GOOD_CODE } satisfies Fields;

const look = { act: "look", name: WORK.id } satisfies Fields;

const stop = { act: "stop", name: WORK.id } satisfies Fields;

const gone = (
  m: Parameters<typeof stillRuns>[0],
  ...accounts: readonly FakeAccount[]
) =>
  waitFor(() =>
    accounts.some((account) => stillRuns(m, account)) ? undefined : true
  );

describe("signing an account of Claude Code in", () => {
  test("gives the link, takes the code and says it worked, with a home of its own and no browser", async () => {
    const m = machineToSignInOn([WORK]);

    const { err } = await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        const waiting = yield* hub.state(start);
        expect(waiting).toMatchObject({
          at: "waiting",
          driver: "claudeAgent",
          link: CLAUDE_LINK,
        });
        expect(waiting).toHaveProperty("secondsLeft", SIGN_IN_MS / 1000);
        expect(yield* hub.state(look)).toMatchObject({ at: "waiting" });
        expect(yield* hub.state(code)).toEqual({ at: "signed-in" });
        expect(yield* hub.state(look)).toEqual({ at: "signed-in" });
      })
    );

    expect(leftIn(m, WORK, "given")).toBe(GOOD_CODE);
    expect(leftIn(m, WORK, "env")).toBe("BROWSER=true\nNO_COLOR=1\n");
    expect(leftIn(m, WORK, "who")).toBe("work@example.com");
    expect(stillRuns(m, WORK)).toBe(false);
    expect(`${err}${JSON.stringify(m.calls)}`).not.toContain(
      GOOD_CODE.split("#")[0]
    );
    expect(err).not.toContain("claude.ai");
    expect(err).toContain(`${WORK.id} is signed in`);
  });

  test("says a code it does not take was wrong, and starts afresh with a new link", async () => {
    const m = machineToSignInOn([WORK]);
    const wrong = "$(id);`id`'\"~/.+=%\\#wrong";

    await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        yield* hub.state(start);
        expect(yield* hub.state({ ...code, token: wrong })).toEqual(
          failed("wrong-code")
        );
        expect(leftIn(m, WORK, "given")).toBe(wrong);
        expect(yield* hub.state(look)).toEqual(failed("wrong-code"));
        expect(yield* hub.state(start)).toMatchObject({ at: "waiting" });
        expect(yield* hub.state(code)).toEqual({ at: "signed-in" });
      })
    );
  });

  test("sees a sign-in that ended without a code from the hub", async () => {
    const m = machineToSignInOn([{ ...WORK, mode: "own-way-out" }]);

    await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        yield* hub.state(start);
        yield* waitFor(() => leftIn(m, WORK, "who") ?? undefined);
        yield* gone(m, WORK);
        yield* Effect.sleep(200);
        expect(yield* hub.state(look)).toEqual({ at: "signed-in" });
      })
    );
  });

  test("hands no code over once somebody signed the account in at the machine", async () => {
    const m = machineToSignInOn([WORK]);

    await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        yield* hub.state(start);
        yield* Effect.promise(
          async () =>
            await Bun.write(
              path.join(m.home, ".agent-accounts", WORK.id, "who"),
              "someone@example.com"
            )
        );
        expect(yield* hub.state(code)).toEqual({ at: "signed-in" });
      })
    );

    expect(leftIn(m, WORK, "given")).toBeNull();
    expect(leftIn(m, WORK, "who")).toBe("someone@example.com");
  });
});

describe("signing an account of Codex in", () => {
  test("gives the link and the code, and says it worked once the person agreed", async () => {
    const m = machineToSignInOn([TEAM]);
    const of = { name: TEAM.id };

    await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        expect(yield* hub.state({ ...of, act: "start" })).toMatchObject({
          at: "waiting",
          code: CODEX_CODE,
          driver: "codex",
          link: CODEX_LINK,
        });
        expect(
          yield* hub.ask({ ...of, act: "code", token: GOOD_CODE })
        ).toMatchObject({ body: { signIn: { at: "waiting" } } });
        setNext(m, TEAM, "yes");
        yield* gone(m, TEAM);
        yield* waitFor(() => (leftIn(m, TEAM, "who") === null ? undefined : 1));
        yield* Effect.sleep(200);
        expect(yield* hub.state({ ...of, act: "look" })).toEqual({
          at: "signed-in",
        });
      })
    );
  });
});

describe("what the machine takes from an agent", () => {
  const OTHER_ENDS: readonly (readonly [string, Mode, SignInFailure])[] = [
    ["a link to another place", "elsewhere", "wrong-link"],
    ["two links", "two-links", "wrong-link"],
    ["an end before the link", "early", "ended"],
    ["one too old to say who is signed in", "no-command", "old-agent"],
    ["one that prints without end", "endless", "ended"],
  ];

  test.each(OTHER_ENDS)("%s", async (_, mode, why) => {
    const m = machineToSignInOn([{ ...WORK, mode }]);

    await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        expect(yield* hub.state(start)).toEqual(failed(why));
        yield* gone(m, WORK);
      })
    );
  });

  test("a second link after the first was shown ends it", async () => {
    const m = machineToSignInOn([{ ...WORK, mode: "later-link" }]);

    await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        expect(yield* hub.state(start)).toMatchObject({ link: CLAUDE_LINK });
        setMode(m, WORK, "usual");

        const ended = yield* hub.state(look).pipe(
          Effect.repeat({
            schedule: Schedule.spaced(10),
            until: (state) => !("at" in state && state.at === "waiting"),
          }),
          Effect.timeoutOption(2000)
        );

        expect(ended).toEqual(Option.some(failed("wrong-link")));
        yield* gone(m, WORK);
      })
    );
  });

  test("a link in colours, in pieces and after a while", async () => {
    const m = machineToSignInOn([{ ...WORK, mode: "colours" }]);

    await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        expect(yield* hub.state(start)).toMatchObject({ link: CLAUDE_LINK });
        setMode(m, WORK, "slow");
        expect(yield* hub.state(start)).toMatchObject({ link: CLAUDE_LINK });
      })
    );
  });

  test("a codex too old to give a code", async () => {
    const m = machineToSignInOn([{ ...TEAM, mode: "no-command" }]);

    await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        expect(yield* hub.state({ act: "start", name: TEAM.id })).toEqual(
          failed("old-agent")
        );
      })
    );
  });

  test("an agent that is not there", async () => {
    const m = machineToSignInOn([{ ...WORK, program: "/nowhere/claude" }]);

    await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        expect(yield* hub.state(start)).toEqual(failed("no-agent"));
      })
    );
  });
});

describe("which accounts a hub may name", () => {
  test("not one that is signed in, whose login stays as it is", async () => {
    const m = machineToSignInOn([{ ...WORK, who: "someone@example.com" }]);

    await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        expect(yield* hub.state(start)).toEqual({ at: "signed-in" });
        expect(yield* hub.state(start)).toEqual({ at: "signed-in" });
      })
    );

    expect(leftIn(m, WORK, "ran")).toBe("auth status\nauth status\n");
    expect(leftIn(m, WORK, "who")).toBe("someone@example.com");
  });

  test("one in the agent's usual home, and none that is off, in a home somebody chose, of another agent or unknown", async () => {
    const usual = { ...WORK, id: "claude_usual", homePath: "" };
    const own = { ...WORK, id: "claude_own", homePath: "~/my-claude" };
    const off = { ...WORK, id: "claude_off", enabled: false };
    const m = machineToSignInOn([usual, own, off]);

    await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        expect(
          yield* hub.state({ act: "start", name: usual.id })
        ).toMatchObject({ at: "waiting" });

        for (const name of [
          own.id,
          off.id,
          "cursor",
          "../.ssh",
          "",
          "__proto__",
        ]) {
          expect(yield* hub.ask({ act: "start", name })).toEqual(
            refused(404, NO_ACCOUNT_TO_SIGN_IN)
          );
        }
      })
    );

    expect(leftIn(m, own, "ran")).toBeNull();
    expect(leftIn(m, off, "ran")).toBeNull();
  });

  test("and nothing else in its ask", async () => {
    const m = machineToSignInOn([WORK]);

    const ASKS: readonly Fields[] = [
      { name: WORK.id },
      { act: "sign-out", name: WORK.id },
      { act: "code", name: WORK.id },
      { ...start, token: GOOD_CODE },
      { ...code, token: "no-second-part" },
      { ...code, token: `${GOOD_CODE}\nrm -rf ~` },
      { ...code, token: `${GOOD_CODE} ` },
      { ...code, token: `${"a".repeat(513)}#b` },
      { ...code, token: `\u001B[A${GOOD_CODE}` },
    ];

    await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        for (const fields of ASKS) {
          expect(yield* hub.ask(fields)).toEqual(refused(400, SIGN_IN_REFUSED));
        }

        for (const fields of [look, code, stop]) {
          expect(yield* hub.ask(fields)).toEqual(refused(404, NO_SIGN_IN));
        }
      })
    );

    expect(leftIn(m, WORK, "ran")).toBeNull();
  });
});

describe("how a sign-in ends", () => {
  test("taken back: the command goes at once, also one that does not want to", async () => {
    const m = machineToSignInOn([{ ...WORK, mode: "stubborn" }]);

    await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        yield* hub.state(start);
        expect(stillRuns(m, WORK)).toBe(true);
        expect(yield* hub.state(stop)).toEqual(failed("stopped"));
        yield* gone(m, WORK);
        expect(yield* hub.state(code)).toEqual(failed("stopped"));
      })
    );

    expect(leftIn(m, WORK, "given")).toBeNull();
  });

  test("asked for again: the one before ends first", async () => {
    const m = machineToSignInOn([WORK]);

    await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        yield* hub.state(start);
        const [first] = (leftIn(m, WORK, "pids") ?? "").split("\n");
        expect(yield* hub.state(start)).toMatchObject({ at: "waiting" });
        expect(() => process.kill(Number(first), 0)).toThrow();
        expect(stillRuns(m, WORK)).toBe(true);
      })
    );

    expect(await Effect.runPromise(gone(m, WORK))).toBe(true);
  });

  test(`one more than ${MOST_AT_ONCE} at once ends the one that waits longest`, async () => {
    const all = Array.from({ length: MOST_AT_ONCE + 1 }, (_, i) => ({
      ...WORK,
      id: `claude_${i}`,
    }));

    const m = machineToSignInOn(all);

    await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        for (const { id } of all) {
          expect(yield* hub.state({ act: "start", name: id })).toMatchObject({
            at: "waiting",
          });
        }

        const now = yield* Effect.forEach(all, ({ id }) =>
          Effect.map(hub.state({ act: "look", name: id }), (state) =>
            "at" in state ? state.at : null
          )
        );

        expect(now).toEqual(["failed", "waiting", "waiting", "waiting"]);
      })
    );

    expect(await Effect.runPromise(gone(m, ...all))).toBe(true);
  });

  test("on its own time: no link, nobody came, and no answer to a code", async () => {
    const m = machineToSignInOn([{ ...WORK, mode: "never" }]);
    const { asleepFor, clock, skip } = clockAt(Date.parse(T3_AT));

    await signingInOn(
      m,
      (hub) =>
        Effect.gen(function* () {
          const asked = yield* Effect.forkChild(hub.state(start));
          yield* Effect.promise(async () => {
            await asleepFor(LINK_MS);
          });
          skip(ANSWER_MS);
          expect(yield* Fiber.join(asked)).toEqual({ at: "asking" });
          const later = yield* Effect.forkChild(hub.state(look));
          yield* Effect.promise(async () => {
            await asleepFor(ANSWER_MS);
          });
          skip(LINK_MS - ANSWER_MS);
          yield* Fiber.join(later);
          yield* gone(m, WORK);
          expect(yield* hub.state(look)).toEqual(failed("no-link"));

          setMode(m, WORK, "usual");
          expect(yield* hub.state(start)).toMatchObject({ at: "waiting" });
          skip(SIGN_IN_MS - 1000);
          expect(yield* hub.state(look)).toMatchObject({ secondsLeft: 1 });
          skip(1000);
          yield* gone(m, WORK);
          expect(yield* hub.state(look)).toEqual(failed("late"));
        }),
      clock
    );

    expect(CHECK_MS).toBeGreaterThan(ANSWER_MS);
  });

  test("with the process that runs it", async () => {
    const m = machineToSignInOn([WORK, TEAM]);

    await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        yield* hub.state(start);
        yield* hub.state({ act: "start", name: TEAM.id });
        expect([stillRuns(m, WORK), stillRuns(m, TEAM)]).toEqual([true, true]);
      })
    );

    expect(await Effect.runPromise(gone(m, WORK, TEAM))).toBe(true);
  });
});

describe("two accounts that are one", () => {
  const HOME = {
    ...WORK,
    id: "claude_home",
    next: "work@example.com",
  } satisfies FakeAccount;

  const signInHome = { act: "start", name: HOME.id } satisfies Fields;
  const codeHome = { ...code, name: HOME.id } satisfies Fields;

  test("are told by their ids, and the second may sign in again, as itself or as somebody else", async () => {
    const m = machineToSignInOn([{ ...WORK, who: "work@example.com" }, HOME]);

    const { err } = await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        yield* hub.state(signInHome);

        const same = {
          at: "signed-in",
          same: WORK.id,
        } satisfies SignInState;

        expect(yield* hub.state(codeHome)).toEqual(same);
        expect(yield* hub.state(signInHome)).toMatchObject({ at: "waiting" });
        expect(yield* hub.state({ ...codeHome, token: "wrong#one" })).toEqual(
          failed("wrong-code")
        );
        expect(leftIn(m, HOME, "who")).toBe("work@example.com");
        expect(yield* hub.state(signInHome)).toMatchObject({ at: "waiting" });
        setNext(m, HOME, "home@example.com");
        expect(yield* hub.state(codeHome)).toEqual({ at: "signed-in" });
        expect(yield* hub.state(signInHome)).toEqual({ at: "signed-in" });
        expect(yield* hub.state(start)).toEqual({ at: "signed-in" });
      })
    );

    expect(err).not.toContain("@");
    expect(leftIn(m, WORK, "who")).toBe("work@example.com");
  });

  test("the second may not once somebody else signed in there, or after a while", async () => {
    const m = machineToSignInOn([{ ...WORK, who: "work@example.com" }, HOME]);
    const { clock, skip } = clockAt(Date.parse(T3_AT));

    await signingInOn(
      m,
      (hub) =>
        Effect.gen(function* () {
          yield* hub.state(signInHome);
          yield* hub.state(codeHome);
          skip(SIGN_IN_MS);
          expect(yield* hub.state(signInHome)).toEqual({ at: "signed-in" });
        }),
      clock
    );

    expect(leftIn(m, HOME, "ran")?.match(/auth login/gu)).toHaveLength(1);
  });
});

describe("the report after a sign-in", () => {
  test("says signed in before T3 Code has looked, and what T3 Code says once it has", async () => {
    const m = machineToSignInOn([WORK]);
    const at = Date.parse(T3_AT) + 60_000;
    const { clock } = clockAt(at);
    const baseDir = path.join(m.home, ".t3");
    const cache = path.join(baseDir, "caches", `${WORK.id}.json`);

    await signingInOn(
      m,
      (hub) =>
        Effect.gen(function* () {
          const said = Effect.map(
            hub.t3Reader.accounts(baseDir),
            (found) => Option.getOrThrow(found).on[0]?.signedIn
          );

          expect(yield* said).toBe(false);
          yield* hub.state(start);
          expect(yield* said).toBe(false);
          yield* hub.state(code);
          expect(yield* said).toBe(true);

          yield* Effect.promise(
            async () =>
              await Bun.write(
                cache,
                JSON.stringify({
                  ...signedOutCache(WORK.driver),
                  checkedAt: new Date(at + 1).toISOString(),
                })
              )
          );
          expect(yield* said).toBe(false);
        }),
      clock
    );
  });
});
