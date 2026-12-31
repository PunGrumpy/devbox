import { SIGN_IN_MS } from "@devbox/machine/sign-in.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { LinkTold } from "@devbox/machine/skill-link.ts";
import { Effect, Exit, Option, Schema } from "effect";

import { signInEnd } from "./act.ts";
import type { Action } from "./act.ts";
import { mayDeploy } from "./agent-tokens.ts";
import type { AgentToken } from "./agent-tokens.ts";
import type { CloudflareAsk } from "./cloudflare-ask.ts";
import { json, refuse } from "./login.ts";
import type { Caller, Reply } from "./login.ts";
import { leastFor, reaches } from "./roles.ts";
import type { HubAction, Role } from "./roles.ts";
import { madeOnce } from "./table.ts";

/** Runs one statement on the hub's SQLite and gives the rows it answers with. */
export type Sql = (
  statement: string,
  ...values: readonly (string | number | null)[]
) => readonly object[];

/** The hub's SQLite. */
export interface HubDatabase {
  readonly sql: Sql;
  /** Runs `write`, keeping every statement it ran or, when it throws, none of them. */
  readonly atomically: <A>(write: () => A) => A;
}

/** Where the page asks for the record. */
export const RECORD_PATH = "/api/record";

/** How long the record keeps a row. */
export const RECORD_MS = 90 * 24 * 60 * 60 * 1000;

/** The most rows the record keeps. Past them the oldest row of whoever has the most goes first. */
export const MAX_RECORD_ROWS = 10_000;

/** The most rows one request reads. */
export const RECORD_PAGE = 100;

const About = Schema.Record(Schema.String, Schema.String);

type About = typeof About.Type;

type By =
  | { readonly kind: "person"; readonly id: string; readonly login: string }
  | { readonly kind: "agent" }
  | { readonly kind: "agent"; readonly id: string; readonly name: string };

export interface AskingAgent {
  readonly kind: "agent";
  readonly held: AgentToken;
}

export type Asker =
  | (Extract<By, { readonly kind: "person" }> & { readonly role: Role })
  | AskingAgent;

type Doer = Extract<By, { readonly kind: "person" }> | AskingAgent;

/**
 * What the record holds of somebody whom no role lets ask for it, of a machine with a code, or of a
 * machine that got what somebody pressed for before, which is `given`.
 */
type OwnAction =
  | "take-invite"
  | "ask-to-join"
  | "come-in"
  | "go-out"
  | "take-dotfiles"
  | "given";

/** One change as the record holds it. */
export interface Written {
  readonly action: Action | HubAction | OwnAction;
  /** The machine it is for, or null when it is for the hub itself. */
  readonly machine: string | null;
  readonly about: About;
}

/** One change someone asked for, which takes a role. */
export interface Change extends Written {
  readonly action: Action | HubAction;
}

/** The least role that may ask for something, and the change it makes, if any. */
export interface Asked {
  readonly least: Role;
  readonly change: Option.Option<Change>;
  /** The change somebody asked for before, whose end the reply to this may tell. */
  readonly ends?: Change;
}

const ENDS = /^(?<first>.)[^@]*@/u;

/** `named` as everybody with a role may read it: of an email the first letter and the domain. */
export const forRecord = (named: string) => named.replace(ENDS, "$<first>…@");

const naming =
  (...names: readonly (keyof Fields)[]) =>
  (fields: Fields) => {
    const named: About = Object.fromEntries(
      names.flatMap((name) => {
        const value = fields[name];

        return value === undefined ? [] : [[name, value] as const];
      })
    );

    return named;
  };

const Named = Schema.fromJsonString(Schema.Struct({ name: Schema.String }));

const projectSetUp = ({ spec }: Fields) => {
  const about: About = Option.match(Schema.decodeUnknownOption(Named)(spec), {
    onNone: () => ({}),
    onSome: ({ name }) => ({ project: name }),
  });

  return about;
};

const secretWritten = (fields: Fields) =>
  ({
    ...naming("project", "name")(fields),
    act: fields.sealed === undefined ? "remove" : "write",
  }) satisfies About;

const Copied = Schema.fromJsonString(
  Schema.Array(Schema.Struct({ id: Schema.String }))
);

const accountIds = ({ accounts }: Fields) =>
  Option.match(Schema.decodeUnknownOption(Copied)(accounts), {
    onNone: () => "",
    onSome: (all) => all.map(({ id }) => id).join(","),
  });

const copied = (fields: Fields) => {
  const about: About = Object.fromEntries(
    Object.entries({
      ...naming("agents", "apps", "tools", "skills")(fields),
      accounts: accountIds(fields),
    }).filter(([, list]) => list !== "" && list !== "none")
  );

  return about;
};

const ABOUT: Readonly<Record<Action, ((fields: Fields) => About) | null>> = {
  update: naming(),
  pair: naming(),
  tunnel: naming(),
  untunnel: naming(),
  apply: naming("agents", "apps", "tools", "skills"),
  copy: copied,
  install: naming("name"),
  log: null,
  board: null,
  leave: naming(),
  "restart-unit": naming("unit"),
  reboot: naming(),
  updates: naming(),
  journal: null,
  project: projectSetUp,
  "remove-project": naming("project"),
  deploy: naming("project", "release"),
  "project-log": null,
  "project-secret": secretWritten,
  "backup-project": naming("project"),
  database: naming("act", "database", "project"),
  "backup-database": naming("act", "database", "from", "dump"),
  "backup-memory": naming("act", "snapshot"),
  "remove-database": naming("database"),
  connections: null,
  "sign-in": ({ name = "" }) => ({ account: name }),
  clean: naming(),
  link: naming("act"),
  aside: naming("act"),
};

/**
 * Of `fields` only those `ABOUT` names for the action are kept, so one added to a request stays out
 * until someone names it. An agent account goes by its id, as its name may be an email. A sign-in is
 * one change from its start on, and what a person asks after that only tells how it ended. A look at
 * what a machine can clear changes nothing.
 */
export const askedOf = (machine: string, action: Action, fields: Fields) => {
  const least = leastFor(action, fields);

  if (action === "clean" && fields.act !== "clear") {
    return { least, change: Option.none() } satisfies Asked;
  }

  const change = Option.map(Option.fromNullishOr(ABOUT[action]), (aboutOf) => ({
    action,
    machine,
    about: aboutOf(fields),
  }));

  return action === "sign-in" && fields.act !== "start" && Option.isSome(change)
    ? ({ least, change: Option.none(), ends: change.value } satisfies Asked)
    : ({ least, change } satisfies Asked);
};

export const askedOfHub = (change: Change) =>
  ({
    least: leastFor(change.action),
    change: Option.some(change),
  }) satisfies Asked;

/** The change a request about the hub's Cloudflare login asks for, without the token it carries. */
export const changeAtCloudflare = (asked: CloudflareAsk) =>
  asked.ask === "take-down"
    ? ({ action: "take-down", machine: asked.name, about: {} } satisfies Change)
    : ({
        action: `${asked.ask}-cloudflare`,
        machine: null,
        about: {},
      } satisfies Change);

/** Who a signed-in request is from. None when nobody is signed in. */
export const askerOf = (caller: Caller) =>
  caller.kind === "signed-in"
    ? Option.some<Asker>({
        kind: "person",
        id: caller.user.id,
        login: caller.user.login,
        role: caller.role,
      })
    : Option.none<Asker>();

/** The login to write beside what someone made. */
export const loginOf = (by: Option.Option<Asker>) =>
  Option.match(by, {
    onNone: () => "",
    onSome: (asker) => (asker.kind === "person" ? asker.login : ""),
  });

export const RECORD_TABLES = [
  `CREATE TABLE IF NOT EXISTS record (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    person TEXT,
    login TEXT,
    action TEXT NOT NULL,
    machine TEXT,
    about TEXT NOT NULL,
    status INTEGER
  )`,
  "CREATE INDEX IF NOT EXISTS record_at ON record (at)",
];

const TRIM = `DELETE FROM record WHERE id IN (
  SELECT id FROM record
  WHERE person IS (SELECT person FROM record GROUP BY person ORDER BY COUNT(*) DESC LIMIT 1)
  ORDER BY id
  LIMIT MAX(0, (SELECT COUNT(*) FROM record) - ?)
)`;

const Row = Schema.Struct({
  id: Schema.Number,
  at: Schema.Number,
  person: Schema.NullOr(Schema.String),
  login: Schema.NullOr(Schema.String),
  action: Schema.String,
  machine: Schema.NullOr(Schema.String),
  about: Schema.fromJsonString(About),
  status: Schema.NullOr(Schema.Number),
});

const Added = Schema.Struct({ id: Schema.Number });

const ENDED =
  "UPDATE record SET status = ?, about = json_patch(about, ?) WHERE id = ?";

const Clearing = Schema.Struct({
  id: Schema.Number,
  machine: Schema.String,
  run: Schema.String,
});

const CLEARING_MS = 24 * 60 * 60 * 1000;

const ACCEPTED = 202;
const LEAST_REFUSED = 300;
const NOT_ALLOWED = 403;
const NO_ANSWER: ReadonlySet<number> = new Set([502, 504]);

const outcomeOf = (
  status: number | null,
  isOpen: boolean,
  isForgotten: boolean
) => {
  if (isOpen) {
    return "under-way";
  }

  if (isForgotten) {
    return "unknown";
  }

  if (status === null || NO_ANSWER.has(status)) {
    return "unknown";
  }

  if (status === NOT_ALLOWED) {
    return "refused";
  }

  if (status >= LEAST_REFUSED) {
    return "failed";
  }

  return status === ACCEPTED ? "started" : "done";
};

const SIGN_IN: Action = "sign-in";

const AGENT_ID = "agent:";

const keptAs = (by: Doer) => {
  if (by.kind === "person") {
    return { person: by.id, login: by.login };
  }

  return { person: `${AGENT_ID}${by.held.id}`, login: by.held.name };
};

const byIn = (person: string | null, login: string) => {
  let by: By = { kind: "agent" };

  if (person?.startsWith(AGENT_ID) === true) {
    by = { kind: "agent", id: person.slice(AGENT_ID.length), name: login };
  } else if (person !== null) {
    by = { login, kind: "person", id: person };
  }

  return by;
};

const shown = (
  { at, person, login, status, ...row }: typeof Row.Type,
  isOpen: boolean,
  now: number
) => ({
  ...row,
  by: byIn(person, login ?? ""),
  at: new Date(at).toISOString(),
  outcome: outcomeOf(
    status,
    isOpen,
    row.action === SIGN_IN && status === ACCEPTED && at < now - SIGN_IN_MS
  ),
});

/** The hub's record of who asked for what, in its own SQLite. */
export interface RecordBook {
  /** Writes down that `by` asked for `change` at `now`, and gives the id of the row. */
  readonly begin: (by: Doer, change: Written, now: number) => number;
  /**
   * Writes down the status the hub answered the change with, or null when it ended with none, and
   * `also` beside what it was about, such as why it failed where the machine gave one of the reasons
   * the hub knows.
   */
  readonly end: (id: number, status: number | null, also?: About) => void;
  /** Writes down how `change` ended: the last one like it that a machine took and has not ended. */
  readonly settle: (change: Change, status: number, also?: About) => void;
  /** The clears of the last day that a machine took, and the run of each, whose end is not written. */
  readonly clearing: (now: number) => readonly (typeof Clearing.Type)[];
  /**
   * The newest rows, at most `RECORD_PAGE`, of those older than the row `before` when it names one.
   * Each says how it ended. `under-way` is a change the hub has no answer to yet. `started` is one the
   * machine took and works on. `refused` is one the person, the agent or the hub may not make.
   * `unknown` is one no clear answer came to, or that was under way when the hub stopped, so it may
   * have been done. A sign-in is that too once its time is over and nobody asked how it ended.
   */
  readonly read: (
    before: number | null,
    now: number
  ) => readonly ReturnType<typeof shown>[];
}

/** The record in `database`, which makes its table when it is first used. */
export const recordIn = ({ atomically, sql }: HubDatabase) => {
  const open = new Set<number>();

  const ready = madeOnce(() => {
    for (const statement of RECORD_TABLES) {
      sql(statement);
    }
  });

  return {
    begin: (by, { about, action, machine }, now) => {
      ready();
      const { login, person } = keptAs(by);

      const id = atomically(() => {
        const [added] = sql(
          "INSERT INTO record (at, person, login, action, machine, about) VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
          now,
          person,
          login,
          action,
          machine,
          JSON.stringify(about)
        );

        sql("DELETE FROM record WHERE at < ?", now - RECORD_MS);
        sql(TRIM, MAX_RECORD_ROWS);

        return Schema.decodeUnknownSync(Added)(added).id;
      });

      open.add(id);

      return id;
    },
    end: (id, status, also = {}) => {
      open.delete(id);
      sql(ENDED, status, JSON.stringify(also), id);
    },
    settle: ({ about, action, machine }, status, also = {}) => {
      ready();

      const [last] = sql(
        "SELECT id FROM record WHERE action = ? AND machine IS ? AND about = ? AND status = ? ORDER BY id DESC LIMIT 1",
        action,
        machine,
        JSON.stringify(about),
        ACCEPTED
      );

      if (last !== undefined) {
        const { id } = Schema.decodeUnknownSync(Added)(last);
        sql(ENDED, status, JSON.stringify(also), id);
      }
    },
    clearing: (now) => {
      ready();

      return sql(
        "SELECT id, machine, json_extract(about, '$.run') AS run FROM record WHERE at >= ? AND action = 'clean' AND status = ? AND json_extract(about, '$.run') IS NOT NULL",
        now - CLEARING_MS,
        ACCEPTED
      ).map((row) => Schema.decodeUnknownSync(Clearing)(row));
    },
    read: (before, now) => {
      ready();

      return sql(
        "SELECT id, at, person, login, action, machine, about, status FROM record WHERE id < ? AND at >= ? ORDER BY id DESC LIMIT ?",
        before ?? Number.MAX_SAFE_INTEGER,
        now - RECORD_MS,
        RECORD_PAGE
      ).map((each) => {
        const row = Schema.decodeUnknownSync(Row)(each);

        return shown(row, open.has(row.id), now);
      });
    },
  } satisfies RecordBook;
};

const NOT_WRITTEN = refuse(
  503,
  "The hub could not write down who asked for this, so it did nothing. Its disk may be full."
);

const NOBODY = refuse(401, "Sign in with GitHub.");

const NOT_READ = refuse(503, "The hub could not read its record.");

const notAllowed = (role: Role, least: Role) =>
  refuse(
    403,
    `This takes the role of ${least}, and yours is ${role}. An owner of this hub can change it.`
  );

const refusalOf = (asker: Asker, { change, least }: Asked) => {
  if (asker.kind === "person") {
    return reaches(asker.role, least)
      ? Option.none()
      : Option.some(notAllowed(asker.role, least));
  }

  const { held } = asker;

  return Option.flatMap(change, ({ about, action, machine }) =>
    action === "deploy" && mayDeploy(held, machine, about.project)
      ? Option.none()
      : Option.some(
          refuse(
            403,
            `The token of ${held.name} may not deploy ${about.project ?? "that"} on ${machine ?? "this hub"}. An owner of this hub can let it.`
          )
        )
  );
};

const Clears = Schema.fromJsonString(Schema.Struct({ run: Schema.String }));

const Linked = Schema.fromJsonString(LinkTold);

const linkedBy = (reply: Reply) =>
  Option.map(
    Schema.decodeUnknownOption(Linked)(reply.body),
    ({ accounts, skills }) => ({
      accounts: String(accounts.length),
      skills: String(skills),
    })
  );

const toldBy = ({ action }: Written, reply: Reply) => {
  if (action === "link") {
    return Option.getOrUndefined(linkedBy(reply));
  }

  const told: Option.Option<About> =
    action === "clean"
      ? Schema.decodeUnknownOption(Clears)(reply.body)
      : Option.flatMap(signInEnd(reply), (end) =>
          "why" in end ? Option.some({ why: end.why }) : Option.none()
        );

  return Option.getOrUndefined(told);
};

const settling = <E, R>(
  book: RecordBook,
  begun: Change,
  run: Effect.Effect<Reply, E, R>
) =>
  Effect.tap(run, (reply) =>
    Option.isSome(signInEnd(reply))
      ? Effect.ignore(
          Effect.try(() => {
            book.settle(begun, reply.status, toldBy(begun, reply));
          })
        )
      : Effect.void
  );

/** Runs `run` only once the record says who asked. An end that cannot be written reads as `unknown`. */
export const writtenDown = <E, R>(
  book: RecordBook,
  {
    by,
    change,
    now,
  }: {
    readonly by: Doer;
    readonly change: Written;
    readonly now: () => number;
  },
  run: Effect.Effect<Reply, E, R>
) =>
  Effect.gen(function* () {
    const row = yield* Effect.option(
      Effect.try(() => book.begin(by, change, now()))
    );

    if (Option.isNone(row)) {
      return NOT_WRITTEN;
    }

    return yield* Effect.onExit(run, (exit) =>
      Effect.ignore(
        Effect.try(() => {
          if (Exit.isSuccess(exit)) {
            book.end(row.value, exit.value.status, toldBy(change, exit.value));
          } else {
            book.end(row.value, null);
          }
        })
      )
    );
  });

/** Runs `run` only for somebody who may ask for it. A change goes through `writtenDown`. */
export const recorded = <E, R>(
  book: RecordBook,
  {
    asked,
    by,
    now,
  }: {
    readonly asked: Asked;
    readonly by: Option.Option<Asker>;
    readonly now: () => number;
  },
  run: Effect.Effect<Reply, E, R>
) =>
  Effect.gen(function* () {
    if (Option.isNone(by)) {
      return NOBODY;
    }

    const asker = by.value;
    const { change } = asked;
    const refusal = refusalOf(asker, asked);

    if (Option.isSome(refusal)) {
      yield* Effect.ignore(
        Effect.try(() => {
          Option.map(change, (made) => {
            book.end(book.begin(asker, made, now()), NOT_ALLOWED);
          });
        })
      );

      return refusal.value;
    }

    if (Option.isNone(change)) {
      return yield* asked.ends === undefined
        ? run
        : settling(book, asked.ends, run);
    }

    return yield* writtenDown(
      book,
      { now, by: asker, change: change.value },
      run
    );
  });

/** A signed-in request to read the record, from the rows before `before` when it names one. */
export interface RecordAsk {
  readonly ask: "record";
  readonly before: number | null;
}

const ROW_ID = /^[1-9]\d{0,14}$/u;

/** What a request for `RECORD_PATH` asks, or the reply that refuses it. */
export const recordAsk = ({ method, url }: { method: string; url: string }) => {
  if (method !== "GET") {
    return refuse(405, "Use GET.", { allow: "GET" });
  }

  const before = new URL(url, "http://hub").searchParams.get("before");

  if (before !== null && !ROW_ID.test(before)) {
    return refuse(400, "Ask for ?before=<id>, with an id the record gave.");
  }

  return {
    ask: "record",
    before: before === null ? null : Number(before),
  } satisfies RecordAsk;
};

/** The reply to a read of the record: its rows, and the id to ask from for the ones before them. */
export const recordReply = (
  book: RecordBook,
  before: number | null,
  now: number
) =>
  Effect.match(
    Effect.try(() => book.read(before, now)),
    {
      onFailure: () => NOT_READ,
      onSuccess: (rows) =>
        json(200, {
          rows,
          next: rows.length < RECORD_PAGE ? null : (rows.at(-1)?.id ?? null),
        }),
    }
  );
