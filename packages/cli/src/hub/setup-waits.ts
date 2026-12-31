import {
  isSameThing,
  MAX_SETUP_WAITS,
  SETUP_WAIT_MS,
  THING_KINDS,
} from "@devbox/machine/setup.ts";
import type { SetupWait, ThingId } from "@devbox/machine/setup.ts";
import { Option, Schema } from "effect";

import type { Sql } from "./record.ts";

export const WAIT_TABLES = [
  `CREATE TABLE IF NOT EXISTS setup_wait (
    id TEXT PRIMARY KEY,
    set_id TEXT NOT NULL,
    machine TEXT NOT NULL COLLATE NOCASE,
    things TEXT NOT NULL,
    at INTEGER NOT NULL,
    by TEXT NOT NULL,
    by_id TEXT NOT NULL,
    until INTEGER NOT NULL,
    tries INTEGER NOT NULL,
    trouble TEXT,
    needs_restart TEXT,
    sent TEXT
  )`,
  "CREATE INDEX IF NOT EXISTS setup_wait_of ON setup_wait (machine, at)",
];

/** How many tries in a row may change nothing before the hub tries no more. */
export const MOST_TRIES = 2;

const DAY_MS = 24 * 60 * 60 * 1000;

const MOST_TROUBLE = 600;

const Ids = Schema.Array(
  Schema.Struct({ kind: Schema.Literals(THING_KINDS), id: Schema.String })
);

const Sent = Schema.Struct({
  at: Schema.Number,
  things: Ids,
  run: Schema.NullOr(Schema.String),
  doneAt: Schema.NullOr(Schema.Number),
});

/**
 * What went to a machine and has not been seen there. It names the things, and holds no request.
 * `doneAt` is when a report first said that the machine is done with it, or null.
 */
export type Sent = typeof Sent.Type;

const Rows = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    set: Schema.String,
    machine: Schema.String,
    things: Schema.fromJsonString(Ids),
    at: Schema.Number,
    by: Schema.String,
    byId: Schema.String,
    until: Schema.Number,
    tries: Schema.Number,
    trouble: Schema.NullOr(Schema.String),
    needsRestart: Schema.NullOr(Schema.Literals(["rule", "said"])),
    sent: Schema.NullOr(Schema.fromJsonString(Sent)),
  })
);

/**
 * What one person pressed for, for one machine. `things` is what the hub still gives it, and is empty
 * once somebody took it back while a request was on its way. `needsRestart` is `rule` where what is
 * left would have T3 Code restart, and `said` where the machine stopped because of that.
 */
export type WaitRow = (typeof Rows.Type)[number];

const rowsIn = Schema.decodeUnknownSync(Rows);

const COLUMNS = `id, set_id AS 'set', machine, things, at, by, by_id AS byId,
  until, tries, trouble, needs_restart AS needsRestart, sent`;

const EMPTY = "[]";

const idsText = (things: readonly ThingId[]) =>
  JSON.stringify(things.map(({ id, kind }) => ({ kind, id })));

/** `things` without the ones that are in `gone`. */
export const without = <Named extends ThingId>(
  things: readonly Named[],
  gone: readonly ThingId[]
) => things.filter((thing) => !gone.some((other) => isSameThing(thing, other)));

const stateOf = (
  { byId, needsRestart, sent, tries }: WaitRow,
  isOwner: (id: string) => boolean
) => {
  if (sent !== null) {
    return "going" satisfies SetupWait["state"];
  }

  if (tries >= MOST_TRIES) {
    return "stopped" satisfies SetupWait["state"];
  }

  if (!isOwner(byId)) {
    return "no-owner" satisfies SetupWait["state"];
  }

  return (
    needsRestart === null ? "waits" : "needs-restart"
  ) satisfies SetupWait["state"];
};

const isoOf = (at: number) => new Date(at).toISOString();

/** A row as `GET /api/setups` shows it. */
export const shownWait = (row: WaitRow, isOwner: (id: string) => boolean) =>
  ({
    id: row.id,
    machine: row.machine,
    things: row.things,
    at: isoOf(row.at),
    by: row.by,
    until: isoOf(row.until),
    tries: row.tries,
    trouble: row.trouble,
    state: stateOf(row, isOwner),
  }) satisfies SetupWait;

const isShown = ({ things, until }: WaitRow, now: number) =>
  things.length > 0 && until > now;

type NewWait = Pick<
  WaitRow,
  "at" | "by" | "byId" | "id" | "machine" | "set" | "things"
>;

/** What a try or a look at a row changes in it. */
export type WaitChange = Partial<
  Pick<WaitRow, "needsRestart" | "sent" | "things" | "tries" | "trouble">
>;

/** Each throws when the hub's database does not answer. */
export interface Waits {
  /** What waits for the machines of a setup and is not over, the oldest first. */
  readonly inSetup: (id: string, now: number) => readonly WaitRow[];
  /** Every row of a machine, the oldest first, also one whose request alone is left. */
  readonly forMachine: (machine: string) => readonly WaitRow[];
  readonly one: (id: string) => Option.Option<WaitRow>;
  /**
   * Keeps what somebody pressed for. The same things in older rows of that machine go, since the
   * newest press stands for them. False where too many wait there already, and then nothing changed.
   */
  readonly add: (row: NewWait) => boolean;
  /** Changes a row, which goes once nothing of it is left. */
  readonly change: (id: string, change: WaitChange) => void;
  /** Takes a row of a setup back, and tells whether there was one that waits. */
  readonly takeBack: (set: string, id: string, now: number) => boolean;
  /** Takes back what is over by `now`. */
  readonly expire: (now: number) => void;
}

/** What `setupsIn` does with the rows inside a write of its own. */
export interface WaitRows {
  readonly leave: (machine: string) => void;
  readonly stop: (set: string) => void;
  readonly rename: (from: string, to: string) => void;
}

/** What the setups of a hub wait to give their machines. `sql` makes the table first. */
export const waitsIn = (sql: Sql, atomically: <A>(write: () => A) => A) => {
  const read = (rest: string, ...values: readonly (string | number)[]) =>
    rowsIn(
      sql(
        `SELECT ${COLUMNS} FROM setup_wait WHERE ${rest} ORDER BY at, rowid`,
        ...values
      )
    );

  const one = (id: string) => Option.fromUndefinedOr(read("id = ?", id)[0]);

  const back = (where: string, ...values: readonly (string | number)[]) => {
    sql(`DELETE FROM setup_wait WHERE sent IS NULL AND ${where}`, ...values);
    sql(`UPDATE setup_wait SET things = '${EMPTY}' WHERE ${where}`, ...values);
  };

  const change = (id: string, changed: WaitChange) => {
    for (const row of Option.toArray(one(id))) {
      const next = { ...row, ...changed };

      if (next.things.length === 0 && next.sent === null) {
        sql("DELETE FROM setup_wait WHERE id = ?", id);
      } else {
        sql(
          "UPDATE setup_wait SET things = ?, tries = ?, trouble = ?, needs_restart = ?, sent = ? WHERE id = ?",
          idsText(next.things),
          next.tries,
          next.trouble?.slice(0, MOST_TROUBLE) ?? null,
          next.needsRestart,
          next.sent === null
            ? null
            : JSON.stringify(Schema.encodeSync(Sent)(next.sent)),
          id
        );
      }
    }
  };

  const forMachine = (machine: string) => read("machine = ?", machine);

  const waits = {
    change,
    forMachine,
    one,
    inSetup: (id, now) =>
      read("set_id = ?", id).filter((row) => isShown(row, now)),
    add: ({ at, by, byId, id, machine, set, things }) =>
      atomically(() => {
        const before = forMachine(machine).map((row) => ({
          row,
          left: without(row.things, things),
        }));

        const held = before.filter(({ left, row }) =>
          isShown({ ...row, things: left }, at)
        );

        if (held.length >= MAX_SETUP_WAITS) {
          return false;
        }

        for (const { left, row } of before) {
          if (left.length < row.things.length) {
            change(row.id, { things: left });
          }
        }

        sql(
          "INSERT INTO setup_wait (id, set_id, machine, things, at, by, by_id, until, tries) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)",
          id,
          set,
          machine,
          idsText(things),
          at,
          by,
          byId,
          at + SETUP_WAIT_MS
        );

        return true;
      }),
    takeBack: (set, id, now) =>
      atomically(() => {
        const waiting = Option.exists(
          one(id),
          (row) => row.set === set && isShown(row, now)
        );

        if (waiting) {
          back("id = ?", id);
        }

        return waiting;
      }),
    expire: (now) => {
      atomically(() => {
        back("until <= ?", now);
        sql("DELETE FROM setup_wait WHERE until <= ?", now - DAY_MS);
      });
    },
  } satisfies Waits;

  const rows = {
    leave: (machine) => {
      back("machine = ?", machine);
    },
    stop: (set) => {
      back("set_id = ?", set);
    },
    rename: (from, to) => {
      sql("UPDATE setup_wait SET machine = ? WHERE machine = ?", to, from);
    },
  } satisfies WaitRows;

  return { rows, waits };
};
