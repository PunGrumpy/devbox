import type { Fields } from "@devbox/machine/signed.ts";
import { Effect, Option, Schema } from "effect";

import type { Action } from "./act.ts";
import type { CloudflareAsk } from "./cloudflare-ask.ts";
import { json, refuse } from "./login.ts";
import type { Caller, Reply } from "./login.ts";
import { leastFor, reaches } from "./roles.ts";
import type { HubAction, Role } from "./roles.ts";

/** Runs one statement on the hub's SQLite and gives the rows it answers with. */
export type Sql = (
  statement: string,
  ...values: readonly (string | number | null)[]
) => readonly object[];

/** Where the page asks for the record. */
export const RECORD_PATH = "/api/record";

/** How long the record keeps a row. */
export const RECORD_MS = 90 * 24 * 60 * 60 * 1000;

/** The most rows the record keeps, the newest of them. */
export const MAX_RECORD_ROWS = 10_000;

/** The most refusals of one person the record takes in a day. */
export const MAX_REFUSALS = 20;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The most rows one request reads. */
export const RECORD_PAGE = 100;

const About = Schema.Record(Schema.String, Schema.String);

type About = typeof About.Type;

type By =
  | { readonly kind: "person"; readonly id: string; readonly login: string }
  | { readonly kind: "agent" };

/** Who asked for a change: a person signed in to the page, or an agent with the deploy token. */
export type Asker =
  | (Extract<By, { readonly kind: "person" }> & { readonly role: Role })
  | Extract<By, { readonly kind: "agent" }>;

/** One change someone asked for, as far as it is written down. */
export interface Change {
  readonly action: Action | HubAction;
  /** The machine it is for, or null when it is for the hub itself. */
  readonly machine: string | null;
  readonly about: About;
}

/** Something asked of the hub or a machine: the role it needs, and the change it makes, if any. */
export interface Asked {
  readonly least: Role;
  readonly change: Option.Option<Change>;
}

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

const ABOUT: Readonly<Record<Action, ((fields: Fields) => About) | null>> = {
  update: naming(),
  pair: naming(),
  tunnel: naming(),
  untunnel: naming(),
  apply: naming("agents", "apps", "tools", "skills"),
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
  "remove-database": naming("database"),
};

/**
 * What a request to a machine asks for, which is no change when it only reads. Of its fields only
 * those `ABOUT` names for the action are kept, so one added to a request stays out until someone
 * names it.
 */
export const askedOf = (machine: string, action: Action, fields: Fields) =>
  ({
    least: leastFor(action, fields),
    change: Option.map(Option.fromNullishOr(ABOUT[action]), (aboutOf) => ({
      action,
      machine,
      about: aboutOf(fields),
    })),
  }) satisfies Asked;

/** What a request that makes `change` on the hub itself asks for. */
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

const TABLE = `CREATE TABLE IF NOT EXISTS record (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  person TEXT,
  login TEXT,
  action TEXT NOT NULL,
  machine TEXT,
  about TEXT NOT NULL,
  status INTEGER
)`;

const BY_TIME = "CREATE INDEX IF NOT EXISTS record_at ON record (at)";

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

const ACCEPTED = 202;
const LEAST_REFUSED = 300;
const NOT_ALLOWED = 403;
const NO_ANSWER: ReadonlySet<number> = new Set([502, 504]);

const outcomeOf = (status: number | null) => {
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

const shown = ({ at, person, login, status, ...row }: typeof Row.Type) => {
  const by: By =
    person === null
      ? { kind: "agent" }
      : { kind: "person", id: person, login: login ?? "" };

  return {
    ...row,
    by,
    at: new Date(at).toISOString(),
    outcome: outcomeOf(status),
  };
};

/** The hub's record of who asked for what, in its own SQLite. */
export interface RecordBook {
  /** Writes down that `by` asked for `change` at `now`, and gives the id of the row. */
  readonly begin: (by: Asker, change: Change, now: number) => number;
  /**
   * Writes down that `by` asked for `change` and may not make it. Past `MAX_REFUSALS` in a day for
   * one person it writes nothing, so nobody pushes the rest out by asking again and again.
   */
  readonly refuse: (by: Asker, change: Change, now: number) => void;
  /** Writes down the status the hub answered the change with. */
  readonly end: (id: number, status: number) => void;
  /**
   * The newest rows, at most `RECORD_PAGE`, of those older than the row `before` when it names one.
   * Each says how it ended. `started` is a change the machine took and works on. `refused` is one the
   * person or the hub may not make. `unknown` is one no clear answer came to, or that was under way
   * when the hub stopped, so it may have been done.
   */
  readonly read: (
    before: number | null,
    now: number
  ) => readonly ReturnType<typeof shown>[];
}

/** The record in `sql`, which makes its table when it is first used. */
export const recordIn = (sql: Sql) => {
  let isMade = false;

  const ready = () => {
    if (!isMade) {
      sql(TABLE);
      sql(BY_TIME);
      isMade = true;
    }
  };

  const begin: RecordBook["begin"] = (by, { about, action, machine }, now) => {
    ready();

    const [added] = sql(
      "INSERT INTO record (at, person, login, action, machine, about) VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
      now,
      by.kind === "person" ? by.id : null,
      by.kind === "person" ? by.login : null,
      action,
      machine,
      JSON.stringify(about)
    );

    const { id } = Schema.decodeUnknownSync(Added)(added);
    sql("DELETE FROM record WHERE at < ?", now - RECORD_MS);
    sql("DELETE FROM record WHERE id <= ?", id - MAX_RECORD_ROWS);

    return id;
  };

  const end: RecordBook["end"] = (id, status) => {
    sql("UPDATE record SET status = ? WHERE id = ?", status, id);
  };

  const refusalsOf = (by: Asker, now: number) =>
    sql(
      "SELECT id FROM record WHERE person IS ? AND status = ? AND at > ? LIMIT ?",
      by.kind === "person" ? by.id : null,
      NOT_ALLOWED,
      now - DAY_MS,
      MAX_REFUSALS
    ).length;

  return {
    begin,
    end,
    refuse: (by, change, now) => {
      ready();

      if (refusalsOf(by, now) < MAX_REFUSALS) {
        end(begin(by, change, now), NOT_ALLOWED);
      }
    },
    read: (before, now) => {
      ready();

      return sql(
        "SELECT id, at, person, login, action, machine, about, status FROM record WHERE id < ? AND at >= ? ORDER BY id DESC LIMIT ?",
        before ?? Number.MAX_SAFE_INTEGER,
        now - RECORD_MS,
        RECORD_PAGE
      ).map((row) => shown(Schema.decodeUnknownSync(Row)(row)));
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

/**
 * Runs `run` for somebody whose role allows it. An agent's token says what it may ask for before
 * this. When `run` makes a change, that is only once the record says who asked, and the record then
 * says how it ended. Nothing runs when nobody is named, their role is too low, or the record takes
 * no row. An end that cannot be written reads as `unknown`.
 */
export const recorded = <E, R>(
  book: RecordBook,
  {
    asked: { change, least },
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

    if (asker.kind === "person" && !reaches(asker.role, least)) {
      yield* Effect.ignore(
        Effect.try(() => {
          Option.map(change, (made) => {
            book.refuse(asker, made, now());
          });
        })
      );

      return notAllowed(asker.role, least);
    }

    if (Option.isNone(change)) {
      return yield* run;
    }

    const row = yield* Effect.option(
      Effect.try(() => book.begin(asker, change.value, now()))
    );

    if (Option.isNone(row)) {
      return NOT_WRITTEN;
    }

    const reply = yield* run;

    yield* Effect.ignore(
      Effect.try(() => {
        book.end(row.value, reply.status);
      })
    );

    return reply;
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
