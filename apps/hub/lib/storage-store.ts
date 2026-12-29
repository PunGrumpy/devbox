import { newestRun } from "@/lib/activity";
import { followRun } from "@/lib/follow-run";
import type { requestLog } from "@/lib/install";
import { machineNamed } from "@/lib/machines";
import type { Machine, Snapshot, Storage } from "@/lib/machines";
import {
  backOf,
  chooseKinds,
  chooseLine,
  choicesAmong,
  choicesAnew,
  groupBack,
  groupsOf,
  isAnyTicked,
  isAnyWanted,
  namedIn,
  NO_CHOICES,
} from "@/lib/storage";
import type { Choices, Group, Line, WholeList } from "@/lib/storage";
import { requestClear, requestList, requestLook } from "@/lib/storage-ops";
import { markSignedOut, until } from "@/lib/store";

const REST_EACH_MS = 250;
const WATCH_TRIES = 180;

/** A machine's newest list, as far as the page has read it. */
export interface Book {
  readonly isReading: boolean;
  readonly lines: readonly Line[];
  readonly list: string;
  /** The line to read from next, or null once all of it is read. */
  readonly next: number | null;
  /** Why the rest could not be read, or null when nothing went wrong. */
  readonly trouble: string | null;
}

/** What a person pressed Clear for, as the page showed it then, and how full the disk was. */
export interface Asked {
  readonly back: number;
  readonly choices: Choices;
  readonly goes: Storage["goes"];
  /** What comes back of each group of it, or null where nobody can say. */
  readonly sizes: ReadonlyMap<Group["id"], number | null>;
  readonly used: number | null;
}

/** Which thing of a kind a machine is at. */
export interface Step {
  readonly at: number;
  readonly kind: string;
  readonly of: number;
}

/** How far a machine is with a clear. `asked` is null for one this page did not ask for. */
export type Clearing =
  | { readonly asked: Asked; readonly phase: "asking" }
  | {
      readonly asked: Asked | null;
      readonly phase: "going";
      readonly run: string;
      readonly step: Step | null;
      /** Why the page could not read how it goes just now, or null when it could. */
      readonly trouble: string | null;
      /** The kinds it is done with. */
      readonly went: readonly string[];
    }
  | {
      readonly asked: Asked | null;
      /** When this page saw it end, in ms. */
      readonly at: number;
      readonly ok: boolean;
      readonly phase: "ended";
      readonly run: string;
      /** The kinds its log said it was done with. */
      readonly went: readonly string[];
    }
  | { readonly message: string; readonly phase: "refused" };

/** What came of asking a machine to look again. */
export type Look =
  | { readonly phase: "asking" }
  | {
      /** When it had last looked, as it said when this page asked. */
      readonly before: string | null;
      readonly phase: "looking";
      readonly since: number;
    }
  | { readonly looked: string; readonly phase: "rested" }
  | { readonly message: string; readonly phase: "refused" };

/** What the page knows of one machine beside what the machine reports. */
export interface Standing {
  readonly book: Book | null;
  readonly choices: Choices;
  readonly clearing: Clearing | null;
  readonly look: Look | null;
  /** The last clear whose result a person put away by looking again. */
  readonly seen: string | null;
}

export type Standings = ReadonlyMap<string, Standing>;

const NONE: Standings = new Map();

export const NEW: Standing = {
  book: null,
  choices: NO_CHOICES,
  clearing: null,
  look: null,
  seen: null,
};

/** `standing` on the machine's newest list: one before it is let go, and what was chosen on it is kept. */
export const onList = (standing: Standing, list: string | null) =>
  (standing.book?.list ?? null) === list
    ? standing
    : ({
        ...standing,
        choices:
          standing.book === null
            ? standing.choices
            : choicesAnew(standing.choices),
        book:
          list === null
            ? null
            : { list, isReading: false, lines: [], next: 0, trouble: null },
      } satisfies Standing);

/** All of the list, or null while a part of it is not read. */
export const wholeOf = (book: Book | null) =>
  book?.next === null
    ? ({ lines: book.lines, list: book.list } satisfies WholeList)
    : null;

const clearRunning = (machine: Machine) => {
  const newest = newestRun(machine);

  return newest?.what === "clean" && newest.status === "running"
    ? newest.id
    : null;
};

/** Whether the machine is at a clear this page knows of, so that nothing asks it again. */
export const isClearing = (clearing: Clearing | null) =>
  clearing?.phase === "asking" || clearing?.phase === "going";

const STARTED =
  /^(?<y>\d{4})(?<mo>\d\d)(?<d>\d\d)T(?<h>\d\d)(?<mi>\d\d)(?<s>\d\d)(?<ms>\d{3})Z-.*$/u;

const startOf = (run: string) =>
  Date.parse(run.replace(STARTED, "$<y>-$<mo>-$<d>T$<h>:$<mi>:$<s>.$<ms>Z"));

/**
 * Whether a machine has said what `run` cleared, or a clear after it, whose result takes the place of
 * the one before. A run a hub asked for is named by when it started, and one a person typed on the
 * machine is not, so the end of the other is held against that start and not its name.
 */
export const hasTold = (last: Storage["last"] | undefined, run: string) =>
  last !== null &&
  last !== undefined &&
  (last.run === run || Date.parse(last.at) > startOf(run));

const STEP = /^clean: (?<kind>[a-z-]+) (?<at>\d+) of (?<of>\d+)$/u;
const WENT = /^clean: (?<kind>[a-z-]+) went \d+, stayed \d+$/u;

/** What a clear's log says of how far it is: the thing it is at, and the kinds it is done with. */
export const progressOf = (lines: readonly string[]) => {
  let step: Step | null = null;
  const went: string[] = [];

  for (const line of lines) {
    const [, kind, at, of] = STEP.exec(line) ?? [];
    const [, done] = WENT.exec(line) ?? [];

    if (kind !== undefined) {
      step = { kind, at: Number(at), of: Number(of) };
    } else if (done !== undefined) {
      step = null;
      went.push(done);
    }
  }

  return { step, went };
};

interface Hub {
  readonly clear: typeof requestClear;
  readonly list: typeof requestList;
  readonly look: typeof requestLook;
  readonly now?: () => number;
  readonly onSignedOut: () => void;
  readonly read?: typeof requestLog;
  readonly until: (
    shows: (snapshot: Snapshot) => boolean,
    tries?: number
  ) => Promise<boolean>;
}

type Shows = (machine: Machine) => boolean;

const unread = (name: string) =>
  `The list of ${name} could not be read, so nothing went. Try again.`;

const isNew = (name: string) =>
  `${name} has looked again since, so nothing went. Check what its new list says, then clear.`;

/**
 * What a person chose on Storage, the lists it read, and the looks and clears it asked for, by machine,
 * as a store React can follow. All of it goes on wherever in the hub the person goes meanwhile. A
 * press is sent once: one for a part of a list that is not all read reads the rest first, and one
 * for a list the machine has replaced is told so and not sent again.
 *
 * `join` follows a clear that runs already, asked for before a reload or by another page. `read` reads
 * what is not read yet of the machine's newest list. `settle` takes in what a machine reports: it
 * reads its new list where it has to find on it what was chosen on an older one, and ends a clear
 * whose log cannot be read once the machine says what went.
 */
export const createStorageStore = (hub: Hub) => {
  const listeners = new Set<() => void>();
  const stops = new Map<string, () => void>();
  const denied = new Set<string>();
  const reads = new Map<string, Promise<void>>();
  const waits = new Map<string, Shows>();
  const now = hub.now ?? Date.now;
  let standings = NONE;
  let isWatching = false;

  const set = (next: Standings) => {
    standings = next;

    for (const listener of listeners) {
      listener();
    }
  };

  const at = (name: string) => standings.get(name) ?? NEW;

  const put = (name: string, part: Partial<Standing>) => {
    set(new Map([...standings, [name, { ...at(name), ...part }]]));
  };

  const signOut = () => {
    for (const stop of stops.values()) {
      stop();
    }

    stops.clear();
    denied.clear();
    waits.clear();
    set(NONE);
    hub.onSignedOut();
  };

  const watch = async () => {
    if (isWatching) {
      return;
    }

    isWatching = true;

    await hub.until(({ machines }) => {
      for (const [name, shows] of waits) {
        const machine = machineNamed(machines, name);

        if (machine === null || shows(machine)) {
          waits.delete(name);
        }
      }

      return waits.size === 0;
    }, WATCH_TRIES);

    waits.clear();
    isWatching = false;
  };

  const waitFor = (name: string, shows: Shows) => {
    waits.set(name, shows);
    void watch();
  };

  const readRest = async (name: string, book: Book) => {
    const { lines, list, next } = book;

    if (next === null) {
      return;
    }

    const outcome = await hub.list(name, next);
    const standing = at(name);

    if (standing.book?.list !== list) {
      return;
    }

    if (!outcome.ok) {
      if (outcome.signedOut) {
        signOut();
      } else {
        put(name, {
          book: { ...book, isReading: false, trouble: outcome.message },
        });
      }

      return;
    }

    const { value } = outcome;

    if (value.list !== list) {
      put(name, {
        book: {
          ...book,
          isReading: false,
          trouble: `${name} has looked again since. Its new list is on its way.`,
        },
      });
      waitFor(name, ({ storage }) => storage?.list !== list);

      return;
    }

    const isEnd = value.next === null || value.next <= next;

    const further = {
      list,
      isReading: !isEnd,
      lines: [...lines, ...value.lines],
      next: isEnd ? null : value.next,
      trouble: null,
    } satisfies Book;

    put(name, {
      book: further,
      choices: choicesAmong(standing.choices, value.lines, wholeOf(further)),
    });

    await readRest(name, further);
  };

  const read = async ({ name, storage }: Machine) => {
    const standing = onList(at(name), storage?.list ?? null);
    const { book } = standing;

    if (book === null || book.next === null) {
      return;
    }

    const place = `${name}\n${book.list}`;
    let reading = reads.get(place);

    if (reading === undefined) {
      const opened = { ...book, isReading: true, trouble: null };

      put(name, { ...standing, book: opened });
      reading = readRest(name, opened).finally(() => {
        reads.delete(place);
      });
      reads.set(place, reading);
    }

    await reading;
  };

  const refuse = (name: string, message: string) => {
    put(name, { clearing: { message, phase: "refused" } });
  };

  const follow = (name: string, run: string, asked: Asked | null) => {
    put(name, {
      clearing: {
        asked,
        run,
        phase: "going",
        step: null,
        trouble: null,
        went: [],
      },
    });

    const stop = followRun({
      machine: name,
      onDenied: () => {
        denied.add(run);
        stops.delete(name);
        put(name, { clearing: null });
      },
      onEnd: ({ log, ok }) => {
        const { went } = progressOf(log.lines);

        stops.delete(name);
        put(name, {
          clearing: { asked, ok, run, went, at: now(), phase: "ended" },
        });
        waitFor(name, ({ storage }) => hasTold(storage?.last, run));
      },
      onRead: ({ lines, trouble }) => {
        put(name, {
          clearing: {
            asked,
            run,
            trouble,
            ...progressOf(lines),
            phase: "going",
          },
        });
      },
      onSignedOut: signOut,
      read: hub.read,
      restMs: () => stops.size * REST_EACH_MS,
      run,
    });

    stops.set(name, stop);
  };

  const send = async (machine: Machine, list: string, asked: Asked) => {
    const { name } = machine;
    let named = namedIn(asked.goes, at(name).choices, wholeOf(at(name).book));

    if (named === null) {
      await read(machine);

      const { book, choices } = at(name);

      if (book?.list !== list) {
        refuse(name, isNew(name));

        return;
      }

      named = namedIn(asked.goes, choices, wholeOf(book));
    }

    if (at(name).clearing?.phase !== "asking") {
      return;
    }

    if (named === null) {
      refuse(name, at(name).book?.trouble ?? unread(name));

      return;
    }

    if (named.length === 0) {
      put(name, { clearing: null });

      return;
    }

    const outcome = await hub.clear(name, { list, lines: named });

    if (at(name).clearing?.phase !== "asking") {
      return;
    }

    if (!outcome.ok) {
      if (outcome.signedOut) {
        signOut();
      } else {
        refuse(name, outcome.message);
        void hub.until(() => true);
      }
    } else if (outcome.value.isOld) {
      refuse(name, outcome.value.message);
      waitFor(name, ({ storage }) => storage?.list !== list);
    } else {
      follow(name, outcome.value.run, asked);
    }
  };

  const clear = (machine: Machine) => {
    const { name, storage } = machine;
    const list = storage?.list ?? null;

    if (storage === undefined || list === null) {
      return;
    }

    const standing = onList(at(name), list);
    const { book, choices, clearing } = standing;

    if (isClearing(clearing) || !isAnyTicked(storage.goes, choices)) {
      return;
    }

    const whole = wholeOf(book);

    const asked = {
      choices,
      back: backOf(storage, choices, whole),
      goes: storage.goes,
      sizes: new Map(
        groupsOf(storage.goes).map((group) => [
          group.id,
          groupBack(storage, group, choices, whole),
        ])
      ),
      used: machine.vitals?.disk.used ?? null,
    } satisfies Asked;

    put(name, {
      ...standing,
      look: null,
      clearing: { asked, phase: "asking" },
    });
    void send(machine, list, asked);
  };

  const look = async ({ name, storage }: Machine) => {
    const { clearing, look: before } = at(name);

    if (before?.phase === "asking" || isClearing(clearing)) {
      return;
    }

    put(name, {
      clearing: null,
      look: { phase: "asking" },
      seen: storage?.last?.run ?? null,
    });

    const outcome = await hub.look(name);

    if (at(name).look?.phase !== "asking") {
      return;
    }

    if (!outcome.ok) {
      if (outcome.signedOut) {
        signOut();
      } else {
        put(name, { look: { message: outcome.message, phase: "refused" } });
        void hub.until(() => true);
      }

      return;
    }

    const { looked } = outcome.value;

    if (looked !== null) {
      put(name, { look: { looked, phase: "rested" } });

      return;
    }

    const last = storage?.at ?? null;

    put(name, { look: { before: last, phase: "looking", since: now() } });
    waitFor(name, (machine) => (machine.storage?.at ?? null) !== last);
  };

  const choosing = (
    { name, storage }: Machine,
    chosen: (standing: Standing) => Choices
  ) => {
    const standing = onList(at(name), storage?.list ?? null);

    if (!isClearing(standing.clearing)) {
      put(name, {
        ...standing,
        choices: chosen(standing),
        clearing:
          standing.clearing?.phase === "refused" ? null : standing.clearing,
      });
    }
  };

  return {
    clear: (machines: readonly Machine[]) => {
      for (const machine of machines) {
        clear(machine);
      }
    },
    getStandings: () => standings,
    join: (machine: Machine) => {
      const run = clearRunning(machine);
      const { clearing } = at(machine.name);
      const isKnown = clearing?.phase === "ended" && clearing.run === run;

      if (
        run !== null &&
        !(denied.has(run) || isKnown || isClearing(clearing))
      ) {
        follow(machine.name, run, null);
      }
    },
    look: (machines: readonly Machine[]) => {
      for (const machine of machines) {
        void look(machine);
      }
    },
    read: (machine: Machine) => {
      void read(machine);
    },
    settle: (machine: Machine) => {
      const { name, storage } = machine;
      const { clearing } = at(name);
      const list = storage?.list ?? null;

      if (
        clearing?.phase === "going" &&
        clearing.trouble !== null &&
        hasTold(storage?.last, clearing.run)
      ) {
        const { asked, run, went } = clearing;

        stops.get(name)?.();
        stops.delete(name);
        put(name, {
          clearing: { asked, run, went, at: now(), ok: true, phase: "ended" },
        });
      }

      if (list !== null && isAnyWanted(onList(at(name), list).choices)) {
        void read(machine);
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    tickKinds: (machine: Machine, kinds: readonly string[], isOn: boolean) => {
      choosing(machine, ({ choices }) => chooseKinds(choices, kinds, isOn));
    },
    tickLine: (machine: Machine, line: Line, isOn: boolean) => {
      choosing(machine, ({ book, choices }) =>
        chooseLine(choices, line, isOn, wholeOf(book))
      );
    },
  };
};

export const storageStore = createStorageStore({
  clear: requestClear,
  list: requestList,
  look: requestLook,
  onSignedOut: markSignedOut,
  until,
});

export const getServerStandings = () => NONE;
