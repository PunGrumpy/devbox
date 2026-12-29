import { notReady } from "@/lib/copy-setup";
import type { Machine } from "@/lib/machines";
import { getsOf, joining } from "@/lib/setups-link";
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
}

/** What each machine would get and bring by `next`, a setup that some joined and the hub does not keep yet. */
export const joinedIn = (next: Setup, machines: readonly Machine[]) => {
  const { found } = viewOf(next, machines);

  return new Map(
    getsOf(next, machines).map(({ machine, things }) => [
      machine,
      {
        brings: found.flatMap((row) =>
          row.machine === machine ? [row.thing] : []
        ),
        gets: things,
      } satisfies Joined,
    ])
  );
};

/** What a second machine gets and brings, in a sentence. */
export const joinedWords = (name: string, { brings, gets }: Joined) => {
  const said = [
    gets.length === 0 ? null : `would get ${kindWords(gets)}`,
    brings.length === 0
      ? null
      : `has ${kindWords(brings)} that ${brings.length === 1 ? "is" : "are"} not in this setup`,
  ].filter((part) => part !== null);

  if (said.length === 0) {
    return `${name} has the same already.`;
  }

  return `${name} ${said.join(", and ")}.`;
};
