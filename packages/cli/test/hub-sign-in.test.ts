import { afterEach, describe, expect, jest, test } from "bun:test";

import {
  NO_ACCOUNT_TO_SIGN_IN,
  NO_SIGN_IN,
  SIGN_IN_FAILURES,
  SIGN_IN_MS,
} from "@devbox/machine/sign-in.ts";
import { Schema } from "effect";

import { askedOf, recordIn } from "../src/hub/record.ts";
import {
  CLAUDE_LINK,
  CODEX_CODE,
  CODEX_LINK,
  GOOD_CODE,
} from "./support/agent-sign-in.ts";
import { SIGNED_IN } from "./support/callers.ts";
import { machineOver, saying, workerOver } from "./support/devboxd.ts";
import { readJson } from "./support/json.ts";
import { databaseOver, memorySql } from "./support/record.ts";

const HUBS = [
  ["devbox hub", machineOver],
  ["the hub on Cloudflare", workerOver],
] as const;

const SIGN_IN = "/api/machines/edge-7/sign-in";

const ACCOUNT = "claude_work";

const WAITING = {
  at: "waiting",
  driver: "claudeAgent",
  link: CLAUDE_LINK,
  secondsLeft: 899,
};

const CODEX = {
  at: "waiting",
  driver: "codex",
  link: CODEX_LINK,
  code: CODEX_CODE,
  secondsLeft: 899,
};

const ErrorSaid = Schema.Struct({ error: Schema.String });

const Rows = Schema.Struct({
  rows: Schema.Array(
    Schema.Struct({
      action: Schema.String,
      machine: Schema.String,
      about: Schema.Record(Schema.String, Schema.String),
      outcome: Schema.String,
      by: Schema.Struct({ login: Schema.String }),
    })
  ),
});

const answering = (signIn: Schema.Json) => saying(200, { signIn });

const start = { act: "start", account: ACCOUNT };

const code = { act: "code", account: ACCOUNT, code: GOOD_CODE };

afterEach(() => {
  jest.useRealTimers();
});

describe.each(HUBS)("the sign-in of an account, over %s", (_hub, hubOver) => {
  const asksOf = (says: ReturnType<typeof saying>) => {
    const { ask, asked } = hubOver({ says });

    return {
      asked,
      send: async (body: Schema.Json) =>
        await ask("POST", SIGN_IN, { body: JSON.stringify(body) }),
    };
  };

  test("signs what to do, the account's id and the code, and nothing else", async () => {
    const { asked, send } = asksOf(answering(WAITING));

    await send(start);
    await send({ ...start, act: "look" });
    await send(code);
    await send({ ...start, act: "stop" });

    expect(asked).toEqual([
      { do: "sign-in", act: "start", name: ACCOUNT },
      { do: "sign-in", act: "look", name: ACCOUNT },
      { do: "sign-in", act: "code", name: ACCOUNT, token: GOOD_CODE },
      { do: "sign-in", act: "stop", name: ACCOUNT },
    ]);
  });

  test("is refused before anything is signed when it names more, or no such code", async () => {
    const { asked, send } = asksOf(answering(WAITING));

    const replies = await Array.fromAsync(
      [
        {},
        { act: "start" },
        { ...start, act: "sign-out" },
        { ...start, home: "~/.ssh" },
        { ...start, driver: "codex" },
        { ...start, code: GOOD_CODE },
        { ...start, account: "../.ssh" },
        { ...start, account: "" },
        { act: "code", account: ACCOUNT },
        { ...code, code: "no-second-part" },
        { ...code, code: `${GOOD_CODE}\nid` },
        { ...code, code: `${"a".repeat(600)}#b` },
      ],
      send
    );

    expect(replies.map(({ status }) => status)).toEqual(replies.map(() => 400));
    expect(JSON.stringify(replies)).not.toContain("made-up-code");
    expect(asked).toEqual([]);
  });

  test("passes on what the machine says, each with the status it stands for", async () => {
    const states = [
      [{ at: "asking" }, 202],
      [WAITING, 202],
      [CODEX, 202],
      [{ at: "checking" }, 202],
      [{ at: "signed-in" }, 200],
      [{ at: "signed-in", same: "claudeAgent" }, 200],
      ...SIGN_IN_FAILURES.map((why) => [{ at: "failed", why }, 409] as const),
    ] as const;

    const replies = await Promise.all(
      states.map(async ([state]) => await asksOf(answering(state)).send(start))
    );

    expect(replies.map(({ status }) => status)).toEqual(
      states.map(([, status]) => status)
    );

    for (const [i, [state]] of states.entries()) {
      expect(JSON.parse(String(replies[i]?.body))).toMatchObject(state);
    }
  });

  test.each([
    [
      "a link to another place",
      { ...WAITING, link: "https://claude.ai.example.com/oauth/authorize?z-1" },
    ],
    [
      "a link with another scheme",
      { ...WAITING, link: "data:text/html,claude.ai" },
    ],
    [
      "a link with more behind it",
      { ...WAITING, link: `${CLAUDE_LINK}\nhttps://example.com` },
    ],
    ["the other agent's link", { ...WAITING, link: CODEX_LINK }],
    ["a code of another shape", { ...CODEX, code: "<b>A1B2</b>" }],
    ["a time that is none", { ...WAITING, secondsLeft: 1e9 }],
    ["a reason it does not know", { at: "failed", why: "someone@example.com" }],
    ["no state", { at: "elsewhere" }],
  ])("shows nothing of %s", async (_, state) => {
    const reply = await asksOf(answering(state)).send(start);

    expect(reply.status).toBe(502);
    expect(String(reply.body)).not.toContain("example.com");
    expect(readJson(ErrorSaid, String(reply.body)).error).toContain(
      "so it shows no link"
    );
  });

  test("leaves out what else a machine says", async () => {
    const reply = await asksOf(
      answering({ at: "signed-in", email: "someone@example.com" })
    ).send(start);

    expect(JSON.parse(String(reply.body))).toEqual({ at: "signed-in" });
  });

  test.each([
    [400, "this spoke does not do that", 409, "runs an older devbox. Update"],
    [404, NO_ACCOUNT_TO_SIGN_IN, 404, "has no such account"],
    [404, NO_SIGN_IN, 404, "no longer waits on edge-7"],
  ])(
    "says what to do when the machine answers %i, %s",
    async (status, error, replied, says) => {
      const reply = await asksOf(saying(status, { error })).send(start);

      expect(reply.status).toBe(replied);
      expect(readJson(ErrorSaid, String(reply.body)).error).toContain(says);
    }
  );
});

test("the hub writes down no code, whatever a sign-in is asked with", () => {
  const asked = askedOf("edge-7", "sign-in", {
    act: "code",
    name: ACCOUNT,
    token: GOOD_CODE,
  });

  expect(JSON.stringify(asked)).toContain(ACCOUNT);
  expect(JSON.stringify(asked)).not.toContain(GOOD_CODE);
});

describe.each(HUBS)("the record of a sign-in, over %s", (_hub, hubOver) => {
  const recording = () => {
    const sql = memorySql();
    let now: Schema.Json = WAITING;

    const { ask } = hubOver({
      record: recordIn(databaseOver(sql)),
      says: () => answering(now)(),
    });

    return {
      sql,
      send: async (body: Schema.Json, state: Schema.Json) => {
        now = state;
        await ask("POST", SIGN_IN, { body: JSON.stringify(body) });
      },
      rows: async () => {
        const reply = await ask("GET", "/api/record");

        return readJson(Rows, String(reply.body)).rows;
      },
    };
  };

  const row = {
    action: "sign-in",
    machine: "edge-7",
    about: { account: ACCOUNT },
    by: { login: SIGNED_IN.user.login },
  };

  test("is one row: who began it, for which account, and how it ended", async () => {
    const { rows, send, sql } = recording();

    await send(start, WAITING);
    expect(await rows()).toMatchObject([{ ...row, outcome: "started" }]);
    await send({ ...start, act: "look" }, WAITING);
    await send(code, { at: "checking" });
    expect(await rows()).toMatchObject([{ ...row, outcome: "started" }]);
    await send({ ...start, act: "look" }, { at: "signed-in" });
    await send({ ...start, act: "look" }, { at: "signed-in" });
    expect(await rows()).toMatchObject([{ ...row, outcome: "done" }]);

    const kept = JSON.stringify(sql("SELECT * FROM record"));
    expect(kept).not.toContain("made-up");
    expect(kept).not.toContain("https");
  });

  test("says why one failed, at once or later, and leaves the ones before as they are", async () => {
    const { rows, send } = recording();
    const late = { at: "failed", why: "late" };

    await send(start, { at: "failed", why: "no-agent" });
    await send(start, WAITING);
    await send({ ...start, act: "look" }, late);
    await send(start, WAITING);
    await send({ ...start, account: "other" }, { at: "signed-in" });

    const kept = await rows();

    expect(
      kept.map(({ about, outcome }) => [
        about.account,
        outcome,
        about.why ?? null,
      ])
    ).toEqual([
      ["other", "done", null],
      [ACCOUNT, "started", null],
      [ACCOUNT, "failed", "late"],
      [ACCOUNT, "failed", "no-agent"],
    ]);
  });

  test("does not call one started forever: nobody asked how it ended", async () => {
    const { rows, send } = recording();

    await send(start, WAITING);
    jest.useFakeTimers({ now: Date.now() + SIGN_IN_MS + 1000 });

    expect(await rows()).toMatchObject([{ ...row, outcome: "unknown" }]);
  });
});
