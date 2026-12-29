import { nameTrouble } from "@devbox/machine/dotfiles.ts";
import { MAX_SETUP_KEEPS, THING_KINDS } from "@devbox/machine/setup.ts";
import type {
  KeepAsked,
  SetupEdit,
  Thing,
  ThingAsked,
  ThingId,
} from "@devbox/machine/setup.ts";
import { Option, Result, Schema } from "effect";

import { MachineName } from "./enroll.ts";
import { asksOf, refuse, sentIn } from "./login.ts";
import type { HubRequest } from "./login.ts";
import { TOO_MANY_KEEPS } from "./setup-edit.ts";
import type { NamedEdit } from "./setup-edit.ts";
import { thingOf, thingsTrouble } from "./setup-things.ts";

const SETUPS_PATH = "/api/setups";

const ONE_PATH = /^\/api\/setups\/(?<id>[^/]+)$/u;

const CHANGES_PATH = /^\/api\/setups\/(?<id>[^/]+)\/changes$/u;

export const isSetups = (pathname: string) =>
  pathname === SETUPS_PATH ||
  ONE_PATH.test(pathname) ||
  CHANGES_PATH.test(pathname);

const MOST_THINGS = 1000;
const MOST_ID = 200;

const Id = {
  kind: Schema.Literals(THING_KINDS),
  id: Schema.String.check(Schema.isMaxLength(MOST_ID)),
};

const many = <A, E>(schema: Schema.Codec<A, E>) =>
  Schema.Array(schema).check(Schema.isMaxLength(MOST_THINGS));

const Added = many(
  Schema.Struct({
    ...Id,
    name: Schema.optionalKey(Schema.String),
    about: Schema.optionalKey(Schema.NullOr(Schema.String)),
  })
);

const Want = Schema.Literals(["has", "not"]);

const Machines = many(MachineName);

const Making = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    machines: Machines,
    things: Added,
    keeps: Schema.Array(
      Schema.Struct({ ...Id, machine: MachineName, want: Want })
    ),
  })
);

const Changing = Schema.fromJsonString(
  Schema.Struct({
    add: Schema.optionalKey(Added),
    drop: Schema.optionalKey(many(Schema.Struct(Id))),
    keep: Schema.optionalKey(
      Schema.Array(
        Schema.Struct({
          ...Id,
          machine: MachineName,
          want: Schema.NullOr(Want),
        })
      )
    ),
    join: Schema.optionalKey(Machines),
    leave: Schema.optionalKey(Machines),
    name: Schema.optionalKey(Schema.String),
  })
);

export type SetupsChange =
  | {
      readonly ask: "add-setup";
      readonly name: string;
      readonly first: NamedEdit;
    }
  | {
      readonly ask: "change-setup";
      readonly id: string;
      readonly edit: NamedEdit;
    }
  | { readonly ask: "remove-setup"; readonly id: string };

export type SetupsAsk =
  | SetupsChange
  | { readonly ask: "setups" }
  | {
      readonly ask: "setup-changes";
      readonly id: string;
      readonly before: number | null;
    };

export const isSetupsAsk = asksOf<SetupsAsk>(
  "setups",
  "setup-changes",
  "add-setup",
  "change-setup",
  "remove-setup"
);

export const NO_SETUP = refuse(404, "This hub has no setup with that id.");

const THING = '{"kind": "<agent, app, tool, skill or account>", "id": "<id>"}';

const KEEP =
  '{"machine": "<name>", "kind": "<kind>", "id": "<id>", "want": "has"} or "not"';

const MAKING = `Send {"name": "<name>", "machines": ["<name>"], "things": [${THING}], "keeps": [${KEEP}]}. An account also has a "name", and its colour as "about" or none.`;

const CHANGING = `Send only what changes: {"add": [${THING}], "drop": [${THING}], "keep": [${KEEP}, or null to take it back], "join": ["<name>"], "leave": ["<name>"], "name": "<name>"}.`;

const NOT_FIT = 422;

const notFit = (why: string) => refuse(NOT_FIT, `Nothing was saved. ${why}`);

const idIn = Schema.decodeUnknownOption(
  Schema.String.check(Schema.isPattern(/^[0-9a-f]{12}$/u))
);

const isMachine = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const isSame = (a: ThingId, b: ThingId) =>
  a.kind === b.kind && a.id.toLowerCase() === b.id.toLowerCase();

const things = (asked: readonly ThingAsked[]) =>
  Result.all(asked.map(thingOf)) satisfies Result.Result<
    readonly Thing[],
    string
  >;

const keepTrouble = (
  keeps: readonly (Omit<KeepAsked, "want"> & { readonly want: string | null })[]
) =>
  keeps.length > MAX_SETUP_KEEPS
    ? TOO_MANY_KEEPS
    : thingsTrouble(keeps.filter(({ want }) => want !== null));

const bothWays = ({ add = [], drop = [], join = [], leave = [] }: SetupEdit) =>
  add.some((thing) => drop.some((other) => isSame(thing, other))) ||
  join.some((name) => leave.some((other) => isMachine(name, other)));

const nameWhy = (name: string | undefined) => {
  const why = name === undefined ? null : nameTrouble(name);

  return why === null ? null : `Of its name: ${why}.`;
};

const BOTH_WAYS = "It puts one thing or machine in and takes it out at once.";

const making = (sent: typeof Making.Type) => {
  const why = nameWhy(sent.name) ?? keepTrouble(sent.keeps);

  if (why !== null) {
    return notFit(why);
  }

  return Result.match(things(sent.things), {
    onFailure: notFit,
    onSuccess: (add) =>
      ({
        ask: "add-setup",
        name: sent.name,
        first: { add, join: sent.machines, keep: sent.keeps },
      }) satisfies SetupsAsk,
  });
};

const changing = (id: string, sent: typeof Changing.Type) => {
  const why = nameWhy(sent.name) ?? keepTrouble(sent.keep ?? []);

  if (why !== null || bothWays(sent)) {
    return notFit(why ?? BOTH_WAYS);
  }

  return Result.match(things(sent.add ?? []), {
    onFailure: notFit,
    onSuccess: (add) =>
      ({
        id,
        ask: "change-setup",
        edit: { ...sent, add },
      }) satisfies SetupsAsk,
  });
};

const listAsk = (request: HubRequest) => {
  if (request.method === "GET") {
    return { ask: "setups" } satisfies SetupsAsk;
  }

  return request.method === "POST"
    ? Result.match(sentIn(request, Making, MAKING), {
        onFailure: (refused) => refused,
        onSuccess: making,
      })
    : refuse(405, "Use GET or POST.", { allow: "GET, POST" });
};

const oneAsk = (request: HubRequest, raw: string) => {
  const { method } = request;

  if (method !== "PUT" && method !== "DELETE") {
    return refuse(405, "Use PUT or DELETE.", { allow: "PUT, DELETE" });
  }

  const known = idIn(raw);

  if (Option.isNone(known)) {
    return NO_SETUP;
  }

  const id = known.value;

  return method === "DELETE"
    ? ({ id, ask: "remove-setup" } satisfies SetupsAsk)
    : Result.match(sentIn(request, Changing, CHANGING), {
        onFailure: (refused) => refused,
        onSuccess: (sent) => changing(id, sent),
      });
};

const ROW_ID = /^[1-9]\d{0,14}$/u;

const changesAsk = ({ method, url }: HubRequest, raw: string) => {
  if (method !== "GET") {
    return refuse(405, "Use GET.", { allow: "GET" });
  }

  const known = idIn(raw);
  const before = new URL(url, "http://hub").searchParams.get("before");

  if (Option.isNone(known)) {
    return NO_SETUP;
  }

  return before === null || ROW_ID.test(before)
    ? ({
        ask: "setup-changes",
        id: known.value,
        before: before === null ? null : Number(before),
      } satisfies SetupsAsk)
    : refuse(400, "before is the id of a change.");
};

/** What a signed-in request asks of a path `isSetups` takes, or the reply that refuses it. */
export const setupsAsk = (request: HubRequest) => {
  const { pathname } = new URL(request.url, "http://hub");
  const changesOf = CHANGES_PATH.exec(pathname)?.groups?.id;
  const id = ONE_PATH.exec(pathname)?.groups?.id;

  if (changesOf !== undefined) {
    return changesAsk(request, changesOf);
  }

  return id === undefined ? listAsk(request) : oneAsk(request, id);
};
