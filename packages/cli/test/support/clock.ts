import type { Clock } from "effect";
import { Duration, Effect } from "effect";

interface Sleeper {
  readonly due: number;
  readonly wake: () => void;
}

const TRIES = 5000;

/**
 * A clock at `from` that stands still until a test moves it, so a program can wait an hour, or a
 * computer can sleep through a night, in no time. `skip` moves it by some milliseconds and wakes what
 * was due by then, and `pass` waits after that until the program sleeps again, for some seconds at most.
 */
export const clockAt = (from: number) => {
  let now = from;
  const sleeping = new Set<Sleeper>();

  const clock: Clock.Clock = {
    currentTimeMillisUnsafe: () => now,
    currentTimeMillis: Effect.sync(() => now),
    currentTimeNanosUnsafe: () => BigInt(now) * 1_000_000n,
    currentTimeNanos: Effect.sync(() => BigInt(now) * 1_000_000n),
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
    now: () => now,
    pass: async (ms: number) => {
      skip(ms);
      await untilAsleep(TRIES);
    },
  };
};
