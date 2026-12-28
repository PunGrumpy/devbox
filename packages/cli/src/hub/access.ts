import { Option, Schema } from "effect";

import type { Sql } from "./record.ts";
import { reaches, Role } from "./roles.ts";

const REQUEST_MS = 14 * 24 * 60 * 60 * 1000;

export const MAX_ALLOWED = 100;

export const MAX_REQUESTS = 50;

/** Who may knock: only somebody invited or on the allow list, or anybody with a GitHub account. */
export const Door = Schema.Literals(["invited", "requests"]);

export type Door = typeof Door.Type;

const KINDS = ["account", "email", "domain"] as const;

const Kind = Schema.Literals(KINDS);

export type Kind = typeof Kind.Type;

export const ACCESS_TABLES = [
  `CREATE TABLE IF NOT EXISTS allowed (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    github TEXT NOT NULL,
    kind TEXT NOT NULL,
    who TEXT NOT NULL,
    named TEXT NOT NULL,
    role TEXT NOT NULL,
    UNIQUE (github, kind, who)
  )`,
  `CREATE TABLE IF NOT EXISTS came_by (
    github TEXT NOT NULL,
    id TEXT NOT NULL,
    allowed INTEGER NOT NULL,
    PRIMARY KEY (github, id)
  )`,
  `CREATE TABLE IF NOT EXISTS requests (
    github TEXT NOT NULL,
    id TEXT NOT NULL,
    login TEXT NOT NULL,
    note TEXT NOT NULL,
    asked INTEGER NOT NULL,
    expires INTEGER NOT NULL,
    PRIMARY KEY (github, id)
  )`,
  `CREATE TABLE IF NOT EXISTS turned_away (
    github TEXT NOT NULL,
    id TEXT NOT NULL,
    PRIMARY KEY (github, id)
  )`,
  `CREATE TABLE IF NOT EXISTS door (
    github TEXT PRIMARY KEY,
    door TEXT NOT NULL
  )`,
  `DELETE FROM allowed WHERE kind = 'account' AND NOT EXISTS (
    SELECT 1 FROM people WHERE people.github = allowed.github AND people.id = allowed.who
  )`,
];

const Allowed = Schema.Struct({
  id: Schema.String,
  kind: Kind,
  who: Schema.String,
  named: Schema.String,
  role: Role,
  people: Schema.Number,
});

/**
 * A row of the allow list. `who` is what it is matched by: a numeric GitHub id, or an email or a
 * domain in lower case. `named` is how an owner named it. `people` counts who is in by it.
 */
export type Allowed = typeof Allowed.Type;

const Waiting = Schema.Struct({
  id: Schema.String,
  login: Schema.String,
  note: Schema.String,
  asked: Schema.Number,
  expires: Schema.Number,
});

/** Somebody who asked to join and has no answer yet. `id` is their numeric GitHub id. */
export type Waiting = typeof Waiting.Type;

const alloweds = Schema.decodeUnknownSync(Schema.Array(Allowed));

const waitings = Schema.decodeUnknownSync(Schema.Array(Waiting));

const accounts = Schema.decodeUnknownSync(
  Schema.Array(Schema.Struct({ id: Schema.String }))
);

const doors = Schema.decodeUnknownSync(
  Schema.Array(Schema.Struct({ door: Door }))
);

const HERE = "people.github = allowed.github";

const COLUMNS = `CAST(allowed.id AS TEXT) AS id, kind, who, named,
  COALESCE((
    SELECT people.role FROM people WHERE ${HERE} AND kind = 'account' AND people.id = who
  ), role) AS role,
  (
    SELECT COUNT(*) FROM people WHERE ${HERE} AND CASE kind
      WHEN 'account' THEN people.id = who
      ELSE people.id IN (
        SELECT came_by.id FROM came_by
        WHERE came_by.github = allowed.github AND came_by.allowed = allowed.id
      )
    END
  ) AS people`;

const REQUEST_COLUMNS = "id, login, note, asked, expires";

const WAITS = `github = ? AND NOT EXISTS (
  SELECT 1 FROM people WHERE people.github = requests.github AND people.id = requests.id
)`;

const ADDRESS = /^[!-?A-~]+@(?<domain>[!-?A-~]+)$/u;

/** Whether `domain` is one GitHub gives every account an address at. */
export const isNoReply = (domain: string) =>
  domain.startsWith("users.noreply.");

const keysOf = (address: string) => {
  const lower = ADDRESS.test(address) ? address.toLowerCase() : "";
  const domain = ADDRESS.exec(lower)?.groups?.domain ?? "";

  return domain === "" || isNoReply(domain)
    ? []
    : [`email ${lower}`, `domain ${domain}`];
};

const closest = (a: Allowed, b: Allowed) => {
  const nearer = KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind);

  return nearer === 0
    ? Number(reaches(b.role, a.role)) - Number(reaches(a.role, b.role))
    : nearer;
};

/** The door, the allow list, who asked to join, and whom an owner turned away. */
export interface Access {
  readonly door: () => Door;
  readonly setDoor: (door: Door) => void;
  readonly all: () => readonly Allowed[];
  readonly find: (id: string) => Option.Option<Allowed>;
  /** Whether a row is for an email or a domain, so GitHub has to say somebody's addresses. */
  readonly needsAddresses: () => boolean;
  /** None when the list has that row, or `MAX_ALLOWED` rows. */
  readonly allow: (
    row: Pick<Allowed, "kind" | "named" | "role" | "who">
  ) => Option.Option<Allowed>;
  readonly drop: (id: string) => void;
  readonly dropAccount: (account: string) => void;
  /**
   * The rows for an email or a domain that somebody with these verified addresses matches. An email
   * comes before a domain, and of two alike the one with the greater role. An address that is not
   * all ASCII matches none, since lower case makes a `k` of the Kelvin sign.
   */
  readonly matching: (addresses: readonly string[]) => readonly Allowed[];
  /** Notes that `account` is in by the row `id`. */
  readonly cameBy: (account: string, id: string) => void;
  /** The row for an email or a domain that `account` came in by. */
  readonly rowOf: (account: string) => Option.Option<Allowed>;
  readonly forgetRowOf: (account: string) => void;
  /** Who came in by the row `id`, which is for an email or a domain. */
  readonly inBy: (id: string) => readonly string[];
  readonly requests: (now: number) => readonly Waiting[];
  readonly request: (account: string, now: number) => Option.Option<Waiting>;
  /** False when `MAX_REQUESTS` wait already, or this account does. */
  readonly ask: (
    asking: Pick<Waiting, "id" | "login" | "note">,
    now: number
  ) => boolean;
  readonly dropRequest: (account: string) => void;
  readonly turnAway: (account: string) => void;
  readonly isTurnedAway: (account: string) => boolean;
  readonly welcome: (account: string) => void;
}

/**
 * The access to the hub whose people came from `github`. `sql` must have run `ACCESS_TABLES`. A
 * request found past its end is deleted there and then, as an invite is.
 */
export const accessIn = (sql: Sql, github: string) => {
  const rows = (where: string, ...values: readonly string[]) =>
    alloweds(
      sql(
        `SELECT ${COLUMNS} FROM allowed WHERE github = ? ${where} ORDER BY allowed.id`,
        github,
        ...values
      )
    );

  const all = () => rows("");

  const find = (id: string) =>
    Option.fromUndefinedOr(rows("AND allowed.id = ?", id).at(0));

  const requestsAt = (
    now: number,
    where: string,
    ...values: readonly string[]
  ) => {
    sql("DELETE FROM requests WHERE expires <= ?", now);

    return waitings(
      sql(
        `SELECT ${REQUEST_COLUMNS} FROM requests WHERE ${WAITS} ${where} ORDER BY asked, id`,
        github,
        ...values
      )
    );
  };

  return {
    all,
    find,
    door: () =>
      doors(sql("SELECT door FROM door WHERE github = ?", github)).at(0)
        ?.door ?? "invited",
    setDoor: (door) => {
      sql(
        "INSERT INTO door (github, door) VALUES (?, ?) ON CONFLICT (github) DO UPDATE SET door = excluded.door",
        github,
        door
      );
    },
    needsAddresses: () =>
      sql(
        "SELECT 1 FROM allowed WHERE github = ? AND kind <> 'account' LIMIT 1",
        github
      ).length > 0,
    allow: ({ kind, named, role, who }) => {
      const [added] = accounts(
        sql(
          `INSERT INTO allowed (github, kind, who, named, role)
          SELECT ?, ?, ?, ?, ?
          WHERE (SELECT COUNT(*) FROM allowed WHERE github = ?) < ?
          ON CONFLICT DO NOTHING
          RETURNING CAST(id AS TEXT) AS id`,
          github,
          kind,
          who,
          named,
          role,
          github,
          MAX_ALLOWED
        )
      );

      return added === undefined ? Option.none() : find(added.id);
    },
    drop: (id) => {
      sql("DELETE FROM allowed WHERE github = ? AND id = ?", github, id);
    },
    dropAccount: (account) => {
      sql(
        "DELETE FROM allowed WHERE github = ? AND kind = 'account' AND who = ?",
        github,
        account
      );
    },
    matching: (addresses) => {
      const keys = new Set(addresses.flatMap(keysOf));

      return all()
        .filter(({ kind, who }) => keys.has(`${kind} ${who}`))
        .toSorted(closest);
    },
    cameBy: (account, id) => {
      sql(
        "INSERT INTO came_by (github, id, allowed) VALUES (?, ?, ?) ON CONFLICT (github, id) DO UPDATE SET allowed = excluded.allowed",
        github,
        account,
        id
      );
    },
    rowOf: (account) =>
      Option.fromUndefinedOr(
        rows(
          `AND allowed.id = (SELECT came_by.allowed FROM came_by WHERE came_by.github = allowed.github AND came_by.id = ?)`,
          account
        ).at(0)
      ),
    forgetRowOf: (account) => {
      sql("DELETE FROM came_by WHERE github = ? AND id = ?", github, account);
    },
    inBy: (id) =>
      accounts(
        sql(
          `SELECT people.id FROM people JOIN came_by ON came_by.github = people.github AND came_by.id = people.id
          WHERE people.github = ? AND came_by.allowed = ?`,
          github,
          id
        )
      ).map((each) => each.id),
    requests: (now) => requestsAt(now, ""),
    request: (account, now) =>
      Option.fromUndefinedOr(requestsAt(now, "AND id = ?", account).at(0)),
    ask: ({ id, login, note }, now) => {
      sql("DELETE FROM requests WHERE expires <= ?", now);

      return (
        sql(
          `INSERT INTO requests (github, id, login, note, asked, expires)
          SELECT ?, ?, ?, ?, ?, ?
          WHERE (SELECT COUNT(*) FROM requests WHERE github = ?) < ?
          ON CONFLICT DO NOTHING
          RETURNING id`,
          github,
          id,
          login,
          note,
          now,
          now + REQUEST_MS,
          github,
          MAX_REQUESTS
        ).length > 0
      );
    },
    dropRequest: (account) => {
      sql("DELETE FROM requests WHERE github = ? AND id = ?", github, account);
    },
    turnAway: (account) => {
      sql(
        "INSERT OR IGNORE INTO turned_away (github, id) VALUES (?, ?)",
        github,
        account
      );
    },
    isTurnedAway: (account) =>
      sql(
        "SELECT 1 FROM turned_away WHERE github = ? AND id = ?",
        github,
        account
      ).length > 0,
    welcome: (account) => {
      sql(
        "DELETE FROM turned_away WHERE github = ? AND id = ?",
        github,
        account
      );
    },
  } satisfies Access;
};
