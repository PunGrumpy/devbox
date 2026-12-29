import { notReady } from "@/lib/copy-setup";
import { copyingStore, isCopying } from "@/lib/copying";
import type { Copying } from "@/lib/copying";
import { machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { restartsBy } from "@/lib/setups-give";
import { give } from "@/lib/setups-giving";
import { manyNamed, restartWords } from "@/lib/setups-lines";
import { askedOf, getsOf } from "@/lib/setups-link";
import type { Gets } from "@/lib/setups-link";
import { namesIt } from "@/lib/setups-view";

import { isSameThing } from "../../../packages/machine/src/setup";
import type { Setup, Thing } from "../../../packages/machine/src/setup";

const NOBODY = { at: "", by: "" };

/**
 * `setup` with `things` in its list, for `standingsOf` to judge before the hub keeps it. A machine
 * that kept one of them for itself shares it then.
 */
export const withThings = (setup: Setup, things: readonly Thing[]) =>
  ({
    ...setup,
    keeps: setup.keeps.filter(
      (keep) => keep.want === "not" || !namesIt(things, keep)
    ),
    things: [
      ...setup.things.filter((item) => !namesIt(things, item)),
      ...things.map((thing) => ({
        ...thing,
        ...NOBODY,
        state: "in" as const,
      })),
    ],
  }) satisfies Setup;

/** The request that puts `things` in the list, and has a machine that kept one share it. */
export const adding = (setup: Setup, things: readonly Thing[]) => {
  const kept = setup.keeps.flatMap(({ id, kind, machine, want }) =>
    want === "has" && namesIt(things, { id, kind })
      ? [{ id, kind, machine, want: null }]
      : []
  );

  const add = things.map(askedOf);

  return kept.length === 0 ? { add } : { add, keep: kept };
};

/** A machine that lacks some of what a person adds. */
export interface Taker {
  /** Whether it takes them now, and not only once it is back or trusts this hub. */
  readonly isReady: boolean;
  readonly machine: string;
  readonly restarts: readonly string[];
  readonly things: readonly Thing[];
}

type Copyings = ReadonlyMap<string, Copying>;

const isReady = (machine: Machine, copyings: Copyings) => {
  const why = notReady(machine);

  return (
    why === null || (why === "busy" && isCopying(copyings.get(machine.name)))
  );
};

/** Whether each machine that lacks something takes it now, and what restarts there. */
export const takersAt = (
  gets: readonly Gets[],
  machines: readonly Machine[],
  copyings: Copyings = copyingStore.getCopyings()
) =>
  gets.flatMap(({ machine: name, things }) => {
    const machine = machineNamed(machines, name);

    return machine === null || things.length === 0
      ? []
      : [
          {
            things,
            isReady: isReady(machine, copyings),
            machine: machine.name,
            restarts: restartsBy(things, machine),
          } satisfies Taker,
        ];
  });

/** The machines of `setup` that lack some of `things`, and what each would get. */
export const takersOf = (
  setup: Setup,
  machines: readonly Machine[],
  things: readonly Thing[]
) =>
  takersAt(
    getsOf(setup, machines).map(({ machine, things: lacks }) => ({
      machine,
      things: lacks.filter((thing) =>
        things.some((each) => isSameThing(each, thing))
      ),
    })),
    machines
  );

/** Gives each of `takers` that is ready what it lacks. The person has read what restarts there. */
export const handOut = (takers: readonly Taker[]) => {
  for (const { isReady: takes, machine, restarts, things } of takers) {
    if (takes) {
      give({ machine, things, restart: restarts.length > 0 });
    }
  }
};

const verb = (count: number, one: string, many: string) =>
  count === 1 ? one : many;

/**
 * Who gets what a person adds and who does not yet, in sentences: `it` is what the sentences call it.
 */
export const takerWords = (takers: readonly Taker[], it: "it" | "them") => {
  const now = takers.filter((taker) => taker.isReady);
  const later = takers.filter((taker) => !taker.isReady);

  const named = (some: readonly Taker[]) =>
    manyNamed(some.map(({ machine }) => machine));

  return [
    now.length === 0
      ? null
      : `${named(now)} ${verb(now.length, "gets", "get")} ${it} now.`,
    later.length === 0
      ? null
      : `${named(later)} ${verb(later.length, "is", "are")} not ready, and ${verb(later.length, "lacks", "lack")} ${it} until you press Update there.`,
    restartWords(now),
  ]
    .filter((words) => words !== null)
    .join(" ");
};
