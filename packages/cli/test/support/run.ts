import { runDaemon } from "@devbox/daemon/main.ts";
import { Host } from "@devbox/machine/host.ts";
import { Http } from "@devbox/machine/http.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { Output } from "@devbox/machine/output.ts";
import { T3Process } from "@devbox/machine/t3-process.ts";
import type { RunningServer } from "@devbox/machine/t3-process.ts";
import { BunServices } from "@effect/platform-bun";
import {
  ConfigProvider,
  Effect,
  Fiber,
  FileSystem,
  Layer,
  Option,
} from "effect";
import { constUndefined } from "effect/Function";
import { TestClock } from "effect/testing";

import { runCli } from "../../src/cli.ts";
import { HubStore } from "../../src/hub/store.ts";
import { makeMachine } from "./host.ts";
import type { FakeMachine } from "./host.ts";

export interface Asked {
  readonly question: string;
  readonly choices: readonly {
    readonly title: string;
    readonly selected: boolean;
  }[];
}

export interface Result {
  code: number;
  out: string;
  err: string;
  asked: readonly Asked[];
}

export type Provided = Host | Http | HubStore;

/** The fake machine as the services that touch a machine. */
export const machineLayer = (machine: FakeMachine) =>
  Layer.mergeAll(
    Layer.succeed(Host, machine.host),
    Layer.succeed(Http, machine.http)
  );

/** An `Output` that keeps what it is told, and answers the picker from `pick`. */
export const capture = (pick?: readonly (readonly string[])[]) => {
  const out: string[] = [];
  const err: string[] = [];
  const asked: Asked[] = [];
  const scripted = [...(pick ?? [])];

  const output = Output.make({
    stdout: (text) => {
      out.push(text);
    },
    stderr: (text) => {
      err.push(text);
    },
    paint: (_, text) => text,
    stdoutColor: false,
    interactive: pick !== undefined,
    readAnswer: Effect.die("no terminal in tests"),
    pickMany: (question, choices) =>
      Effect.sync(() => {
        asked.push({
          question,
          choices: choices.map(({ title, selected }) => ({ title, selected })),
        });
        const titles = scripted.shift() ?? [];

        return choices.flatMap((choice, i) =>
          titles.includes(choice.title) ? [i] : []
        );
      }),
  });

  return { out, err, asked, output };
};

/**
 * Runs `devbox` with `args` to the end. `options.pick` is a terminal: it lists the titles to tick,
 * and each run of the picker consumes the next list.
 */
export const devbox = async (
  env: Record<string, string>,
  args: readonly string[],
  options: {
    t3?: RunningServer;
    machine?: FakeMachine;
    pick?: readonly (readonly string[])[];
  } = {}
) => {
  const { out, err, asked, output } = capture(options.pick);

  const code = await Effect.runPromise(
    runCli(args).pipe(Effect.provide(layerFor(env, output, options)))
  );

  return { code, asked, out: out.join(""), err: err.join("") } satisfies Result;
};

/** Every service `devbox` runs with, on the fake machine and the variables in `env`. */
export const layerFor = (
  env: Record<string, string>,
  output: Output["Service"],
  options: { t3?: RunningServer; machine?: FakeMachine }
) =>
  Layer.mergeAll(
    Layer.succeed(Output, output),
    Locations.layer,
    machineLayer(options.machine ?? makeMachine()),
    HubStore.layer.pipe(Layer.provide(Locations.layer)),
    Layer.succeed(T3Process, {
      running: Effect.succeed(Option.fromUndefinedOr(options.t3)),
    })
  ).pipe(
    Layer.provideMerge(BunServices.layer),
    Layer.provideMerge(ConfigProvider.layer(ConfigProvider.fromEnv({ env })))
  );

/** Starts a command that runs until stopped, such as `hub`. */
export const start = (
  env: Record<string, string>,
  args: readonly string[],
  options: { machine?: FakeMachine } = {}
) => {
  const { out, err, output } = capture();

  const fiber = Effect.runFork(
    runCli(args).pipe(Effect.provide(layerFor(env, output, options)))
  );

  return {
    out: () => out.join(""),
    err: () => err.join(""),
    stop: async () => {
      await Effect.runPromise(Fiber.interrupt(fiber));
    },
  };
};

const daemonLayer = (
  machine: FakeMachine,
  output: Output["Service"],
  env: Record<string, string> = {}
) =>
  Layer.mergeAll(Layer.succeed(Output, output), machineLayer(machine)).pipe(
    Layer.provideMerge(BunServices.layer),
    Layer.provideMerge(ConfigProvider.layer(ConfigProvider.fromEnv({ env })))
  );

/** Runs `devboxd` with `args` and the variables in `env` on the fake machine, to the end. */
export const devboxd = async (
  machine: FakeMachine,
  args: readonly string[],
  env: Record<string, string> = {}
) => {
  const { out, err, output } = capture();

  const code = await Effect.runPromise(
    runDaemon(args).pipe(Effect.provide(daemonLayer(machine, output, env)))
  );

  return { code, out: out.join(""), err: err.join("") };
};

const onTestClock = async <E>(program: Effect.Effect<number, E>) =>
  await Effect.runPromise(
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(program);
      let waitedMs = 0;

      while (fiber.pollUnsafe() === undefined) {
        yield* Effect.promise(async () => {
          await Bun.sleep(5);
        });
        yield* TestClock.adjust(1000);
        waitedMs += 1000;
      }

      return { waitedMs, code: yield* Fiber.join(fiber) };
    }).pipe(Effect.provide(TestClock.layer()))
  );

/**
 * Runs `devboxd` as `devboxd` does, on a clock that moves a second each time the command has had a
 * moment to get on, and says how far it moved, so a command that waits a minute takes none.
 */
export const devboxdOnTestClock = async (
  machine: FakeMachine,
  args: readonly string[],
  env: Record<string, string> = {}
) => {
  const { out, err, output } = capture();

  const ran = await onTestClock(
    runDaemon(args).pipe(Effect.provide(daemonLayer(machine, output, env)))
  );

  return { ...ran, out: out.join(""), err: err.join("") };
};

/** Runs `devbox` on `machine` as `devbox` does, on the clock `devboxdOnTestClock` runs on. */
export const devboxOnTestClock = async (
  env: Record<string, string>,
  args: readonly string[],
  machine: FakeMachine
) => {
  const { out, err, output } = capture();

  const ran = await onTestClock(
    runCli(args).pipe(Effect.provide(layerFor(env, output, { machine })))
  );

  return { ...ran, out: out.join(""), err: err.join("") };
};

/**
 * Runs `devboxd` as `devboxd` does, and kills it as `kill -9` would, letting go of its lock and
 * changing nothing more, when it is about to do its `at`-th thing to the machine or the hub: run a command, ask over HTTP, or write
 * to the disk. `code` is null when it was killed, and it ran to its end when it did fewer things.
 */
export const devboxdKilledAt = async (
  machine: FakeMachine,
  args: readonly string[],
  env: Record<string, string>,
  at: number
) => {
  const { err, output } = capture();
  const killed = Promise.withResolvers<null>();
  let steps = 0;

  const step = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.suspend(() => {
      steps += 1;

      if (steps < at) {
        return effect;
      }

      killed.resolve(null);

      return Effect.die("killed");
    });

  const { host, http } = machine;

  const disk = Layer.effect(
    FileSystem.FileSystem,
    Effect.map(FileSystem.FileSystem, (fs) => ({
      ...fs,
      makeDirectory: (...asked) => step(fs.makeDirectory(...asked)),
      writeFileString: (...asked) => step(fs.writeFileString(...asked)),
      chmod: (...asked) => step(fs.chmod(...asked)),
      rename: (...asked) => step(fs.rename(...asked)),
      remove: (...asked) => step(fs.remove(...asked)),
    }))
  );

  const services = Layer.mergeAll(
    disk,
    Layer.succeed(Host, {
      ...host,
      run: (...asked) => step(host.run(...asked)),
    }),
    Layer.succeed(Http, {
      ...http,
      request: (...asked) => step(http.request(...asked)),
    })
  ).pipe(Layer.provideMerge(daemonLayer(machine, output, env)));

  const ended = Effect.runPromise(
    runDaemon(args).pipe(Effect.provide(services))
  );

  const code = await Promise.race([killed.promise, ended]);
  const said = err.join("");
  await ended;

  return { code, err: said };
};

/** A `respond` for the fake machine that ends the run where it would run the command `at` names. */
export const killedAt =
  (
    at: (argv: readonly string[]) => boolean,
    respond: FakeMachine["respond"] = constUndefined
  ) =>
  (argv: readonly string[]) => {
    if (at(argv)) {
      throw new Error("killed");
    }

    return respond(argv);
  };

/** Starts `devboxd` with `args` on the fake machine, to run until stopped. */
export const startDevboxd = (machine: FakeMachine, args: readonly string[]) => {
  const { out, err, output } = capture();

  const fiber = Effect.runFork(
    runDaemon(args).pipe(Effect.provide(daemonLayer(machine, output)))
  );

  return {
    out: () => out.join(""),
    err: () => err.join(""),
    running: () => fiber.pollUnsafe() === undefined,
    stop: async () => {
      await Effect.runPromise(Fiber.interrupt(fiber));
    },
  };
};

export const migrate = async (env: Record<string, string>, ...args: string[]) =>
  await devbox(env, ["migrate", ...args]);

export const runWith = async <A, E>(
  machine: FakeMachine,
  effect: Effect.Effect<A, E, Provided | Output | BunServices.BunServices>
) => {
  const { err, output } = capture();

  const value = await Effect.runPromise(
    effect.pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.succeed(Output, output),
          machineLayer(machine),
          HubStore.layer.pipe(
            Layer.provide(Locations.layer),
            Layer.provide(
              ConfigProvider.layer(
                ConfigProvider.fromEnv({ env: { HOME: machine.home } })
              )
            )
          )
        ).pipe(Layer.provideMerge(BunServices.layer))
      )
    )
  );

  return { value, err: err.join("") };
};

/**
 * Asks `look` up to `rounds` times, `everyMs` apart, and gives the first thing it finds, or
 * undefined when it found nothing. It waits `everyMs` after every ask that finds nothing.
 */
export const poll: <T>(
  look: () => T | undefined,
  rounds: number,
  everyMs: number
) => Promise<T | undefined> = async (look, rounds, everyMs) => {
  const found = look();

  if (found !== undefined) {
    return found;
  }

  await Bun.sleep(everyMs);

  return rounds > 1 ? await poll(look, rounds - 1, everyMs) : undefined;
};

/** Waits, for two seconds at most, until a hub started with `start` says it listens. */
export const untilListening = async (hub: { readonly err: () => string }) => {
  await poll(() => (hub.err().includes("hub:") ? true : undefined), 100, 20);
};

/** The status of a response or a hub reply, once it comes. */
export const statusOf = async (
  response: Promise<{ readonly status: number }>
) => {
  const { status } = await response;

  return status;
};

/** The body of a response as text, once it comes. */
export const textOf = async (response: Promise<Response>) => {
  const answered = await response;

  return await answered.text();
};

/**
 * `devbox up`'s flags with `--apps t3` in front, unless they name apps already. A machine that names
 * no apps gets none, so a test about T3 Code asks for it.
 */
export const withT3 = (args: readonly string[]) =>
  args.some((arg) => arg === "--apps" || arg.startsWith("--apps="))
    ? args
    : ["--apps", "t3", ...args];
