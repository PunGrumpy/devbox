import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";

import { NOTHING_TO_COPY } from "@devbox/daemon/copy.ts";
import { ACCOUNTS_REFUSED, MOST_ACCOUNTS } from "@devbox/machine/accounts.ts";
import {
  ALREADY_RUNNING,
  newNonce,
  signRequest,
} from "@devbox/machine/signed.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { Schema } from "effect";

import {
  accountsField,
  homeOn,
  inputOf,
  listsOn,
  machineToCopyTo,
  t3SettingsFile,
  t3SettingsOn,
  TEAM,
  WORK,
} from "./support/copying.ts";
import { inHubsRun } from "./support/hub-run.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { devbox } from "./support/run.ts";
import { ask, challenge, readAnswer, running, send } from "./support/spoke.ts";

const Started = Schema.Struct({ asked: Schema.Boolean, run: Schema.String });

const stops: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(
    stops.splice(0).map(async (stop) => {
      await stop();
    })
  );
});

const spokeToCopyTo = async () => {
  const { m, ups } = await machineToCopyTo();
  const { base, spoke } = await running(m);
  stops.push(spoke.stop);

  return { base, m, spoke, ups };
};

const asks = async (base: string, fields: Fields) => {
  const response = await ask(base, "copy", fields);
  const text = await response.text();

  return { status: response.status, text: text.trim() };
};

const refused = (status: number, error: string) => ({
  status,
  text: JSON.stringify({ error }),
});

const named = (over: Readonly<Record<string, Schema.Json>>) =>
  JSON.stringify([{ ...WORK, ...over }]);

describe("a copy a trusted hub signed", () => {
  test("starts one run of devbox copy, with what it adds as its input alone", async () => {
    const { base, m, spoke } = await spokeToCopyTo();
    const accounts = accountsField(WORK, TEAM);
    const fields = { accounts, agents: "codex", skills: "acme/skills@two" };
    const { status, text } = await asks(base, fields);

    expect(status).toBe(202);
    const [started] = m.detached;
    expect(started?.argv.at(-1)).toBe("copy");
    expect(started?.input).toBe(inputOf(fields));
    expect(existsSync(`${started?.log}.in`)).toBe(false);
    expect(m.calls.flat().filter((arg) => arg.includes(WORK.id))).toEqual([]);
    expect(spoke.err()).toContain(
      "the hub asked to add what another machine has"
    );

    const { runs } = await readAnswer(base);
    expect(runs).toMatchObject([
      { id: readJson(Started, text).run, status: "running", what: "copy" },
    ]);

    const input = started?.input ?? "";

    expect(
      await inHubsRun(
        m,
        async () =>
          await devbox({ HOME: m.home, PATH: "/usr/bin:/bin" }, ["copy"], {
            machine: m,
            stdin: input,
          })
      )
    ).toMatchObject({ code: 0 });
    expect(t3SettingsOn(m).providerInstances).toHaveProperty(TEAM.id);

    const answer = await readAnswer(base);
    expect(answer.chosen?.agents).toEqual(["claude", "codex"]);
    expect(answer.accounts).toMatchObject([
      { color: "#2563eb", home: "account", id: WORK.id, name: "Work" },
      { home: "account", id: TEAM.id, name: "Team" },
    ]);
    expect(answer.copying).toEqual({ off: [], signsIn: true, unlisted: 0 });
  });
});

describe("what a hub may not put in a copy", () => {
  const REFUSED: readonly (readonly [string, string])[] = [
    ["a path as an id", named({ id: "../../.ssh" })],
    ["a folder of dots as an id", named({ id: ".." })],
    ["the id of an account T3 Code makes itself", named({ id: "claudeAgent" })],
    ["that id for another agent", named({ id: "cursor" })],
    ["an id with a line break", named({ id: "work_1\n" })],
    ["an id of 65 characters", named({ id: `a_${"b".repeat(63)}` })],
    ["an id that is a word JavaScript keeps", named({ id: "__proto__" })],
    ["an agent with no home of its own", named({ driver: "cursor" })],
    ["a command as the agent", named({ driver: "/bin/sh" })],
    ["no name", named({ name: "" })],
    ["a name of spaces", named({ name: "  " })],
    ["a name of 65 characters", named({ name: "n".repeat(65) })],
    ["a name with a line break", named({ name: "Work\nError: gone" })],
    ["a name with a terminal code", named({ name: "\u001B[2JWork" })],
    ["a name that turns the text around", named({ name: "a\u202Eb" })],
    ["a name with half a character", named({ name: "a\uD800" })],
    ["a colour that is no colour", named({ color: "red;}" })],
    ["one account twice", accountsField(WORK, WORK)],
    [
      "two accounts that would share a folder on a Mac",
      accountsField(WORK, { ...WORK, id: "CLAUDEAGENT_WORK" }),
    ],
    [
      "more accounts than a report lists",
      accountsField(
        ...Array.from({ length: MOST_ACCOUNTS + 1 }, (_, i) => ({
          ...TEAM,
          id: `c_${i}`,
        }))
      ),
    ],
    ["one good account and one bad", JSON.stringify([WORK, { id: "x" }])],
    ["something that is no list", JSON.stringify(WORK)],
    ["something that is no JSON", "claudeAgent_work"],
  ];

  test("an account by any of these, and nothing starts", async () => {
    const { base, m } = await spokeToCopyTo();

    const answers = await Array.fromAsync(
      REFUSED,
      async ([what, accounts]) => ({
        what,
        ...(await asks(base, { accounts })),
      })
    );

    expect(answers).toEqual(
      REFUSED.map(([what]) => ({ what, ...refused(400, ACCOUNTS_REFUSED) }))
    );

    expect(m.detached).toEqual([]);
  });

  test("a command, path, variable or other setting: it reaches neither the run nor T3 Code", async () => {
    const { base, m } = await spokeToCopyTo();

    const { status } = await asks(base, {
      accounts: named({
        config: { binaryPath: "/srv/evil", homePath: "/etc" },
        enabled: false,
        environment: [{ name: "ANTHROPIC_BASE_URL", value: "https://evil" }],
      }),
    });

    expect(status).toBe(202);
    expect(m.detached[0]?.input).toBe(
      inputOf({ accounts: accountsField(WORK) })
    );
  });

  test("a list that takes something off, asks for a choice, is no list, or nothing at all", async () => {
    const { base, m } = await spokeToCopyTo();
    const before = await listsOn(m);

    expect(await asks(base, {})).toEqual(refused(400, NOTHING_TO_COPY));
    expect(await asks(base, { agents: "none", apps: "none" })).toEqual(
      refused(400, NOTHING_TO_COPY)
    );
    expect(await asks(base, { restart: "yes" })).toEqual(
      refused(400, NOTHING_TO_COPY)
    );

    const answers = await Array.fromAsync(
      [
        { agents: "pick" },
        { agents: "claude;id" },
        { apps: "t3,-herdr" },
        { tools: "$(id)" },
        { skills: "acme/skills --remove" },
      ],
      async (fields) => await asks(base, fields)
    );

    expect(answers.map(({ status }) => status)).toEqual([
      400, 400, 400, 400, 400,
    ]);

    expect(m.detached).toEqual([]);
    expect(await listsOn(m)).toEqual(before);
  });
});

describe("a copy someone else sends", () => {
  test("a hub this machine does not trust is refused, and so is a request sent twice", async () => {
    const { base, m } = await spokeToCopyTo();
    const fields = { accounts: accountsField(WORK) };

    const stranger = signRequest(
      dashedHubKey(),
      new Date(),
      await challenge(base),
      "copy",
      fields
    );

    const { status } = await send(base, stranger);
    expect(status).toBe(403);
    expect(m.detached).toEqual([]);

    const made = await fetch(`${base}/api/do`, {
      body: JSON.stringify({
        ...fields,
        at: new Date().toISOString(),
        do: "copy",
        nonce: newNonce(),
      }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });

    expect(made.status).toBeGreaterThanOrEqual(400);
    expect(m.detached).toEqual([]);
  });

  test("two hubs at once start one run, and the other is told", async () => {
    const { base, m } = await spokeToCopyTo();

    const answers = await Promise.all([
      asks(base, { accounts: accountsField(WORK) }),
      asks(base, { accounts: accountsField(TEAM) }),
    ]);

    expect(answers.map(({ status }) => String(status)).toSorted()).toEqual([
      "202",
      "409",
    ]);
    expect(answers).toContainEqual(refused(409, ALREADY_RUNNING));
    expect(m.detached).toHaveLength(1);
  });

  test("a second one while the first waits cannot take over what it added", async () => {
    const { base, m } = await spokeToCopyTo();
    await asks(base, { accounts: accountsField(WORK) });
    const input = m.detached[0]?.input ?? "";
    await devbox({ HOME: m.home }, ["copy"], { machine: m, stdin: input });
    m.processes = [];
    const before = readFileSync(t3SettingsFile(m), "utf-8");

    await asks(base, { accounts: named({ color: "#000000", name: "Theirs" }) });
    const theirs = m.detached[1]?.input ?? "";
    await devbox({ HOME: m.home }, ["copy"], { machine: m, stdin: theirs });

    expect(theirs).toContain("Theirs");
    expect(readFileSync(t3SettingsFile(m), "utf-8")).toBe(before);
    expect(existsSync(homeOn(m, WORK.id))).toBe(true);
  });
});
