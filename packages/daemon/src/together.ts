import { Deferred, Effect, Semaphore } from "effect";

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
