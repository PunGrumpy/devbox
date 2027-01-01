import { notReady } from "@/lib/copy-setup";
import { lastSeen } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { manyNamed } from "@/lib/setups-lines";
import { askedBy, askedOf, linkingOf, setupBy } from "@/lib/setups-link";
import type { Answers, Linking } from "@/lib/setups-link";
import { freeOf } from "@/lib/setups-second";
import { tell } from "@/lib/setups-takers";
import type { Told } from "@/lib/setups-takers";
import {
  calledOf,
  cannotWords,
  kindWords,
  rowPlaces,
  setupOf,
  thingKey,
  viewOf,
} from "@/lib/setups-view";

import {
  accountOf,
  MAX_SETUP_SKILLS,
} from "../../../packages/machine/src/setup";
import type {
  Setup,
  SetupAsked,
  SetupEdit,
} from "../../../packages/machine/src/setup";

/** Some rows of the page that links machines, under what they have in common. */
export interface LinkGroup {
  readonly key: string;
  readonly rows: readonly Linking[];
  readonly title: string;
}

const SHOWN = ["account", "skill", "agent", "app", "tool"] as const;

const byShown = (a: Linking, b: Linking) =>
  SHOWN.indexOf(a.thing.kind) - SHOWN.indexOf(b.thing.kind);

const groupsOf = (
  rows: readonly Linking[],
  crowd: readonly Linking[],
  picked: readonly Machine[],
  into: Setup | null
) => {
  const plain = rows.filter(({ isFixed, why }) => why === null && !isFixed);

  return [
    ...picked.map(({ name }) => ({
      key: `only ${name}`,
      rows: plain.filter(
        ({ on }) => on.length === 1 && on[0]?.machine === name
      ),
      title: `Only on ${name}`,
    })),
    {
      key: "some",
      rows: plain.filter(
        ({ on }) => on.length > 1 && on.length < picked.length
      ),
      title: "On some",
    },
    {
      key: "crowd",
      rows: crowd,
      title:
        picked.length === 1
          ? `Skills on ${picked[0]?.name}`
          : "Skills on all of them",
    },
    {
      key: "maybe",
      rows: rows.filter(({ why }) => why === "same-name"),
      title: "One account, or two by one name?",
    },
    {
      key: "another",
      rows: rows.filter(({ why }) => why === "another-account"),
      title: "Not the same account",
    },
    {
      key: "another-skill",
      rows: rows.filter(({ why }) => why === "another-skill"),
      title: "Not the same skill",
    },
    {
      key: "listed",
      rows: rows.filter(({ isFixed, why }) => why === null && isFixed),
      title: `In ${into?.name} already`,
    },
  ].flatMap(({ rows: own, ...group }) =>
    own.length === 0
      ? []
      : [{ ...group, rows: own.toSorted(byShown) } satisfies LinkGroup]
  );
};

const twinWords = (row: Linking, rows: readonly Linking[]) => {
  if (row.thing.kind !== "account") {
    return null;
  }

  const { driver } = accountOf(row.thing.id);
  const called = calledOf(row.thing);

  const twin = rows.find(
    ({ key, thing }) =>
      key !== row.key &&
      thing.kind === "account" &&
      accountOf(thing.id).driver === driver &&
      calledOf(thing) === called
  );

  return twin === undefined
    ? null
    : `another ${called} on ${rowPlaces(twin.on.map(({ machine }) => machine))}`;
};

const nameList = (row: Linking) => row.on.map(({ machine }) => machine);

/** What linking `picked` makes, by what a person said of each row. */
export interface Linked {
  /** What every one of them has already. */
  readonly alike: readonly Linking[];
  /** The setup as it would be, for the same judging as the one the hub keeps. */
  readonly draft: Setup;
  readonly groups: readonly LinkGroup[];
  /** Why some machine can never have a thing as it is, by the key of the thing. */
  readonly cannot: ReadonlyMap<string, string>;
  readonly rows: readonly Linking[];
  /** What the press gives the machines. */
  readonly told: Told;
  /** Why the hub would refuse it, or null. */
  readonly tooMany: string | null;
}

const isSkill = ({ thing }: Linking) => thing.kind === "skill";

const tooManyWords = (rows: readonly Linking[]) => {
  const over =
    rows.filter((row) => isSkill(row) && row.to === "all").length -
    MAX_SETUP_SKILLS;

  return over > 0
    ? `A setup holds ${MAX_SETUP_SKILLS} skills at most. Untick ${over} or more.`
    : null;
};

export const linkedOf = (
  picked: readonly Machine[],
  answers: Answers,
  into: Setup | null
) => {
  const rows = linkingOf(picked, answers, into);

  const alike = rows.filter(
    ({ on, why }) =>
      why === null && on.length > 0 && on.length === picked.length
  );

  const isCrowded =
    rows.filter((row) => isSkill(row) && row.why === null).length >
    MAX_SETUP_SKILLS;

  const crowd = alike.filter(
    (row) => isCrowded && isSkill(row) && !row.isFixed
  );

  const isAlike = new Set(alike);
  const isCrowd = new Set(crowd);
  const draft = setupBy(rows, picked, into);

  return {
    draft,
    rows,
    alike: alike.filter((row) => !isCrowd.has(row)).toSorted(byShown),
    groups: groupsOf(
      rows.filter((row) => !isAlike.has(row)),
      crowd,
      picked,
      into
    ),
    cannot: new Map(
      viewOf(draft, picked).rows.flatMap((row) => {
        const why = cannotWords(row);

        return why === null ? [] : [[row.key, why] as const];
      })
    ),
    told: tell(draft, picked),
    tooMany: tooManyWords(rows),
  } satisfies Linked;
};

/** What a row says at its end: where its thing stays, or cannot be, or which machines have it. */
export const linkWords = (row: Linking, { cannot, rows }: Linked) => {
  if (row.to === "there") {
    return row.on.length === 1
      ? `stays on ${rowPlaces(nameList(row))} alone`
      : `stays on ${rowPlaces(nameList(row))}`;
  }

  const places =
    row.on.length > (row.isFixed ? 0 : 1)
      ? `on ${rowPlaces(nameList(row))}`
      : null;

  return cannot.get(thingKey(row.thing)) ?? twinWords(row, rows) ?? places;
};

/** The request that keeps a new setup. */
export const makingOf = ({ draft, rows }: Linked, name: string) =>
  ({
    name,
    keeps: askedBy(rows).keeps,
    machines: draft.machines.map((machine) => machine.name),
    things: draft.things.map(askedOf),
  }) satisfies SetupAsked;

/** The request that has the machines share a setup that no machine shares now. */
export const fillingOf = ({ draft, rows }: Linked) => {
  const { keeps, things } = askedBy(rows);

  return {
    add: things.map(askedOf),
    join: draft.machines.map((machine) => machine.name),
    keep: keeps,
  } satisfies SetupEdit;
};

/** What a machine gets by the press in words, or why it gets nothing. */
export const getsWords = (
  { name }: Pick<Machine, "name">,
  { told }: Pick<Linked, "told">
) => {
  const now = told.now.find(({ machine }) => machine === name);

  if (now !== undefined) {
    return `Gets ${kindWords(now.things)}`;
  }

  const waits = told.waits.find(({ machine }) => machine === name);

  if (waits !== undefined) {
    return waits.why === "off"
      ? "Gets what it lacks when it is back"
      : `Gets ${kindWords(waits.things)} once it is done with something else`;
  }

  const later = told.later.find(({ machine }) => machine === name);

  if (later !== undefined) {
    return `Lacks ${kindWords(later.things)}. It takes nothing now`;
  }

  if (told.silent.includes(name)) {
    return "Has not said what it has";
  }

  return told.unable.includes(name)
    ? "Gets nothing. It has all it can"
    : "Gets nothing. It has it all";
};

/** What a machine says of itself where a person picks which ones share a setup. */
export const chipWords = (
  machine: Machine,
  setups: readonly Setup[],
  now: number
) => {
  const shared = setupOf(setups, machine.name);

  if (shared !== null) {
    return `In ${shared.name}`;
  }

  if (machine.state === "offline") {
    const seen = lastSeen(machine, now);

    return seen === null ? "Offline" : `Seen ${seen}`;
  }

  const count = machine.accounts?.length ?? 0;

  if (count === 0) {
    return "No accounts";
  }

  return `${count} ${count === 1 ? "account" : "accounts"}`;
};

/**
 * The machines that the page proposes to link: those that a person named, and else each one that is
 * free, takes things now and has T3 Code, since a server without it seldom wants anybody's accounts.
 */
export const proposedOf = (
  machines: readonly Machine[],
  setups: readonly Setup[],
  named: readonly string[]
) => {
  const free = freeOf(machines, setups);

  const asked = free.filter(({ name }) =>
    named.some((each) => each.toLowerCase() === name.toLowerCase())
  );

  if (asked.length > 0) {
    return asked.map(({ name }) => name);
  }

  const fit = free.filter(
    (machine) => notReady(machine) === null && machine.t3 !== null
  );

  return (fit.length === 0 ? free.slice(0, 1) : fit).map(({ name }) => name);
};

/** What the button that keeps the setup says. */
export const shareWords = (picked: readonly Machine[]) => {
  const [first] = picked;

  if (first === undefined) {
    return "Pick a machine first";
  }

  return picked.length === 1
    ? `Make it from ${first.name}`
    : `Share on ${picked.length} machines`;
};

/** Which machines share a setup from now on, as the page says it once they do. */
export const sharedWords = (picked: readonly Machine[]) =>
  `${manyNamed(picked.map(({ name }) => name))} ${picked.length === 1 ? "has" : "share"} it now`;
