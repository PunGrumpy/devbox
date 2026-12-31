import type { Clock } from "effect";
import { Duration, Effect } from "effect";

interface Sleeper {
  readonly at: number;
  readonly ms: number;
  readonly wake: () => void;
}

/**
 * A machine's two clocks: one that only counts up, which every wait runs on, and the one people
 * set, which `set` puts that many ms ahead of where it started. `pass` moves both on, and has
 * `settle` run after each moment something woke in. `asleep` counts the waits that have not ended,
 * and `waits` says how long each was asked to be, the shortest first.
 */
export const makeClocks = (start: number) => {
  let steady = 0;
  let ahead = start;
  let sleeping: readonly Sleeper[] = [];

  const wall = () => steady + ahead;
  const wallNanos = () => BigInt(wall()) * 1_000_000n;
  const steadyNanos = () => BigInt(steady) * 1_000_000n;

  const at = (ms: number, wake: () => void) => {
    const sleeper: Sleeper = { ms, wake, at: steady + ms };
    const after = sleeping.findIndex((each) => each.at > sleeper.at);

    sleeping = sleeping.toSpliced(
      after === -1 ? sleeping.length : after,
      0,
      sleeper
    );

    return () => {
      sleeping = sleeping.filter((each) => each !== sleeper);
    };
  };

  const clock = {
    currentTimeMillisUnsafe: wall,
    currentTimeMillis: Effect.sync(wall),
    currentTimeNanosUnsafe: wallNanos,
    currentTimeNanos: Effect.sync(wallNanos),
    monotonicTimeNanosUnsafe: steadyNanos,
    monotonicTimeNanos: Effect.sync(steadyNanos),
    sleep: (duration) => {
      const ms = Duration.toMillis(duration);

      return ms > 0
        ? Effect.callback<null>((resume) => {
            const forget = at(ms, () => {
              resume(Effect.succeed(null));
            });

            return Effect.sync(forget);
          }).pipe(Effect.asVoid)
        : Effect.yieldNow;
    },
  } satisfies Clock.Clock;

  return {
    at,
    clock,
    wall,
    steady: () => steady,
    asleep: () => sleeping.length,
    waits: () => sleeping.map((each) => each.ms).toSorted((a, b) => a - b),
    set: (ms: number) => {
      ahead = start + ms;
    },
    pass: async (ms: number, settle: () => Promise<void>) => {
      const until = steady + ms;

      const wakeNext: () => Promise<void> = async () => {
        const next = sleeping[0]?.at;

        if (next === undefined || next > until) {
          steady = until;

          return;
        }

        steady = next;
        const awake = sleeping.filter(({ at: due }) => due <= next);
        sleeping = sleeping.filter(({ at: due }) => due > next);

        for (const { wake } of awake) {
          wake();
        }

        await settle();
        await wakeNext();
      };

      await wakeNext();
      await settle();
    },
  };
};
