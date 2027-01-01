import { AGENTS, TOOLS } from "@/lib/recipe";

import { APPS } from "../../../packages/machine/src/app-list";
import type { DotLists } from "../../../packages/machine/src/dotfiles";
import {
  isSameThing,
  MAX_SETUP_CHANGES,
} from "../../../packages/machine/src/setup";
import type {
  Setup,
  SetupChange,
  SetupItem,
  Thing,
  ThingId,
  ThingKind,
} from "../../../packages/machine/src/setup";
import { notATool } from "../../../packages/machine/src/tool-id";
import { DATASETS } from "./datasets";
import type { Dataset } from "./datasets";
import { shelfOf } from "./dotfiles-sets";
import type { Named, Shelf } from "./dotfiles-sets";
import { firstSetups } from "./setup-fleets";
import type { FirstSetup } from "./setup-fleets";
import type { FakeWait } from "./setup-waits";

/** What a hub keeps of a setup beside its name and its files. */
export type Rows = Pick<Setup, "keeps" | "machines" | "things"> & {
  /** The newest first. */
  readonly changes: readonly SetupChange[];
  readonly waits?: readonly FakeWait[];
};

/** Dotfiles by their name, which are a setup too. One made on the page may have no version yet. */
export type Kept = Named & { readonly setup?: Rows };

export interface Shelved extends Shelf {
  readonly sets: readonly Kept[];
}

const NAMES = new Map<string, string>([
  ...AGENTS.map(({ id, name }) => [`agent/${id}`, name] as const),
  ...APPS.map(({ id, name }) => [`app/${id}`, name] as const),
  ...TOOLS.map(({ id, name }) => [`tool/${id}`, name] as const),
]);

/** Whether a hub takes a request that names the agent, the app or the tool. */
export const isListed = ({ id, kind }: ThingId) =>
  NAMES.has(`${kind}/${id}`) || (kind === "tool" && notATool(id) === undefined);

/** What a hub calls a thing that is no account. */
export const plainThing = (kind: ThingKind, id: string) =>
  ({
    id,
    kind,
    about: null,
    name: NAMES.get(`${kind}/${id}`) ?? id,
  }) satisfies Thing;

const NO_LISTS = { agents: [], skills: [], tools: [] } satisfies DotLists;

const seeded = ({ lists, versions }: Named) => {
  const [newest] = versions;
  const { agents, skills, tools } = lists ?? newest?.set ?? NO_LISTS;

  const said = {
    at: newest?.at ?? new Date().toISOString(),
    by: newest?.by ?? "",
    state: "in" as const,
  };

  return {
    changes: [],
    keeps: [],
    machines: [],
    things: [
      ...agents.map((id) => ({ ...plainThing("agent", id), ...said })),
      ...tools.map((id) => ({ ...plainThing("tool", id), ...said })),
      ...skills.map((id) => ({ ...plainThing("skill", id), ...said })),
    ],
    waits: [],
  } satisfies Rows;
};

export const rowsOf = (kept: Kept) => kept.setup ?? seeded(kept);

/** `rows` with one more line in their log. */
export const noted = (
  rows: Rows,
  { by, machines, what }: Omit<SetupChange, "at" | "id">
) =>
  ({
    ...rows,
    changes: [
      {
        by,
        machines,
        what,
        at: new Date().toISOString(),
        id: String(Number(rows.changes[0]?.id ?? "0") + 1),
      },
      ...rows.changes,
    ].slice(0, MAX_SETUP_CHANGES),
  }) satisfies Rows;

export const isShared = (kept: Kept) => rowsOf(kept).machines.length > 0;

const HOUR = 60 * 60 * 1000;

const JO = "jo-example";
const MINT = "mint-example";

const hoursAgo = (hours: number) =>
  new Date(Date.now() - hours * HOUR).toISOString();

const plain = ({ about, id, kind, name }: Thing) =>
  ({ about, id, kind, name }) satisfies Thing;

const DAY = 24;

const waiting = (
  [machine, things, over]: NonNullable<FirstSetup["waits"]>[number],
  nth: number
) =>
  ({
    at: hoursAgo(50 - nth * 7),
    by: nth % 2 === 0 ? JO : MINT,
    id: String(nth + 1).padStart(12, "0"),
    machine,
    run: null,
    state: "waits",
    things,
    tries: 0,
    trouble: null,
    until: hoursAgo(50 - nth * 7 - 14 * DAY),
    ...over,
  }) satisfies FakeWait;

const made = ({ keeps, machines, name, things, waits = [] }: FirstSetup) => {
  const items = things.map(
    (thing) =>
      ({
        ...plainThing(thing.kind, thing.id),
        ...thing,
        at: hoursAgo(62),
        by: JO,
        state: "in",
      }) satisfies SetupItem
  );

  const kept = keeps.map(([machine, { id, kind }, want]) => ({
    id,
    kind,
    machine,
    want,
  }));

  const skills = items.filter(({ kind }) => kind === "skill").slice(-3);
  const later = skills.toReversed();
  const start = machines.slice(0, 2);
  const third = machines.slice(2, 3);
  const left = kept.filter(({ want }) => want === "not");

  const log: readonly (Omit<SetupChange, "at" | "id"> & {
    readonly hours: number;
  })[] = [
    ...(machines.length > 1 && later.length > 2
      ? [
          {
            by: MINT,
            hours: 2,
            machines: [],
            what: { add: later.slice(0, 1).map(plain) },
          },
          {
            by: JO,
            hours: 26,
            machines: [],
            what: { add: later.slice(1).map(plain) },
          },
        ]
      : []),
    ...(left.length === 0
      ? []
      : [
          {
            by: JO,
            hours: 58,
            machines: left.map(({ machine }) => machine),
            what: { keep: left },
          },
        ]),
    ...third.map((join) => ({
      by: JO,
      hours: 60,
      machines: [join],
      what: { join: [join] },
    })),
    {
      by: JO,
      hours: 62,
      machines: start,
      what: {
        name,
        add: items.map(plain),
        join: start,
        shares: true,
      },
    },
  ];

  return {
    changes: log.map(({ hours, ...change }, index) => ({
      ...change,
      at: hoursAgo(hours),
      id: String(log.length - index),
    })),
    keeps: kept.map((keep) => ({ ...keep, at: hoursAgo(58), by: JO })),
    machines: machines.map((machine, index) => ({
      at: hoursAgo(62 - index),
      by: JO,
      name: machine,
    })),
    things: items,
    waits: waits.map(waiting),
  } satisfies Rows;
};

const startOf = (dataset: Dataset) => {
  const shelf = shelfOf(dataset);
  const setups = firstSetups(dataset);

  return {
    ...shelf,
    sets: [
      ...shelf.sets.map((set) => {
        const first = setups.find(({ id }) => id === set.id);

        return first === undefined ? set : { ...set, setup: made(first) };
      }),
      ...setups.flatMap((first) =>
        shelf.sets.some(({ id }) => id === first.id)
          ? []
          : [
              {
                id: first.id,
                name: first.name,
                setup: made(first),
                versions: [],
              },
            ]
      ),
    ],
  } satisfies Shelved;
};

const shelves = new Map<Dataset, Shelved>(
  DATASETS.map((dataset) => [dataset, startOf(dataset)])
);

const NOTHING: Shelved = { machines: new Map(), sets: [] };

/** What the hub of `dataset` keeps now: its dotfiles and its setups. */
export const shelfIn = (dataset: Dataset) => shelves.get(dataset) ?? NOTHING;

export const putShelf = (dataset: Dataset, shelf: Shelved) => {
  shelves.set(dataset, shelf);
};

export const isSameName = (a: string, b: string) =>
  a.toLowerCase() === b.toLowerCase();

/**
 * The agents, skills and tools of a setup, which a machine gets with its files. What is "not here" on
 * `machine` is left out, and what is "only here" there is in.
 */
export const listsIn = (kept: Kept, machine: string | null = null) => {
  const { keeps, things } = rowsOf(kept);

  const own =
    machine === null
      ? []
      : keeps.filter((keep) => isSameName(keep.machine, machine));

  const isKept = (thing: ThingId, want: "has" | "not") =>
    own.some((keep) => keep.want === want && isSameThing(keep, thing));

  const listed = things.filter(({ state }) => state === "in");

  const given: readonly ThingId[] = [
    ...listed.filter((thing) => !isKept(thing, "not")),
    ...own.filter(
      (keep) =>
        keep.want === "has" && !listed.some((thing) => isSameThing(thing, keep))
    ),
  ];

  const idsOf = (kind: ThingKind) =>
    given.flatMap((thing) => (thing.kind === kind ? [thing.id] : []));

  return {
    agents: idsOf("agent"),
    skills: idsOf("skill"),
    tools: idsOf("tool"),
  } satisfies DotLists;
};
