import { isSameName, MAX_SETS } from "@devbox/machine/dotfiles.ts";
import type { DotLists } from "@devbox/machine/dotfiles.ts";
import {
  isSameThing,
  MAX_SETUP_CHANGES,
  THING_KINDS,
} from "@devbox/machine/setup.ts";
import type {
  KeepAsked,
  Setup,
  SetupChange,
  Thing,
  ThingId,
} from "@devbox/machine/setup.ts";
import { Result, Schema } from "effect";

import { DEVBOX_SET } from "./devbox-dotfiles.ts";
import type { HubDatabase } from "./record.ts";
import { didOf, isNothing } from "./setup-edit.ts";
import type { Did, NamedEdit } from "./setup-edit.ts";
import { WAIT_TABLES, waitsIn } from "./setup-waits.ts";
import type { Waits } from "./setup-waits.ts";

export const SETUP_TABLES = [
  `CREATE TABLE IF NOT EXISTS setup_item (
    set_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    id TEXT NOT NULL COLLATE NOCASE,
    name TEXT NOT NULL,
    about TEXT,
    state TEXT NOT NULL,
    at INTEGER NOT NULL,
    by TEXT NOT NULL,
    PRIMARY KEY (set_id, kind, id)
  )`,
  `CREATE TABLE IF NOT EXISTS setup_keep (
    set_id TEXT NOT NULL,
    machine TEXT NOT NULL COLLATE NOCASE,
    kind TEXT NOT NULL,
    id TEXT NOT NULL COLLATE NOCASE,
    want TEXT NOT NULL,
    at INTEGER NOT NULL,
    by TEXT NOT NULL,
    PRIMARY KEY (machine, kind, id)
  )`,
  `CREATE TABLE IF NOT EXISTS setup_machine (
    machine TEXT PRIMARY KEY COLLATE NOCASE,
    set_id TEXT NOT NULL,
    at INTEGER NOT NULL,
    by TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS setup_change (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    set_id TEXT NOT NULL,
    at INTEGER NOT NULL,
    by TEXT NOT NULL,
    what TEXT NOT NULL,
    machines TEXT NOT NULL
  )`,
  "CREATE INDEX IF NOT EXISTS setup_change_of ON setup_change (set_id, id)",
  ...WAIT_TABLES,
];

const Kind = Schema.Literals(THING_KINDS);
const Want = Schema.Literals(["has", "not"]);
const SAID = { at: Schema.Number, by: Schema.String };

const Things = Schema.Array(
  Schema.Struct({
    set: Schema.String,
    kind: Kind,
    id: Schema.String,
    name: Schema.String,
    about: Schema.NullOr(Schema.String),
    state: Schema.Literals(["in", "out"]),
    ...SAID,
  })
);

const Keeps = Schema.Array(
  Schema.Struct({
    set: Schema.String,
    machine: Schema.String,
    kind: Kind,
    id: Schema.String,
    want: Want,
    ...SAID,
  })
);

const Machines = Schema.Array(
  Schema.Struct({ set: Schema.String, name: Schema.String, ...SAID })
);

const Names = Schema.Array(
  Schema.Struct({ id: Schema.String, name: Schema.String })
);

const Ref = { kind: Kind, id: Schema.String };

const What = Schema.fromJsonString(
  Schema.Struct({
    shares: Schema.optionalKey(Schema.Boolean),
    name: Schema.optionalKey(Schema.String),
    add: Schema.optionalKey(
      Schema.Array(
        Schema.Struct({
          ...Ref,
          name: Schema.String,
          about: Schema.NullOr(Schema.String),
        })
      )
    ),
    drop: Schema.optionalKey(Schema.Array(Schema.Struct(Ref))),
    keep: Schema.optionalKey(
      Schema.Array(
        Schema.Struct({
          ...Ref,
          machine: Schema.String,
          want: Schema.NullOr(Want),
        })
      )
    ),
    join: Schema.optionalKey(Schema.Array(Schema.String)),
    leave: Schema.optionalKey(Schema.Array(Schema.String)),
    renamed: Schema.optionalKey(
      Schema.Struct({ from: Schema.String, to: Schema.String })
    ),
  })
);

const Changes = Schema.Array(
  Schema.Struct({
    id: Schema.Number,
    what: What,
    machines: Schema.fromJsonString(Schema.Array(Schema.String)),
    ...SAID,
  })
);

const thingsIn = Schema.decodeUnknownSync(Things);
const keepsIn = Schema.decodeUnknownSync(Keeps);
const machinesIn = Schema.decodeUnknownSync(Machines);
const namesIn = Schema.decodeUnknownSync(Names);
const changesIn = Schema.decodeUnknownSync(Changes);
const textOf = Schema.encodeSync(What);

const MAX_OUT = 300;
const PAGE = 50;

const DROP_OUT = `DELETE FROM setup_item WHERE rowid IN (
  SELECT rowid FROM setup_item WHERE set_id = ? AND state = 'out'
  ORDER BY at DESC, rowid DESC LIMIT -1 OFFSET ?
)`;

const DROP_CHANGES = `DELETE FROM setup_change WHERE id IN (
  SELECT id FROM setup_change WHERE set_id = ? ORDER BY id DESC LIMIT -1 OFFSET ?
)`;

const KEEP = `INSERT INTO setup_keep (set_id, machine, kind, id, want, at, by)
  VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (machine, kind, id) DO UPDATE SET
  set_id = excluded.set_id, want = excluded.want, at = excluded.at, by = excluded.by`;

const PUT = `INSERT INTO setup_item (set_id, kind, id, name, about, state, at, by)
  VALUES (?, ?, ?, ?, ?, 'in', ?, ?) ON CONFLICT (set_id, kind, id) DO`;

const PUT_OVER = `${PUT} UPDATE SET id = excluded.id, name = excluded.name,
  about = excluded.about, state = excluded.state, at = excluded.at, by = excluded.by`;

const PUT_NEW = `${PUT} NOTHING`;

/** Who did something to a setup, and when, in milliseconds. */
export interface Said {
  readonly at: number;
  readonly by: string;
}

/** A setup as its tables hold it. Its files and what waits are kept elsewhere. */
export type KeptSetup = Omit<Setup, "files" | "waits">;

type ShownChange = Omit<(typeof Changes.Type)[number], "at" | "id"> & {
  readonly at: string;
  readonly id: string;
};

type Row = KeptSetup["things"][number] & { readonly set: string };

const isoOf = (at: number) => new Date(at).toISOString();

const isMachine = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const shown = <T extends Said & { readonly set: string }>({
  at,
  set: _set,
  ...row
}: T) => ({ ...row, at: isoOf(at) });

/** Each throws when the hub's database does not answer. */
export interface Setups {
  /** Every setup, the oldest first. One that no machine shares is a set of files with lists. */
  readonly all: () => readonly KeptSetup[];
  /** Makes a setup, or says why not. */
  readonly make: (
    id: string,
    name: string,
    first: NamedEdit,
    said: Said
  ) => Result.Result<Did, string>;
  /** Changes a setup, or says why not. Null where there is none by that id. */
  readonly edit: (
    id: string,
    edit: NamedEdit,
    said: Said
  ) => Result.Result<Did, string> | null;
  /**
   * Has no machine share it, and tells whether there was one by that id. One with files stays, with
   * its lists, since a machine that takes them again would else lose what came with them.
   */
  readonly stop: (id: string, said: Said) => boolean;
  /** Takes a machine that the hub forgets out of the setup it shares, if it shares one. */
  readonly leave: (machine: string, said: Said) => void;
  /**
   * Has the machine that the hub knew as `from` share what it shares as `to`, with what it keeps for
   * itself. It leaves instead where the hub has a machine of the name `to` in a setup already, and that
   * setup says too whose name it is now.
   */
  readonly rename: (from: string, to: string, said: Said) => void;
  /** The newest changes of a setup, from the ones before `before` when that names one. */
  readonly changes: (
    id: string,
    before: number | null
  ) => readonly ShownChange[];
  /**
   * The agents, skills and tools a machine that takes the files gets with them: the list as it is
   * now, without what is "not here" on `machine` and with what is "only here" there.
   */
  readonly lists: (id: string, machine: string | null) => DotLists;
  /** Whether a machine shares it. */
  readonly isShared: (id: string) => boolean;
  /** What people pressed for that a machine has not got yet. It goes with the machine and the setup. */
  readonly waits: Waits;
}

/** What `setupsIn` does inside a write that somebody else began. */
export interface SetupRows {
  /** Puts things in the list that it did not have or have had. */
  readonly put: (id: string, things: readonly Thing[], said: Said) => void;
  readonly note: (
    id: string,
    what: SetupChange["what"],
    machines: readonly string[],
    said: Said
  ) => void;
  /** Removes all it holds of a setup but the row of its name. */
  readonly forget: (id: string) => void;
}

const whatOf = ({ add, drop, join, keep, leave, name }: Did) => {
  const lists = Object.fromEntries(
    Object.entries({ add, drop, join, keep, leave }).filter(
      ([, list]) => list.length > 0
    )
  );

  const what: SetupChange["what"] =
    name === undefined ? lists : { ...lists, name };

  return what;
};

const machinesOf = ({ join, keep, leave }: Did) => [
  ...new Set([...join, ...leave, ...keep.map(({ machine }) => machine)]),
];

/** The setups of a hub, whose names are rows of `dotfiles_set`. `sql` makes the tables first. */
export const setupsIn = ({ atomically, sql }: HubDatabase) => {
  const { rows: waitRows, waits } = waitsIn(sql, atomically);

  const names = () =>
    namesIn(sql("SELECT id, name FROM dotfiles_set ORDER BY made_at, id"));

  const all = () => {
    const things: readonly Row[] = thingsIn(
      sql(
        "SELECT set_id AS 'set', kind, id, name, about, state, at, by FROM setup_item ORDER BY at, rowid"
      )
    ).map((row) => ({ ...shown(row), set: row.set }));

    const machines = machinesIn(
      sql(
        "SELECT set_id AS 'set', machine AS name, at, by FROM setup_machine ORDER BY at, rowid"
      )
    );

    const keeps = keepsIn(
      sql(
        "SELECT set_id AS 'set', machine, kind, id, want, at, by FROM setup_keep ORDER BY at, rowid"
      )
    );

    return names().map(
      ({ id, name }) =>
        ({
          id,
          name,
          things: things.flatMap(({ set, ...thing }) =>
            set === id ? [thing] : []
          ),
          machines: machines.flatMap((machine) =>
            machine.set === id ? [shown(machine)] : []
          ),
          keeps: keeps.flatMap((keep) =>
            keep.set === id ? [shown(keep)] : []
          ),
        }) satisfies KeptSetup
    );
  };

  const put = (
    statement: string,
    id: string,
    things: readonly Thing[],
    { at, by }: Said
  ) => {
    for (const { about, id: thing, kind, name } of things) {
      sql(statement, id, kind, thing, name, about, at, by);
    }
  };

  const note = (
    id: string,
    what: SetupChange["what"],
    machines: readonly string[],
    { at, by }: Said
  ) => {
    sql(
      "INSERT INTO setup_change (set_id, at, by, what, machines) VALUES (?, ?, ?, ?, ?)",
      id,
      at,
      by,
      textOf(what),
      JSON.stringify(machines)
    );
    sql(DROP_CHANGES, id, MAX_SETUP_CHANGES);
  };

  const written = (id: string, did: Did, said: Said) => {
    const { at, by } = said;

    if (did.name !== undefined) {
      sql("UPDATE dotfiles_set SET name = ? WHERE id = ?", did.name, id);
    }

    for (const thing of did.drop) {
      sql(
        "UPDATE setup_item SET state = 'out', at = ?, by = ? WHERE set_id = ? AND kind = ? AND id = ?",
        at,
        by,
        id,
        thing.kind,
        thing.id
      );
    }

    put(PUT_OVER, id, did.add, said);
    sql(DROP_OUT, id, MAX_OUT);

    for (const name of did.leave) {
      sql("DELETE FROM setup_machine WHERE machine = ?", name);
      sql("DELETE FROM setup_keep WHERE machine = ?", name);
      waitRows.leave(name);
    }

    for (const name of did.join) {
      sql(
        "INSERT INTO setup_machine (machine, set_id, at, by) VALUES (?, ?, ?, ?)",
        name,
        id,
        at,
        by
      );
    }

    for (const { id: thing, kind, machine, want } of did.keep) {
      if (want === null) {
        sql(
          "DELETE FROM setup_keep WHERE machine = ? AND kind = ? AND id = ?",
          machine,
          kind,
          thing
        );
      } else {
        sql(KEEP, id, machine, kind, thing, want, at, by);
      }
    }
  };

  const isTaken = (id: string, name: string) =>
    [{ id: DEVBOX_SET, name: DEVBOX_SET }, ...names()].some(
      (other) => other.id !== id && isSameName(other.name, name)
    );

  const NAME_TAKEN =
    "This hub has a setup or dotfiles with that name already. Pick another name.";

  const did = (
    held: KeptSetup,
    edit: NamedEdit,
    others: readonly KeptSetup[]
  ) =>
    edit.name !== undefined && isTaken(held.id, edit.name)
      ? Result.fail(NAME_TAKEN)
      : didOf(
          held,
          edit,
          (machine) =>
            others.find(
              ({ id, machines }) =>
                id !== held.id &&
                machines.some(({ name }) => isMachine(name, machine))
            )?.name
        );

  const forget = (id: string) => {
    for (const table of ["item", "keep", "machine", "change"]) {
      sql(`DELETE FROM setup_${table} WHERE set_id = ?`, id);
    }

    waitRows.stop(id);
  };

  const edit = (id: string, asked: NamedEdit, said: Said) =>
    atomically(() => {
      const others = all();
      const held = others.find((setup) => setup.id === id);

      if (held === undefined) {
        return null;
      }

      return Result.map(did(held, asked, others), (does) => {
        if (!isNothing(does)) {
          written(id, does, said);
          note(id, whatOf(does), machinesOf(does), said);
        }

        return does;
      });
    });

  const sharedBy = (machine: string) =>
    all().flatMap(({ id, machines }) =>
      machines.flatMap(({ name }) =>
        isMachine(name, machine) ? [{ id, name }] : []
      )
    );

  const setups = {
    all,
    edit,
    waits,
    make: (id: string, name: string, first: NamedEdit, said: Said) =>
      atomically(() => {
        const others = all();

        if (others.length >= MAX_SETS) {
          return Result.fail(
            `This hub keeps ${MAX_SETS} setups at most, counted with its dotfiles. Remove one first.`
          );
        }

        if (isTaken(id, name)) {
          return Result.fail(NAME_TAKEN);
        }

        const made = did(
          { id, name, things: [], keeps: [], machines: [] },
          first,
          others
        );

        return Result.map(made, (does) => {
          sql(
            "INSERT INTO dotfiles_set (id, name, made_at, moved_at) VALUES (?, ?, ?, ?)",
            id,
            name,
            said.at,
            said.at
          );
          written(id, does, said);
          note(
            id,
            { ...whatOf(does), name, shares: true },
            machinesOf(does),
            said
          );

          return does;
        });
      }),
    leave: (machine: string, said: Said) => {
      for (const { id, name } of sharedBy(machine)) {
        edit(id, { leave: [name] }, said);
      }
    },
    rename: (from: string, to: string, said: Said) => {
      atomically(() => {
        const takers = sharedBy(to);
        const isSharing = takers.length > 0;
        const left = sharedBy(from);

        for (const { id, name } of left) {
          for (const table of ["machine", "keep"]) {
            if (isSharing) {
              sql(`DELETE FROM setup_${table} WHERE machine = ?`, name);
            } else {
              sql(
                `UPDATE setup_${table} SET machine = ? WHERE machine = ?`,
                to,
                name
              );
            }
          }

          if (isSharing) {
            waitRows.leave(name);
          } else {
            waitRows.rename(name, to);
          }

          const renamed = { from: name, to };

          note(
            id,
            isSharing ? { renamed, leave: [name] } : { renamed },
            [name, to],
            said
          );
        }

        for (const { id, name } of takers) {
          if (!left.some((each) => each.id === id)) {
            note(id, { renamed: { from, to: name } }, [name], said);
          }
        }
      });
    },
    stop: (id: string, said: Said) =>
      atomically(() => {
        const held = all().find((setup) => setup.id === id);

        if (held === undefined) {
          return false;
        }

        const [version] = sql(
          "SELECT n FROM dotfiles_version WHERE set_id = ? LIMIT 1",
          id
        );

        if (version === undefined) {
          forget(id);
          sql("DELETE FROM dotfiles_set WHERE id = ?", id);
        } else if (held.machines.length > 0) {
          const left = held.machines.map(({ name }) => name);
          sql("DELETE FROM setup_machine WHERE set_id = ?", id);
          sql("DELETE FROM setup_keep WHERE set_id = ?", id);
          waitRows.stop(id);
          note(id, { leave: left, shares: false }, left, said);
        }

        return true;
      }),
    changes: (id: string, before: number | null) =>
      changesIn(
        sql(
          "SELECT id, at, by, what, machines FROM setup_change WHERE set_id = ? AND id < ? ORDER BY id DESC LIMIT ?",
          id,
          before ?? Number.MAX_SAFE_INTEGER,
          PAGE
        )
      ).map(
        ({ at, id: row, ...change }) =>
          ({ ...change, at: isoOf(at), id: String(row) }) satisfies SetupChange
      ),
    lists: (id: string, machine: string | null) => {
      const items = thingsIn(
        sql(
          "SELECT set_id AS 'set', kind, id, name, about, state, at, by FROM setup_item WHERE set_id = ? AND state = 'in' ORDER BY at, rowid",
          id
        )
      );

      const keeps =
        machine === null
          ? []
          : keepsIn(
              sql(
                "SELECT set_id AS 'set', machine, kind, id, want, at, by FROM setup_keep WHERE set_id = ? AND machine = ? ORDER BY at, rowid",
                id,
                machine
              )
            );

      const isKept = (thing: ThingId, want: KeepAsked["want"]) =>
        keeps.some((keep) => keep.want === want && isSameThing(keep, thing));

      const things: readonly ThingId[] = [
        ...items.filter((item) => !isKept(item, "not")),
        ...keeps.filter(
          (keep) =>
            keep.want === "has" &&
            !items.some((item) => isSameThing(item, keep))
        ),
      ];

      const idsOf = (kind: ThingId["kind"]) =>
        things.flatMap((thing) => (thing.kind === kind ? [thing.id] : []));

      return {
        agents: idsOf("agent"),
        skills: idsOf("skill"),
        tools: idsOf("tool"),
      } satisfies DotLists;
    },
    isShared: (id: string) =>
      sql("SELECT machine FROM setup_machine WHERE set_id = ? LIMIT 1", id)
        .length > 0,
  } satisfies Setups;

  const rows = {
    note,
    forget,
    put: (id: string, things: readonly Thing[], said: Said) => {
      put(PUT_NEW, id, things, said);
    },
  } satisfies SetupRows;

  return { setups, rows };
};
