import type { Connections as Told } from "@devbox/machine/connections.ts";
import { NOT_LOOKED } from "@devbox/machine/connections.ts";
import type { Host } from "@devbox/machine/host.ts";
import { moment } from "@devbox/machine/signed.ts";
import { Deferred, Effect, Result } from "effect";
import type { FileSystem, Scope } from "effect";

import type { Asking } from "../deploy/projects.ts";
import { refused } from "../deploy/projects.ts";
import { connectionsReader, LOOK_MS } from "./look.ts";
import { remembering, toldOf } from "./memory.ts";
import type { Memory } from "./memory.ts";

/** How long devboxd waits after one look at its connections before the next. */
export const LOOK_EVERY_MS = 60_000;

const FIRST_LOOK_MS = LOOK_MS + 5000;

/** The connections devboxd remembers. */
export interface Connecting {
  /** What it saw in the last day, or why it cannot say. */
  readonly told: Asking<Told>;
}

const unlooked = refused(503, NOT_LOOKED);

/** On a machine that does not let a hub ask, where devboxd never looks. */
export const NO_CONNECTIONS: Connecting = { told: Effect.succeed(unlooked) };

/**
 * Looks at this machine's connections about once a minute for as long as the scope lasts, and keeps
 * what it saw in the last day in memory alone. An ask waits for the first look to end, and starts none.
 */
export const connectionsHere: Effect.Effect<
  Connecting,
  never,
  FileSystem.FileSystem | Host | Scope.Scope
> = Effect.gen(function* () {
  const look = connectionsReader();
  const looked = yield* Deferred.make<null>();
  let memory: Memory | null = null;

  const round = Effect.gen(function* () {
    const found = yield* look;
    memory = remembering(memory, found, (yield* moment).steady);
    yield* Deferred.succeed(looked, null);
    yield* Effect.sleep(LOOK_EVERY_MS);
  });

  yield* Effect.forkScoped(Effect.forever(round));

  return {
    told: Effect.gen(function* () {
      yield* Effect.timeoutOption(Deferred.await(looked), FIRST_LOOK_MS);

      return memory === null
        ? unlooked
        : Result.succeed(toldOf(memory, yield* moment));
    }),
  };
});
