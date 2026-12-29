import { signOutCommand } from "@/lib/copy-ask";
import { countWords } from "@/lib/host";
import { machineNamed } from "@/lib/machines";
import type { Account, Machine } from "@/lib/machines";
import { manyNamed } from "@/lib/setups-lines";
import { accountIn, viewOf } from "@/lib/setups-view";
import type { Place } from "@/lib/setups-view";

import type { Setup, Thing } from "../../../packages/machine/src/setup";

/** An account of the setup on one machine, where somebody has to sign in, or did since the page opened. */
export interface WalkStop {
  readonly account: Account;
  readonly isDone: boolean;
  readonly key: string;
  readonly machine: Machine;
  readonly thing: Thing;
}

/** An account that somebody signed in to as another one than on the machine `as` names. */
export interface Mistaken {
  readonly as: string | null;
  /** What signs it out on its machine, or null where the page does not know. */
  readonly command: string | null;
  readonly key: string;
  readonly machine: string;
  readonly thing: Thing;
}

type IsSeen = (machine: string, account: string) => boolean;

interface Walked {
  /** The machines that do not answer, where an account waits for a sign-in. */
  readonly away: readonly string[];
  readonly mistaken: readonly Mistaken[];
  readonly stops: readonly WalkStop[];
}

const keyAt = (machine: string, { id }: Thing) => `${machine}/${id}`;

const isOther = ({ stand }: Place) =>
  stand?.answer === "cannot" && stand.why === "another-account";

/**
 * Every sign-in of a setup, by account and then by machine, so a browser that is signed in once
 * serves each machine in turn. `first` names the machine whose own come before the rest. A stop in
 * `seen` stays once somebody is signed in, so nothing moves under a person who works down the list.
 * A machine that does not answer has none, since nobody can sign in there now.
 */
export const walkOf = (
  setup: Setup,
  machines: readonly Machine[],
  {
    first,
    isSeen,
    seen,
  }: {
    readonly first: string | null;
    readonly isSeen: IsSeen;
    readonly seen: ReadonlySet<string>;
  }
) => {
  const rows = viewOf(setup, machines, isSeen).rows.filter(
    ({ thing }) => thing.kind === "account"
  );

  const isFirst = (machine: string) =>
    machine.toLowerCase() === first?.toLowerCase();

  const stops = rows.map(({ places, thing }) => {
    const here = places.flatMap(({ machine: name, stand }) => {
      const machine = machineNamed(machines, name);
      const account = accountIn(machine?.accounts, thing);
      const key = keyAt(name, thing);
      const isDone = stand?.answer === "has";
      const isStop = stand?.answer === "sign-in" || (isDone && seen.has(key));

      if (machine === null || account === undefined || !isStop) {
        return [];
      }

      return machine.state === "offline"
        ? []
        : [{ account, isDone, key, machine, thing } satisfies WalkStop];
    });

    return here.toSorted(
      (a, b) =>
        Number(isFirst(b.machine.name)) - Number(isFirst(a.machine.name))
    );
  });

  const away = rows.flatMap(({ places }) =>
    places.flatMap(({ machine, stand }) =>
      stand?.answer === "sign-in" &&
      machineNamed(machines, machine)?.state === "offline"
        ? [machine]
        : []
    )
  );

  const isOnFirst = (list: readonly WalkStop[]) =>
    list.some(({ machine }) => isFirst(machine.name));

  return {
    away: [...new Set(away)],
    mistaken: rows.flatMap(({ places, thing }) => {
      const right = places.find(({ stand }) => stand?.answer === "has");

      return places.flatMap((place) => {
        const { machine: name } = place;

        if (!isOther(place)) {
          return [];
        }

        const account = accountIn(
          machineNamed(machines, name)?.accounts,
          thing
        );

        return [
          {
            as: right?.machine ?? null,
            command: account === undefined ? null : signOutCommand(account),
            key: keyAt(name, thing),
            machine: name,
            thing,
          } satisfies Mistaken,
        ];
      });
    }),
    stops: [
      ...stops.filter(isOnFirst),
      ...stops.filter((list) => !isOnFirst(list)),
    ].flat(),
  } satisfies Walked;
};

/** What the walk says under its title: how many are left, or why there is none to sign in to. */
export const leftWords = ({ away, mistaken, stops }: Walked) => {
  const left = stops.filter(({ isDone }) => !isDone).length;

  if (left > 0) {
    return `${left} of ${stops.length} left`;
  }

  if (away.length > 0) {
    return `The rest waits until ${manyNamed(away)} ${away.length === 1 ? "is" : "are"} back.`;
  }

  if (mistaken.length > 0) {
    return `${countWords(mistaken.length, "account")} to sign out of first`;
  }

  return stops.length === 0
    ? "No account waits for a sign-in."
    : `${countWords(stops.length, "account")} on ${manyNamed([...new Set(stops.map(({ machine }) => machine.name))])}`;
};

/**
 * The stop to go to after `from`, or the first one: the next that nobody is signed in to, those a
 * person skipped after all others, or null when none is left.
 */
export const nextStop = (
  stops: readonly WalkStop[],
  from: string | null,
  skipped: ReadonlySet<string>
) => {
  const at = stops.findIndex(({ key }) => key === from) + 1;

  const left = [...stops.slice(at), ...stops.slice(0, at)].filter(
    ({ isDone, key }) => !isDone && key !== from
  );

  return (
    left.find(({ key }) => !skipped.has(key)) ??
    left[0] ??
    stops.find(({ isDone, key }) => !isDone && key === from) ??
    null
  );
};

/** The stops of one account, one after the other. */
export interface WalkAccount {
  readonly stops: readonly WalkStop[];
  readonly thing: Thing;
}

export const byAccount = (stops: readonly WalkStop[]) => {
  const accounts = new Map<string, WalkStop[]>();

  for (const stop of stops) {
    const { id } = stop.thing;

    accounts.set(id, [...(accounts.get(id) ?? []), stop]);
  }

  return [...accounts.values()].flatMap((list) => {
    const [first] = list;

    return first === undefined
      ? []
      : [{ stops: list, thing: first.thing } satisfies WalkAccount];
  });
};

/** What stands at the end of an account's row in the walk. */
export const walkWords = (
  { stops }: WalkAccount,
  skipped: ReadonlySet<string>
) => {
  const done = stops.filter(({ isDone }) => isDone).length;
  const [first] = stops;

  if (done === stops.length) {
    return "Signed in";
  }

  if (stops.length > 1) {
    return `${done} of ${stops.length} machines`;
  }

  if (first === undefined) {
    return "";
  }

  return skipped.has(first.key) ? "Skipped" : first.machine.name;
};
