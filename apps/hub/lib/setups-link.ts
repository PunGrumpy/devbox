import { thingKey } from "@/lib/setups-view";

import {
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
} from "../../../packages/machine/src/setup";

/** What a person may say of a row otherwise than the page proposes, by the row's key. */
export type Answers = ReadonlyMap<string, LinkRow["to"]>;

/** One row of the page that links machines: a thing, where it is, and where it is to be. */
export interface Linking extends LinkRow {
  /** Whether a person can say otherwise. Two accounts with one id can never be on one machine. */
  readonly isFixed: boolean;
  readonly key: string;
}

/** The rows of linking the machines, where each of them has the first word and a person the last. */
export const linkingOf = (machines: readonly MachineHere[], answers: Answers) =>
  linkOf(machines).map((row) => {
    const key = `${thingKey(row.thing)} ${row.on.map(({ machine }) => machine).join(" ")}`;
    const isFixed = row.why === "another-account";

    return {
      ...row,
      isFixed,
      key,
      to: isFixed ? row.to : (answers.get(key) ?? row.to),
    } satisfies Linking;
  });

const NOBODY = { at: "", by: "" };

/** The setup that linking would make, for `standingsOf` to judge before the hub keeps it. */
export const setupBy = (
  rows: readonly LinkRow[],
  machines: readonly Pick<MachineHere, "name">[],
  into: Setup | null
) => {
  const { keeps, things } = linked(rows);

  return {
    files: null,
    id: into?.id ?? "",
    keeps: keeps.map((keep) => ({ ...keep, ...NOBODY })),
    machines: machines.map(({ name }) => ({ name, ...NOBODY })),
    name: into?.name ?? "",
    things: things.map((thing) => ({ ...thing, ...NOBODY, state: "in" })),
    waits: [],
  } satisfies Setup;
};

/** A thing as a request names it. The hub has its own words for all but an account. */
export const askedOf = ({ about, id, kind, name }: Thing) =>
  kind === "account" ? { about, id, kind, name } : { id, kind };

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
