import { isDeepStrictEqual } from "node:util";

import { Schema } from "effect";
import { constUndefined } from "effect/Function";

import { agentTokensIn } from "../../src/hub/agent-tokens.ts";
import type { Caller, Received } from "../../src/hub/login.ts";
import { MCP_PATH } from "../../src/hub/mcp.ts";
import type { Role } from "../../src/hub/roles.ts";
import { SIGNED_IN, SIGNED_OUT } from "../support/callers.ts";
import { machineHub, received, workerHub } from "../support/hubs.ts";
import { readJson } from "../support/json.ts";
import { memoryKv } from "../support/kv.ts";
import { fillingSql } from "../support/record.ts";
import { tokensOf } from "../support/tokens.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const TOKENS = "/api/agent-tokens";

const NAMES = ["Codex", "codex", "Claude on edge-7", "a"] as const;
const BAD_NAMES = ["", " a", "a\n", "x".repeat(41), "made-up@x"] as const;

const MACHINES = ["edge-7", "EDGE-7", "edge-8"] as const;
const PROJECTS = ["web", "api"] as const;

interface Deploy {
  readonly machine: string;
  readonly project: string;
}

type Asked =
  | {
      readonly do: "add";
      readonly name: string;
      readonly deploys: readonly Deploy[];
      readonly twice: boolean;
    }
  | {
      readonly do: "change";
      readonly id: number;
      readonly deploys: readonly Deploy[];
    }
  | { readonly do: "remove"; readonly id: number };

type Step =
  | (Asked & { readonly role: Role })
  | ({ readonly do: "deploy"; readonly token: number } & Deploy)
  | { readonly do: "greet"; readonly token: number }
  | { readonly do: "disk"; readonly full: boolean };

const DOES = [
  "add",
  "add",
  "add",
  "change",
  "change",
  "remove",
  "deploy",
  "deploy",
  "deploy",
  "deploy",
  "greet",
  "disk",
] as const satisfies readonly Step["do"][];

const roleOf: (random: Random) => Role = (random) =>
  random.chance(0.85) ? "owner" : random.pick(["viewer", "member"]);

const idOf = (random: Random) => 1 + random.int(5);

const deployOf = (random: Random) => ({
  machine: random.pick(MACHINES),
  project: random.pick(PROJECTS),
});

const deploysOf = (random: Random) =>
  Array.from({ length: random.pick([0, 1, 1, 2, 50, 51]) }, () =>
    deployOf(random)
  );

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  add: (random) => ({
    do: "add",
    role: roleOf(random),
    name: random.chance(0.9) ? random.pick(NAMES) : random.pick(BAD_NAMES),
    deploys: deploysOf(random),
    twice: random.chance(0.2),
  }),
  change: (random) => ({
    do: "change",
    role: roleOf(random),
    id: idOf(random),
    deploys: deploysOf(random),
  }),
  remove: (random) => ({
    do: "remove",
    role: roleOf(random),
    id: idOf(random),
  }),
  deploy: (random) => ({
    do: "deploy",
    token: random.int(5),
    ...deployOf(random),
  }),
  greet: (random) => ({ do: "greet", token: random.int(5) }),
  disk: (random) => ({ do: "disk", full: random.chance(0.4) }),
};

const Token = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  deploys: Schema.Array(
    Schema.Struct({ machine: Schema.String, project: Schema.String })
  ),
});

const Listed = Schema.Struct({ tokens: Schema.Array(Token) });
const Made = Schema.Struct({ ...Token.fields, token: Schema.String });

const Greeted = Schema.Struct({
  result: Schema.Struct({ instructions: Schema.String }),
});

const Rows = Schema.Struct({
  rows: Schema.Array(
    Schema.Struct({
      action: Schema.String,
      by: Schema.Struct({
        kind: Schema.String,
        id: Schema.optionalKey(Schema.String),
        name: Schema.optionalKey(Schema.String),
      }),
      about: Schema.Record(Schema.String, Schema.String),
      outcome: Schema.String,
    })
  ),
});

type Kept = typeof Token.Type;

interface Row {
  readonly action: string;
  readonly by: string;
  readonly about: string;
  readonly outcome: string;
}

const hubsOver = () =>
  (["machine", "cloudflare"] as const).map((form) => {
    const { fill, sql } = fillingSql();
    const asked: string[] = [];
    const tokens = tokensOf({}, agentTokensIn(sql));
    const held: string[] = [];

    return {
      asked,
      fill,
      held,
      stored: () => JSON.stringify(sql("SELECT * FROM agent_tokens")),
      hub:
        form === "machine"
          ? machineHub(tokens, asked, constUndefined)
          : workerHub(memoryKv(), tokens, asked),
    };
  });

type Played = ReturnType<typeof hubsOver>[number];

const sending = async (
  { hub }: Played,
  method: string,
  url: string,
  caller: Caller,
  {
    body = null,
    headers = {},
  }: { body?: object | null; headers?: Received["headers"] } = {}
) => {
  const { reply } = await hub({
    ...received(
      method,
      url,
      headers,
      body === null ? "" : JSON.stringify(body)
    ),
    caller,
  });

  return { status: reply.status, text: String(reply.body) };
};

const calling = async (
  played: Played,
  token: number,
  method: string,
  params: Schema.Json
) =>
  await sending(played, "POST", MCP_PATH, SIGNED_OUT, {
    body: { jsonrpc: "2.0", id: 1, method, params },
    headers: { authorization: `Bearer ${played.held[token] ?? "made-up"}` },
  });

const METHODS = {
  add: "POST",
  change: "PUT",
  remove: "DELETE",
} as const satisfies Record<Asked["do"], string>;

const same = (one: string, other: string) =>
  one.toLowerCase() === other.toLowerCase();

const namesOf = (deploys: readonly Deploy[]) =>
  deploys.map(({ machine, project }) => `${machine}/${project}`).join(",") ||
  "none";

const outcomeOf = (status: number) => {
  if (status === 403) {
    return "refused";
  }

  return status >= 300 ? "failed" : "done";
};

/**
 * Both hubs answer the same, and an agent's token deploys what an owner let it last, from the next
 * request on, and nothing once it is removed. Only an owner makes, changes or removes one, two made
 * at once under one name are one, a full disk leaves them as they were, and the record says who did
 * what. The token is in the answer that made it and nowhere else.
 */
export const agents: Search<Step> = {
  steps: (random) => [
    {
      do: "add",
      role: "owner",
      name: random.pick(NAMES),
      deploys: [deployOf(random), deployOf(random)],
      twice: false,
    },
    ...Array.from({ length: 4 + random.int(24) }, () =>
      STEPS[random.pick(DOES)](random)
    ),
  ],

  broken: async (steps) => {
    const hubs = hubsOver();
    const rows: Row[] = [];
    let kept: readonly Kept[] = [];
    const ids: string[] = [];
    let isFull = false;

    const due = (asked: Asked, role: Role, made: string) => {
      if (
        ("name" in asked && BAD_NAMES.some((name) => name === asked.name)) ||
        ("deploys" in asked && asked.deploys.length > 50)
      ) {
        return 400;
      }

      const id = "id" in asked ? String(asked.id) : null;
      const one = kept.find((token) => token.id === id);

      const agent = "name" in asked ? asked.name : (one?.name ?? String(id));

      const says = (status: number) => {
        rows.unshift({
          action: `${asked.do}-agent-token`,
          by: "person",
          about: JSON.stringify(
            "deploys" in asked
              ? { agent, deploys: namesOf(asked.deploys) }
              : { agent }
          ),
          outcome: outcomeOf(status),
        });

        return status;
      };

      if (role !== "owner") {
        return says(403);
      }

      if (isFull) {
        return says(503);
      }

      if (asked.do === "add") {
        if (kept.some(({ name }) => same(name, asked.name))) {
          return says(409);
        }

        ids.push(made);
        kept = [
          ...kept,
          { id: made, name: asked.name, deploys: asked.deploys },
        ];

        return says(201);
      }

      if (one === undefined) {
        return says(404);
      }

      kept =
        asked.do === "change"
          ? kept.map((token) =>
              token === one ? { ...token, deploys: asked.deploys } : token
            )
          : kept.filter((token) => token !== one);

      return says(200);
    };

    const ask = async (asked: Asked, role: Role) => {
      const caller = { ...SIGNED_IN, role };
      const url = "id" in asked ? `${TOKENS}/${asked.id}` : TOKENS;
      const times = "twice" in asked && asked.twice ? 2 : 1;
      let made = "";

      const body =
        "deploys" in asked
          ? {
              name: "name" in asked ? asked.name : undefined,
              deploys: asked.deploys.map((each) => ({ ...each })),
            }
          : null;

      const got = await Promise.all(
        hubs.map(async (played) => {
          const replies = await Promise.all(
            Array.from(
              { length: times },
              async () =>
                await sending(played, METHODS[asked.do], url, caller, { body })
            )
          );

          for (const { status, text } of replies) {
            if (status === 201) {
              const { id, token } = readJson(Made, text);
              played.held.push(token);
              made = id;
            }
          }

          return replies.map(({ status }) => status);
        })
      );

      const want = Array.from({ length: times }, () => due(asked, role, made));

      return got.every((statuses) => isDeepStrictEqual(statuses, want))
        ? null
        : `answered a ${asked.do} with another status than it should`;
    };

    const deploy = async ({
      machine,
      project,
      token,
    }: Extract<Step, { readonly do: "deploy" }>) => {
      const holder = kept.find(({ id }) => id === ids[token]);

      const got = await Promise.all(
        hubs.map(async (played) => {
          played.asked.length = 0;

          const { status, text } = await calling(played, token, "tools/call", {
            name: "deploy_project",
            arguments: { machine, project },
          });

          return {
            status,
            did: played.asked.filter((action) => action === "deploy").length,
            leaked: played.held.some((secret) => text.includes(secret)),
          };
        })
      );

      const isKnown = same(machine, "edge-7");

      const may =
        isKnown &&
        holder?.deploys.some(
          (each) => same(each.machine, machine) && each.project === project
        ) === true;

      if (holder !== undefined && holder.deploys.length > 0 && isKnown) {
        rows.unshift({
          action: "deploy",
          by: `agent ${holder.id} ${holder.name}`,
          about: JSON.stringify({ project }),
          outcome: may ? "unknown" : "refused",
        });
      }

      const missing = kept.length === 0 ? 404 : 401;
      const answered = holder === undefined ? missing : 200;

      return got.every(
        ({ did, leaked, status }) =>
          !leaked && did === (may ? 1 : 0) && status === answered
      )
        ? null
        : "deployed what the token may not, or not what it may";
    };

    const greet = async (token: number) => {
      const holder = kept.find(({ id }) => id === ids[token]);

      const said = await Promise.all(
        hubs.map(async (played) => {
          const { status, text } = await calling(played, token, "initialize", {
            protocolVersion: "2025-11-25",
          });

          return status === 200
            ? readJson(Greeted, text).result.instructions
            : null;
        })
      );

      const names = holder?.deploys.map(
        ({ machine, project }) => `${project} on ${machine}`
      );

      const right = said.every((text) =>
        names === undefined
          ? text === null
          : text?.includes(" deploys and rolls back only ") ===
              names.length > 0 && text.includes(names.join(", "))
      );

      return right && said[0] === said[1]
        ? null
        : "told an agent of other projects than its own";
    };

    const look = async () => {
      const seen = await Promise.all(
        hubs.map(async (played) => {
          const caller = { ...SIGNED_IN, role: "viewer" } as const;
          const list = await sending(played, "GET", TOKENS, caller);
          const record = await sending(played, "GET", "/api/record", caller);

          return {
            tokens: readJson(Listed, list.text).tokens,
            leaked: played.held.some((secret) =>
              `${list.text}${record.text}${played.stored()}`.includes(secret)
            ),
            rows: readJson(Rows, record.text).rows.map(
              ({ about, action, by, outcome }) => ({
                action,
                outcome,
                by:
                  by.kind === "agent"
                    ? `agent ${by.id ?? ""} ${by.name ?? ""}`
                    : by.kind,
                about: JSON.stringify(about),
              })
            ),
          };
        })
      );

      if (seen.some(({ leaked }) => leaked)) {
        return "gave a token away after the answer that made it";
      }

      if (!seen.every(({ tokens }) => isDeepStrictEqual(tokens, kept))) {
        return "the tokens are not what an owner saved last";
      }

      return seen.every((each) => isDeepStrictEqual(each.rows, rows))
        ? null
        : "the record is not what was asked and how it went";
    };

    const act = async (step: Step) => {
      if (step.do === "deploy") {
        return await deploy(step);
      }

      if (step.do === "greet") {
        return await greet(step.token);
      }

      if (step.do === "disk") {
        isFull = step.full;

        for (const { fill } of hubs) {
          fill(step.full);
        }

        return null;
      }

      const { role, ...asked } = step;

      return await ask(asked, role);
    };

    return (
      (await look()) ??
      (await firstBroken(
        steps,
        async (step) => (await act(step)) ?? (await look())
      ))
    );
  },
};
