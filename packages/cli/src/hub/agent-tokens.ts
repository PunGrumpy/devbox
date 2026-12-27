import { createHash, randomBytes } from "node:crypto";

import { AGENT, ProjectName } from "@devbox/machine/project.ts";
import { Option, Result, Schema } from "effect";

import { sameMachine } from "./act.ts";
import { MachineName } from "./enroll.ts";
import { json, refuse } from "./login.ts";
import type { HubRequest } from "./login.ts";
import type { Change, Sql } from "./record.ts";

export const AGENT_TOKENS_PATH = "/api/agent-tokens";

const ONE_PATH = /^\/api\/agent-tokens\/(?<id>[^/]+)$/u;

export const isAgentTokens = (pathname: string) =>
  pathname === AGENT_TOKENS_PATH || ONE_PATH.test(pathname);

export const MAX_AGENT_TOKENS_BYTES = 8 * 1024;

const MAX_DEPLOYS = 50;

const Name = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(/^[A-Za-z0-9](?:[A-Za-z0-9 ._-]{0,38}[A-Za-z0-9])?$/u)
  )
);

const TokenId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[1-9]\d{0,14}$/u))
);

const Deploys = Schema.Array(
  Schema.Struct({ machine: MachineName, project: ProjectName })
).pipe(Schema.check(Schema.isMaxLength(MAX_DEPLOYS)));

const Row = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  deploys: Schema.fromJsonString(Deploys),
});

/**
 * An agent's own token, without the secret. It reads what the read token does, and deploys and rolls
 * back only the projects in `deploys`.
 */
export type AgentToken = typeof Row.Type;

export type AgentTokenChange =
  | ({ readonly ask: "add-agent-token" } & Omit<AgentToken, "id">)
  | ({ readonly ask: "change-agent-token" } & Omit<AgentToken, "name">)
  | { readonly ask: "remove-agent-token"; readonly id: string };

/** Every signed-in person may read the list, whatever their role. */
export type AgentTokensAsk =
  | AgentTokenChange
  | { readonly ask: "agent-tokens" };

const CHANGES: ReadonlySet<string> = new Set<AgentTokenChange["ask"]>([
  "add-agent-token",
  "change-agent-token",
  "remove-agent-token",
]);

export const isAgentTokenChange = (asked: {
  readonly ask: string;
}): asked is AgentTokenChange => CHANGES.has(asked.ask);

const Adding = Schema.fromJsonString(
  Schema.Struct({ name: Name, deploys: Deploys })
);

const Changing = Schema.fromJsonString(Schema.Struct({ deploys: Deploys }));

const STRICT = { onExcessProperty: "error" } as const;

const NO_TOKEN = refuse(404, "No agent's token on this hub has that id.");

const DEPLOYS = '"deploys": [{"machine": "<name>", "project": "<name>"}]';

const sentIn = <A, E>(
  { body }: HubRequest,
  schema: Schema.Codec<A, E>,
  wanted: string
) =>
  body === null
    ? Result.fail(
        refuse(413, "The hub does not read that much.", { connection: "close" })
      )
    : Result.fromOption(Schema.decodeUnknownOption(schema)(body, STRICT), () =>
        refuse(400, wanted)
      );

const listAsk = (request: HubRequest) => {
  if (request.method === "GET") {
    return { ask: "agent-tokens" } satisfies AgentTokensAsk;
  }

  if (request.method !== "POST") {
    return refuse(405, "Use GET or POST.", { allow: "GET, POST" });
  }

  return Result.match(
    sentIn(
      request,
      Adding,
      `Send {"name": "<name>", ${DEPLOYS}}, with ${MAX_DEPLOYS} projects at most. A name takes up to 40 letters, digits, spaces, dots, dashes and underscores.`
    ),
    {
      onFailure: (refused) => refused,
      onSuccess: (sent) =>
        ({ ...sent, ask: "add-agent-token" }) satisfies AgentTokensAsk,
    }
  );
};

const oneAsk = (request: HubRequest, raw: string) => {
  const { method } = request;

  if (method !== "PUT" && method !== "DELETE") {
    return refuse(405, "Use PUT or DELETE.", { allow: "PUT, DELETE" });
  }

  const id = Schema.decodeUnknownOption(TokenId)(raw);

  if (Option.isNone(id)) {
    return NO_TOKEN;
  }

  if (method === "DELETE") {
    return {
      ask: "remove-agent-token",
      id: id.value,
    } satisfies AgentTokensAsk;
  }

  return Result.match(
    sentIn(
      request,
      Changing,
      `Send {${DEPLOYS}}, with ${MAX_DEPLOYS} projects at most.`
    ),
    {
      onFailure: (refused) => refused,
      onSuccess: ({ deploys }) =>
        ({
          deploys,
          ask: "change-agent-token",
          id: id.value,
        }) satisfies AgentTokensAsk,
    }
  );
};

/** What a signed-in request asks of a path `isAgentTokens` takes, or the reply that refuses it. */
export const agentTokensAsk = (request: HubRequest) => {
  const { pathname } = new URL(request.url, "http://hub");
  const id = ONE_PATH.exec(pathname)?.groups?.id;

  return id === undefined ? listAsk(request) : oneAsk(request, id);
};

const TABLE = `CREATE TABLE IF NOT EXISTS agent_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  digest TEXT NOT NULL UNIQUE,
  deploys TEXT NOT NULL
)`;

const Rows = Schema.Array(Row);

const COLUMNS = "CAST(id AS TEXT) AS id, name, deploys";

const digestOf = (token: string) =>
  createHash("sha256").update(token).digest("hex");

/** The tokens an owner made for agents. The hub keeps a SHA-256 of each and never the token. */
export interface AgentTokens {
  /** Whether there are any, or nothing when the hub cannot read them. */
  readonly areThere: () => Option.Option<boolean>;
  readonly heldBy: (bearer: string) => Option.Option<AgentToken>;
  readonly find: (id: string) => Option.Option<AgentToken>;
  readonly all: () => readonly AgentToken[];
  /** Makes a token, which only this answer holds, or nothing when the name is taken. */
  readonly add: (
    made: Omit<AgentToken, "id">
  ) => Option.Option<AgentToken & { readonly token: string }>;
  readonly change: (
    id: string,
    deploys: AgentToken["deploys"]
  ) => Option.Option<AgentToken>;
  readonly remove: (id: string) => Option.Option<AgentToken>;
}

export const agentTokensIn = (sql: Sql) => {
  let isMade = false;

  const reading = (...asked: Parameters<Sql>) => {
    if (!isMade) {
      sql(TABLE);
      isMade = true;
    }

    return sql(...asked);
  };

  const asking = (...asked: Parameters<Sql>) =>
    Schema.decodeUnknownSync(Rows)(reading(...asked));

  const one = (...asked: Parameters<Sql>) =>
    Option.fromUndefinedOr(asking(...asked).at(0));

  const found = Option.liftThrowable(one);

  return {
    all: () =>
      asking(`SELECT ${COLUMNS} FROM agent_tokens ORDER BY agent_tokens.id`),
    areThere: Option.liftThrowable(
      () => reading("SELECT 1 FROM agent_tokens LIMIT 1").length > 0
    ),
    heldBy: (bearer) =>
      Option.flatten(
        found(
          `SELECT ${COLUMNS} FROM agent_tokens WHERE digest = ?`,
          digestOf(bearer)
        )
      ),
    find: (id) =>
      Option.flatten(
        found(`SELECT ${COLUMNS} FROM agent_tokens WHERE id = ?`, id)
      ),
    add: ({ deploys, name }) => {
      const token = `devbox_${randomBytes(32).toString("base64url")}`;

      return Option.map(
        one(
          `INSERT INTO agent_tokens (name, digest, deploys) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING ${COLUMNS}`,
          name,
          digestOf(token),
          JSON.stringify(deploys)
        ),
        (made) => ({ ...made, token })
      );
    },
    change: (id, deploys) =>
      one(
        `UPDATE agent_tokens SET deploys = ? WHERE id = ? RETURNING ${COLUMNS}`,
        JSON.stringify(deploys),
        id
      ),
    remove: (id) =>
      one(`DELETE FROM agent_tokens WHERE id = ? RETURNING ${COLUMNS}`, id),
  } satisfies AgentTokens;
};

const nameIn = (asked: AgentTokenChange, tokens: AgentTokens) =>
  asked.ask === "add-agent-token"
    ? asked.name
    : Option.match(tokens.find(asked.id), {
        onNone: () => asked.id,
        onSome: ({ name }) => name,
      });

/** The change as the record keeps it, with each project as `<machine>/<project>`. */
export const changeToAgentTokens = (
  asked: AgentTokenChange,
  tokens: AgentTokens
) => {
  const agent = nameIn(asked, tokens);

  const change: Change = {
    action: asked.ask,
    machine: null,
    about:
      asked.ask === "remove-agent-token"
        ? { agent }
        : {
            agent,
            deploys:
              asked.deploys
                .map(({ machine, project }) => `${machine}/${project}`)
                .join(",") || "none",
          },
  };

  return change;
};

const NOT_SAVED = refuse(
  503,
  "The hub could not read or save its agents' tokens. Its disk may be full."
);

const changing = (asked: AgentTokenChange, tokens: AgentTokens) => {
  if (asked.ask === "add-agent-token") {
    return Option.match(tokens.add(asked), {
      onNone: () =>
        refuse(
          409,
          `This hub has a token named ${asked.name} already. Pick another name, or remove that one first.`
        ),
      onSome: (made) => json(201, made),
    });
  }

  return Option.match(
    asked.ask === "change-agent-token"
      ? tokens.change(asked.id, asked.deploys)
      : tokens.remove(asked.id),
    { onNone: () => NO_TOKEN, onSome: (token) => json(200, token) }
  );
};

/** `recorded` checks the role a change needs before this. */
export const answerAgentTokens = (asked: AgentTokensAsk, tokens: AgentTokens) =>
  Option.getOrElse(
    Option.liftThrowable(() =>
      asked.ask === "agent-tokens"
        ? json(200, { tokens: tokens.all() })
        : changing(asked, tokens)
    )(),
    () => NOT_SAVED
  );

export const mayDeploy = (
  { deploys }: AgentToken,
  machine: string | null,
  project: string | undefined
) =>
  machine !== null &&
  deploys.some(
    (each) => each.project === project && sameMachine(each.machine, machine)
  );

/** Who a release says asked for it. A machine takes 64 letters, digits, spaces and `._-` there. */
export const releasedBy = (held: Option.Option<AgentToken>) =>
  Option.match(held, {
    onNone: () => AGENT,
    onSome: ({ name }) => `agent ${name}`,
  });
