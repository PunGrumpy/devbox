import type { Fields } from "@devbox/machine/signed.ts";
import { Effect, Option, Schema } from "effect";

import type { Action } from "./act.ts";
import type { CloudflareAsk } from "./cloudflare-ask.ts";
import { json, refuse } from "./login.ts";
import type { Caller, Reply } from "./login.ts";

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

/** The most rows one request reads. */
export const RECORD_PAGE = 100;

const About = Schema.Record(Schema.String, Schema.String);

type About = typeof About.Type;

/** Who asked for a change: a person signed in to the page, or an agent with the deploy token. */
export type Asker =
  | { readonly kind: "person"; readonly id: string; readonly login: string }
  | { readonly kind: "agent" };

/** One change someone asked for, as far as it is written down. */
export interface Change {
  readonly action: string;
  /** The machine it is for, or null when it is for the hub itself. */
  readonly machine: string | null;
  readonly about: About;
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
 * The change a request to a machine asks for, or none when it only reads. Of its fields only those
 * `ABOUT` names for the action are kept, so one added to a request stays out until someone names it.
 * A secret's value, a project's source and an install's join code and address are none of them.
 */
export const changeOn = (machine: string, action: Action, fields: Fields) =>
  Option.map(
    Option.fromNullishOr(ABOUT[action]),
    (aboutOf) => ({ action, machine, about: aboutOf(fields) }) satisfies Change
  );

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
const NO_ANSWER: ReadonlySet<number> = new Set([502, 504]);

const outcomeOf = (status: number | null) => {
  if (status === null || NO_ANSWER.has(status)) {
    return "unknown";
  }

  if (status >= LEAST_REFUSED) {
    return "failed";
  }

  return status === ACCEPTED ? "started" : "done";
};

const shown = ({ at, person, login, status, ...row }: typeof Row.Type) => {
  const by: Asker =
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
  /** Writes down the status the hub answered the change with. */
  readonly end: (id: number, status: number) => void;
  /**
   * The newest rows, at most `RECORD_PAGE`, of those older than the row `before` when it names one.
   * Each says how it ended. `started` is a change the machine took and works on. `unknown` is one no
   * clear answer came to, or that was under way when the hub stopped, so it may have been done.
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

  return {
    begin: (by, { about, action, machine }, now) => {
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
    },
    end: (id, status) => {
      sql("UPDATE record SET status = ? WHERE id = ?", status, id);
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

/**
 * Runs `run`, and when it makes a `change`, only once the record says who asked for it, and then
 * writes down how it ended. When nobody is named, or the record takes no row, nothing is run. An end that cannot be written leaves the row without one,
 * which says that how it ended is not known.
 */
export const recorded = <E, R>(
  book: RecordBook,
  {
    by,
    change,
    now,
  }: {
    readonly by: Option.Option<Asker>;
    readonly change: Option.Option<Change>;
    readonly now: () => number;
  },
  run: Effect.Effect<Reply, E, R>
) =>
  Effect.gen(function* () {
    if (Option.isNone(change)) {
      return yield* run;
    }

    if (Option.isNone(by)) {
      return NOBODY;
    }

    const row = yield* Effect.option(
      Effect.try(() => book.begin(by.value, change.value, now()))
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
