import { accountDriverOf } from "@/lib/copy-ask";
import type { SetupMachine } from "@/lib/setups-lists";

import { whyStopped } from "../../../packages/machine/src/run-tail";
import {
  accountOf,
  isSameThing,
  MAX_SETUP_WAITS,
  restartsT3,
  SETUP_WAIT_MS,
  standingsOf,
} from "../../../packages/machine/src/setup";
import type {
  GiveAnswer,
  GiveAsked,
  Setup,
  SetupWait,
  Stand,
  ThingId,
  ThingKind,
} from "../../../packages/machine/src/setup";
import { isSameName } from "./shelves";

/** What a machine is sent, as `POST /api/machines/<name>/copy` has it. */
export interface CopyLists {
  readonly accounts: readonly {
    readonly color?: string | undefined;
    readonly driver: string;
    readonly id: string;
    readonly name: string;
  }[];
  readonly agents: readonly string[];
  readonly apps: readonly string[];
  readonly restart: boolean;
  readonly skills: readonly string[];
  readonly tools: readonly string[];
}

/** The machines a fake hub lists, and how it has one take a copy. */
export interface Fleet {
  /** Sends a machine a copy, and gives its run, or what it said instead of taking it. */
  readonly copy: (
    name: string,
    lists: CopyLists
  ) => Promise<{ readonly run: string } | { readonly why: string }>;
  readonly machines: () => readonly SetupMachine[];
}

/** A row of what waits, with the run of the request that went to the machine last, or null. */
export interface FakeWait extends SetupWait {
  readonly run: string | null;
}

const nothingWaits = (setup: Setup) => ({ ...setup, waits: [] });

const standsOn = (
  setup: Setup,
  name: string,
  machines: readonly SetupMachine[]
) => {
  const standings =
    standingsOf(nothingWaits(setup), machines).find(({ machine }) =>
      isSameName(machine, name)
    )?.standings ?? [];

  return (thing: ThingId) =>
    standings.find((each) => isSameThing(each.thing, thing))?.stand;
};

const mayLack = (stand: Stand | null | undefined) =>
  stand === null ||
  stand?.answer === "missing" ||
  stand?.answer === "on-its-way";

const listsOf = (
  setup: Setup,
  things: readonly ThingId[],
  restart: boolean
) => {
  const items = setup.things.filter((item) =>
    things.some((thing) => isSameThing(item, thing))
  );

  const ids = (kind: ThingKind) =>
    items.flatMap((item) => (item.kind === kind ? [item.id] : []));

  return {
    restart,
    accounts: items.flatMap(({ about, id, kind, name }) => {
      const account = accountOf(id);
      const driver = accountDriverOf(account.driver);

      return kind !== "account" || driver === null
        ? []
        : [
            {
              driver,
              name,
              id: account.id,
              color: about ?? undefined,
            },
          ];
    }),
    agents: ids("agent"),
    apps: ids("app"),
    skills: ids("skill"),
    tools: ids("tool"),
  } satisfies CopyLists;
};

const isBusy = ({ runs, settingUp }: SetupMachine) =>
  settingUp === true ||
  runs?.some(({ status }) => status === "running") === true;

interface Look {
  readonly fleet: Fleet;
  readonly restart: boolean;
  readonly setup: Setup;
}

const tried = (wait: FakeWait, trouble: string | null) =>
  ({
    ...wait,
    trouble,
    run: null,
    state: wait.tries > 0 ? "stopped" : "waits",
    tries: wait.tries + 1,
  }) satisfies FakeWait;

const looked = async (wait: FakeWait, { fleet, restart, setup }: Look) => {
  const machines = fleet.machines();
  const machine = machines.find(({ name }) => isSameName(name, wait.machine));

  if (machine === undefined || machine.state === "offline") {
    return wait;
  }

  const standOf = standsOn(setup, machine.name, machines);
  const left = wait.things.filter((thing) => mayLack(standOf(thing)));

  if (left.length === 0) {
    return null;
  }

  if (isBusy(machine) || machine.spoke !== "trusted") {
    return { ...wait, things: left } satisfies FakeWait;
  }

  const ran = machine.runs?.find(({ id }) => id === wait.run);

  if (wait.run !== null && left.length === wait.things.length) {
    return ran === undefined ? wait : tried(wait, whyStopped(ran.tail ?? []));
  }

  const goes = left.filter(
    (thing) =>
      standOf(thing)?.answer === "missing" &&
      (restart || !restartsT3(machine, thing))
  );

  if (goes.length === 0) {
    return {
      ...wait,
      run: null,
      state: "needs-restart",
      things: left,
    } satisfies FakeWait;
  }

  const said = await fleet.copy(machine.name, listsOf(setup, goes, restart));

  return (
    "run" in said
      ? { ...wait, run: said.run, state: "going", things: left }
      : tried({ ...wait, things: left }, said.why)
  ) satisfies FakeWait;
};

const isMoving = ({ state }: FakeWait) =>
  state === "waits" || state === "going";

const oneAtATime = async (
  [wait, ...rest]: readonly FakeWait[],
  look: Look
): Promise<readonly FakeWait[]> => {
  if (wait === undefined) {
    return [];
  }

  const next = isMoving(wait) ? await looked(wait, look) : wait;

  return next?.state === "going"
    ? [next, ...rest]
    : [...(next === null ? [] : [next]), ...(await oneAtATime(rest, look))];
};

const lookedOn = async (waits: readonly FakeWait[], look: Look) => {
  const going = waits.find(({ state }) => state === "going");

  if (going === undefined) {
    return await oneAtATime(waits, look);
  }

  const next = await looked(going, look);
  const after = waits.flatMap((wait) => (wait === going ? (next ?? []) : wait));

  return next?.state === "going" ? after : await oneAtATime(after, look);
};

/**
 * What still waits of a setup, once the hub looked at each machine as a report has it do. A machine
 * has one request at a time, and the oldest press that can go comes first.
 */
export const lookedAt = async (
  waits: readonly FakeWait[],
  setup: Setup,
  fleet: Fleet
) => {
  const all = await Promise.all(
    [
      ...Map.groupBy(waits, ({ machine }) => machine.toLowerCase()).values(),
    ].map(async (own) => await lookedOn(own, { fleet, setup, restart: false }))
  );

  return all.flat();
};

const takesNothing = ({ name, spoke, state }: SetupMachine) =>
  state !== "offline" && spoke === "untrusted"
    ? `${name} does not trust this hub's key, so it takes nothing from it.`
    : null;

const TOO_MANY = `${MAX_SETUP_WAITS} presses wait for it already. Take one back first.`;

/** Keeps what somebody pressed for, and gives each machine that is on what it lacks. */
export const gave = async (
  asked: GiveAsked,
  before: readonly FakeWait[],
  { by, fleet, setup }: { by: string; fleet: Fleet; setup: Setup }
) => {
  const machines = fleet.machines();

  const refusalFor = (name: string) => {
    const machine = machines.find((each) => isSameName(each.name, name));

    if (!setup.machines.some((each) => isSameName(each.name, name))) {
      return `${name} does not share this setup.`;
    }

    const why = machine === undefined ? null : takesNothing(machine);

    if (why !== null) {
      return why;
    }

    const waiting = before.filter((wait) => isSameName(wait.machine, name));
    const standOf = standsOn(setup, name, machines);

    if (!asked.things.some((thing) => mayLack(standOf(thing)))) {
      return `${name} lacks none of it.`;
    }

    return waiting.length >= MAX_SETUP_WAITS ? TOO_MANY : null;
  };

  const refused = asked.machines.flatMap((machine) => {
    const why = refusalFor(machine);

    return why === null ? [] : [{ machine, why }];
  });

  const at = Date.now();

  const named = asked.machines.filter(
    (name) => !refused.some(({ machine }) => machine === name)
  );

  const rows = await Promise.all(
    named.map(async (name) => {
      const machine =
        setup.machines.find((each) => isSameName(each.name, name))?.name ??
        name;

      const standOf = standsOn(setup, name, machines);

      const row = {
        by,
        machine,
        at: new Date(at).toISOString(),
        id: crypto.randomUUID().replaceAll("-", "").slice(-12),
        run: null,
        state: "waits",
        things: asked.things.filter((thing) => mayLack(standOf(thing))),
        tries: 0,
        trouble: null,
        until: new Date(at + SETUP_WAIT_MS).toISOString(),
      } satisfies FakeWait;

      const isAtOne = before.some(
        ({ machine: other, state }) =>
          isSameName(other, name) && state === "going"
      );

      return {
        first: row,
        next: isAtOne
          ? row
          : await looked(row, { fleet, setup, restart: asked.restart }),
      };
    })
  );

  const kept = before.flatMap((wait) => {
    const isNamed = rows.some(({ first }) =>
      isSameName(first.machine, wait.machine)
    );

    const left = isNamed
      ? wait.things.filter(
          (thing) => !asked.things.some((each) => isSameThing(each, thing))
        )
      : wait.things;

    return left.length === 0 ? [] : [{ ...wait, things: left }];
  });

  return {
    answer: {
      refused,
      started: rows.flatMap(({ first: { machine }, next }) =>
        next === null || next.run === null ? [] : [{ machine, run: next.run }]
      ),
      waits: rows.flatMap(({ first: { id, machine }, next }) =>
        next !== null && next.run !== null ? [] : [{ machine, wait: id }]
      ),
    } satisfies GiveAnswer,
    waits: [...kept, ...rows.flatMap(({ next }) => next ?? [])],
  };
};
