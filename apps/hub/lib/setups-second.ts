import { notReady } from "@/lib/copy-setup";
import type { Machine } from "@/lib/machines";
import { joining } from "@/lib/setups-link";
import { tell } from "@/lib/setups-takers";
import type { Told, Waiting } from "@/lib/setups-takers";
import { kindWords, setupOf, viewOf } from "@/lib/setups-view";

import type { Setup, Thing } from "../../../packages/machine/src/setup";

/** The machines of the hub that share no setup, the ones that take things now first. */
export const freeOf = (
  machines: readonly Machine[],
  setups: readonly Setup[]
) => {
  const free = machines.filter(({ name }) => setupOf(setups, name) === null);

  return [
    ...free.filter((machine) => notReady(machine) === null),
    ...free.filter((machine) => notReady(machine) !== null),
  ];
};

/** `setup` with every one of `joined` in it, and the request that says so. */
export const joiningAll = (
  setup: Setup,
  joined: readonly Machine[],
  machines: readonly Machine[]
) => {
  let next = setup;
  const keep = [];

  for (const machine of joined) {
    const step = joining(next, machine, machines);

    next = step.setup;
    keep.push(...step.edit.keep);
  }

  return {
    edit: { join: joined.map(({ name }) => name), keep },
    setup: next,
  };
};

/** What a machine gets once it joins a setup, and what it has besides, which stays there alone. */
export interface Joined {
  readonly brings: readonly Thing[];
  readonly gets: readonly Thing[];
  /** Whether it takes nothing now, and gets that by a press of its own later. */
  readonly isLate: boolean;
  /** Whether it has not said what it has, so that nobody can tell what it lacks. */
  readonly isSilent: boolean;
  /** Whether it can never have some of it as it is. */
  readonly isUnable: boolean;
  /** Why it gets that later by itself, or null where it does not. */
  readonly waits: Waiting["why"] | null;
}

/**
 * What each machine would get and bring by `next`, a setup that some joined and the hub does not keep
 * yet. `told` is what the page says of the press that has them join.
 */
export const joinedIn = (
  next: Setup,
  machines: readonly Machine[],
  told: Told = tell(next, machines)
) => {
  const { found } = viewOf(next, machines);

  const lacks = new Map(
    [...told.now, ...told.waits, ...told.later].map(({ machine, things }) => [
      machine,
      things,
    ])
  );

  const isLate = new Set(told.later.map(({ machine }) => machine));
  const waits = new Map(told.waits.map(({ machine, why }) => [machine, why]));
  const isSilent = new Set(told.silent);
  const isUnable = new Set(told.unable);

  return new Map(
    next.machines.map(({ name }) => [
      name,
      {
        brings: found.flatMap((row) =>
          row.machine === name ? [row.thing] : []
        ),
        gets: lacks.get(name) ?? [],
        isLate: isLate.has(name),
        isSilent: isSilent.has(name),
        isUnable: isUnable.has(name),
        waits: waits.get(name) ?? null,
      } satisfies Joined,
    ])
  );
};

/** What a second machine gets and brings, in a sentence. */
export const joinedWords = (
  name: string,
  { brings, gets, isLate, isSilent, isUnable, waits }: Joined
) => {
  if (isSilent) {
    return `${name} has not said what it has.`;
  }

  if (waits === "off") {
    return `${name} is offline, and would get what it lacks when it is back.`;
  }

  const said = [
    gets.length === 0 ? null : `would get ${kindWords(gets)}`,
    brings.length === 0
      ? null
      : `has ${kindWords(brings)} that ${brings.length === 1 ? "is" : "are"} not in this setup`,
  ].filter((part) => part !== null);

  if (said.length > 0) {
    const when = waits === null ? "" : " It is busy, and gets that after.";

    return `${name} ${said.join(", and ")}.${isLate ? " It takes nothing now." : when}`;
  }

  return isUnable
    ? `${name} has all of it that it can.`
    : `${name} has the same already.`;
};
