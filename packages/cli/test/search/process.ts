import { Host } from "@devbox/machine/host.ts";
import { Http } from "@devbox/machine/http.ts";
import {
  Clock,
  Duration,
  Effect,
  Exit,
  Fiber,
  FileSystem,
  Layer,
  PlatformError,
} from "effect";

import type { FakeMachine } from "../support/host.ts";

/** A clock a test moves. */
export interface FakeClock {
  ms: number;
}

const clockOf = (clock: FakeClock, asleep: boolean) => {
  const nanos = () => BigInt(clock.ms) * 1_000_000n;

  return {
    currentTimeMillisUnsafe: () => clock.ms,
    currentTimeMillis: Effect.sync(() => clock.ms),
    currentTimeNanosUnsafe: nanos,
    currentTimeNanos: Effect.sync(nanos),
    monotonicTimeNanosUnsafe: nanos,
    monotonicTimeNanos: Effect.sync(nanos),
    sleep: (duration) =>
      asleep
        ? Effect.never
        : Effect.sync(() => {
            clock.ms += Duration.toMillis(duration);
          }),
  } satisfies Clock.Clock;
};

const gate = () => {
  const waiting: (() => void)[] = [];
  let allowed = 0;
  let killed = false;
  let arrived = Promise.withResolvers<null>();

  const pass = Effect.callback<null>((resume) => {
    if (killed) {
      resume(Effect.die("killed"));

      return;
    }

    if (allowed > 0) {
      allowed -= 1;
      resume(Effect.succeed(null));

      return;
    }

    waiting.push(() => {
      resume(killed ? Effect.die("killed") : Effect.succeed(null));
    });
    arrived.resolve(null);
  });

  const letGo = async (steps: number) => {
    arrived = Promise.withResolvers<null>();
    allowed = steps;

    while (allowed > 0 && waiting.length > 0) {
      allowed -= 1;
      waiting.shift()?.();
    }

    if (waiting.length > 0) {
      arrived.resolve(null);
    }

    return await arrived.promise;
  };

  const kill = () => {
    killed = true;
    void letGo(Number.POSITIVE_INFINITY);
  };

  return { pass, letGo, kill };
};

/** What a write to a disk with no more room fails with. */
export const noSpace = (method: string, file: string) =>
  PlatformError.systemError({
    method,
    _tag: "Unknown",
    module: "FileSystem",
    pathOrDescriptor: file,
    description: "ENOSPC: no space left on device",
  });

/** What a process under test runs with, and where it goes wrong. */
export interface Launching {
  readonly machine: FakeMachine;
  readonly clock: FakeClock;
  /** Whether one that sleeps never wakes. By default it moves the clock on that long and goes on. */
  readonly asleep?: boolean;
  /** Which of its writes to the disk fails for want of space, the first being 1. None by default. */
  readonly failAt?: number | undefined;
  /**
   * Runs a command another way than the fake machine does, or gives undefined to leave it to that.
   * One it runs starts in the same step as what the process did before it.
   */
  readonly run?: (argv: readonly string[]) => Effect.Effect<number> | undefined;
  /** Told each command that ended, before the process goes on. */
  readonly ran?: (argv: readonly string[]) => Promise<void>;
}

/** A process that goes only as far as it is let go. */
export interface Launched<A> {
  /** Lets it do `steps` more things to the machine or the hub, and says whether it ended. */
  readonly on: (steps: number) => Promise<boolean>;
  /** Lets it go to its end, and gives what it ended with, or null when it failed. */
  readonly end: () => Promise<A | null>;
  /** Kills it where it stands: it does nothing more to the machine, and lets go of its locks. */
  readonly kill: () => Promise<void>;
  /** Interrupts it where it stands, as a socket that drops does, and waits until it is gone. */
  readonly interrupt: () => Promise<void>;
}

/**
 * Starts `program` on the fake machine as a process of its own, stopped before the first thing it
 * does to the machine or the hub: read or write a file, run or list processes, or ask over HTTP. A
 * write opens its file and empties it in one step and fills it in the next, as the system does.
 */
export const launch = <A, E, R>(
  { machine, clock, asleep = false, failAt, run, ran }: Launching,
  program: Effect.Effect<A, E, R | FileSystem.FileSystem>,
  services: Layer.Layer<R | FileSystem.FileSystem>
) => {
  const { pass, letGo, kill } = gate();
  let writes = 0;

  const step = <B, F, S>(effect: Effect.Effect<B, F, S>) =>
    Effect.andThen(pass, effect);

  const writing = <B, S>(
    method: string,
    file: string,
    effect: Effect.Effect<B, PlatformError.PlatformError, S>
  ) =>
    step(
      Effect.suspend(() => {
        writes += 1;

        return writes === failAt ? Effect.fail(noSpace(method, file)) : effect;
      })
    );

  const { host, http } = machine;

  const disk = Layer.effect(
    FileSystem.FileSystem,
    Effect.map(FileSystem.FileSystem, (fs) => ({
      ...fs,
      readFileString: (...asked) => step(fs.readFileString(...asked)),
      makeDirectory: (file, options) =>
        writing("makeDirectory", file, fs.makeDirectory(file, options)),
      writeFileString: (file, text, options) =>
        step(fs.writeFileString(file, "", options)).pipe(
          Effect.andThen(
            writing("writeFileString", file, fs.writeFileString(file, text))
          )
        ),
      copyFile: (from, to) =>
        step(fs.writeFileString(to, "")).pipe(
          Effect.andThen(writing("copyFile", to, fs.copyFile(from, to)))
        ),
      rename: (from, to) => writing("rename", to, fs.rename(from, to)),
      chmod: (...asked) => step(fs.chmod(...asked)),
      remove: (...asked) => step(fs.remove(...asked)),
    }))
  );

  const layer = Layer.mergeAll(
    disk,
    Layer.succeed(Host, {
      ...host,
      processes: step(host.processes),
      spawnDetached: (...asked) => step(host.spawnDetached(...asked)),
      run: (argv, options) =>
        Effect.suspend(() => {
          const other = run?.(argv);

          return other === undefined
            ? step(host.run(argv, options))
            : Effect.map(other, (code) => ({ code, stdout: "", stderr: "" }));
        }).pipe(
          Effect.tap(() =>
            Effect.promise(async () => {
              await ran?.(argv);
            })
          )
        ),
    }),
    Layer.succeed(Http, {
      ...http,
      request: (...asked) => step(http.request(...asked)),
    })
  ).pipe(Layer.provideMerge(services));

  const fiber = Effect.runFork(
    program.pipe(
      Effect.provide(layer),
      Effect.provideService(Clock.Clock, clockOf(clock, asleep))
    )
  );

  const ended = Effect.runPromise(Fiber.await(fiber));

  return {
    on: async (steps) => (await Promise.race([letGo(steps), ended])) !== null,
    end: async () => {
      void letGo(Number.POSITIVE_INFINITY);
      const exit = await ended;

      return Exit.isSuccess(exit) ? exit.value : null;
    },
    kill: async () => {
      kill();
      await ended;
    },
    interrupt: async () => {
      fiber.interruptUnsafe();
      void letGo(Number.POSITIVE_INFINITY);
      await ended;
    },
  } satisfies Launched<A>;
};
