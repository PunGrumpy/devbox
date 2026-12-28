import { describe, expect, test } from "bun:test";

import { Option, Schema } from "effect";
import { constUndefined, constVoid } from "effect/Function";

import {
  agentTokensIn,
  MAX_AGENT_TOKENS_BYTES,
} from "../src/hub/agent-tokens.ts";
import type { AgentToken } from "../src/hub/agent-tokens.ts";
import { hexDigest } from "../src/hub/digest.ts";
import type { Caller } from "../src/hub/login.ts";
import { MCP_PATH } from "../src/hub/mcp.ts";
import type { McpSettings } from "../src/hub/mcp.ts";
import { recordIn } from "../src/hub/record.ts";
import type { Sql } from "../src/hub/record.ts";
import type { Role } from "../src/hub/roles.ts";
import { SIGNED_IN, SIGNED_OUT } from "./support/callers.ts";
import { machineOver, saying, workerOver } from "./support/devboxd.ts";
import { machineHub, received, workerHub } from "./support/hubs.ts";
import type { Heard } from "./support/hubs.ts";
import { readJson } from "./support/json.ts";
import { memoryKv } from "./support/kv.ts";
import { databaseOver, fillingSql, memorySql } from "./support/record.ts";
import { DEPLOY_TOKEN, READ_TOKEN, tokensOf } from "./support/tokens.ts";

const HUBS = [
  ["devbox hub", machineOver],
  ["the hub on Cloudflare", workerOver],
] as const;

const TOKENS = "/api/agent-tokens";
const WEB = { machine: "edge-7", project: "web" };
const API = { machine: "edge-7", project: "api" };

type Limits = Pick<AgentToken, "deploys" | "machines">;

const CODEX = {
  name: "Codex on edge-7",
  machines: "all",
  deploys: [WEB],
} satisfies Limits & Pick<AgentToken, "name">;

const START = Date.parse("2026-12-02T10:20:30.000Z");
const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

const lasting = (limits: Partial<Limits> = {}, name = CODEX.name) => ({
  ...CODEX,
  ...limits,
  name,
  days: null,
});

const as = (role: Role) => ({ ...SIGNED_IN, role }) satisfies Caller;

const Made = Schema.Struct({ id: Schema.String, token: Schema.String });

const Listed = Schema.Struct({
  tokens: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      machines: Schema.Union([
        Schema.Literal("all"),
        Schema.Array(Schema.String),
      ]),
      deploys: Schema.Array(
        Schema.Struct({ machine: Schema.String, project: Schema.String })
      ),
      madeBy: Schema.NullOr(Schema.String),
      madeAt: Schema.NullOr(Schema.String),
      endsAt: Schema.NullOr(Schema.String),
      usedAt: Schema.NullOr(Schema.String),
      ended: Schema.Boolean,
    })
  ),
});

const Rows = Schema.Struct({
  rows: Schema.Array(
    Schema.Struct({
      by: Schema.Struct({
        kind: Schema.String,
        id: Schema.optionalKey(Schema.String),
        name: Schema.optionalKey(Schema.String),
      }),
      action: Schema.String,
      about: Schema.Record(Schema.String, Schema.String),
      outcome: Schema.String,
    })
  ),
});

const LISTED = {
  ...CODEX,
  madeBy: "octocat",
  madeAt: new Date(START).toISOString(),
  endsAt: null,
  usedAt: null,
  ended: false,
};

const clockAt = (now = START) => {
  const clock = { now };

  return { clock, now: () => clock.now };
};

const broken: Sql = () => {
  throw new Error("database or disk is full");
};

const dump = (sql: Sql) =>
  JSON.stringify([
    sql("SELECT * FROM agent_tokens"),
    sql("SELECT * FROM record"),
  ]);

describe.each(HUBS)("the tokens of agents, on %s", (_hub, over) => {
  const playing = (sql: Sql = memorySql()) => {
    const { clock, now } = clockAt();
    const agents = agentTokensIn(sql, now);
    const { ask } = over({ tokens: tokensOf({}, agents) });

    const send = async (
      role: Role,
      method: string,
      url: string,
      body: Schema.Json = null
    ) =>
      await ask(method, url, {
        caller: as(role),
        body: body === null ? "" : JSON.stringify(body),
      });

    const status = async (...asking: Parameters<typeof send>) => {
      const reply = await send(...asking);

      return reply.status;
    };

    const listed = async () => {
      const reply = await send("viewer", "GET", TOKENS);

      return readJson(Listed, String(reply.body)).tokens;
    };

    return { agents, ask, clock, listed, send, status };
  };

  test("an owner makes one, changes what it deploys and takes it out", async () => {
    const { listed, send, status } = playing();
    const reply = await send("owner", "POST", TOKENS, CODEX);
    const { id, token } = readJson(Made, String(reply.body));

    expect(reply.status).toBe(201);
    expect(reply.headers["cache-control"]).toBe("no-store");
    expect(token).toMatch(/^devbox_[\w-]{43}$/u);

    const made = {
      ...LISTED,
      id,
      madeBy: "user-4242",
      endsAt: new Date(START + 90 * DAY_MS).toISOString(),
    };

    expect(await listed()).toEqual([made]);

    const url = `${TOKENS}/${id}`;
    const limits = { machines: ["edge-7"], deploys: [API] };
    expect(await status("owner", "PUT", url, limits)).toBe(200);
    expect(await listed()).toEqual([{ ...made, ...limits }]);
    expect(await status("owner", "DELETE", url)).toBe(200);
    expect(await listed()).toEqual([]);
    expect(await status("owner", "DELETE", url)).toBe(404);
  });

  test("only an owner makes, changes or removes one", async () => {
    const { agents, listed, status } = playing();
    agents.add(lasting(), "octocat");
    const before = await listed();

    const refused = await Promise.all(
      (["viewer", "member"] as const).flatMap((role) => [
        status(role, "POST", TOKENS, { ...CODEX, name: role }),
        status(role, "PUT", `${TOKENS}/1`, { machines: "all", deploys: [] }),
        status(role, "POST", `${TOKENS}/1/replace`, {}),
        status(role, "DELETE", `${TOKENS}/1`),
      ])
    );

    expect(refused).toEqual(Array.from({ length: 8 }, () => 403));
    expect(before).toHaveLength(1);
    expect(await listed()).toEqual(before);
  });

  test("a name is taken once, whatever its case", async () => {
    const { status } = playing();

    expect(await status("owner", "POST", TOKENS, CODEX)).toBe(201);
    expect(
      await status("owner", "POST", TOKENS, {
        ...CODEX,
        name: CODEX.name.toUpperCase(),
      })
    ).toBe(409);
  });

  test("takes only a name a release can say, projects that can be, and nothing else", async () => {
    const { listed, status } = playing();

    const bad: readonly Schema.Json[] = [
      { ...CODEX, name: "" },
      { ...CODEX, name: " Codex" },
      { ...CODEX, name: "Codex\n" },
      { ...CODEX, name: "a".repeat(41) },
      { ...CODEX, deploys: [{ ...WEB, project: "../web" }] },
      { ...CODEX, deploys: [{ project: "web" }] },
      { ...CODEX, deploys: Array.from({ length: 51 }, () => WEB) },
      { ...CODEX, token: "one-of-my-own" },
      { ...CODEX, machines: [] },
      { ...CODEX, machines: ["edge-7\n"] },
      { ...CODEX, machines: [""] },
      { ...CODEX, machines: Array.from({ length: 51 }, () => "edge-7") },
      { ...CODEX, days: 7 },
      { ...CODEX, days: "90" },
      { name: CODEX.name, deploys: CODEX.deploys },
      { name: CODEX.name, machines: "all" },
    ];

    const refused = await Promise.all(
      bad.map(async (sent) => await status("owner", "POST", TOKENS, sent))
    );

    expect(refused).toEqual(bad.map(() => 400));
    expect(await listed()).toEqual([]);
    expect(await status("owner", "DELETE", `${TOKENS}/x`)).toBe(404);
    expect(await status("owner", "PUT", TOKENS)).toBe(405);
    expect(await status("owner", "GET", `${TOKENS}/1`)).toBe(405);
    expect(await status("owner", "GET", `${TOKENS}/1/replace`)).toBe(405);
    expect(await status("owner", "POST", `${TOKENS}/1/replace`, {})).toBe(404);
    expect(await status("owner", "POST", `${TOKENS}/x/replace`, {})).toBe(404);
  });

  test("a project it may deploy is on a machine it reads, whatever the case of its name", async () => {
    const { agents, listed, send, status } = playing();
    const elsewhere = { machines: ["edge-8"], deploys: [WEB] };

    const reply = await send("owner", "POST", TOKENS, {
      ...CODEX,
      ...elsewhere,
    });

    expect(reply.status).toBe(400);
    expect(String(reply.body)).toContain("does not name edge-7");
    expect(await listed()).toEqual([]);

    agents.add(lasting(), "octocat");
    const url = `${TOKENS}/1`;
    expect(await status("owner", "PUT", url, elsewhere)).toBe(400);
    expect(await listed()).toEqual([{ id: "1", ...LISTED }]);

    expect(
      await status("owner", "PUT", url, {
        machines: ["EDGE-7"],
        deploys: [WEB],
      })
    ).toBe(200);
  });

  test("a machine is named as its host names it, with spaces or in any script", async () => {
    const { listed, status } = playing();
    const machines = ["Sam's Mac mini", "เครื่องบ้าน"];

    expect(
      await status("owner", "POST", TOKENS, { ...CODEX, machines, deploys: [] })
    ).toBe(201);

    expect(await listed()).toMatchObject([{ machines }]);
  });

  test.each([
    [30, START + 30 * DAY_MS],
    [90, START + 90 * DAY_MS],
    [365, START + 365 * DAY_MS],
    [null, null],
  ] as const)("one made for %p days ends then", async (days, end) => {
    const { listed, status } = playing();
    const endsAt = end === null ? null : new Date(end).toISOString();

    expect(await status("owner", "POST", TOKENS, { ...CODEX, days })).toBe(201);
    expect(await listed()).toMatchObject([{ endsAt, ended: false }]);
  });

  test("the list says that one ended from the very millisecond it does", async () => {
    const { agents, clock, listed } = playing();
    agents.add({ ...lasting(), days: 30 }, "octocat");
    clock.now = START + 30 * DAY_MS - 1;
    expect(await listed()).toMatchObject([{ ended: false }]);

    clock.now += 1;
    expect(await listed()).toMatchObject([{ id: "1", ended: true }]);
  });

  test("replacing one gives it a new secret, end and maker, and leaves the rest", async () => {
    const { agents, clock, listed, send } = playing();

    const first = Option.getOrThrow(
      agents.add({ ...lasting(), days: 30 }, "octocat")
    );

    agents.used(first);
    clock.now += 40 * DAY_MS;

    const reply = await send("owner", "POST", `${TOKENS}/1/replace`, {
      days: 365,
    });

    const { id, token } = readJson(Made, String(reply.body));

    expect(reply.status).toBe(200);
    expect(reply.headers["cache-control"]).toBe("no-store");
    expect(id).toBe("1");
    expect(token).toMatch(/^devbox_[\w-]{43}$/u);
    expect(token).not.toBe(first.token);
    expect(await listed()).toEqual([
      {
        id,
        ...CODEX,
        madeBy: "user-4242",
        madeAt: new Date(clock.now).toISOString(),
        endsAt: new Date(clock.now + 365 * DAY_MS).toISOString(),
        usedAt: null,
        ended: false,
      },
    ]);
    expect(Option.isNone(agents.heldBy(first.token))).toBe(true);
    expect(Option.isSome(agents.heldBy(token))).toBe(true);
  });

  test("replacing one without saying for how long gives it 90 days", async () => {
    const { agents, listed, status } = playing();
    agents.add(lasting(), "octocat");

    expect(await status("owner", "POST", `${TOKENS}/1/replace`, {})).toBe(200);
    expect(await listed()).toMatchObject([
      { endsAt: new Date(START + 90 * DAY_MS).toISOString() },
    ]);
  });

  test("says so when it cannot read or save them", async () => {
    const { status } = playing(broken);

    expect(await status("viewer", "GET", TOKENS)).toBe(503);
    expect(await status("owner", "POST", TOKENS, CODEX)).toBe(503);
  });

  test("a change or a removal on a full disk is refused, and leaves them as they were", async () => {
    const { fill, sql } = fillingSql();
    const { agents, listed, status } = playing(sql);
    agents.add(lasting(), "octocat");
    fill(true);
    const url = `${TOKENS}/1`;
    const limits = { machines: "all", deploys: [API] };

    expect(await status("owner", "PUT", url, limits)).toBe(503);
    expect(await status("owner", "POST", `${url}/replace`, {})).toBe(503);
    expect(await status("owner", "DELETE", url)).toBe(503);
    expect(await listed()).toEqual([{ id: "1", ...LISTED }]);
  });

  test("a change takes fifty projects at most", async () => {
    const { agents, listed, status } = playing();
    agents.add(lasting(), "octocat");
    const deploys = Array.from({ length: 51 }, () => API);
    const url = `${TOKENS}/1`;
    const machines = "all";

    expect(await status("owner", "PUT", url, { machines, deploys })).toBe(400);
    expect(await listed()).toEqual([{ id: "1", ...LISTED }]);
    expect(
      await status("owner", "PUT", url, { machines, deploys: deploys.slice(1) })
    ).toBe(200);
  });

  test("they are listed as they were made, and the id of a removed one is not used again", async () => {
    const { agents, listed } = playing();

    for (const name of ["c", "a", "b"]) {
      agents.add(lasting({}, name), "octocat");
    }

    agents.remove("3");
    agents.add(lasting({}, "B"), "octocat");

    const tokens = await listed();

    expect(tokens.map(({ id, name }) => [id, name])).toEqual([
      ["1", "c"],
      ["2", "a"],
      ["4", "B"],
    ]);
  });

  test("the record names the agent, what it may do and for how long", async () => {
    const { send } = playing();
    const machines = ["edge-7", "edge-8"];
    const deploys = [WEB, API];
    const url = `${TOKENS}/1`;
    await send("owner", "POST", TOKENS, { ...CODEX, days: null });
    await send("owner", "PUT", url, { machines, deploys });
    await send("owner", "PUT", url, { machines: "all", deploys: [] });
    await send("owner", "POST", `${url}/replace`, {});
    await send("owner", "DELETE", url);
    const reply = await send("viewer", "GET", "/api/record");
    const { rows } = readJson(Rows, String(reply.body));
    const agent = CODEX.name;

    expect(rows.map(({ about, action }) => [action, about])).toEqual([
      ["remove-agent-token", { agent }],
      ["replace-agent-token", { agent, days: "90" }],
      ["change-agent-token", { agent, machines: "all", deploys: "none" }],
      [
        "change-agent-token",
        {
          agent,
          machines: "edge-7,edge-8",
          deploys: "edge-7/web,edge-7/api",
        },
      ],
      [
        "add-agent-token",
        { agent, machines: "all", deploys: "edge-7/web", days: "none" },
      ],
    ]);
  });

  test("the longest list a hub takes fits in what it reads", () => {
    const longest = {
      name: "a".repeat(40),
      machines: Array.from({ length: 50 }, () => "m".repeat(63)),
      deploys: Array.from({ length: 50 }, () => ({
        machine: "m".repeat(63),
        project: "p".repeat(32),
      })),
    };

    const bytes = JSON.stringify(longest).length;

    expect(bytes).toBeLessThan(MAX_AGENT_TOKENS_BYTES);
    expect(bytes).toBeGreaterThan(MAX_AGENT_TOKENS_BYTES / 2);
  });
});

const Named = Schema.fromJsonString(
  Schema.Struct({
    result: Schema.Struct({
      tools: Schema.Array(Schema.Struct({ name: Schema.String })),
    }),
  })
);

type Tokens = ReturnType<typeof tokensOf>;

const onMachine = (tokens: Tokens, asked: Heard) =>
  machineHub(tokens, asked, constUndefined);

const onCloudflare = (tokens: Tokens, asked: Heard) =>
  workerHub(memoryKv(), tokens, asked);

interface During {
  act: () => void;
}

const MCP_HUBS = [
  ["devbox hub", onMachine],
  ["the hub on Cloudflare", onCloudflare],
] as const;

describe.each(MCP_HUBS)(
  "an agent with a token of its own, on %s",
  (_hub, over) => {
    const playing = (settings: McpSettings = {}, sql: Sql = memorySql()) => {
      const asked: string[] = [];
      const { clock, now } = clockAt();
      const agents = agentTokensIn(sql, now);
      const during: During = { act: constVoid };

      const hub = over(tokensOf(settings, agents), {
        push: (...actions) => {
          during.act();

          return asked.push(...actions);
        },
      });

      const post = async (
        bearer: string,
        method: string,
        params: Schema.Json = {}
      ) => {
        const { reply } = await hub({
          ...received(
            "POST",
            MCP_PATH,
            {
              authorization: `Bearer ${bearer}`,
              "content-type": "application/json",
            },
            JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
          ),
          caller: SIGNED_OUT,
        });

        return { status: reply.status, text: String(reply.body) };
      };

      const using = async (bearer: string, name: string, args: Schema.Json) =>
        await post(bearer, "tools/call", { name, arguments: args });

      const calling = async (bearer: string, name: string, project: string) =>
        await using(bearer, name, { project, machine: "edge-7" });

      const make = (limits: Partial<Limits> = {}, name = CODEX.name) =>
        Option.getOrThrow(agents.add(lasting(limits, name), "octocat"));

      const rows = async () => {
        const { reply } = await hub({
          ...received("GET", "/api/record"),
          caller: SIGNED_IN,
        });

        return readJson(Rows, String(reply.body)).rows;
      };

      const tools = async (bearer: string) => {
        const { text } = await post(bearer, "tools/list");

        return Schema.decodeUnknownSync(Named)(text).result.tools.map(
          ({ name }) => name
        );
      };

      const pinged = async (bearer: string) => {
        const { status } = await post(bearer, "ping");

        return status;
      };

      return {
        agents,
        asked,
        calling,
        clock,
        during,
        make,
        pinged,
        post,
        rows,
        tools,
        using,
      };
    };

    test("deploys and rolls back what it may, and the record names it", async () => {
      const { asked, calling, make, rows } = playing();
      const { id, name, token } = make();
      await calling(token, "deploy_project", "web");
      await calling(token, "roll_back_project", "web");

      expect(asked).toEqual(["deploy", "project-log", "deploy"]);
      expect(await rows()).toMatchObject([
        { by: { kind: "agent", id, name }, about: { release: "1" } },
        { by: { kind: "agent", id, name }, about: { project: "web" } },
      ]);
    });

    test("may deploy on a machine whose name was written in another case", async () => {
      const { asked, calling, make } = playing();

      const { token } = make({
        machines: ["Edge-7"],
        deploys: [{ ...WEB, machine: "EDGE-7" }],
      });

      await calling(token, "deploy_project", "web");

      expect(asked).toContain("deploy");
    });

    test("is refused another project before the machine hears of it, and the record says so", async () => {
      const { asked, calling, make, rows } = playing();
      const { token } = make();
      const { text } = await calling(token, "deploy_project", "api");

      expect(text).toContain("may not deploy api on edge-7");
      expect(asked).toEqual([]);
      expect(await rows()).toMatchObject([
        { about: { project: "api" }, action: "deploy", outcome: "refused" },
      ]);
    });

    test("that may deploy nothing has the read token's tools", async () => {
      const { make, tools } = playing({
        HUB_READ_TOKEN: READ_TOKEN,
        HUB_DEPLOY_TOKEN: DEPLOY_TOKEN,
      });

      const reads = await tools(make({ deploys: [] }, "reader").token);

      expect(reads).toEqual(await tools(READ_TOKEN));
      expect(await tools(make().token)).toEqual(await tools(DEPLOY_TOKEN));
    });

    test("hears which projects it may deploy, and no other agent's", async () => {
      const { make, post } = playing();
      make({ deploys: [API] }, "another");

      const { text } = await post(make().token, "initialize", {
        protocolVersion: "2025-11-25",
      });

      expect(text).toContain("only web on edge-7.");
      expect(text).not.toContain("api on edge-7");
    });

    test("feels a change at its next request, and loses all once it is removed", async () => {
      const { agents, asked, calling, make, pinged } = playing({
        HUB_READ_TOKEN: READ_TOKEN,
      });

      const { id, token } = make();
      agents.change(id, { machines: "all", deploys: [API] });
      await calling(token, "deploy_project", "web");
      expect(asked).toEqual([]);

      agents.remove(id);
      expect(await pinged(token)).toBe(401);
    });

    test("opens nothing from the very millisecond it ends", async () => {
      const { agents, clock, make, pinged } = playing();
      const lasts = make({}, "with no end");

      const { token } = Option.getOrThrow(
        agents.add({ ...lasting(), days: 30 }, "octocat")
      );

      clock.now = START + 30 * DAY_MS - 1;
      expect(await pinged(token)).toBe(200);

      clock.now += 1;
      expect(await pinged(token)).toBe(401);
      expect(await pinged(lasts.token)).toBe(200);
    });

    test("that the hub saw past its end stays ended when the clock goes back", async () => {
      const { agents, clock, pinged } = playing();

      const { id, token } = Option.getOrThrow(
        agents.add({ ...lasting(), days: 30 }, "octocat")
      );

      clock.now = START + 31 * DAY_MS;
      expect(await pinged(token)).toBe(401);

      clock.now = START;
      expect(await pinged(token)).toBe(401);
      expect(agents.all()).toMatchObject([{ id, ended: true }]);

      const again = Option.getOrThrow(agents.replace(id, 30, "octocat"));
      expect(await pinged(token)).toBe(401);
      expect(await pinged(again.token)).toBe(200);
    });

    test("is noted as used once an hour, with one write", async () => {
      const inner = memorySql();
      const writes: string[] = [];

      const { agents, clock, make, pinged } = playing({}, (asked, ...rest) => {
        if (asked.includes("SET used_at")) {
          writes.push(asked);
        }

        return inner(asked, ...rest);
      });

      const { token } = make();
      const hour = Date.parse("2026-12-02T10:00:00.000Z");
      expect(agents.all()).toMatchObject([{ usedAt: null }]);

      await pinged(token);
      clock.now += 30 * 60_000;
      await pinged(token);
      await pinged("made-up-token-nobody-has");
      expect(writes).toHaveLength(1);
      expect(agents.all()).toMatchObject([{ usedAt: hour }]);

      clock.now += 30 * 60_000;
      await pinged(token);
      expect(writes).toHaveLength(2);
      expect(agents.all()).toMatchObject([{ usedAt: hour + HOUR_MS }]);
    });

    test("opens the hub while its disk is full", async () => {
      const { fill, sql } = fillingSql();
      const { agents, clock, make, pinged } = playing({}, sql);
      const { token } = make();

      const ending = Option.getOrThrow(
        agents.add({ ...lasting({}, "another"), days: 30 }, "octocat")
      );

      fill(true);
      expect(await pinged(token)).toBe(200);

      clock.now += 31 * DAY_MS;
      expect(await pinged(token)).toBe(200);
      expect(await pinged(ending.token)).toBe(401);
    });

    const NOT_ITS_OWN = {
      machines: ["edge-8", "edge-gone"],
      deploys: [{ ...WEB, machine: "edge-gone" }],
    } satisfies Limits;

    test.each([
      ["get_machine", {}],
      ["read_journal", { unit: "nginx.service" }],
      ["read_project_log", { project: "web", log: "app" }],
      ["deploy_project", { project: "web" }],
      ["roll_back_project", { project: "web" }],
    ] as const)(
      "hears from %s of a machine it does not read as of one that does not exist",
      async (tool, args) => {
        const { asked, make, rows, using } = playing();
        const { token } = make(NOT_ITS_OWN);

        const on = async (machine: string) =>
          await using(token, tool, { ...args, machine });

        const missing = await on("edge-0");

        expect(missing.text).toContain("No machine has that name.");
        expect(await on("edge-7")).toEqual(missing);
        expect(await on("EDGE-7")).toEqual(missing);
        expect(await on("edge-gone")).toEqual(missing);
        expect(asked).toEqual([]);
        expect(await rows()).toEqual([]);
      }
    );

    test("finds no machine it does not read in a list, nor in what the hub says first", async () => {
      const { make, post, using } = playing();
      const { token } = make(NOT_ITS_OWN);
      const { text: machines } = await using(token, "list_machines", {});
      const { text: projects } = await using(token, "list_projects", {});

      const { text: hello } = await post(token, "initialize", {
        protocolVersion: "2025-11-25",
      });

      expect(machines).toContain(String.raw`\"machines\":[]`);
      expect(projects).toContain(String.raw`\"projects\":[]`);
      expect(hello).toContain("only the machines list_machines names");
      expect(machines + projects + hello).not.toContain("edge-7");
    });

    test("reads a machine it names in another case", async () => {
      const { asked, make, using } = playing();
      const { token } = make({ machines: ["EDGE-7"], deploys: [] });
      const { text } = await using(token, "list_machines", {});

      await using(token, "read_journal", {
        machine: "edge-7",
        unit: "nginx.service",
      });

      expect(text).toContain("edge-7");
      expect(asked).toEqual(["journal"]);
    });

    type Meanwhile = (
      hub: Pick<ReturnType<typeof playing>, "agents" | "clock">
    ) => void;

    const MEANWHILE = [
      [
        "removed",
        ({ agents }) => {
          agents.remove("2");
        },
      ],
      [
        "replaced",
        ({ agents }) => {
          agents.replace("2", 30, "octocat");
        },
      ],
      [
        "past its end",
        ({ clock }) => {
          clock.now += 31 * DAY_MS;
        },
      ],
    ] as const satisfies readonly (readonly [string, Meanwhile])[];

    test.each(MEANWHILE)(
      "%s while its request runs gets no answer, and starts nothing more",
      async (_how, act) => {
        const { agents, asked, calling, clock, during, make } = playing();
        make({}, "another");

        const { token } = Option.getOrThrow(
          agents.add({ ...lasting(), days: 30 }, "octocat")
        );

        during.act = () => {
          act({ agents, clock });
        };

        const { status, text } = await calling(
          token,
          "roll_back_project",
          "web"
        );

        expect(status).toBe(401);
        expect(text).not.toContain("release");
        expect(asked).toEqual(["project-log"]);
      }
    );

    test("whose project is taken from it while its request runs starts no deploy", async () => {
      const { agents, asked, calling, during, make } = playing();
      const { id, token } = make();
      during.act = () => {
        agents.change(id, { machines: "all", deploys: [API] });
      };

      const { text } = await calling(token, "roll_back_project", "web");

      expect(text).toContain("may not deploy web on edge-7");
      expect(asked).toEqual(["project-log"]);
    });

    test("is what makes /mcp be there on a hub whose settings hold no token", async () => {
      const { make, pinged } = playing();
      expect(await pinged(READ_TOKEN)).toBe(404);

      make();
      expect(await pinged(READ_TOKEN)).toBe(401);
    });

    test("is told when the hub cannot read its tokens, and the settings' own still open it", async () => {
      expect(await playing({}, broken).pinged(READ_TOKEN)).toBe(503);

      const { pinged } = playing({ HUB_READ_TOKEN: READ_TOKEN }, broken);
      expect(await pinged(DEPLOY_TOKEN)).toBe(503);
      expect(await pinged(READ_TOKEN)).toBe(200);
    });
  }
);

test("a release says which agent asked for it", async () => {
  const agents = agentTokensIn(memorySql(), Date.now);
  const { token } = Option.getOrThrow(agents.add(lasting(), "octocat"));

  const { ask, asked } = workerOver({
    says: saying(202, { project: "web", release: "5" }),
    tokens: tokensOf({}, agents),
  });

  await ask("POST", MCP_PATH, {
    caller: SIGNED_OUT,
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "deploy_project", arguments: WEB },
    }),
  });

  expect(asked).toMatchObject([{ do: "deploy", by: `agent ${CODEX.name}` }]);
});

test("nothing the hub keeps holds the token", async () => {
  const sql = memorySql();

  const { ask } = workerOver({
    record: recordIn(databaseOver(sql)),
    tokens: tokensOf({}, agentTokensIn(sql, Date.now)),
  });

  const reply = await ask("POST", TOKENS, { body: JSON.stringify(CODEX) });
  const { id, token } = readJson(Made, String(reply.body));
  const again = await ask("POST", `${TOKENS}/${id}/replace`, { body: "{}" });
  const { token: second } = readJson(Made, String(again.body));

  expect(dump(sql)).toContain(CODEX.name);
  expect(dump(sql)).toContain('\\"deploys\\":\\"edge-7/web\\"');

  for (const secret of [token, second]) {
    expect(dump(sql)).not.toContain(secret.slice("devbox_".length));
  }
});

test("a token an older hub made goes on working, and reads all machines", () => {
  const sql = memorySql();
  const token = "devbox_made-up-token-of-an-older-hub";

  sql(`CREATE TABLE agent_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    digest TEXT NOT NULL UNIQUE,
    deploys TEXT NOT NULL
  )`);

  sql(
    "INSERT INTO agent_tokens (name, digest, deploys) VALUES (?, ?, ?)",
    CODEX.name,
    hexDigest(token),
    JSON.stringify(CODEX.deploys)
  );

  const { clock, now } = clockAt();

  const older = {
    ...CODEX,
    id: "1",
    madeBy: null,
    madeAt: null,
    endsAt: null,
    usedAt: null,
    ended: false,
  };

  expect(agentTokensIn(sql, now).all()).toEqual([older]);

  clock.now += 3650 * DAY_MS;
  expect(agentTokensIn(sql, now).heldBy(token)).toEqual(Option.some(older));
});
