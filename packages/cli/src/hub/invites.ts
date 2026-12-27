import { createHash, randomBytes } from "node:crypto";

import { Option, Schema } from "effect";

import type { Sql } from "./record.ts";
import { Role } from "./roles.ts";

const INVITE_MS = 3 * 24 * 60 * 60 * 1000;

export const MAX_INVITES = 50;

export const INVITES_TABLE = `CREATE TABLE IF NOT EXISTS invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  github TEXT NOT NULL,
  who TEXT NOT NULL,
  invited TEXT NOT NULL,
  account TEXT,
  role TEXT NOT NULL,
  maker TEXT NOT NULL,
  digest TEXT NOT NULL UNIQUE,
  expires INTEGER NOT NULL,
  UNIQUE (github, who)
)`;

const Row = Schema.Struct({
  id: Schema.String,
  invited: Schema.String,
  account: Schema.NullOr(Schema.String),
  role: Role,
  maker: Schema.String,
  expires: Schema.Number,
});

/**
 * `account` is the numeric GitHub id of the one account that may take it, or null for anybody's.
 * `maker` is the id of whoever made it.
 */
export type Invite = typeof Row.Type;

const rowsOf = Schema.decodeUnknownSync(Schema.Array(Row));

const COLUMNS =
  "CAST(id AS TEXT) AS id, invited, account, role, maker, expires";

const MADE_BY_AN_OWNER = `EXISTS (
  SELECT 1 FROM people
  WHERE people.github = invites.github AND people.id = invites.maker AND people.role = 'owner'
)`;

const OPEN = `github = ? AND ${MADE_BY_AN_OWNER}`;

const digestOf = (token: string) =>
  createHash("sha256").update(token).digest("hex");

/**
 * The invites nobody has taken yet. One is open for 3 days, and only while whoever made it still
 * owns the hub, so an owner taken out leaves no way back in. One found past its end is deleted there
 * and then, so a clock that goes back does not open it again.
 */
export interface Invites {
  readonly all: (now: number) => readonly Invite[];
  readonly find: (id: string, now: number) => Option.Option<Invite>;
  /**
   * The only answer that holds the token. An open invite for the same person is replaced, and its
   * token opens nothing from then on. None when the hub has `MAX_INVITES` open for others.
   */
  readonly make: (
    wanted: Pick<Invite, "account" | "invited" | "maker" | "role">,
    now: number
  ) => Option.Option<{ readonly invite: Invite; readonly token: string }>;
  readonly withdraw: (id: string, now: number) => Option.Option<Invite>;
  readonly heldBy: (token: string, now: number) => Option.Option<Invite>;
  /** Uses the invite up, if `account` may take it, and gives them no role. */
  readonly take: (
    token: string,
    account: string,
    now: number
  ) => Option.Option<Invite>;
  /** Drops those that only `account` may take. */
  readonly dropFor: (account: string) => void;
  /** Drops those `maker` made. */
  readonly dropBy: (maker: string) => void;
  /** Whether one is open that `account` may take. */
  readonly isInvited: (account: string, now: number) => boolean;
}

/** The invites to the hub whose people came from `github`. `sql` must have made `INVITES_TABLE`. */
export const invitesIn = (sql: Sql, github: string) => {
  const openAt = (now: number, ...asked: Parameters<Sql>) => {
    sql("DELETE FROM invites WHERE expires <= ?", now);

    return rowsOf(sql(...asked));
  };

  const one = (...asked: Parameters<typeof openAt>) =>
    Option.fromUndefinedOr(openAt(...asked).at(0));

  return {
    all: (now) =>
      openAt(
        now,
        `SELECT ${COLUMNS} FROM invites WHERE ${OPEN} ORDER BY invites.id`,
        github
      ),
    find: (id, now) =>
      one(
        now,
        `SELECT ${COLUMNS} FROM invites WHERE ${OPEN} AND id = ?`,
        github,
        id
      ),
    make: ({ account, invited, maker, role }, now) => {
      const token = randomBytes(32).toString("base64url");
      const who = account ?? invited.toLowerCase();

      sql(
        `DELETE FROM invites WHERE github = ? AND NOT ${MADE_BY_AN_OWNER}`,
        github
      );

      return Option.map(
        one(
          now,
          `INSERT INTO invites (github, who, invited, account, role, maker, digest, expires)
          SELECT ?, ?, ?, ?, ?, ?, ?, ?
          WHERE (SELECT COUNT(*) FROM invites WHERE github = ? AND who <> ?) < ?
          ON CONFLICT (github, who) DO UPDATE SET invited = excluded.invited, role = excluded.role,
            maker = excluded.maker, digest = excluded.digest, expires = excluded.expires
          RETURNING ${COLUMNS}`,
          github,
          who,
          invited,
          account,
          role,
          maker,
          digestOf(token),
          now + INVITE_MS,
          github,
          who,
          MAX_INVITES
        ),
        (invite) => ({ invite, token })
      );
    },
    withdraw: (id, now) =>
      one(
        now,
        `DELETE FROM invites WHERE ${OPEN} AND id = ? RETURNING ${COLUMNS}`,
        github,
        id
      ),
    heldBy: (token, now) =>
      one(
        now,
        `SELECT ${COLUMNS} FROM invites WHERE ${OPEN} AND digest = ?`,
        github,
        digestOf(token)
      ),
    take: (token, account, now) =>
      one(
        now,
        `DELETE FROM invites WHERE ${OPEN} AND digest = ? AND (account IS NULL OR account = ?) RETURNING ${COLUMNS}`,
        github,
        digestOf(token),
        account
      ),
    dropFor: (account) => {
      sql(
        "DELETE FROM invites WHERE github = ? AND account = ?",
        github,
        account
      );
    },
    dropBy: (maker) => {
      sql("DELETE FROM invites WHERE github = ? AND maker = ?", github, maker);
    },
    isInvited: (account, now) =>
      openAt(
        now,
        `SELECT ${COLUMNS} FROM invites WHERE ${OPEN} AND (account IS NULL OR account = ?) LIMIT 1`,
        github,
        account
      ).length > 0,
  } satisfies Invites;
};
