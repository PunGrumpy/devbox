import { moment } from "@devbox/machine/signed.ts";
import { Deferred, Effect, Result, Semaphore } from "effect";

const APART_MS = 5 * 60_000;

/**
 * `read` for many who ask at about the same time: they share one, which runs in the scope this is made
 * in. An ask joins a read that has yet to start and never one under way, so what it gets was read
 * after it asked.
 */
export const together = <A, E, R>(read: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const scope = yield* Effect.scope;
    const turn = Semaphore.makeUnsafe(1);
    let due: Deferred.Deferred<A, E> | null = null;

    const inTurn = turn.withPermit(
      Effect.suspend(() => {
        due = null;

        return read;
      })
    );

    return Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        if (due !== null) {
          return yield* restore(Deferred.await(due));
        }

        const asked = Deferred.makeUnsafe<A, E>();
        due = asked;
        yield* Effect.forkIn(
          Deferred.into(Effect.interruptible(inTurn), asked),
          scope
        );

        return yield* restore(Deferred.await(asked));
      })
    );
  });

/**
 * `all`, which reads for every project at once, or `one` for each of them once `all` failed, so what
 * docker cannot say of one project costs that project alone. It then reads apart for five minutes, since
 * a read that hangs keeps everybody waiting until it is given up.
 */
export const orApart = <A, E, R, AE, AR>(
  all: Effect.Effect<(project: string) => A, AE, AR>,
  one: (project: string) => Effect.Effect<A, E, R>
) =>
  Effect.sync(() => {
    let apartUntil = 0;

    return Effect.gen(function* () {
      const { steady } = yield* moment;

      if (steady < apartUntil) {
        return one;
      }

      const read = yield* Effect.result(all);

      if (Result.isFailure(read)) {
        apartUntil = steady + APART_MS;

        return one;
      }

      return (project: string) => Effect.succeed(read.success(project));
    });
  });
