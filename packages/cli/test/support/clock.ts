import type { Clock } from "effect";
import { Duration, Effect } from "effect";

import { poll } from "./run.ts";

interface Sleeper {
  readonly due: number;
  readonly wake: () => void;
}

const TRIES = 5000;

/**
 * A clock at `from` that stands still until a test moves it, so a program can wait an hour, or a
 * computer can sleep through a night, in no time. `skip` moves it by some milliseconds and wakes what
 * was due by then, and `pass` waits after that until the program sleeps again, for some seconds at most.
 * `asleepFor` waits, for two seconds at most, until something sleeps for exactly `ms` from now: how
 * long a program takes to get there depends on this computer, and a clock that moves before that wakes
 * nobody. `setTo` sets the time a person reads, as a person does, and no wait gets longer or shorter. `steady` gives
 * the time that one does not change.
 */
export const clockAt = (from: number) => {
  let now = from;
  let ahead = 0;
  const sleeping = new Set<Sleeper>();

  const clock: Clock.Clock = {
    currentTimeMillisUnsafe: () => now + ahead,
    currentTimeMillis: Effect.sync(() => now + ahead),
    currentTimeNanosUnsafe: () => BigInt(now + ahead) * 1_000_000n,
    currentTimeNanos: Effect.sync(() => BigInt(now + ahead) * 1_000_000n),
    monotonicTimeNanosUnsafe: () => BigInt(now) * 1_000_000n,
    monotonicTimeNanos: Effect.sync(() => BigInt(now) * 1_000_000n),
    sleep: (duration) =>
      Effect.callback((resume) => {
        const sleeper: Sleeper = {
          due: now + Duration.toMillis(duration),
          wake: () => {
            resume(Effect.void);
          },
        };

        if (sleeper.due <= now) {
          sleeper.wake();
        } else {
          sleeping.add(sleeper);
        }

        return Effect.sync(() => {
          sleeping.delete(sleeper);
        });
      }),
  };

  const untilAsleep: (tries: number) => Promise<void> = async (tries) => {
    if (sleeping.size === 0 && tries > 0) {
      await Bun.sleep(1);
      await untilAsleep(tries - 1);
    }
  };

  const skip = (ms: number) => {
    now += ms;

    for (const sleeper of sleeping) {
      if (sleeper.due <= now) {
        sleeping.delete(sleeper);
        sleeper.wake();
      }
    }
  };

  return {
    clock,
    skip,
    now: () => now + ahead,
    steady: () => now,
    setTo: (wall: number) => {
      ahead = wall - now;
    },
    asleepFor: async (ms: number) => {
      const due = now + ms;

      const found = await poll(
        () => [...sleeping].find((sleeper) => sleeper.due === due),
        400,
        5
      );

      if (found === undefined) {
        throw new Error(`nothing slept for ${ms} ms`);
      }
    },
    pass: async (ms: number) => {
      skip(ms);
      await untilAsleep(TRIES);
    },
  };
};
