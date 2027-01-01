import { notReady } from "@/lib/copy-setup";
import { copyingStore, copyingTo, isCopying } from "@/lib/copying";
import type { Copying } from "@/lib/copying";
import { machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { dayOf } from "@/lib/readout";
import { manyNamed, restartWords } from "@/lib/setups-lines";
import { askedOf } from "@/lib/setups-link";
import {
  calledOf,
  namesIt,
  naming,
  standsStill,
  thingsIn,
} from "@/lib/setups-view";
import { getNow } from "@/lib/store";

import {
  isSameThing,
  MAX_SETUP_MACHINES,
  restartsT3,
  SETUP_WAIT_MS,
  standingsOf,
} from "../../../packages/machine/src/setup";
import type {
  MachineStandings,
  Setup,
  Standing,
  Thing,
} from "../../../packages/machine/src/setup";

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

/** `setup` once `machines` share `thing` again, which each of them had left out. */
export const withBack = (
  setup: Setup,
  thing: Thing,
  machines: readonly string[]
) =>
  ({
    ...setup,
    keeps: setup.keeps.filter(
      (keep) =>
        !(
          isSameThing(keep, thing) &&
          machines.some((name) => name === keep.machine)
        )
    ),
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

/** What of `things` has T3 Code restart on `to`, by name, which ends the agent sessions open in it. */
export const restartsBy = (things: readonly Thing[], to: Machine) =>
  things.flatMap((thing) => (restartsT3(to, thing) ? [calledOf(thing)] : []));

/** What goes to one machine by a press. */
export interface Giving {
  readonly machine: string;
  /** Whether the page said that T3 Code restarts there, which ends the agent sessions open in it. */
  readonly restart: boolean;
  readonly things: readonly Thing[];
}

/** What a machine lacks and does not get by this press. */
export type Lacking = Omit<Giving, "restart">;

/** What the hub keeps for a machine by a press, until it is back or done with what it does now. */
export interface Waiting extends Lacking {
  readonly why: "busy" | "off";
}

/**
 * What the page says that a press does: which machines get something, what each gets, where T3 Code
 * restarts, and all of it in words. `tell` makes it in one reading, and `handOut` takes nothing else,
 * so a press never does more than a person read.
 */
export interface Told {
  /** What the hub does not give a machine later without one more press, or null where that is nothing. */
  readonly again: string | null;
  /** What ends by the press, for a person to say yes to, or null where nothing does. */
  readonly ends: string | null;
  /** The machines that take nothing from this hub now, and get none of it later by themselves. */
  readonly later: readonly Lacking[];
  readonly now: readonly Giving[];
  /** The machines that do not say whether they lack it, which get nothing. */
  readonly silent: readonly string[];
  /** Why the machine that was to be the first gets nothing, or null where one press gives it. */
  readonly stuck: string | null;
  /** The machines that can never have some of it as they are, and lack nothing else. */
  readonly unable: readonly string[];
  readonly waits: readonly Waiting[];
  /** Who gets it now, who later and who does not, with what ends, in sentences. */
  readonly words: string;
}

type Copyings = ReadonlyMap<string, Copying>;

const isOurs = (copying: Copying | undefined, machine: Machine) =>
  copying !== undefined &&
  (isCopying(copying) || copyingTo(copying, machine)?.phase === "done");

const T3 = { id: "t3", kind: "app" } as const;

const isRunning = ({ runs }: Machine) =>
  runs?.some(({ status }) => status === "running") === true;

const canHaveAccounts = (machine: Machine, things: readonly Thing[]) =>
  machine.t3 !== null ||
  machine.chosen?.apps.includes(T3.id) === true ||
  namesIt(things, T3) ||
  things.every(({ kind }) => kind !== "account");

type When = Waiting["why"] | "not-ready" | "now";

const whenOn = (
  machine: Machine,
  things: readonly Thing[],
  copyings: Copyings
) => {
  const why = notReady(machine);

  if (why === "offline") {
    return "off" satisfies When;
  }

  if (why === "busy" || isOurs(copyings.get(machine.name), machine)) {
    return "busy" satisfies When;
  }

  if (why !== null || !canHaveAccounts(machine, things)) {
    return "not-ready" satisfies When;
  }

  return (isRunning(machine) ? "busy" : "now") satisfies When;
};

const isMachine = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const verb = (count: number, one: string, many: string) =>
  count === 1 ? one : many;

const FEW_TOOLS = 3;

const allNamed = (names: readonly string[]) =>
  manyNamed(names, MAX_SETUP_MACHINES);

const nowWords = (names: readonly string[], it: string) =>
  names.length === 0
    ? null
    : `${allNamed(names)} ${verb(names.length, "gets", "get")} ${it} now.`;

const laterWords = (names: readonly string[], it: string) =>
  names.length === 0
    ? null
    : `${allNamed(names)} ${verb(names.length, "is", "are")} not ready, and ${verb(names.length, "lacks", "lack")} ${it} until you press Update there.`;

const offWords = (names: readonly string[], now: number) =>
  names.length === 0
    ? null
    : `${allNamed(names)} ${verb(names.length, "is", "are")} offline, and ${verb(names.length, "gets what it lacks when it is", "get what they lack when they are")} back, until ${dayOf(now + SETUP_WAIT_MS)}.`;

const busyWords = (names: readonly string[]) =>
  names.length === 0
    ? null
    : `${allNamed(names)} ${verb(names.length, "is", "are")} busy, and ${verb(names.length, "gets what it lacks once it is", "get what they lack once they are")} done.`;

const againWords = (waits: readonly Judged[]) => {
  const asking = waits.filter(({ restarts }) => restarts.length > 0);

  if (asking.length === 0) {
    return null;
  }

  const what = manyNamed(
    [...new Set(asking.flatMap(({ restarts }) => restarts))],
    FEW_TOOLS
  );

  const on = allNamed(asking.map(({ machine }) => machine));

  return `If T3 Code on ${on} has to restart for ${what}, that waits for one more press.`;
};

const othersWords = (count: number, it: string) => {
  const lack = count === 1 ? "one lacks" : `${count} lack`;

  return count === 0
    ? null
    : `The other ${lack} ${it} until you press Update there.`;
};

const silentWords = (names: readonly string[]) =>
  names.length === 0
    ? null
    : `${allNamed(names)} ${verb(names.length, "has", "have")} not said what ${verb(names.length, "it has", "they have")}, and ${verb(names.length, "gets", "get")} nothing now.`;

const oldWords = (
  all: readonly MachineStandings[],
  things: readonly Thing[]
) => {
  const old = all.flatMap(({ machine, standings }) => {
    const refused = standings.flatMap(({ stand, thing }) =>
      stand?.answer === "cannot" &&
      stand.why === "old-devbox" &&
      namesIt(things, thing)
        ? [calledOf(thing)]
        : []
    );

    return refused.length === 0 ? [] : [{ machine, refused }];
  });

  const names = old.map(({ machine }) => machine);
  const refused = [...new Set(old.flatMap((each) => each.refused))];

  return names.length === 0
    ? null
    : `${allNamed(names)} ${verb(names.length, "runs", "run")} an older devbox and ${verb(names.length, "lacks", "lack")} ${manyNamed(refused, FEW_TOOLS)} until devbox is updated there.`;
};

const NOBODY_LACKS = "Every machine that can have it has it already.";

const PICK_AGAIN = "Pick again which machine gets it first.";

const mayLack = ({ stand }: Standing) =>
  stand?.answer === "waits"
    ? standsStill(stand.wait)
    : stand === null ||
      stand.answer === "missing" ||
      stand.answer === "on-its-way";

const isLacked = (standing: Standing, { state }: Pick<Machine, "state">) => {
  const { stand } = standing;

  if (state !== "offline") {
    return stand !== null && stand.answer !== "on-its-way" && mayLack(standing);
  }

  return (
    mayLack(standing) &&
    !(stand?.answer === "waits" && stand.wait.state === "needs-restart")
  );
};

const mayRestart = (things: readonly Thing[]) =>
  things.flatMap((thing) =>
    thing.kind === "agent" || (thing.kind === "app" && thing.id === "board")
      ? [calledOf(thing)]
      : []
  );

interface Judged extends Lacking {
  readonly restarts: readonly string[];
  readonly when: When;
}

interface Asking {
  /** The one machine that gets it now, with the others to follow, or null for every one at once. */
  readonly first?: string | null;
  /** Whether the machine stopped before it would have restarted T3 Code, and waits for a yes. */
  readonly goesOn?: boolean;
  /** The only machines it is about. Absent for every one that shares the setup. */
  readonly on?: readonly string[];
  readonly now?: number;
  /** The only things it is about. Absent for the whole list. */
  readonly things?: readonly Thing[];
}

const stuckOn = (
  first: string,
  {
    judged,
    machines,
    setup,
    silent,
  }: {
    readonly judged: readonly Judged[];
    readonly machines: readonly Machine[];
    readonly setup: Setup;
    readonly silent: readonly string[];
  }
) => {
  if (!setup.machines.some(({ name }) => isMachine(name, first))) {
    return `${first} is not in ${setup.name} any more.`;
  }

  const machine = machineNamed(machines, first);

  if (machine === null) {
    return `${first} is not on this hub any more.`;
  }

  if (machine.state === "offline") {
    return `${first} is offline now.`;
  }

  if (silent.some((name) => isMachine(name, first))) {
    return `${first} has not said what it has.`;
  }

  return judged.some((each) => isMachine(each.machine, first))
    ? `${first} takes nothing now.`
    : `${first} lacks none of it.`;
};

const judgedOf = (
  { machine: name, standings }: MachineStandings,
  machines: readonly Machine[],
  isAsked: (thing: Thing) => boolean,
  copyings: Copyings
) => {
  const machine = machineNamed(machines, name);

  const lacks =
    machine === null
      ? []
      : standings.flatMap((standing) =>
          isLacked(standing, machine) && isAsked(standing.thing)
            ? [standing.thing]
            : []
        );

  return machine === null || lacks.length === 0
    ? []
    : [
        {
          machine: machine.name,
          restarts:
            machine.state === "offline"
              ? mayRestart(lacks)
              : restartsBy(lacks, machine),
          things: lacks,
          when: whenOn(machine, lacks, copyings),
        } satisfies Judged,
      ];
};

const endsWords = (now: readonly Judged[], goesOn: boolean) => {
  const names = now.map(({ machine }) => machine);

  return goesOn && names.length > 0
    ? `Going on restarts T3 Code on ${allNamed(names)}, which ends the agent sessions open in it.`
    : restartWords(now);
};

/** What the page says that a press would do now for the machines of `setup`, as `machines` report. */
export const tell = (
  setup: Setup,
  machines: readonly Machine[],
  {
    first = null,
    goesOn = false,
    now: at = getNow(),
    on,
    things = thingsIn(setup),
  }: Asking = {},
  copyings: Copyings = copyingStore.getCopyings()
) => {
  const all = standingsOf(setup, machines).filter(
    ({ machine }) => on?.some((name) => isMachine(name, machine)) !== false
  );

  const isAsked = naming(things);

  const judged = all.flatMap((each) =>
    judgedOf(each, machines, isAsked, copyings)
  );

  const others = all.flatMap(({ machine, standings }) =>
    judged.some((each) => isMachine(each.machine, machine))
      ? []
      : [
          {
            machine,
            stands: standings.flatMap(({ stand, thing }) =>
              isAsked(thing) ? [stand] : []
            ),
          },
        ]
  );

  const silent = others.flatMap(({ machine, stands }) =>
    stands.includes(null) ? [machine] : []
  );

  const isGiven = ({ machine }: Judged) =>
    first === null || isMachine(machine, first);

  const now = judged.filter((each) => each.when === "now" && isGiven(each));

  const waits = judged.flatMap((each) =>
    first === null && (each.when === "off" || each.when === "busy")
      ? [{ ...each, why: each.when }]
      : []
  );

  const isTold = new Set([...now, ...waits].map(({ machine }) => machine));
  const later = judged.filter(({ machine }) => !isTold.has(machine));

  const waitsFor = (why: Waiting["why"]) =>
    waits.flatMap((each) => (each.why === why ? [each.machine] : []));

  const stuck =
    first === null || now.length > 0
      ? null
      : `${stuckOn(first, { judged, machines, setup, silent })} ${PICK_AGAIN}`;

  const it = things.length === 1 ? "it" : "them";
  const ends = endsWords(now, goesOn);
  const again = againWords(waits);
  const lateNames = later.map(({ machine }) => machine);

  const words = [
    nowWords(
      now.map(({ machine }) => machine),
      it
    ),
    offWords(waitsFor("off"), at),
    busyWords(waitsFor("busy")),
    first === null ? laterWords(lateNames, it) : othersWords(later.length, it),
    silentWords(silent),
    oldWords(all, things),
    again,
    ends,
  ].filter((each) => each !== null);

  return {
    again,
    ends,
    silent,
    stuck,
    later: later.map(({ machine, things: lacks }) => ({
      machine,
      things: lacks,
    })),
    now: now.map(({ machine, restarts, things: lacks }) => ({
      machine,
      restart: goesOn || restarts.length > 0,
      things: lacks,
    })),
    unable: others.flatMap(({ machine, stands }) =>
      stands.some((stand) => stand?.answer === "cannot") ? [machine] : []
    ),
    waits: waits.map(({ machine, things: lacks, why }) => ({
      machine,
      why,
      things: lacks,
    })),
    words: stuck ?? (words.length === 0 ? NOBODY_LACKS : words.join(" ")),
  } satisfies Told;
};

/**
 * What of `givings` still goes, by `setup` as the hub keeps it by now and by what `machines` report.
 * It only takes away: a machine that left, a thing it has by now or that is no longer for it, and a
 * restart that nothing left in it needs. The hub looks at the machine itself before it sends anything,
 * so what nobody can tell just now goes on to it, since the machine lacked that when a person pressed.
 */
export const stillGoing = (
  givings: readonly Giving[],
  setup: Setup,
  machines: readonly Machine[]
) => {
  const all = standingsOf(setup, machines);

  return givings.flatMap((giving) => {
    const machine = machineNamed(machines, giving.machine);
    const own = all.find((each) => isMachine(each.machine, giving.machine));

    const things = (own?.standings ?? []).flatMap((standing) =>
      mayLack(standing) && namesIt(giving.things, standing.thing)
        ? [standing.thing]
        : []
    );

    if (machine === null || things.length === 0) {
      return [];
    }

    return [
      {
        machine: machine.name,
        restart:
          giving.restart &&
          (things.length === giving.things.length ||
            restartsBy(things, machine).length > 0),
        things,
      } satisfies Giving,
    ];
  });
};
