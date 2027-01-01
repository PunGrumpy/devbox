import { z } from "zod";

import { accountDriverOf, isAccountId } from "@/lib/copy-ask";
import { skillRefOf } from "@/lib/skills";

import { MAX_SETS, nameTrouble } from "../../../packages/machine/src/dotfiles";
import {
  accountOf,
  isSameThing,
  MAX_SETUP_ACCOUNTS,
  MAX_SETUP_KEEPS,
  MAX_SETUP_MACHINES,
  MAX_SETUP_SKILLS,
  THING_KINDS,
} from "../../../packages/machine/src/setup";
import type {
  Setup,
  SetupChange,
  SetupItem,
  Thing,
  ThingId,
  ThingKind,
} from "../../../packages/machine/src/setup";
import { datasetOf } from "./datasets";
import type { Dataset } from "./datasets";
import { DEVBOX_SET } from "./dotfiles-sets";
import { refuse } from "./refuse";
import { gave, lookedAt } from "./setup-waits";
import type { Fleet } from "./setup-waits";
import {
  isListed,
  isSameName,
  noted,
  plainThing,
  putShelf,
  rowsOf,
  shelfIn,
} from "./shelves";
import type { Kept, Rows } from "./shelves";

const HTTP_CREATED = 201;
const HTTP_ACCEPTED = 202;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const HTTP_METHOD_NOT_ALLOWED = 405;
const HTTP_CONFLICT = 409;
const HTTP_NOT_FIT = 422;

const PAGE = 50;
const MOST_THINGS = 1000;
const BY = "made-up-user";

const idFields = {
  id: z.string().max(200),
  kind: z.enum(THING_KINDS),
};

const many = <Each extends z.ZodType>(each: Each) =>
  z.array(each).max(MOST_THINGS);

const addedSchema = many(
  z.strictObject({
    ...idFields,
    about: z.string().nullable().optional(),
    name: z.string().optional(),
  })
);

const wantSchema = z.enum(["has", "not"]);
const machinesSchema = many(z.string().min(1).max(63));

const makingSchema = z.strictObject({
  keeps: z.array(
    z.strictObject({ ...idFields, machine: z.string(), want: wantSchema })
  ),
  machines: machinesSchema,
  name: z.string(),
  things: addedSchema,
});

const changingSchema = z.strictObject({
  add: addedSchema.optional(),
  drop: many(z.object(idFields)).optional(),
  join: machinesSchema.optional(),
  keep: z
    .array(
      z.strictObject({
        ...idFields,
        machine: z.string(),
        want: wantSchema.nullable(),
      })
    )
    .optional(),
  leave: machinesSchema.optional(),
  name: z.string().optional(),
});

const givingSchema = z.strictObject({
  machines: machinesSchema.min(1),
  restart: z.boolean(),
  things: many(z.object(idFields)).min(1),
});

type Added = z.infer<typeof addedSchema>;

type Changing = z.infer<typeof changingSchema>;

type Edit = Omit<Changing, "add"> & { readonly add?: readonly Thing[] };

const THING = '{"kind": "<agent, app, tool, skill or account>", "id": "<id>"}';

const KEEP =
  '{"machine": "<name>", "kind": "<kind>", "id": "<id>", "want": "has"} or "not"';

const MAKING = `Send {"name": "<name>", "machines": ["<name>"], "things": [${THING}], "keeps": [${KEEP}]}. An account also has a "name", and its colour as "about" or none.`;

const CHANGING = `Send only what changes: {"add": [${THING}], "drop": [${THING}], "keep": [${KEEP}, or null to take it back], "join": ["<name>"], "leave": ["<name>"], "name": "<name>"}.`;

const GIVING = `Send {"machines": ["<name>"], "things": [${THING}], "restart": false}, or true where a person agreed that T3 Code restarts.`;

const NAME_TAKEN =
  "This hub has a setup or dotfiles with that name already. Pick another name.";

const TOO_MANY_KEEPS = `A setup keeps ${MAX_SETUP_KEEPS} things for single machines at most.`;

const WHY = {
  account:
    "One of the accounts is none a machine takes: it needs an id, a name and one of claudeAgent and codex.",
  agent: "One of the agents is none devbox knows.",
  app: "One of the apps is none devbox knows.",
  skill: "One of the skills is not owner/repo or owner/repo@skill.",
  tool: "One of the tools has a name no machine takes.",
} satisfies Record<ThingKind, string>;

const COLOR = /^#[0-9a-fA-F]{6}$/u;

class RefusedError extends Error {
  readonly status: number;

  constructor(status: number, why: string) {
    super(why);
    this.name = "RefusedError";
    this.status = status;
  }
}

const noSetup = () =>
  new RefusedError(HTTP_NOT_FOUND, "This hub has no setup with that id.");

const notFit = (why: string) =>
  new RefusedError(HTTP_NOT_FIT, `Nothing was saved. ${why}`);

const conflict = (why: string) =>
  new RefusedError(HTTP_CONFLICT, `Nothing was saved. ${why}`);

/** Whether a hub takes a request that names the thing. */
export const isFit = (thing: ThingId) => {
  if (thing.kind === "account") {
    const { driver, id } = accountOf(thing.id);

    return accountDriverOf(driver) !== null && isAccountId(id);
  }

  return thing.kind === "skill"
    ? skillRefOf(thing.id) !== null
    : isListed(thing);
};

const thingOf = ({ about = null, id, kind, name = "" }: Added[number]) => {
  const isNamed = name.trim() !== "" && name.length <= 64;
  const isColored = about === null || COLOR.test(about);

  if (!isFit({ id, kind }) || (kind === "account" && !(isNamed && isColored))) {
    throw notFit(WHY[kind]);
  }

  return kind === "account"
    ? ({ about, id, kind, name: name.trim() } satisfies Thing)
    : plainThing(kind, id);
};

const checkedKeeps = (
  keeps: readonly (ThingId & { want: string | null })[]
) => {
  if (keeps.length > MAX_SETUP_KEEPS) {
    throw notFit(TOO_MANY_KEEPS);
  }

  const bad = keeps.find((keep) => keep.want !== null && !isFit(keep));

  if (bad !== undefined) {
    throw notFit(WHY[bad.kind]);
  }
};

const checkedName = (name: string | undefined) => {
  const why = name === undefined ? null : nameTrouble(name);

  if (why !== null) {
    throw notFit(`Of its name: ${why}.`);
  }
};

const lastOf = <T>(all: readonly T[], same: (a: T, b: T) => boolean) =>
  all.filter((each, i) => !all.slice(i + 1).some((other) => same(each, other)));

interface Place extends ThingId {
  readonly machine: string;
}

const isSameKeep = (a: Place, b: Place) =>
  isSameName(a.machine, b.machine) && isSameThing(a, b);

const thingsAfter = (rows: Rows, { add = [], drop = [] }: Edit) => {
  const listed = rows.things.filter(({ state }) => state === "in");

  const added = lastOf(add, isSameThing).filter(
    (thing) =>
      !listed.some(
        (each) =>
          isSameThing(each, thing) &&
          each.name === thing.name &&
          each.about === thing.about
      )
  );

  const dropped = lastOf(drop, isSameThing).filter((thing) =>
    listed.some((each) => isSameThing(each, thing))
  );

  return { added, dropped };
};

const howMany = (things: readonly ThingId[], kind: ThingKind) =>
  things.filter((thing) => thing.kind === kind).length;

const tooMuch = (
  before: Rows,
  after: Rows,
  added: readonly Thing[],
  joined: readonly string[]
) => {
  const listed = after.things.filter(({ state }) => state === "in");

  if (added.length > 0) {
    const ids = listed.flatMap(({ id, kind }) =>
      kind === "account" ? [accountOf(id).id] : []
    );

    const twice = ids.find((id, i) =>
      ids.slice(0, i).some((other) => isSameName(id, other))
    );

    if (twice !== undefined) {
      return `Two accounts cannot both have the id ${twice}. T3 Code keeps one of each.`;
    }

    if (howMany(listed, "account") > MAX_SETUP_ACCOUNTS) {
      return `A setup holds ${MAX_SETUP_ACCOUNTS} accounts at most.`;
    }

    if (howMany(listed, "skill") > MAX_SETUP_SKILLS) {
      return `A setup holds ${MAX_SETUP_SKILLS} skills at most.`;
    }
  }

  if (joined.length > 0 && after.machines.length > MAX_SETUP_MACHINES) {
    return `${MAX_SETUP_MACHINES} machines share a setup at most.`;
  }

  return after.keeps !== before.keeps && after.keeps.length > MAX_SETUP_KEEPS
    ? TOO_MANY_KEEPS
    : null;
};

const plain = ({ about, id, kind, name }: Thing) =>
  ({ about, id, kind, name }) satisfies Thing;

const listed = <T>(lists: Readonly<Record<string, readonly T[]>>) =>
  Object.fromEntries(
    Object.entries(lists).filter(([, list]) => list.length > 0)
  );

interface Did {
  readonly what: SetupChange["what"];
  readonly machines: readonly string[];
  readonly rows: Rows;
}

const did = (kept: Kept, edit: Edit, others: readonly Kept[]) => {
  const rows = rowsOf(kept);
  const said = { at: new Date().toISOString(), by: BY };
  const { added, dropped } = thingsAfter(rows, edit);

  const has = (name: string) =>
    rows.machines.some((machine) => isSameName(machine.name, name));

  const join = lastOf(edit.join ?? [], isSameName).filter((name) => !has(name));
  const leave = lastOf(edit.leave ?? [], isSameName).filter(has);

  for (const name of join) {
    const other = others.find((each) =>
      rowsOf(each).machines.some((machine) => isSameName(machine.name, name))
    );

    if (other !== undefined) {
      throw conflict(
        `${name} shares ${other.name} already. Take it out of there first.`
      );
    }
  }

  const isLeaving = (name: string) =>
    leave.some((gone) => isSameName(gone, name));

  const keep = lastOf(edit.keep ?? [], isSameKeep).filter(
    (each) =>
      each.want !==
      (rows.keeps.find((other) => isSameKeep(other, each))?.want ?? null)
  );

  const machines = [
    ...rows.machines.filter(({ name }) => !isLeaving(name)),
    ...join.map((name) => ({ ...said, name })),
  ];

  const stranger = keep.find(
    ({ machine, want }) =>
      want !== null && !machines.some(({ name }) => isSameName(name, machine))
  );

  if (stranger !== undefined) {
    throw conflict(`${stranger.machine} does not share this setup.`);
  }

  const changed = [...added, ...dropped];

  const after: Rows = {
    machines,
    changes: rows.changes,
    waits: rows.waits?.filter(({ machine }) => !isLeaving(machine)),
    keeps:
      keep.length === 0 && leave.length === 0
        ? rows.keeps
        : [
            ...rows.keeps.filter(
              (each) =>
                !isLeaving(each.machine) &&
                !keep.some((other) => isSameKeep(each, other))
            ),
            ...keep.flatMap(({ want, ...each }) =>
              want === null ? [] : [{ ...each, ...said, want }]
            ),
          ],
    things: [
      ...rows.things.filter(
        (each) => !changed.some((other) => isSameThing(each, other))
      ),
      ...rows.things.flatMap((each) =>
        dropped.some((other) => isSameThing(each, other))
          ? [{ ...each, ...said, state: "out" } satisfies SetupItem]
          : []
      ),
      ...added.map(
        (each) => ({ ...plain(each), ...said, state: "in" }) satisfies SetupItem
      ),
    ],
  };

  const why = tooMuch(rows, after, added, join);

  if (why !== null) {
    throw conflict(why);
  }

  const lists = {
    ...listed({ add: added.map(plain) }),
    ...listed({ drop: dropped.map(({ id, kind }) => ({ id, kind })) }),
    ...listed({ join, leave }),
    ...listed({ keep }),
  } satisfies SetupChange["what"];

  const isRenamed = edit.name !== undefined && edit.name !== kept.name;

  return {
    what: isRenamed ? { ...lists, name: edit.name } : lists,
    machines: [
      ...new Set([...join, ...leave, ...keep.map(({ machine }) => machine)]),
    ],
    rows: after,
  } satisfies Did;
};

const shown = (kept: Kept) => {
  const [newest] = kept.versions;
  const { keeps, machines, things, waits = [] } = rowsOf(kept);

  return {
    keeps,
    machines,
    things,
    files:
      newest === undefined
        ? null
        : {
            at: newest.at ?? "",
            by: newest.by ?? "",
            bytes: newest.bytes,
            files: newest.set.files.length,
            hash: newest.hash,
            n: newest.n,
            what: newest.what,
          },
    id: kept.id,
    name: kept.name,
    waits: waits.map(({ run: _, ...wait }) => wait),
  } satisfies Setup;
};

const bodyOf = async <T>(
  request: Request,
  schema: z.ZodType<T>,
  wanted: string
) => {
  const body = schema.safeParse(await request.json().catch(() => null));

  if (!body.success) {
    throw new RefusedError(HTTP_BAD_REQUEST, wanted);
  }

  return body.data;
};

const isTaken = (sets: readonly Kept[], name: string) =>
  [...sets, DEVBOX_SET].some((other) => isSameName(other.name, name));

const known = (edit: Edit, listedNames: readonly string[]) => {
  const named = (name: string) =>
    listedNames.find((each) => isSameName(each, name)) ?? name;

  const stranger = edit.join?.find(
    (name) => !listedNames.some((each) => isSameName(each, name))
  );

  if (stranger !== undefined) {
    throw notFit(`This hub has no machine named ${stranger}.`);
  }

  return {
    ...edit,
    join: edit.join?.map(named) ?? [],
    keep:
      edit.keep?.map((keep) => ({ ...keep, machine: named(keep.machine) })) ??
      [],
  } satisfies Edit;
};

const making = async (request: Request, names: readonly string[]) => {
  const { keeps, machines, name, things } = await bodyOf(
    request,
    makingSchema,
    MAKING
  );

  checkedName(name);
  checkedKeeps(keeps);

  const dataset = datasetOf(request);
  const edit = { add: things.map(thingOf), join: machines, keep: keeps };
  const first = known(edit, names);
  const shelf = shelfIn(dataset);
  const { sets } = shelf;

  if (sets.length >= MAX_SETS) {
    throw conflict(
      `This hub keeps ${MAX_SETS} setups at most, counted with its dotfiles. Remove one first.`
    );
  }

  if (isTaken(sets, name)) {
    throw conflict(NAME_TAKEN);
  }

  const id = crypto.randomUUID().replaceAll("-", "").slice(-12);

  const setup = did(
    {
      id,
      name,
      setup: { changes: [], keeps: [], machines: [], things: [] },
      versions: [],
    },
    first,
    sets
  );

  putShelf(dataset, {
    ...shelf,
    sets: [
      ...sets,
      {
        id,
        name,
        setup: noted(setup.rows, {
          by: BY,
          machines: setup.machines,
          what: { ...setup.what, name, shares: true },
        }),
        versions: [],
      },
    ],
  });

  return Response.json({ id }, { status: HTTP_CREATED });
};

const bothWays = ({ add = [], drop = [], join = [], leave = [] }: Edit) =>
  add.some((thing) => drop.some((other) => isSameThing(thing, other))) ||
  join.some((name) => leave.some((other) => isSameName(name, other)));

const edited = (dataset: Dataset, kept: Kept, edit: Edit, by = BY) => {
  const shelf = shelfIn(dataset);
  const others = shelf.sets.filter(({ id }) => id !== kept.id);

  if (edit.name !== undefined && isTaken(others, edit.name)) {
    throw conflict(NAME_TAKEN);
  }

  const { machines, rows, what } = did(kept, edit, others);

  const now: Kept =
    Object.keys(what).length === 0
      ? kept
      : {
          ...kept,
          name: edit.name ?? kept.name,
          setup: noted(rows, { by, machines, what }),
        };

  putShelf(dataset, {
    ...shelf,
    sets: shelf.sets.map((each) => (each.id === kept.id ? now : each)),
  });

  return now;
};

const checkedId = (id: string) => {
  if (!/^[0-9a-f]{12}$/u.test(id)) {
    throw noSetup();
  }
};

const setupIn = (request: Request, id: string) => {
  checkedId(id);

  const kept = shelfIn(datasetOf(request)).sets.find((each) => each.id === id);

  if (kept === undefined) {
    throw noSetup();
  }

  return kept;
};

const changing = async (
  request: Request,
  id: string,
  names: readonly string[]
) => {
  checkedId(id);

  const sent = await bodyOf(request, changingSchema, CHANGING);

  checkedName(sent.name);
  checkedKeeps(sent.keep ?? []);

  const edit = { ...sent, add: (sent.add ?? []).map(thingOf) };

  if (bothWays(edit)) {
    throw notFit("It puts one thing or machine in and takes it out at once.");
  }

  return Response.json(
    shown(edited(datasetOf(request), setupIn(request, id), known(edit, names)))
  );
};

const stopped = (dataset: Dataset, kept: Kept) => {
  const shelf = shelfIn(dataset);
  const rows = rowsOf(kept);
  const leave = rows.machines.map(({ name }) => name);

  putShelf(dataset, {
    ...shelf,
    sets: shelf.sets.flatMap((each) => {
      if (each.id !== kept.id) {
        return [each];
      }

      if (kept.versions.length === 0) {
        return [];
      }

      return leave.length === 0
        ? [each]
        : [
            {
              ...kept,
              setup: noted(
                { ...rows, keeps: [], machines: [], waits: [] },
                { by: BY, machines: leave, what: { leave, shares: false } }
              ),
            },
          ];
    }),
  });

  return Response.json({ id: kept.id });
};

const changesOf = ({ url }: Request, kept: Kept) => {
  const before = new URL(url).searchParams.get("before");

  if (before !== null && !/^[1-9]\d{0,14}$/u.test(before)) {
    throw new RefusedError(HTTP_BAD_REQUEST, "before is the id of a change.");
  }

  const older = rowsOf(kept).changes.filter(
    ({ id }) => before === null || Number(id) < Number(before)
  );

  const changes = older.slice(0, PAGE);

  return Response.json({
    before: older.length > PAGE ? (changes.at(-1)?.id ?? null) : null,
    changes,
  });
};

const putWaits = (dataset: Dataset, kept: Kept, waits: Rows["waits"]) => {
  const shelf = shelfIn(dataset);

  putShelf(dataset, {
    ...shelf,
    sets: shelf.sets.map((each) =>
      each.id === kept.id
        ? { ...each, setup: { ...rowsOf(each), waits } }
        : each
    ),
  });
};

let turn: Promise<unknown> = Promise.resolve();

const inTurn = async <T>(act: () => Promise<T>) => {
  const before = turn;
  const { promise, resolve } = Promise.withResolvers<null>();

  turn = promise;

  try {
    await before;

    return await act();
  } finally {
    resolve(null);
  }
};

const looking = async (dataset: Dataset, fleet: Fleet) => {
  await Promise.all(
    shelfIn(dataset).sets.map(async (kept) => {
      const { waits = [] } = rowsOf(kept);

      if (waits.length > 0) {
        putWaits(dataset, kept, await lookedAt(waits, shown(kept), fleet));
      }
    })
  );
};

const giving = async (request: Request, id: string, fleet: Fleet) => {
  checkedId(id);

  const asked = await bodyOf(request, givingSchema, GIVING);
  const bad = asked.things.find((each) => !isFit(each));

  if (bad !== undefined) {
    throw notFit(WHY[bad.kind]);
  }

  const dataset = datasetOf(request);
  const kept = setupIn(request, id);
  const setup = shown(kept);

  const things = setup.things.flatMap(({ id: thing, kind, state }) =>
    state === "in" &&
    asked.things.some((each) => isSameThing(each, { id: thing, kind }))
      ? [{ id: thing, kind }]
      : []
  );

  if (things.length === 0) {
    return refuse(
      HTTP_CONFLICT,
      "Nothing of that is in this setup any more. Look at it again, then press."
    );
  }

  const { answer, waits } = await gave(
    { ...asked, things },
    rowsOf(kept).waits ?? [],
    { fleet, setup, by: BY }
  );

  putWaits(dataset, kept, waits);

  const [first] = answer.refused;

  return first !== undefined && answer.refused.length === asked.machines.length
    ? Response.json({ ...answer, error: first.why }, { status: HTTP_CONFLICT })
    : Response.json(answer, { status: HTTP_ACCEPTED });
};

const cancelled = (request: Request, id: string, wait: string) => {
  checkedId(id);

  const dataset = datasetOf(request);
  const kept = shelfIn(dataset).sets.find((each) => each.id === id);
  const waits = kept === undefined ? [] : (rowsOf(kept).waits ?? []);
  const left = waits.filter((each) => each.id !== wait);

  if (kept === undefined || left.length === waits.length) {
    return refuse(
      HTTP_NOT_FOUND,
      "Nothing with that id waits any more. The machine may have it by now."
    );
  }

  putWaits(dataset, kept, left);

  return Response.json({ id: wait });
};

const only = (request: Request, ...methods: readonly string[]) => {
  if (!methods.includes(request.method)) {
    throw new RefusedError(
      HTTP_METHOD_NOT_ALLOWED,
      `Use ${methods.join(" or ")}.`
    );
  }
};

const answered = async (
  request: Request,
  [id, part, wait]: readonly string[],
  names: readonly string[],
  fleet: Fleet
) => {
  const { method } = request;

  if (id === undefined) {
    only(request, "GET", "POST");

    if (method === "GET") {
      await inTurn(async () => {
        await looking(datasetOf(request), fleet);
      });
    }

    return method === "POST"
      ? await making(request, names)
      : Response.json({
          setups: shelfIn(datasetOf(request)).sets.map(shown),
        });
  }

  if (part === "give" && wait === undefined) {
    only(request, "POST");

    return await inTurn(async () => await giving(request, id, fleet));
  }

  if (part === "waits" && wait !== undefined) {
    only(request, "DELETE");

    return await inTurn(
      async () => await Promise.resolve(cancelled(request, id, wait))
    );
  }

  if (part === "changes" && wait === undefined) {
    only(request, "GET");

    return changesOf(request, setupIn(request, id));
  }

  if (part !== undefined) {
    return refuse(HTTP_NOT_FOUND, "Nothing is here.");
  }

  only(request, "PUT", "DELETE");

  return method === "DELETE"
    ? stopped(datasetOf(request), setupIn(request, id))
    : await changing(request, id, names);
};

const NO_FLEET: Fleet = {
  copy: async () => await Promise.resolve({ why: "Nobody is there." }),
  machines: () => [],
};

/**
 * The setups of the dataset `request` asks for, by the rules the hub has and in its words. `names` are
 * the machines the hub lists, and `fleet` has what each reports and takes. They are in memory, so a change lasts until the fake hub stops.
 */
export const setupsRoute = async (
  request: Request,
  path: readonly string[],
  names: readonly string[],
  fleet = NO_FLEET
) => {
  try {
    return await answered(request, path, names, fleet);
  } catch (error) {
    if (error instanceof RefusedError) {
      return refuse(error.status, error.message);
    }

    throw error;
  }
};

/** Takes a machine that the hub of `dataset` forgets out of its setup. */
export const leaveSetups = (dataset: Dataset, name: string) => {
  const kept = shelfIn(dataset).sets.find((each) =>
    rowsOf(each).machines.some((machine) => isSameName(machine.name, name))
  );

  if (kept !== undefined) {
    edited(dataset, kept, { leave: [name] });
  }
};
