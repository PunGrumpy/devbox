import type { BackupPlace } from "@/lib/backup-place";
import { followRun } from "@/lib/follow-run";
import type { requestLog } from "@/lib/install";
import { keptSettings, partsDone, stopOf } from "@/lib/memory-backups";
import type { SetupStop } from "@/lib/memory-backups";
import { requestTurnOn } from "@/lib/memory-ops";
import type { SealedTo } from "@/lib/memory-ops";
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
  | { readonly phase: "on" };

/** A machine to turn backups on for: where they go, or null for where they went before. */
export interface TurnOnAsked {
  readonly machine: SealedTo;
  readonly place: BackupPlace | null;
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

/**
 * What this page turns on, by machine, as a store React can follow. It goes on wherever in the hub
 * the person goes meanwhile, and holds how far each machine is, never what was sealed for it. It asks
 * a few machines at once, and reads each run less often the more there are. `forgetEnded` lets go of
 * every machine that is not still at it.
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

  const follow = (machine: string, run: string) => {
    put(machine, { run, parts: 0, phase: "going", trouble: null });

    const stop = followRun({
      onEnd: ({ code, log: { lines }, ok }) => {
        stops.delete(machine);
        put(
          machine,
          ok
            ? { phase: "on" }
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

  const send = async ({ machine, place }: TurnOnAsked) => {
    if (!turnings.has(machine.name)) {
      return;
    }

    const outcome = await hub.turnOn(machine, place);

    if (!turnings.has(machine.name)) {
      return;
    }

    if (outcome.ok) {
      follow(machine.name, outcome.value);
    } else if (outcome.signedOut) {
      signOut();
    } else {
      put(machine.name, { message: outcome.message, phase: "refused" });
    }
  };

  return {
    forgetEnded: () => {
      const left = [...turnings].filter(([, turning]) => isTurning(turning));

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
