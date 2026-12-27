import { describe, expect, test } from "bun:test";

import { Option, Schema } from "effect";
import { constUndefined } from "effect/Function";

import {
  agentTokensIn,
  MAX_AGENT_TOKENS_BYTES,
} from "../src/hub/agent-tokens.ts";
import type { Caller } from "../src/hub/login.ts";
import { MCP_PATH } from "../src/hub/mcp.ts";
import type { McpSettings } from "../src/hub/mcp.ts";
import { recordIn } from "../src/hub/record.ts";
import type { Sql } from "../src/hub/record.ts";
import type { Role } from "../src/hub/roles.ts";
import { SIGNED_IN, SIGNED_OUT } from "./support/callers.ts";
import { machineOver, saying, workerOver } from "./support/devboxd.ts";
import { machineHub, received, workerHub } from "./support/hubs.ts";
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
const CODEX = { name: "Codex on edge-7", deploys: [WEB] };

const as = (role: Role) => ({ ...SIGNED_IN, role }) satisfies Caller;

const Made = Schema.Struct({ id: Schema.String, token: Schema.String });

const Listed = Schema.Struct({
  tokens: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      deploys: Schema.Array(
        Schema.Struct({ machine: Schema.String, project: Schema.String })
      ),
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
    const agents = agentTokensIn(sql);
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

    return { agents, ask, listed, send, status };
  };

  test("an owner makes one, changes what it deploys and takes it out", async () => {
    const { listed, send, status } = playing();
    const reply = await send("owner", "POST", TOKENS, CODEX);
    const { id, token } = readJson(Made, String(reply.body));

    expect(reply.status).toBe(201);
    expect(reply.headers["cache-control"]).toBe("no-store");
    expect(token).toMatch(/^devbox_[\w-]{43}$/u);
    expect(await listed()).toEqual([{ id, ...CODEX }]);

    const url = `${TOKENS}/${id}`;
    expect(await status("owner", "PUT", url, { deploys: [API] })).toBe(200);
    expect(await listed()).toEqual([{ id, name: CODEX.name, deploys: [API] }]);
    expect(await status("owner", "DELETE", url)).toBe(200);
    expect(await listed()).toEqual([]);
    expect(await status("owner", "DELETE", url)).toBe(404);
  });

  test("only an owner makes, changes or removes one", async () => {
    const { agents, listed, status } = playing();
    agents.add(CODEX);
    const before = await listed();

    const refused = await Promise.all(
      (["viewer", "member"] as const).flatMap((role) => [
        status(role, "POST", TOKENS, { ...CODEX, name: role }),
        status(role, "PUT", `${TOKENS}/1`, { deploys: [] }),
        status(role, "DELETE", `${TOKENS}/1`),
      ])
    );

    expect(refused).toEqual([403, 403, 403, 403, 403, 403]);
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
      { name: "Codex" },
    ];

    const refused = await Promise.all(
      bad.map(async (sent) => await status("owner", "POST", TOKENS, sent))
    );

    expect(refused).toEqual(bad.map(() => 400));
    expect(await listed()).toEqual([]);
    expect(await status("owner", "DELETE", `${TOKENS}/x`)).toBe(404);
    expect(await status("owner", "PUT", TOKENS)).toBe(405);
    expect(await status("owner", "GET", `${TOKENS}/1`)).toBe(405);
  });

  test("says so when it cannot read or save them", async () => {
    const { status } = playing(broken);

    expect(await status("viewer", "GET", TOKENS)).toBe(503);
    expect(await status("owner", "POST", TOKENS, CODEX)).toBe(503);
  });

  test("a change or a removal on a full disk is refused, and leaves them as they were", async () => {
    const { fill, sql } = fillingSql();
    const { agents, listed, status } = playing(sql);
    agents.add(CODEX);
    fill(true);
    const url = `${TOKENS}/1`;

    expect(await status("owner", "PUT", url, { deploys: [API] })).toBe(503);
    expect(await status("owner", "DELETE", url)).toBe(503);
    expect(await listed()).toEqual([{ id: "1", ...CODEX }]);
  });

  test("a change takes fifty projects at most", async () => {
    const { agents, listed, status } = playing();
    agents.add(CODEX);
    const deploys = Array.from({ length: 51 }, () => API);
    const url = `${TOKENS}/1`;

    expect(await status("owner", "PUT", url, { deploys })).toBe(400);
    expect(await listed()).toEqual([{ id: "1", ...CODEX }]);
    expect(
      await status("owner", "PUT", url, { deploys: deploys.slice(1) })
    ).toBe(200);
  });

  test("they are listed as they were made, and the id of a removed one is not used again", async () => {
    const { agents, listed } = playing();

    for (const name of ["c", "a", "b"]) {
      agents.add({ ...CODEX, name });
    }

    agents.remove("3");
    agents.add({ ...CODEX, name: "B" });

    const tokens = await listed();

    expect(tokens.map(({ id, name }) => [id, name])).toEqual([
      ["1", "c"],
      ["2", "a"],
      ["4", "B"],
    ]);
  });

  test("the record names the agent, and the projects it may deploy", async () => {
    const { agents, send } = playing();
    agents.add(CODEX);
    await send("owner", "PUT", `${TOKENS}/1`, { deploys: [WEB, API] });
    await send("owner", "PUT", `${TOKENS}/1`, { deploys: [] });
    await send("owner", "DELETE", `${TOKENS}/1`);
    const reply = await send("viewer", "GET", "/api/record");
    const { rows } = readJson(Rows, String(reply.body));
    const agent = CODEX.name;

    expect(rows.map(({ about }) => about)).toEqual([
      { agent },
      { agent, deploys: "none" },
      { agent, deploys: "edge-7/web,edge-7/api" },
    ]);
  });

  test("the longest list a hub takes fits in what it reads", () => {
    const longest = {
      name: "a".repeat(40),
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

const onMachine = (tokens: Tokens, asked: string[]) =>
  machineHub(tokens, asked, constUndefined);

const onCloudflare = (tokens: Tokens, asked: string[]) =>
  workerHub(memoryKv(), tokens, asked);

const MCP_HUBS = [
  ["devbox hub", onMachine],
  ["the hub on Cloudflare", onCloudflare],
] as const;

describe.each(MCP_HUBS)(
  "an agent with a token of its own, on %s",
  (_hub, over) => {
    const playing = (settings: McpSettings = {}, sql: Sql = memorySql()) => {
      const asked: string[] = [];
      const agents = agentTokensIn(sql);
      const hub = over(tokensOf(settings, agents), asked);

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

      const calling = async (bearer: string, name: string, project: string) =>
        await post(bearer, "tools/call", {
          name,
          arguments: { project, machine: "edge-7" },
        });

      const make = (deploys: (typeof CODEX)["deploys"], name = CODEX.name) =>
        Option.getOrThrow(agents.add({ name, deploys }));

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

      return { agents, asked, calling, make, pinged, post, rows, tools };
    };

    test("deploys and rolls back what it may, and the record names it", async () => {
      const { asked, calling, make, rows } = playing();
      const { id, name, token } = make([WEB]);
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
      const { token } = make([{ ...WEB, machine: "EDGE-7" }]);
      await calling(token, "deploy_project", "web");

      expect(asked).toContain("deploy");
    });

    test("is refused another project before the machine hears of it, and the record says so", async () => {
      const { asked, calling, make, rows } = playing();
      const { token } = make([WEB]);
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

      const reads = await tools(make([], "reader").token);

      expect(reads).toEqual(await tools(READ_TOKEN));
      expect(await tools(make([WEB]).token)).toEqual(await tools(DEPLOY_TOKEN));
    });

    test("hears which projects it may deploy, and no other agent's", async () => {
      const { make, post } = playing();
      make([API], "another");

      const { text } = await post(make([WEB]).token, "initialize", {
        protocolVersion: "2025-11-25",
      });

      expect(text).toContain("only web on edge-7.");
      expect(text).not.toContain("api on edge-7");
    });

    test("feels a change at its next request, and loses all once it is removed", async () => {
      const { agents, asked, calling, make, pinged } = playing({
        HUB_READ_TOKEN: READ_TOKEN,
      });

      const { id, token } = make([WEB]);
      agents.change(id, [API]);
      await calling(token, "deploy_project", "web");
      expect(asked).toEqual([]);

      agents.remove(id);
      expect(await pinged(token)).toBe(401);
    });

    test("is what makes /mcp be there on a hub whose settings hold no token", async () => {
      const { make, pinged } = playing();
      expect(await pinged(READ_TOKEN)).toBe(404);

      make([WEB]);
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
  const agents = agentTokensIn(memorySql());

  const { token } = Option.getOrThrow(agents.add(CODEX));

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
    tokens: tokensOf({}, agentTokensIn(sql)),
  });

  const reply = await ask("POST", TOKENS, { body: JSON.stringify(CODEX) });
  const { token } = readJson(Made, String(reply.body));

  expect(dump(sql)).toContain(CODEX.name);
  expect(dump(sql)).toContain('\\"deploys\\":\\"edge-7/web\\"');
  expect(dump(sql)).not.toContain(token);
  expect(dump(sql)).not.toContain(token.slice("devbox_".length));
});
