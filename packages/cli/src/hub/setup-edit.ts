import {
  accountOf,
  isSameThing,
  MAX_SETUP_ACCOUNTS,
  MAX_SETUP_KEEPS,
  MAX_SETUP_MACHINES,
  MAX_SETUP_SKILLS,
} from "@devbox/machine/setup.ts";
import type {
  KeepAsked,
  Setup,
  SetupEdit,
  Thing,
  ThingId,
} from "@devbox/machine/setup.ts";
import { Result } from "effect";

/** Why a hub keeps no more of what single machines have for themselves. */
export const TOO_MANY_KEEPS = `A setup keeps ${MAX_SETUP_KEEPS} things for single machines at most.`;

/** What a setup holds that an edit changes. */
export type Held = Pick<Setup, "keeps" | "machines" | "name" | "things">;

/** An edit whose things have the names and colours they are kept by. */
export type NamedEdit = Omit<SetupEdit, "add"> & {
  readonly add?: readonly Thing[];
};

/** What an edit changes in a setup, without what was so already. */
export type Did = Required<Omit<NamedEdit, "name">> & {
  readonly name: string | undefined;
};

type Kept = Did["keep"][number];

const isMachine = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const isKeepOf = (a: Omit<KeepAsked, "want">, b: Omit<KeepAsked, "want">) =>
  isMachine(a.machine, b.machine) && isSameThing(a, b);

const lastOf = <T>(all: readonly T[], isSame: (a: T, b: T) => boolean) =>
  all.filter(
    (each, i) => !all.slice(i + 1).some((other) => isSame(each, other))
  );

const isLike = (a: Thing, b: Thing) => a.name === b.name && a.about === b.about;

const sharedId = (things: readonly ThingId[]) => {
  const ids = things.flatMap(({ id, kind }) =>
    kind === "account" ? [accountOf(id).id] : []
  );

  return ids.find((id, i) =>
    ids.slice(0, i).some((other) => isMachine(id, other))
  );
};

const howMany = (things: readonly ThingId[], kind: ThingId["kind"]) =>
  things.filter((thing) => thing.kind === kind).length;

const tooMuch = (
  { add, join, keep }: Pick<Did, "add" | "join" | "keep">,
  things: readonly ThingId[],
  machines: number,
  keeps: number
) => {
  if (add.length > 0 && howMany(things, "account") > MAX_SETUP_ACCOUNTS) {
    return `A setup holds ${MAX_SETUP_ACCOUNTS} accounts at most.`;
  }

  if (add.length > 0 && howMany(things, "skill") > MAX_SETUP_SKILLS) {
    return `A setup holds ${MAX_SETUP_SKILLS} skills at most.`;
  }

  if (join.length > 0 && machines > MAX_SETUP_MACHINES) {
    return `${MAX_SETUP_MACHINES} machines share a setup at most.`;
  }

  return keep.length > 0 && keeps > MAX_SETUP_KEEPS ? TOO_MANY_KEEPS : null;
};

const thingsChanged = (held: Held, { add = [], drop = [] }: NamedEdit) => {
  const listed = held.things.filter(({ state }) => state === "in");

  const added = lastOf(add, isSameThing).filter(
    (thing) =>
      !listed.some((each) => isSameThing(each, thing) && isLike(each, thing))
  );

  const dropped = lastOf(drop, isSameThing).filter((thing) =>
    listed.some((each) => isSameThing(each, thing))
  );

  const stays = listed.filter(
    (each) => ![...added, ...dropped].some((other) => isSameThing(each, other))
  );

  return { added, dropped, things: [...stays, ...added] };
};

const keepsChanged = (held: Held, { keep = [] }: NamedEdit) => {
  const wanted = (kept: Kept) =>
    held.keeps.find((each) => isKeepOf(each, kept))?.want ?? null;

  const kept = lastOf(keep, isKeepOf).filter(
    (each) => each.want !== wanted(each)
  );

  const count =
    held.keeps.filter((each) => !kept.some((other) => isKeepOf(each, other)))
      .length + kept.filter(({ want }) => want !== null).length;

  return { count, kept };
};

/**
 * What `edit` changes in `held`, or why the hub changes nothing. Both hold when two owners change two
 * things at once, since an edit names what goes in and out and never the whole list.
 * `elsewhere` gives the name of the other setup a machine is in.
 */
export const didOf = (
  held: Held,
  edit: NamedEdit,
  elsewhere: (machine: string) => string | undefined
) => {
  const { added, dropped, things } = thingsChanged(held, edit);
  const { count, kept } = keepsChanged(held, edit);

  const has = (name: string) =>
    held.machines.some((machine) => isMachine(machine.name, name));

  const join = lastOf(edit.join ?? [], isMachine).filter((name) => !has(name));
  const leave = lastOf(edit.leave ?? [], isMachine).filter(has);

  const machines = [
    ...held.machines
      .map(({ name }) => name)
      .filter((name) => !leave.some((gone) => isMachine(gone, name))),
    ...join,
  ];

  const taken = join.find((name) => elsewhere(name) !== undefined);

  if (taken !== undefined) {
    return Result.fail(
      `${taken} shares ${elsewhere(taken)} already. Take it out of there first.`
    );
  }

  const stranger = kept.find(
    ({ machine, want }) =>
      want !== null && !machines.some((name) => isMachine(name, machine))
  );

  if (stranger !== undefined) {
    return Result.fail(`${stranger.machine} does not share this setup.`);
  }

  const twice = added.length === 0 ? undefined : sharedId(things);

  if (twice !== undefined) {
    return Result.fail(
      `Two accounts cannot both have the id ${twice}. T3 Code keeps one of each.`
    );
  }

  const did = {
    join,
    leave,
    add: added,
    drop: dropped,
    keep: kept,
    name: edit.name === held.name ? undefined : edit.name,
  } satisfies Did;

  const why = tooMuch(did, things, machines.length, count);

  return why === null ? Result.succeed<Did>(did) : Result.fail(why);
};

export const isNothing = ({ add, drop, join, keep, leave, name }: Did) =>
  name === undefined &&
  [add, drop, join, keep, leave].every((list) => list.length === 0);
