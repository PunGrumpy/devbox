import { accountDriverOf, accountToAsk } from "@/lib/copy-ask";
import { namesIt, thingKey, thingsIn } from "@/lib/setups-view";

import {
  accountOf,
  isSameThing,
  keptOnJoin,
  linked,
  linkOf,
  missingOn,
  standingsOf,
} from "../../../packages/machine/src/setup";
import type {
  LinkRow,
  MachineHere,
  Setup,
  Thing,
  ThingId,
} from "../../../packages/machine/src/setup";

interface Answer {
  readonly of: ReadonlySet<string>;
  readonly to: LinkRow["to"];
}

/** What a person said of rows otherwise than the page proposes, the last word last. */
export type Answers = readonly Answer[];

/** One row of the page that links machines: a thing, where it is, and where it is to be. */
export interface Linking extends LinkRow {
  /** Whether a person can say otherwise. Two accounts with one id can never be on one machine. */
  readonly isFixed: boolean;
  /** Whether the setup that takes the machines has it in its list already. */
  readonly isListed: boolean;
  readonly key: string;
}

type Unkeyed = Omit<Linking, "key">;

const isOtherAccount = (a: ThingId, b: ThingId) =>
  a.kind === "account" &&
  b.kind === "account" &&
  !isSameThing(a, b) &&
  accountOf(a.id).id.toLowerCase() === accountOf(b.id).id.toLowerCase();

const withKeys = (rows: readonly Unkeyed[]) => {
  const seen = new Map<string, number>();

  return rows.map((row) => {
    const key = thingKey(row.thing);
    const nth = (seen.get(key) ?? 0) + 1;

    seen.set(key, nth);

    return { ...row, key: nth === 1 ? key : `${key} ${nth}` };
  });
};

const namesOf = ({ key, on, thing: { kind } }: Omit<Linking, "to">) => [
  key,
  ...on.map(({ id, machine }) => `${machine} ${thingKey({ id, kind })}`),
];

/**
 * `answers` with `to` for each of `rows`. An answer goes by where a row's thing is as well as by its
 * key: one account can have another id on each machine, so the key changes when a machine goes.
 */
export const answered = (
  answers: Answers,
  rows: readonly Linking[],
  to: LinkRow["to"]
) => [...answers, { to, of: new Set(rows.flatMap(namesOf)) }] satisfies Answers;

const answerTo = (answers: Answers, row: Omit<Linking, "to">) => {
  const names = namesOf(row);

  return answers.findLast(({ of }) => names.some((name) => of.has(name)))?.to;
};

const listedBy = (machines: readonly MachineHere[], into: Setup | null) => {
  const list = into === null ? [] : thingsIn(into);

  const unsure =
    into === null
      ? []
      : machines.flatMap((machine) => keptOnJoin(into, machine, machines));

  return (row: LinkRow) => {
    const { kind } = row.thing;
    const ids = row.on.map(({ id }) => ({ id, kind }));
    const isListed = ids.some((id) => namesIt(list, id));

    if (
      !isListed &&
      list.some((thing) => ids.some((id) => isOtherAccount(thing, id)))
    ) {
      return {
        ...row,
        isFixed: true,
        isListed,
        to: "there",
        why: "another-account",
      } satisfies Unkeyed;
    }

    const isUnsure = row.on.some(({ id, machine }) =>
      unsure.some(
        (keep) => keep.machine === machine && isSameThing(keep, { id, kind })
      )
    );

    const why = row.why ?? (isUnsure ? "same-name" : null);

    return {
      ...row,
      isListed,
      why,
      isFixed: why === "another-account" || (why === null && isListed),
      to: why === null ? "all" : "there",
    } satisfies Unkeyed;
  };
};

/**
 * The rows of linking the machines, where each of them has the first word and a person the last. The
 * list of the setup that takes them counts too: what is in it goes to all, and what none of them has
 * is a row of its own. A row keeps its answer whichever machines come and go.
 */
export const linkingOf = (
  machines: readonly MachineHere[],
  answers: Answers,
  into: Setup | null
) => {
  const rows = linkOf(machines).map(listedBy(machines, into));

  const there = rows.flatMap(({ on, thing: { kind } }) =>
    on.map(({ id }) => ({ id, kind }))
  );

  const others = (into === null ? [] : thingsIn(into)).filter(
    (thing) => !namesIt(there, thing)
  );

  return withKeys([
    ...rows,
    ...others.map(
      ({ about, id, kind, name }) =>
        ({
          isFixed: true,
          isListed: true,
          on: [],
          thing: { about, id, kind, name },
          to: "all",
          why: null,
        }) satisfies Unkeyed
    ),
  ]).map(
    (row) =>
      ({
        ...row,
        to: row.isFixed ? row.to : (answerTo(answers, row) ?? row.to),
      }) satisfies Linking
  );
};

const NOBODY = { at: "", by: "" };

/** What the rows ask the hub to put in the list and to keep, without what is in the list already. */
export const askedBy = (rows: readonly Linking[]) =>
  linked(rows.filter(({ isListed, to }) => !(isListed && to === "all")));

/** The setup that linking would make, for `standingsOf` to judge before the hub keeps it. */
export const setupBy = (
  rows: readonly Linking[],
  machines: readonly Pick<MachineHere, "name">[],
  into: Setup | null
) => {
  const { keeps, things } = askedBy(rows);

  return {
    files: into?.files ?? null,
    id: into?.id ?? "",
    keeps: keeps.map((keep) => ({ ...keep, ...NOBODY })),
    machines: machines.map(({ name }) => ({ name, ...NOBODY })),
    name: into?.name ?? "",
    things: [
      ...(into?.things ?? []).filter((item) => !namesIt(things, item)),
      ...things.map((thing) => ({ ...thing, ...NOBODY, state: "in" as const })),
    ],
    waits: [],
  } satisfies Setup;
};

/**
 * A thing as a request names it. The hub has its own words for all but an account, which goes by a
 * name and a colour that a machine takes, since the hub refuses a whole request for one that has not.
 */
export const askedOf = ({ about, id, kind, name }: Thing) => {
  if (kind !== "account") {
    return { id, kind };
  }

  const account = accountOf(id);
  const driver = accountDriverOf(account.driver);

  if (driver === null) {
    return { about, id, kind, name };
  }

  const asked = accountToAsk(
    { color: about ?? undefined, id: account.id, name },
    driver
  );

  return { id, kind, about: asked.color ?? null, name: asked.name };
};

/** `setup` with `machine` in it, and the request that says so. */
export const joining = (
  setup: Setup,
  machine: MachineHere,
  machines: readonly MachineHere[]
) => {
  const keep = keptOnJoin(setup, machine, machines);

  return {
    edit: { join: [machine.name], keep },
    setup: {
      ...setup,
      keeps: [...setup.keeps, ...keep.map((each) => ({ ...each, ...NOBODY }))],
      machines: [...setup.machines, { name: machine.name, ...NOBODY }],
    } satisfies Setup,
  };
};

/** What a machine gets of a setup. */
export interface Gets {
  readonly machine: string;
  readonly things: readonly Thing[];
}

/** What each machine that shares `setup` lacks of it now. */
export const getsOf = (setup: Setup, machines: readonly MachineHere[]) =>
  standingsOf(setup, machines).map(
    (standings) =>
      ({
        machine: standings.machine,
        things: missingOn(standings),
      }) satisfies Gets
  );
