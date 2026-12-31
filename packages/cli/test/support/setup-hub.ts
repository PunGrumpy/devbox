import { THING_KINDS, WAIT_STATES } from "@devbox/machine/setup.ts";
import type {
  SetupAsked,
  SetupEdit,
  ThingAsked,
  ThingKind,
} from "@devbox/machine/setup.ts";
import type { Chosen, DotfilesHere } from "@devbox/machine/vitals.ts";
import { Effect, Option, Schema } from "effect";

import { dotfilesIn, NOT_SEALED } from "../../src/hub/dotfiles-store.ts";
import type { Caller } from "../../src/hub/login.ts";
import { peopleIn } from "../../src/hub/people.ts";
import type { Sql } from "../../src/hub/record.ts";
import type { Role } from "../../src/hub/roles.ts";
import { sealerOf } from "../../src/hub/sealed.ts";
import { SIGNED_IN, SIGNED_OUT } from "./callers.ts";
import { machineOver, workerOver } from "./devboxd.ts";
import { KNOWN_MACHINE } from "./hubs.ts";
import { readJson } from "./json.ts";
import { databaseOver, memorySql } from "./record.ts";

export const SETUPS = "/api/setups";

/** Machines both hubs list, the first of which is on. */
export const MACHINES = [KNOWN_MACHINE, "desk-1", "laptop"] as const;

export const STORE_KEY = "made-up-store-key-0123456789-abcdef";

/** Both hubs, each with what it seals the files of a setup with. */
export const SETUP_HUBS = [
  ["devbox hub", machineOver, Option.some(NOT_SEALED)],
  ["the hub on Cloudflare", workerOver, sealerOf(STORE_KEY)],
] as const;

type Sealer = (typeof SETUP_HUBS)[number][2];

export const as = (role: Role) => ({ ...SIGNED_IN, role }) satisfies Caller;

const Kind = Schema.Literals(THING_KINDS);
const Id = { kind: Kind, id: Schema.String };
const Said = { at: Schema.String, by: Schema.String };
const Want = Schema.Literals(["has", "not"]);

const Setup = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  things: Schema.Array(
    Schema.Struct({
      ...Id,
      ...Said,
      name: Schema.String,
      about: Schema.NullOr(Schema.String),
      state: Schema.Literals(["in", "out"]),
    })
  ),
  keeps: Schema.Array(
    Schema.Struct({ ...Id, ...Said, machine: Schema.String, want: Want })
  ),
  machines: Schema.Array(Schema.Struct({ ...Said, name: Schema.String })),
  waits: Schema.Array(
    Schema.Struct({
      ...Said,
      id: Schema.String,
      machine: Schema.String,
      state: Schema.Literals(WAIT_STATES),
      things: Schema.Array(Schema.Struct(Id)),
      tries: Schema.Number,
      trouble: Schema.NullOr(Schema.String),
      until: Schema.String,
    })
  ),
  files: Schema.NullOr(
    Schema.Struct({
      ...Said,
      n: Schema.Number,
      hash: Schema.String,
      what: Schema.String,
      files: Schema.Number,
      bytes: Schema.Number,
    })
  ),
});

const Setups = Schema.Struct({ setups: Schema.Array(Setup) });

const Changes = Schema.Struct({
  changes: Schema.Array(
    Schema.Struct({
      ...Said,
      id: Schema.String,
      what: Schema.Record(Schema.String, Schema.Json),
      machines: Schema.Array(Schema.String),
    })
  ),
  before: Schema.NullOr(Schema.String),
});

const Made = Schema.Struct({ id: Schema.String });

const EMPTY = {
  name: "Everyday",
  machines: [],
  things: [],
  keeps: [],
} satisfies SetupAsked;

/** What a request names, with a name where it is an account. */
export const asked = (kind: ThingKind, id: string, name = "Work") =>
  (kind === "account" ? { kind, id, name } : { kind, id }) satisfies ThingAsked;

interface Sent {
  readonly body?: string;
  readonly caller?: Caller;
}

/** Runs `run` for each of `all`, one after another. */
export const inTurn = async <T, A>(
  all: Iterable<T>,
  run: (each: T, i: number) => Promise<A>
) =>
  await Effect.runPromise(
    Effect.forEach(all, (each, i) =>
      Effect.promise(async () => await run(each, i))
    )
  );

/** A hub with two owners, and setups in `sql` that outlive it. */
export const setupHub = (
  over: (typeof SETUP_HUBS)[number][1],
  sealer: Sealer,
  {
    chosen,
    has,
    others = MACHINES.slice(1),
    sql = memorySql(),
  }: {
    readonly chosen?: Chosen | null;
    readonly has?: DotfilesHere | null;
    readonly others?: readonly string[];
    readonly sql?: Sql;
  } = {}
) => {
  const people = peopleIn(databaseOver(memorySql()), Option.none(), new Set());

  people.add({ id: SIGNED_IN.user.id, login: "user-4242", role: "owner" }, 0);
  people.add({ id: "4343", login: "user-4343", role: "owner" }, 0);

  const { ask } = over({
    chosen,
    has,
    others,
    people,
    dotfiles: dotfilesIn(databaseOver(sql), sealer),
  });

  const send = async (
    method: string,
    url: string,
    { body = "", caller = SIGNED_IN }: Sent = {}
  ) => {
    const reply = await ask(method, url, { body, caller });

    return { status: reply.status, body: String(reply.body) };
  };

  const status = async (...sending: Parameters<typeof send>) => {
    const reply = await send(...sending);

    return reply.status;
  };

  const setups = async () => {
    const { body } = await send("GET", SETUPS, {
      caller: as("viewer"),
    });

    return readJson(Setups, body).setups;
  };

  const add = async (given: Partial<SetupAsked> = {}) =>
    await send("POST", SETUPS, {
      body: JSON.stringify({ ...EMPTY, ...given }),
    });

  const make = async (given: Partial<SetupAsked> = {}) => {
    const { body } = await add(given);

    return readJson(Made, body).id;
  };

  const edit = async (id: string, given: SetupEdit, caller?: Caller) =>
    await send("PUT", `${SETUPS}/${id}`, {
      caller,
      body: JSON.stringify(given),
    });

  const edited = async (...editing: Parameters<typeof edit>) => {
    const reply = await edit(...editing);

    return reply.status;
  };

  const change = async (...editing: Parameters<typeof edit>) => {
    const reply = await edit(...editing);

    if (reply.status !== 200) {
      throw new Error(reply.body);
    }
  };

  const one = async (id: string) => {
    const all = await setups();
    const found = all.find((setup) => setup.id === id);

    if (found === undefined) {
      throw new Error("the hub has no such setup");
    }

    return found;
  };

  return {
    add,
    change,
    edit,
    edited,
    make,
    one,
    send,
    setups,
    sql,
    status,
    added: async (given: Partial<SetupAsked>) => {
      const reply = await add(given);

      return reply.status;
    },
    changes: async (id: string, before = "") => {
      const { body } = await send("GET", `${SETUPS}/${id}/changes${before}`, {
        caller: as("viewer"),
      });

      return readJson(Changes, body);
    },
    listOf: async (id: string) => {
      const { things } = await one(id);

      return things.map(({ id: thing, state }) => [thing, state]);
    },
    take: async (id: string, n: number, machine: string = KNOWN_MACHINE) => {
      const coded = await send("POST", `/api/dotfiles/${id}/${n}/code`);

      const { code } = readJson(
        Schema.Struct({ code: Schema.String }),
        coded.body
      );

      return await send("POST", "/api/dotfiles/take", {
        body: JSON.stringify({ code, machine }),
        caller: SIGNED_OUT,
      });
    },
  };
};

const TABLES = [
  "dotfiles_set",
  "dotfiles_version",
  "dotfiles_given",
  "dotfiles_machine",
  "setup_item",
  "setup_keep",
  "setup_machine",
  "setup_change",
  "setup_wait",
];

/** Every row of every table a setup is kept in. */
export const tablesOf = (sql: Sql) =>
  TABLES.map((table) => ({ table, rows: sql(`SELECT * FROM ${table}`) }));
