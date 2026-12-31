import { notReady } from "@/lib/copy-setup";
import { copyingStore, copyingTo, isCopying } from "@/lib/copying";
import type { Copying } from "@/lib/copying";
import { machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { restartsBy } from "@/lib/setups-give";
import { manyNamed, restartWords } from "@/lib/setups-lines";
import { askedOf } from "@/lib/setups-link";
import {
  calledOf,
  namesIt,
  naming,
  thingKey,
  thingsIn,
} from "@/lib/setups-view";

import {
  isSameThing,
  MAX_SETUP_MACHINES,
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

/** What goes to one machine by a press. */
export interface Giving {
  readonly machine: string;
  /** Whether the page said that T3 Code restarts there, which ends the agent sessions open in it. */
  readonly restart: boolean;
  readonly things: readonly Thing[];
}

/** What a machine lacks and does not get by this press. */
export type Lacking = Omit<Giving, "restart">;

/**
 * What the page says that a press does: which machines get something, what each gets, where T3 Code
 * restarts, and all of it in words. `tell` makes it in one reading, and `handOut` takes nothing else,
 * so a press never does more than a person read.
 */
export interface Told {
  /** What ends by the press, for a person to say yes to, or null where nothing does. */
  readonly ends: string | null;
  readonly later: readonly Lacking[];
  readonly now: readonly Giving[];
  /** The machines that do not say whether they lack it, which get nothing. */
  readonly silent: readonly string[];
  /** Why the machine that was to be the first gets nothing, or null where one press gives it. */
  readonly stuck: string | null;
  /** The machines that can never have some of it as they are, and lack nothing else. */
  readonly unable: readonly string[];
  /** Who gets it now and who does not, with what ends, in sentences. */
  readonly words: string;
}

type Copyings = ReadonlyMap<string, Copying>;

const isOurs = (copying: Copying | undefined, machine: Machine) =>
  copying !== undefined &&
  (isCopying(copying) || copyingTo(copying, machine)?.phase === "done");

const T3 = { id: "t3", kind: "app" } as const;

const takesNow = (
  machine: Machine,
  things: readonly Thing[],
  copyings: Copyings
) => {
  const why = notReady(machine);

  if (
    why !== null &&
    !(why === "busy" && isOurs(copyings.get(machine.name), machine))
  ) {
    return false;
  }

  return (
    machine.t3 !== null ||
    machine.chosen?.apps.includes(T3.id) === true ||
    namesIt(things, T3) ||
    things.every(({ kind }) => kind !== "account")
  );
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

const mayLack = ({ stand, thing }: Standing) =>
  stand === null
    ? thing.kind === "skill"
    : stand.answer === "missing" || stand.answer === "on-its-way";

interface Judged extends Lacking {
  readonly isReady: boolean;
  readonly restarts: readonly string[];
}

interface Asking {
  /** The one machine that gets it now, with the others to follow, or null for every one at once. */
  readonly first?: string | null;
  /** Whether the machine stopped before it would have restarted T3 Code, and waits for a yes. */
  readonly goesOn?: boolean;
  /** The only machines it is about. Absent for every one that shares the setup. */
  readonly on?: readonly string[];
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

  const lacks = standings.flatMap(({ stand, thing }) =>
    stand?.answer === "missing" && isAsked(thing) ? [thing] : []
  );

  return machine === null || lacks.length === 0
    ? []
    : [
        {
          isReady: takesNow(machine, lacks, copyings),
          machine: machine.name,
          restarts: restartsBy(lacks, machine),
          things: lacks,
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
  { first = null, goesOn = false, on, things = thingsIn(setup) }: Asking = {},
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

  const now = judged.filter(
    ({ isReady, machine }) =>
      isReady && (first === null || isMachine(machine, first))
  );

  const isNow = new Set(now);
  const later = judged.filter((each) => !isNow.has(each));

  const stuck =
    first === null || now.length > 0
      ? null
      : `${stuckOn(first, { judged, machines, setup, silent })} ${PICK_AGAIN}`;

  const it = things.length === 1 ? "it" : "them";
  const ends = endsWords(now, goesOn);
  const lateNames = later.map(({ machine }) => machine);

  const words = [
    nowWords(
      now.map(({ machine }) => machine),
      it
    ),
    first === null ? laterWords(lateNames, it) : othersWords(later.length, it),
    silentWords(silent),
    oldWords(all, things),
    ends,
  ].filter((each) => each !== null);

  return {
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
    words: stuck ?? (words.length === 0 ? NOBODY_LACKS : words.join(" ")),
  } satisfies Told;
};

const NOTHING: ReadonlySet<string> = new Set();

/**
 * What of `givings` still goes, by `setup` as the hub keeps it by now and by what `machines` report.
 * It only takes away: a machine that left or is not ready, a thing it has by now or that is no longer
 * for it, and a restart that nothing left in it needs. A skill goes on where nobody can tell the
 * folder just now, as when the page left or the hub reads the new list, since the machine lacked it
 * when a person pressed. `brought` holds the keys of what the machine
 * just took, which it may not have reported yet.
 */
export const stillGoing = (
  givings: readonly Giving[],
  setup: Setup,
  machines: readonly Machine[],
  copyings: Copyings,
  brought = NOTHING
) => {
  const all = standingsOf(setup, machines);

  return givings.flatMap((giving) => {
    const machine = machineNamed(machines, giving.machine);

    const own = all.find((each) => isMachine(each.machine, giving.machine));

    const things = (own?.standings ?? []).flatMap((standing) => {
      const { thing } = standing;

      return mayLack(standing) &&
        namesIt(giving.things, thing) &&
        !brought.has(thingKey(thing))
        ? [thing]
        : [];
    });

    if (
      machine === null ||
      things.length === 0 ||
      !takesNow(machine, things, copyings)
    ) {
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
