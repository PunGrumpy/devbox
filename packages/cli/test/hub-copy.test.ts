import { describe, expect, test } from "bun:test";

import { MAX_BODY_BYTES } from "@devbox/daemon/spoke.ts";
import { ACCOUNTS_REFUSED, MOST_ACCOUNTS } from "@devbox/machine/accounts.ts";
import { AGENT_IDS } from "@devbox/machine/agent-list.ts";
import { APP_IDS } from "@devbox/machine/app-list.ts";
import {
  ALREADY_RUNNING,
  newNonce,
  NOT_RECORDED,
  signRequest,
} from "@devbox/machine/signed.ts";
import { TOOL_IDS } from "@devbox/machine/tool-list.ts";
import { Schema } from "effect";

import { MAX_COPY_BYTES } from "../src/hub/act.ts";
import { recordIn } from "../src/hub/record.ts";
import { SIGNED_OUT } from "./support/callers.ts";
import { TEAM, WORK } from "./support/copying.ts";
import { machineOver, saying, workerOver } from "./support/devboxd.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { databaseOver, memorySql } from "./support/record.ts";

const HUBS = [
  ["devbox hub", machineOver],
  ["the hub on Cloudflare", workerOver],
] as const;

const COPY = "/api/machines/edge-7/copy";

const RUN = "20261230T030000000Z-a1b2c3";

const STARTED = saying(202, { asked: true, run: RUN });

const ErrorSaid = Schema.Struct({ error: Schema.String });

const NOTHING = { agents: [], apps: [], tools: [], skills: [], accounts: [] };

const accountsOf = (count: number, name: (i: number) => string) =>
  Array.from({ length: count }, (_, i) => ({
    id: `claudeAgent_team-${i}`,
    driver: "claudeAgent",
    name: name(i),
  }));

describe.each(HUBS)("a copy of a setup, over %s", (_hub, hubOver) => {
  test("signs the lists to add, the accounts and a person's yes, and nothing else", async () => {
    const { ask, asked } = hubOver({ says: STARTED });

    const replies = await Array.fromAsync(
      [
        {
          agents: ["claude"],
          apps: ["herdr"],
          tools: ["kubectl"],
          skills: ["example/skills"],
          accounts: [WORK, TEAM],
          restart: true,
        },
        { ...NOTHING, accounts: [WORK], restart: false },
        { ...NOTHING, tools: ["kubectl"] },
      ],
      async (body) => await ask("POST", COPY, { body: JSON.stringify(body) })
    );

    expect(replies.map(({ status }) => status)).toEqual([202, 202, 202]);
    expect(asked).toEqual([
      {
        do: "copy",
        agents: "claude",
        apps: "herdr",
        tools: "kubectl",
        skills: "example/skills",
        accounts: JSON.stringify([WORK, TEAM]),
        restart: "yes",
      },
      {
        do: "copy",
        agents: "none",
        apps: "none",
        tools: "none",
        skills: "none",
        accounts: JSON.stringify([WORK]),
        restart: "no",
      },
      {
        do: "copy",
        agents: "none",
        apps: "none",
        tools: "kubectl",
        skills: "none",
        accounts: "[]",
        restart: "no",
      },
    ]);
  });

  test("is refused before anything is signed when it names a path, a command, a setting or an odd value", async () => {
    const { ask, asked } = hubOver({ says: STARTED });

    const withAccount = (more: Readonly<Record<string, Schema.Json>>) => ({
      ...NOTHING,
      accounts: [{ ...WORK, ...more }],
    });

    const bodies = [
      "",
      "null",
      "[]",
      ...[
        {},
        NOTHING,
        { ...NOTHING, restart: true },
        { accounts: [WORK] },
        { ...NOTHING, tools: ["npm:no-such-tool"] },
        { ...NOTHING, skills: ["--global"] },
        { ...NOTHING, tools: ["kubectl"], remove: ["t3"] },
        { ...NOTHING, tools: ["kubectl"], restart: "yes" },
        withAccount({ homePath: "~/.ssh" }),
        withAccount({ config: { binaryPath: "/srv/claude" } }),
        withAccount({ environment: [] }),
        withAccount({ enabled: false }),
        withAccount({ id: "../../.ssh" }),
        withAccount({ id: "claudeAgent" }),
        withAccount({ id: "" }),
        withAccount({ driver: "cursor" }),
        withAccount({ name: "" }),
        withAccount({ name: "Work\u{202E}" }),
        withAccount({ name: "w".repeat(65) }),
        withAccount({ color: "red" }),
        withAccount({ color: null }),
        {
          ...NOTHING,
          accounts: [WORK, { ...TEAM, id: WORK.id.toUpperCase() }],
        },
        {
          ...NOTHING,
          accounts: accountsOf(MOST_ACCOUNTS + 1, () => "a"),
        },
      ].map((body) => JSON.stringify(body)),
    ];

    const replies = await Array.fromAsync(
      bodies,
      async (body) => await ask("POST", COPY, { body })
    );

    expect(replies.map(({ status }) => status)).toEqual(bodies.map(() => 400));
    expect(asked).toEqual([]);
  });

  test("is only for who is signed in, and only a POST asks for it", async () => {
    const { ask, asked } = hubOver({ says: STARTED });
    const body = JSON.stringify({ ...NOTHING, accounts: [WORK] });

    expect(await ask("POST", COPY, { body, caller: SIGNED_OUT })).toMatchObject(
      { status: 401 }
    );
    expect(await ask("GET", COPY)).toMatchObject({ status: 405 });
    expect(asked).toEqual([]);
  });

  test("with more than a machine reads at once is refused with what to do about it", async () => {
    const { ask, asked } = hubOver({ says: STARTED });

    const reply = await ask("POST", COPY, {
      body: JSON.stringify({
        ...NOTHING,
        accounts: accountsOf(20, () => "ท".repeat(50)),
      }),
    });

    expect(reply.status).toBe(400);
    expect(readJson(ErrorSaid, String(reply.body)).error).toContain(
      "Copy fewer accounts or skills at once."
    );
    expect(asked).toEqual([]);
  });

  test.each([
    [400, "this spoke does not do that", 409, "runs an older devbox. Update"],
    [400, ACCOUNTS_REFUSED, 400, "The hub names accounts"],
    [409, ALREADY_RUNNING, 409, "is already running something"],
    [409, NOT_RECORDED, 409, "Run devbox up on edge-7 once"],
    [
      403,
      "devboxd here lets that hub ask nothing of this machine's workspace",
      502,
      "edge-7",
    ],
  ])(
    "says what to do when the machine answers %i, %s",
    async (status, error, replied, says) => {
      const { ask } = hubOver({ says: saying(status, { error }) });

      const reply = await ask("POST", COPY, {
        body: JSON.stringify({ ...NOTHING, accounts: [WORK] }),
      });

      expect(reply.status).toBe(replied);
      expect(readJson(ErrorSaid, String(reply.body)).error).toContain(says);
    }
  );

  test("leaves in the record the ids of what it added, and never the name of an account", async () => {
    const sql = memorySql();

    const { ask } = hubOver({
      record: recordIn(databaseOver(sql)),
      says: STARTED,
    });

    await ask("POST", COPY, {
      body: JSON.stringify({
        ...NOTHING,
        tools: ["kubectl"],
        accounts: [{ ...WORK, name: "somebody@example.com" }, TEAM],
      }),
    });

    const kept = JSON.stringify(sql("SELECT * FROM record"));
    expect(kept).toContain("kubectl");
    expect(kept).toContain(`${WORK.id},${TEAM.id}`);
    expect(kept).not.toContain("somebody");
    expect(kept).not.toContain("agents");
  });
});

describe("the longest copy the hub signs", () => {
  test("fits what a machine reads", () => {
    const fields = {
      agents: AGENT_IDS.join(","),
      apps: APP_IDS.join(","),
      tools: TOOL_IDS.join(","),
      skills: "",
      accounts: "[]",
      restart: "yes",
    };

    const room = MAX_COPY_BYTES - Buffer.byteLength(JSON.stringify(fields));

    const { body } = signRequest(
      dashedHubKey(),
      new Date(),
      newNonce(),
      "copy",
      { ...fields, skills: "s".repeat(room) }
    );

    expect(Buffer.byteLength(body)).toBeLessThanOrEqual(MAX_BODY_BYTES);
  });
});
