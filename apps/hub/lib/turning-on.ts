import type { BackupPlace } from "@/lib/backup-place";
import { followRun } from "@/lib/follow-run";
import type { requestLog } from "@/lib/install";
import type { Machine } from "@/lib/machines";
import {
  firstBackup,
  keptSettings,
  lostWords,
  partsDone,
  SETUP_PARTS,
  STOP_WORDS,
  stopOf,
} from "@/lib/memory-backups";
import type { SetupStop } from "@/lib/memory-backups";
import { requestTurnOn } from "@/lib/memory-ops";
import type { SealedTo } from "@/lib/memory-ops";
import { whyText } from "@/lib/projects";
import { markSignedOut, refreshAfterChange } from "@/lib/store";

/** How far a machine is with turning its backups on, since this page asked. */
export type Turning =
  | { readonly phase: "asking" }
  | {
      readonly parts: number;
      readonly phase: "going";
      readonly run: string;
      /** Why the page could not read how it goes just now, or null when it could. */
      readonly trouble: string | null;
    }
  | { readonly message: string; readonly phase: "refused" }
  | {
      /** Whether the machine kept the settings, so that trying again needs none sent. */
      readonly kept: boolean;
      readonly parts: number;
      readonly phase: "stopped";
      readonly run: string;
      readonly stop: SetupStop | null;
    }
  | {
      readonly phase: "on";
      /** When the last backup before this ended, which tells the first one after it, or null. */
      readonly was: string | null;
    };

/** A machine to turn backups on for: where they go, or null for where they went before. */
export interface TurnOnAsked {
  readonly machine: SealedTo;
  readonly place: BackupPlace | null;
  readonly was: string | null;
}

interface Hub {
  readonly onSignedOut: () => void;
  readonly read?: typeof requestLog;
  readonly refresh: () => void;
  readonly turnOn: typeof requestTurnOn;
}

type Turnings = ReadonlyMap<string, Turning>;

const NONE: Turnings = new Map();

const LANES = 6;

const REST_EACH_MS = 250;

/** Whether a machine is still at it, so that nothing asks it again. */
export const isTurning = (turning: Turning | undefined) =>
  turning?.phase === "asking" || turning?.phase === "going";

interface Trouble {
  readonly next: string;
  readonly why: string;
}

interface TurningShown {
  readonly done: number;
  readonly run: string | null;
  readonly said: string;
  readonly trouble: Trouble | null;
}

const FIRST = SETUP_PARTS.length - 1;

const doingAt = (part: number) => (SETUP_PARTS[part] ?? SETUP_PARTS[3]).doing;

const shownOn = (machine: Machine, was: string | null) => {
  const first = firstBackup(machine, was);

  if (first.phase === "failed") {
    return {
      done: FIRST,
      run: null,
      said: "First backup failed",
      trouble: {
        next: "Backups are on, and the next one comes tonight.",
        why: first.why === null ? "It did not say why." : whyText(first.why),
      },
    } satisfies TurningShown;
  }

  if (first.phase === "going") {
    return {
      done: FIRST,
      run: null,
      said: doingAt(FIRST),
      trouble: null,
    } satisfies TurningShown;
  }

  return {
    done: SETUP_PARTS.length,
    run: null,
    said: first.size === null ? "Backed up" : `Backed up, ${first.size}`,
    trouble: null,
  } satisfies TurningShown;
};

/**
 * What a machine's row says of how its backups are being turned on: how many of `SETUP_PARTS` are
 * `done`, and the `run` whose log says more, or null where there is none.
 */
export const turningShown = (turning: Turning, machine: Machine) => {
  switch (turning.phase) {
    case "asking": {
      return {
        done: 0,
        run: null,
        said: "Asking it",
        trouble: null,
      } satisfies TurningShown;
    }

    case "going": {
      const { parts, run } = turning;

      return {
        run,
        done: parts,
        said: doingAt(parts),
        trouble: null,
      } satisfies TurningShown;
    }

    case "refused": {
      return {
        done: 0,
        run: null,
        said: "Not turned on",
        trouble: { next: "", why: turning.message },
      } satisfies TurningShown;
    }

    case "stopped": {
      const { parts, run, stop } = turning;
      const words = stop === null ? lostWords : STOP_WORDS[stop];

      return {
        run,
        done: stop === "not-started" ? FIRST : parts,
        said: stop === "not-started" ? "On, with no backup yet" : "Stopped",
        trouble: words(machine.name),
      } satisfies TurningShown;
    }

    case "on": {
      return shownOn(machine, turning.was);
    }

    default: {
      return turning satisfies never;
    }
  }
};

/**
 * What this page turns on, by machine, as a store React can follow. It goes on wherever in the hub
 * the person goes meanwhile, and holds how far each machine is, never what was sealed for it. It asks
 * a few machines at once, and reads each run less often the more there are. `forgetDone` lets go of
 * every machine whose backups are on, and keeps why each other one stopped.
 */
export const createTurningOn = (hub: Hub) => {
  const listeners = new Set<() => void>();
  const stops = new Map<string, () => void>();
  let turnings = NONE;

  const set = (next: Turnings) => {
    turnings = next;

    for (const listener of listeners) {
      listener();
    }
  };

  const put = (name: string, turning: Turning) => {
    set(new Map([...turnings, [name, turning]]));
  };

  const signOut = () => {
    for (const stop of stops.values()) {
      stop();
    }

    stops.clear();
    set(NONE);
    hub.onSignedOut();
  };

  const follow = (machine: string, run: string, was: string | null) => {
    put(machine, { run, parts: 0, phase: "going", trouble: null });

    const stop = followRun({
      onDenied: () => {
        stops.delete(machine);
        set(new Map([...turnings].filter(([name]) => name !== machine)));
        hub.refresh();
      },
      onEnd: ({ code, log: { lines }, ok }) => {
        stops.delete(machine);
        put(
          machine,
          ok
            ? { phase: "on", was }
            : {
                run,
                kept: keptSettings(lines),
                parts: partsDone(lines),
                phase: "stopped",
                stop: stopOf(code),
              }
        );
        hub.refresh();
      },
      onRead: ({ lines, trouble }) => {
        put(machine, { run, trouble, parts: partsDone(lines), phase: "going" });
      },
      onSignedOut: signOut,
      read: hub.read,
      restMs: () => stops.size * REST_EACH_MS,
      machine,
      run,
    });

    stops.set(machine, stop);
  };

  const send = async ({ machine, place, was }: TurnOnAsked) => {
    if (!turnings.has(machine.name)) {
      return;
    }

    const outcome = await hub.turnOn(machine, place);

    if (!turnings.has(machine.name)) {
      return;
    }

    if (outcome.ok) {
      follow(machine.name, outcome.value, was);
    } else if (outcome.signedOut) {
      signOut();
    } else {
      put(machine.name, { message: outcome.message, phase: "refused" });
    }
  };

  return {
    forgetDone: () => {
      const left = [...turnings].filter(([, { phase }]) => phase !== "on");

      if (left.length !== turnings.size) {
        set(new Map(left));
      }
    },
    getTurnings: () => turnings,
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    turnOn: (asked: readonly TurnOnAsked[]) => {
      const waiting = asked.filter(
        ({ machine }) => !isTurning(turnings.get(machine.name))
      );

      set(
        new Map([
          ...turnings,
          ...waiting.map(
            ({ machine }) => [machine.name, { phase: "asking" }] as const
          ),
        ])
      );

      const lane = async () => {
        const next = waiting.shift();

        if (next !== undefined) {
          await send(next);
          await lane();
        }
      };

      for (let count = 0; count < LANES; count += 1) {
        void lane();
      }
    },
  };
};

export const turningOnStore = createTurningOn({
  onSignedOut: markSignedOut,
  refresh: () => {
    void refreshAfterChange();
  },
  turnOn: requestTurnOn,
});

export const getServerTurnings = () => NONE;
