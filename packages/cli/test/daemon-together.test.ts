import { describe, expect, test } from "bun:test";

import { together } from "@devbox/daemon/together.ts";
import { Deferred, Effect, Fiber } from "effect";

const reads = Effect.gen(function* () {
  const begun: Deferred.Deferred<string>[] = [];

  const ask = yield* together(
    Effect.suspend(() => {
      const read = Deferred.makeUnsafe<string>();
      begun.push(read);

      return Deferred.await(read);
    })
  );

  const asking = Effect.gen(function* () {
    const asked = yield* Effect.forkChild(ask);
    yield* Effect.yieldNow;
    yield* Effect.yieldNow;

    return asked;
  });

  const ends = (i: number, found: string) =>
    Effect.gen(function* () {
      const read = begun[i];

      if (read !== undefined) {
        yield* Deferred.succeed(read, found);
      }

      yield* Effect.yieldNow;
    });

  return { asking, begun, ends };
});

describe("a read shared by many", () => {
  test("is done once for all who ask before it starts", async () => {
    const found = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          let count = 0;

          const ask = yield* together(
            Effect.sync(() => {
              count += 1;

              return count;
            })
          );

          return yield* Effect.all(
            Array.from({ length: 50 }, () => ask),
            { concurrency: "unbounded" }
          );
        })
      )
    );

    expect(new Set(found)).toEqual(new Set([1]));
  });

  test("never answers whoever asked once it was under way", async () => {
    const found = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { asking, begun, ends } = yield* reads;
          const first = yield* asking;
          const late = yield* asking;
          const later = yield* asking;
          expect(begun).toHaveLength(1);

          yield* ends(0, "old");
          expect(yield* Fiber.join(first)).toBe("old");
          expect(begun).toHaveLength(2);

          yield* ends(1, "new");

          return [yield* Fiber.join(late), yield* Fiber.join(later)];
        })
      )
    );

    expect(found).toEqual(["new", "new"]);
  });

  test("goes on for the others when the first who asked stops waiting", async () => {
    const found = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { asking, ends } = yield* reads;
          yield* asking;
          const first = yield* asking;
          const other = yield* asking;
          yield* Fiber.interrupt(first);
          yield* ends(0, "old");
          yield* ends(1, "read");

          return yield* Fiber.join(other);
        })
      )
    );

    expect(found).toBe("read");
  });
});
