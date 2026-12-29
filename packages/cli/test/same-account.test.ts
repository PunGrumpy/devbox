import { describe, expect, test } from "bun:test";
import path from "node:path";

import { sameTag, WHO_HOLDS_MS } from "@devbox/daemon/same-account.ts";
import type { T3Reader } from "@devbox/daemon/t3-reader.ts";
import { fingerprint } from "@devbox/machine/signed.ts";
import { Effect, Option } from "effect";
import { constUndefined } from "effect/Function";

import {
  GOOD_CODE,
  leftIn,
  loginDir,
  machineToSignInOn,
  setNext,
  setOrg,
  setSeen,
  signingInOn,
} from "./support/agent-sign-in.ts";
import type { FakeAccount } from "./support/agent-sign-in.ts";
import { clockAt } from "./support/clock.ts";
import type { FakeMachine } from "./support/host.ts";
import { T3_AT } from "./support/t3.ts";

const KEY = "-made-up-hub-key-0123456789-abcdefghijklmno";
const OTHER_KEY = "-made-up-hub-key-9876543210-abcdefghijklmno";

const WORK = {
  id: "claude_work",
  driver: "claudeAgent",
  isSeen: true,
  who: "work@example.com",
} satisfies FakeAccount;

const HOME = {
  ...WORK,
  id: "claude_home",
  who: "home@example.com",
} satisfies FakeAccount;

const NOBODY = {
  id: "claude_nobody",
  driver: "claudeAgent",
} satisfies FakeAccount;

const TAG = /^[\da-f]{8}$/u;

const looksAt = (m: FakeMachine, account: FakeAccount) =>
  leftIn(m, account, "ran")?.match(/auth status|login status/gu)?.length ?? 0;

const saidBy = (m: FakeMachine, reader: T3Reader) =>
  Effect.map(
    reader.accounts(path.join(m.home, ".t3")),
    Option.match({
      onNone: () => ({ sameFor: null, tags: new Map<string, string>() }),
      onSome: ({ on, sameFor = null }) => ({
        sameFor,
        tags: new Map(
          on.flatMap(({ id, same }) =>
            same === undefined ? [] : [[id, same] as const]
          )
        ),
      }),
    })
  );

const aMoment = Effect.promise(async () => {
  await Bun.sleep(20);
});

const until = (
  m: FakeMachine,
  reader: T3Reader,
  isDone: (said: Effect.Success<ReturnType<typeof saidBy>>) => boolean
) =>
  Effect.gen(function* () {
    for (let tries = 0; tries < 250; tries += 1) {
      const said = yield* saidBy(m, reader);

      if (isDone(said)) {
        return said;
      }

      yield* aMoment;
    }

    throw new Error("the accounts never came to say that");
  });

const settled = (m: FakeMachine, reader: T3Reader) =>
  Effect.gen(function* () {
    yield* saidBy(m, reader);
    yield* Effect.forEach(Array.from({ length: 15 }), () => aMoment);

    return yield* saidBy(m, reader);
  });

const who = (email: string, org: string) => JSON.stringify([email, org]);

describe("the tag of an account", () => {
  const tag = sameTag(KEY, "claudeAgent", who("a@example.com", "org-1"));

  test("is eight hex characters, the same each time", () => {
    expect(tag).toMatch(TAG);
    expect(sameTag(KEY, "claudeAgent", who("a@example.com", "org-1"))).toBe(
      tag
    );
  });

  test.each([
    [
      "another hub",
      sameTag(OTHER_KEY, "claudeAgent", who("a@example.com", "org-1")),
    ],
    ["another agent", sameTag(KEY, "codex", who("a@example.com", "org-1"))],
    [
      "another organisation",
      sameTag(KEY, "claudeAgent", who("a@example.com", "org-2")),
    ],
    [
      "another person",
      sameTag(KEY, "claudeAgent", who("b@example.com", "org-1")),
    ],
  ] as const)("is another for %s", (_, other) => {
    expect(other).toMatch(TAG);
    expect(other).not.toBe(tag);
  });
});

describe("the tags a machine gives its accounts", () => {
  test("are one for one login under two ids, and two for two, and the agents are asked once", async () => {
    const twin = { ...WORK, id: "claude_twin" } satisfies FakeAccount;
    const m = machineToSignInOn([WORK, HOME, twin]);

    const { err } = await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        const reader = hub.t3ReaderFor(() => KEY);
        expect((yield* saidBy(m, reader)).tags.size).toBe(0);

        const { sameFor, tags } = yield* until(
          m,
          reader,
          (said) => said.tags.size === 3
        );

        expect(sameFor).toBe(fingerprint(KEY));
        expect(
          [...tags.values()].filter((each) => TAG.test(each))
        ).toHaveLength(3);
        expect(tags.get(WORK.id)).toBe(tags.get(twin.id) ?? "");
        expect(tags.get(WORK.id)).not.toBe(tags.get(HOME.id));
        yield* settled(m, reader);
      })
    );

    expect([WORK, HOME, twin].map((each) => looksAt(m, each))).toEqual([
      1, 1, 1,
    ]);
    expect(err).toBe("");
  });

  test("are none from Codex, from an account with no organisation, or from one nobody is signed in to, and those last are not asked", async () => {
    const codex = {
      id: "codex_team",
      driver: "codex",
      isSeen: true,
      who: "yes",
    } satisfies FakeAccount;

    const noOrg = { ...WORK, id: "claude_no_org", org: null };
    const emptyOrg = { ...WORK, id: "claude_empty_org", org: "" };
    const out = { ...HOME, id: "claude_out", isSeen: false };
    const m = machineToSignInOn([WORK, codex, noOrg, emptyOrg, out]);

    await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        const { tags } = yield* settled(
          m,
          hub.t3ReaderFor(() => KEY)
        );

        expect([...tags.keys()]).toEqual([WORK.id]);
      })
    );

    expect([codex, out].map((each) => looksAt(m, each))).toEqual([0, 0]);
  });

  test("are none, and no agent is asked, while no hub's key is known", async () => {
    const m = machineToSignInOn([WORK]);

    await signingInOn(m, (hub) =>
      Effect.gen(function* () {
        const said = yield* settled(m, hub.t3ReaderFor(constUndefined));

        expect(said.tags.size).toBe(0);
        expect(said.sameFor).toBeNull();
      })
    );

    expect(looksAt(m, WORK)).toBe(0);
  });

  test("follow who is signed in: at once after a sign-in here, within the hour after one elsewhere, and none once nobody is", async () => {
    const m = machineToSignInOn([WORK, NOBODY]);
    const { clock, skip } = clockAt(Date.parse(T3_AT) + 60_000);

    await signingInOn(
      m,
      (hub) =>
        Effect.gen(function* () {
          const reader = hub.t3ReaderFor(() => KEY);

          const { tags: before } = yield* until(
            m,
            reader,
            (said) => said.tags.size === 1
          );

          setNext(m, NOBODY, WORK.who);
          yield* hub.state({ act: "start", name: NOBODY.id });
          yield* hub.state({ act: "code", name: NOBODY.id, token: GOOD_CODE });
          const { tags: signedIn } = yield* saidBy(m, reader);
          expect(signedIn.get(NOBODY.id)).toBe(before.get(WORK.id) ?? "");

          setNext(m, WORK, "other@example.com");
          setOrg(m, WORK, "org-2");
          skip(WHO_HOLDS_MS - 1);
          const { tags: early } = yield* settled(m, reader);
          expect(early.get(WORK.id)).toBe(before.get(WORK.id) ?? "");

          skip(1);
          yield* until(
            m,
            reader,
            ({ tags }) => tags.get(WORK.id) !== before.get(WORK.id)
          );

          setSeen(m, WORK, false);
          const { tags: after } = yield* saidBy(m, reader);
          expect(after.has(WORK.id)).toBe(false);
        }),
      clock
    );
  });

  test("stay as they were while an agent does not answer", async () => {
    const m = machineToSignInOn([WORK]);
    const { clock, skip } = clockAt(Date.parse(T3_AT));

    await signingInOn(
      m,
      (hub) =>
        Effect.gen(function* () {
          const reader = hub.t3ReaderFor(() => KEY);

          const { tags } = yield* until(
            m,
            reader,
            (said) => said.tags.size === 1
          );

          yield* Effect.promise(
            async () =>
              await Bun.write(
                path.join(loginDir(m, WORK), "mode"),
                "no-command"
              )
          );
          skip(WHO_HOLDS_MS);
          const later = yield* settled(m, reader);
          expect(later.tags).toEqual(tags);
        }),
      clock
    );

    expect(looksAt(m, WORK)).toBe(2);
  });
});
