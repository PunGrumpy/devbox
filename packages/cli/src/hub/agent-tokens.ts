import { randomBytes } from "node:crypto";

import { AGENT, ProjectName } from "@devbox/machine/project.ts";
import { Array as Arr, Option, Result, Schema } from "effect";

import { sameMachine } from "./act.ts";
import { hexDigest } from "./digest.ts";
import { MachineName } from "./enroll.ts";
import { asksOf, json, refuse, sentIn } from "./login.ts";
import type { HubRequest } from "./login.ts";
import type { Change, Sql } from "./record.ts";
import { tableIn } from "./table.ts";

const AGENT_TOKENS_PATH = "/api/agent-tokens";

const ONE_PATH = /^\/api\/agent-tokens\/(?<id>[^/]+)$/u;

const REPLACE_PATH = /^\/api\/agent-tokens\/(?<id>[^/]+)\/replace$/u;

export const isAgentTokens = (pathname: string) =>
  pathname === AGENT_TOKENS_PATH ||
  ONE_PATH.test(pathname) ||
  REPLACE_PATH.test(pathname);

export const MAX_AGENT_TOKENS_BYTES = 16 * 1024;

const MAX_DEPLOYS = 50;

const MAX_MACHINES = 50;

const HOUR_MS = 60 * 60 * 1000;

const DAY_MS = 24 * HOUR_MS;

const DEFAULT_DAYS = 90;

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

const Machines = Schema.Union([
  Schema.Literal("all"),
  Schema.NonEmptyArray(
    Schema.String.pipe(Schema.check(Schema.isPattern(/^\P{Cc}{1,100}$/u)))
  ).pipe(Schema.check(Schema.isMaxLength(MAX_MACHINES))),
]);

const Days = Schema.NullOr(Schema.Literals([30, DEFAULT_DAYS, 365]));

type Days = typeof Days.Type;

const Row = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  machines: Schema.fromJsonString(Machines),
  deploys: Schema.fromJsonString(Deploys),
  madeBy: Schema.NullOr(Schema.String),
  madeAt: Schema.NullOr(Schema.Number),
  endsAt: Schema.NullOr(Schema.Number),
  usedAt: Schema.NullOr(Schema.Number),
  ended: Schema.BooleanFromBit,
});

/**
 * Reads `machines`, each named as its host names it, with spaces or in any script, and deploys and
 * rolls back only the projects in `deploys`. `madeBy` and `madeAt` are null for one an older hub
 * made, `endsAt` for one with no end, and `usedAt`, which is to the hour, for one the hub saw nobody
 * use yet.
 */
export type AgentToken = typeof Row.Type;

type Limits = Pick<AgentToken, "deploys" | "machines">;

type Making = Limits & Pick<AgentToken, "name"> & { readonly days: Days };

export type AgentTokenChange =
  | ({ readonly ask: "add-agent-token" } & Making)
  | ({ readonly ask: "change-agent-token"; readonly id: string } & Limits)
  | {
      readonly ask: "replace-agent-token";
      readonly id: string;
      readonly days: Days;
    }
  | { readonly ask: "remove-agent-token"; readonly id: string };

export type AgentTokensAsk =
  | AgentTokenChange
  | { readonly ask: "agent-tokens" };

export const isAgentTokenChange = asksOf<AgentTokenChange>(
  "add-agent-token",
  "change-agent-token",
  "replace-agent-token",
  "remove-agent-token"
);

const LIMITS = { machines: Machines, deploys: Deploys };

const LASTS = { days: Schema.optionalKey(Days) };

const Adding = Schema.fromJsonString(
  Schema.Struct({ name: Name, ...LIMITS, ...LASTS })
);

const Changing = Schema.fromJsonString(Schema.Struct(LIMITS));

const Replacing = Schema.fromJsonString(Schema.Struct(LASTS));

const NO_TOKEN = refuse(404, "No agent's token on this hub has that id.");

const DEPLOYS = '"deploys": [{"machine": "<name>", "project": "<name>"}]';

const SAID_LIMITS = `"machines" is "all" or a list of 1 to ${MAX_MACHINES} names, and "deploys" takes ${MAX_DEPLOYS} projects at most.`;

const SAID_DAYS = `"days" is 30, 90, 365 or null for no end, and ${DEFAULT_DAYS} when left out.`;

/** Without case, as the hub tells machines apart. */
export const readsMachine = (
  { machines }: Pick<AgentToken, "machines">,
  name: string
) => machines === "all" || machines.some((each) => sameMachine(each, name));

const withinReach = <Sent extends Limits>(sent: Sent) => {
  const beyond = sent.deploys.find(
    ({ machine }) => !readsMachine(sent, machine)
  );

  return beyond === undefined
    ? Result.succeed(sent)
    : Result.fail(
        refuse(
          400,
          `A token deploys only on a machine it reads, and "machines" does not name ${beyond.machine}.`
        )
      );
};

const listAsk = (request: HubRequest) => {
  if (request.method === "GET") {
    return { ask: "agent-tokens" } satisfies AgentTokensAsk;
  }

  if (request.method !== "POST") {
    return refuse(405, "Use GET or POST.", { allow: "GET, POST" });
  }

  const sent = sentIn(
    request,
    Adding,
    `Send {"name": "<name>", "machines": "all", ${DEPLOYS}, "days": ${DEFAULT_DAYS}}. ${SAID_LIMITS} ${SAID_DAYS} A name takes up to 40 letters, digits, spaces, dots, dashes and underscores.`
  );

  return Result.match(Result.flatMap(sent, withinReach), {
    onFailure: (refused) => refused,
    onSuccess: ({ days = DEFAULT_DAYS, ...wanted }) =>
      ({ ...wanted, days, ask: "add-agent-token" }) satisfies AgentTokensAsk,
  });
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

  const sent = sentIn(
    request,
    Changing,
    `Send {"machines": "all", ${DEPLOYS}}. ${SAID_LIMITS}`
  );

  return Result.match(Result.flatMap(sent, withinReach), {
    onFailure: (refused) => refused,
    onSuccess: (limits) =>
      ({
        ...limits,
        ask: "change-agent-token",
        id: id.value,
      }) satisfies AgentTokensAsk,
  });
};

const replaceAsk = (request: HubRequest, raw: string) => {
  if (request.method !== "POST") {
    return refuse(405, "Use POST.", { allow: "POST" });
  }

  const id = Schema.decodeUnknownOption(TokenId)(raw);

  if (Option.isNone(id)) {
    return NO_TOKEN;
  }

  return Result.match(
    sentIn(request, Replacing, `Send {"days": ${DEFAULT_DAYS}}. ${SAID_DAYS}`),
    {
      onFailure: (refused) => refused,
      onSuccess: ({ days = DEFAULT_DAYS }) =>
        ({
          days,
          ask: "replace-agent-token",
          id: id.value,
        }) satisfies AgentTokensAsk,
    }
  );
};

/** Only for a path `isAgentTokens` takes. */
export const agentTokensAsk = (request: HubRequest) => {
  const { pathname } = new URL(request.url, "http://hub");
  const id = ONE_PATH.exec(pathname)?.groups?.id;
  const replaced = REPLACE_PATH.exec(pathname)?.groups?.id;

  if (replaced !== undefined) {
    return replaceAsk(request, replaced);
  }

  return id === undefined ? listAsk(request) : oneAsk(request, id);
};

const TABLE = `CREATE TABLE IF NOT EXISTS agent_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  digest TEXT NOT NULL UNIQUE,
  deploys TEXT NOT NULL
)`;

const LATER = {
  table: "agent_tokens",
  columns: {
    machines: `TEXT NOT NULL DEFAULT '"all"'`,
    made_by: "TEXT",
    made_at: "INTEGER",
    ends_at: "INTEGER",
    used_at: "INTEGER",
  },
};

const rowsOf = Schema.decodeUnknownSync(Schema.Array(Row));

const ENDED = "'ended ' || id";

const COLUMNS = `CAST(id AS TEXT) AS id, name, machines, deploys, made_by AS madeBy, made_at AS madeAt, ends_at AS endsAt, used_at AS usedAt, digest = ${ENDED} AS ended`;

const newSecret = () => `devbox_${randomBytes(32).toString("base64url")}`;

const endOf = (now: number, days: Days) =>
  days === null ? null : now + days * DAY_MS;

type Made = AgentToken & { readonly token: string };

/**
 * A token found past its end loses its digest there and then, so a clock that goes back does not open
 * it again. Only `replace` gives it another. Its row stays, so the page can say that it ended.
 */
export interface AgentTokens {
  /** Nothing when the hub cannot read them. */
  readonly areThere: () => Option.Option<boolean>;
  /** The token `bearer` opens the hub with, which has not ended. */
  readonly heldBy: (bearer: string) => Option.Option<AgentToken>;
  /** Notes that `token` was used, with one write an hour at most. */
  readonly used: (token: AgentToken) => void;
  readonly find: (id: string) => Option.Option<AgentToken>;
  readonly all: () => readonly AgentToken[];
  /** Holds the secret, as only the answers of `add` and `replace` do. None when the name is taken. */
  readonly add: (wanted: Making, by: string) => Option.Option<Made>;
  readonly change: (id: string, limits: Limits) => Option.Option<AgentToken>;
  /** Gives it a new secret and a new end. From then on the one before opens nothing. */
  readonly replace: (id: string, days: Days, by: string) => Option.Option<Made>;
  readonly remove: (id: string) => Option.Option<AgentToken>;
}

export const agentTokensIn = (sql: Sql, now: () => number) => {
  const { asking, reading } = tableIn(sql, TABLE, rowsOf, LATER);
  const trying = Option.liftThrowable(reading);

  const seen = (...asked: Parameters<Sql>) => {
    const at = now();

    const isPast = ({ ended, endsAt }: AgentToken) =>
      !ended && endsAt !== null && endsAt <= at;

    const tokens = asking(...asked);

    if (!tokens.some(isPast)) {
      return tokens;
    }

    trying(
      `UPDATE agent_tokens SET digest = ${ENDED} WHERE ends_at <= ? AND digest <> ${ENDED}`,
      at
    );

    return tokens.map((token) =>
      isPast(token) ? { ...token, ended: true } : token
    );
  };

  const one = (...asked: Parameters<Sql>) => Arr.head(seen(...asked));
  const found = Option.liftThrowable(one);

  return {
    all: () =>
      seen(`SELECT ${COLUMNS} FROM agent_tokens ORDER BY agent_tokens.id`),
    areThere: Option.liftThrowable(
      () => reading("SELECT 1 FROM agent_tokens LIMIT 1").length > 0
    ),
    heldBy: (bearer) =>
      Option.filter(
        Option.flatten(
          found(
            `SELECT ${COLUMNS} FROM agent_tokens WHERE digest = ?`,
            hexDigest(bearer)
          )
        ),
        ({ ended }) => !ended
      ),
    used: ({ id, usedAt }) => {
      const hour = Math.floor(now() / HOUR_MS) * HOUR_MS;

      if (usedAt !== hour) {
        trying("UPDATE agent_tokens SET used_at = ? WHERE id = ?", hour, id);
      }
    },
    find: (id) =>
      Option.flatten(
        found(`SELECT ${COLUMNS} FROM agent_tokens WHERE id = ?`, id)
      ),
    add: ({ days, deploys, machines, name }, by) => {
      const at = now();
      const token = newSecret();

      return Option.map(
        one(
          `INSERT INTO agent_tokens (name, digest, machines, deploys, made_by, made_at, ends_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING ${COLUMNS}`,
          name,
          hexDigest(token),
          JSON.stringify(machines),
          JSON.stringify(deploys),
          by,
          at,
          endOf(at, days)
        ),
        (made) => ({ ...made, token })
      );
    },
    change: (id, { deploys, machines }) =>
      one(
        `UPDATE agent_tokens SET machines = ?, deploys = ? WHERE id = ? RETURNING ${COLUMNS}`,
        JSON.stringify(machines),
        JSON.stringify(deploys),
        id
      ),
    replace: (id, days, by) => {
      const at = now();
      const token = newSecret();

      return Option.map(
        one(
          `UPDATE agent_tokens SET digest = ?, made_by = ?, made_at = ?, ends_at = ?, used_at = NULL WHERE id = ? RETURNING ${COLUMNS}`,
          hexDigest(token),
          by,
          at,
          endOf(at, days),
          id
        ),
        (made) => ({ ...made, token })
      );
    },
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

const aboutLimits = ({ deploys, machines }: Limits) => ({
  machines: machines === "all" ? "all" : machines.join(","),
  deploys:
    deploys.map(({ machine, project }) => `${machine}/${project}`).join(",") ||
    "none",
});

const aboutDays = ({ days }: { readonly days: Days }) => ({
  days: days === null ? "none" : String(days),
});

const aboutOf = (asked: AgentTokenChange) => {
  switch (asked.ask) {
    case "add-agent-token": {
      return { ...aboutLimits(asked), ...aboutDays(asked) };
    }

    case "change-agent-token": {
      return aboutLimits(asked);
    }

    case "replace-agent-token": {
      return aboutDays(asked);
    }

    case "remove-agent-token": {
      return {};
    }

    default: {
      return asked satisfies never;
    }
  }
};

export const changeToAgentTokens = (
  asked: AgentTokenChange,
  tokens: AgentTokens
) => {
  const agent = nameIn(asked, tokens);

  const change: Change = {
    action: asked.ask,
    machine: null,
    about: { agent, ...aboutOf(asked) },
  };

  return change;
};

const NOT_SAVED = refuse(
  503,
  "The hub could not read or save its agents' tokens. Its disk may be full."
);

const timeOf = (at: number | null) =>
  at === null ? null : new Date(at).toISOString();

const shown = <Token extends AgentToken>(token: Token) => ({
  ...token,
  madeAt: timeOf(token.madeAt),
  endsAt: timeOf(token.endsAt),
  usedAt: timeOf(token.usedAt),
});

const kept = (token: Option.Option<AgentToken>) =>
  Option.match(token, {
    onNone: () => NO_TOKEN,
    onSome: (each) => json(200, shown(each)),
  });

const changing = (asked: AgentTokenChange, tokens: AgentTokens, by: string) => {
  if (asked.ask === "add-agent-token") {
    return Option.match(tokens.add(asked, by), {
      onNone: () =>
        refuse(
          409,
          `This hub has a token named ${asked.name} already. Pick another name, or remove that one first.`
        ),
      onSome: (made) => json(201, shown(made)),
    });
  }

  if (asked.ask === "replace-agent-token") {
    return kept(tokens.replace(asked.id, asked.days, by));
  }

  return kept(
    asked.ask === "change-agent-token"
      ? tokens.change(asked.id, asked)
      : tokens.remove(asked.id)
  );
};

/**
 * `by` is the login of whoever asks. Checks no role: anyone signed in may read the list, and
 * `recorded` checks a change before this.
 */
export const answerAgentTokens = (
  asked: AgentTokensAsk,
  tokens: AgentTokens,
  by: string
) =>
  Option.getOrElse(
    Option.liftThrowable(() =>
      asked.ask === "agent-tokens"
        ? json(200, { tokens: tokens.all().map(shown) })
        : changing(asked, tokens, by)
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

/** A machine takes at most 64 letters, digits, spaces and `._-` here. */
export const releasedBy = (held: Option.Option<AgentToken>) =>
  Option.match(held, {
    onNone: () => AGENT,
    onSome: ({ name }) => `agent ${name}`,
  });
