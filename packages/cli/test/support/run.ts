import { realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

import { Naming } from "@devbox/daemon/deploy/docker.ts";
import { runDaemon } from "@devbox/daemon/main.ts";
import { Host, isWithin } from "@devbox/machine/host.ts";
import { Http } from "@devbox/machine/http.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { Output } from "@devbox/machine/output.ts";
import { Disk } from "@devbox/machine/safe-folder.ts";
import type { DiskCalls } from "@devbox/machine/safe-folder.ts";
import { T3Process } from "@devbox/machine/t3-process.ts";
import type { RunningServer } from "@devbox/machine/t3-process.ts";
import { BunServices } from "@effect/platform-bun";
import {
  Clock,
  ConfigProvider,
  Effect,
  Fiber,
  FileSystem,
  Layer,
  Option,
  PlatformError,
  Semaphore,
  Stdio,
  Stream,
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
    Layer.succeed(Http, machine.http),
    Layer.succeed(Naming, Semaphore.makeUnsafe(1))
  );

/**
 * The fake machine with the variables of a run of `devbox` there and none of the computer that runs
 * the tests, whose XDG_CONFIG_HOME would have an install write to that one's own files.
 */
export const madeUpLayer = (machine: FakeMachine) =>
  machineLayer(machine).pipe(
    Layer.provideMerge(BunServices.layer),
    Layer.provideMerge(
      ConfigProvider.layer(
        ConfigProvider.fromEnv({
          env: { HOME: machine.home, PATH: "/usr/bin:/bin" },
        })
      )
    )
  );

/**
 * An `Output` that keeps what it is told, answers the picker from `pick`, and a yes or no question
 * from `answers`. With either it is a terminal.
 */
export const capture = (
  pick?: readonly (readonly string[])[],
  answers?: readonly string[]
) => {
  const out: string[] = [];
  const err: string[] = [];
  const asked: Asked[] = [];
  const scripted = [...(pick ?? [])];
  const said = [...(answers ?? [])];

  const output = Output.make({
    stdout: (text) => {
      out.push(text);
    },
    stderr: (text) => {
      err.push(text);
    },
    paint: (_, text) => text,
    stdoutColor: false,
    interactive: pick !== undefined || answers !== undefined,
    readAnswer: Effect.suspend(() => {
      const answer = said.shift();

      return answer === undefined
        ? Effect.die("a question the test has no answer to")
        : Effect.succeed(answer);
    }),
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
 * and each run of the picker consumes the next list. So is `options.answers`, one to a question.
 */
export const devbox = async (
  env: Record<string, string>,
  args: readonly string[],
  options: {
    t3?: RunningServer;
    machine?: FakeMachine;
    pick?: readonly (readonly string[])[];
    answers?: readonly string[];
    /** What is piped into it. */
    stdin?: string;
    /** What it writes dotfiles with, by default this computer's disk. */
    disk?: DiskCalls;
  } = {}
) => {
  const { out, err, asked, output } = capture(options.pick, options.answers);

  const code = await Effect.runPromise(
    runCli(args).pipe(Effect.provide(layerFor(env, output, options)))
  );

  return { code, asked, out: out.join(""), err: err.join("") } satisfies Result;
};

const piped = (stdin: string | undefined) =>
  stdin === undefined
    ? Layer.empty
    : Stdio.layerTest({
        stdin: Stream.make(new TextEncoder().encode(stdin)),
        stdinIsTerminal: Effect.succeed(false),
      });

const mustBeMadeUp = (home: string | undefined) => {
  const folders = [tmpdir(), realpathSync(tmpdir())];

  if (home === undefined || !folders.some((dir) => isWithin(dir, home))) {
    throw new Error("a test names a home of its own, or it reads this one");
  }
};

/** Every service `devbox` runs with, on the fake machine and the variables in `env`. */
export const layerFor = (
  env: Record<string, string>,
  output: Output["Service"],
  options: {
    t3?: RunningServer;
    machine?: FakeMachine;
    stdin?: string;
    disk?: DiskCalls;
  }
) => {
  mustBeMadeUp(env.HOME);

  return Layer.mergeAll(
    Layer.succeed(Output, output),
    Locations.layer,
    machineLayer(options.machine ?? makeMachine()),
    options.disk === undefined
      ? Layer.empty
      : Layer.succeed(Disk, options.disk),
    HubStore.layer.pipe(Layer.provide(Locations.layer)),
    Layer.succeed(T3Process, {
      running: Effect.succeed(Option.fromUndefinedOr(options.t3)),
    })
  ).pipe(
    Layer.provideMerge(Layer.merge(BunServices.layer, piped(options.stdin))),
    Layer.provideMerge(ConfigProvider.layer(ConfigProvider.fromEnv({ env })))
  );
};

/** Starts a command that runs until stopped, such as `hub`, on the time in `options.clock`. */
export const start = (
  env: Record<string, string>,
  args: readonly string[],
  options: { machine?: FakeMachine; clock?: Clock.Clock } = {}
) => {
  const { out, err, output } = capture();

  const program = runCli(args).pipe(
    Effect.provide(layerFor(env, output, options))
  );

  const fiber = Effect.runFork(
    options.clock === undefined
      ? program
      : Effect.provideService(program, Clock.Clock, options.clock)
  );

  return {
    out: () => out.join(""),
    err: () => err.join(""),
    stop: async () => {
      await Effect.runPromise(Fiber.interrupt(fiber));
    },
  };
};

/** Every service `devboxd` runs with, on the fake machine and the variables in `env`. */
export const daemonLayer = (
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

/**
 * What goes wrong once while a command runs. `kill` ends it as `kill -9` would, letting go of its
 * locks and changing nothing more, when it is about to change the machine for the `at`-th time.
 * `fail` has its `at`-th step, a
 * read or a change, fail: a command exits 1, an HTTP request gets no answer and a write is refused.
 * With `half` the step gets part of the way first: a file it writes is left empty, as a full disk
 * or a lost power supply leaves one, a copy holds only its directory, and a command that fails did
 * its work.
 */
export interface Trouble {
  readonly how: "kill" | "fail";
  readonly at: number;
  readonly half: boolean;
}

const READS = [
  /^systemctl (?:--user )?(?:is-active|is-enabled|show|show-environment|cat)\b/u,
  /^git (?:config --global --get-all|-C \S+ rev-parse)/u,
  /^(?:\S*\/)?npm view/u,
  /^(?:curl -fsSL https|loginctl show-user|getent|dpkg -s|ps |unshare|true$|node --version)/u,
  /^\S*(?:capy dock version|rex server status|agent-browser --version)/u,
];

const readsOnly = (argv: readonly string[]) => {
  const line = argv.filter((arg) => arg !== "sudo" && arg !== "-n").join(" ");

  return READS.some((read) => read.test(line));
};

const refused = (method: string, file: string) =>
  Effect.fail(
    PlatformError.systemError({
      method,
      _tag: "Unknown",
      module: "FileSystem",
      description: "no space left on device",
      pathOrDescriptor: file,
    })
  );

const NOW_MS = Date.parse("2026-12-02T10:00:00.000Z");

const atOnce: Clock.Clock = {
  currentTimeMillisUnsafe: () => NOW_MS,
  currentTimeMillis: Effect.succeed(NOW_MS),
  currentTimeNanosUnsafe: () => BigInt(NOW_MS) * 1_000_000n,
  currentTimeNanos: Effect.succeed(BigInt(NOW_MS) * 1_000_000n),
  monotonicTimeNanosUnsafe: () => 0n,
  monotonicTimeNanos: Effect.succeed(0n),
  sleep: () => Effect.yieldNow,
};

/**
 * Runs `devbox` as `devbox` does, on a clock where every wait is over at once, with one thing going
 * wrong, or nothing. `code` is null when it was killed. `steps` counts the steps `trouble.at` picks
 * from, so a run with nothing wrong says how many there are.
 */
export const devboxInTrouble = async (
  machine: FakeMachine,
  env: Record<string, string>,
  args: readonly string[],
  trouble?: Trouble,
  stdin?: string
) => {
  const { out, err, output } = capture();
  const killed = Promise.withResolvers<null>();
  const temporary = new Set<string>();
  const steps = { fail: 0, kill: 0 };
  let over = false;

  const step = <A, E, R>(
    effect: Effect.Effect<A, E, R>,
    broken: Effect.Effect<A, E, R>,
    half: Effect.Effect<unknown, unknown, R>,
    changes = true
  ) =>
    Effect.suspend(() => {
      if (over) {
        return Effect.die("killed");
      }

      steps.fail += 1;
      steps.kill += changes ? 1 : 0;

      if (
        trouble === undefined ||
        (trouble.how === "kill" && !changes) ||
        steps[trouble.how] !== trouble.at
      ) {
        return effect;
      }

      const before = trouble.half ? Effect.ignore(half) : Effect.void;

      if (trouble.how === "fail") {
        return Effect.andThen(before, broken);
      }

      over = true;

      return Effect.andThen(
        before,
        Effect.suspend(() => {
          killed.resolve(null);

          return Effect.die("killed");
        })
      );
    });

  const change = <A, R>(
    method: string,
    file: string,
    effect: Effect.Effect<A, PlatformError.PlatformError, R>,
    half: Effect.Effect<unknown, unknown, R> = Effect.void
  ) => step(effect, refused(method, file), half);

  const { host, http } = machine;

  const disk = Layer.effect(
    FileSystem.FileSystem,
    Effect.map(FileSystem.FileSystem, (fs) => ({
      ...fs,
      makeDirectory: (dir, options) =>
        change("makeDirectory", dir, fs.makeDirectory(dir, options)),
      makeTempDirectoryScoped: (options) =>
        Effect.acquireRelease(
          Effect.tap(fs.makeTempDirectory(options), (dir) =>
            Effect.sync(() => temporary.add(dir))
          ),
          (dir) =>
            Effect.suspend(() =>
              over
                ? Effect.void
                : Effect.ignore(fs.remove(dir, { recursive: true }))
            )
        ),
      writeFileString: (file, text, options) =>
        change(
          "writeFileString",
          file,
          fs.writeFileString(file, text, options),
          fs.writeFileString(file, "", options)
        ),
      chmod: (file, mode) => change("chmod", file, fs.chmod(file, mode)),
      rename: (from, to) => change("rename", from, fs.rename(from, to)),
      copy: (from, to, options) =>
        change(
          "copy",
          from,
          fs.copy(from, to, options),
          fs.makeDirectory(to, { recursive: true })
        ),
      symlink: (from, to) => change("symlink", to, fs.symlink(from, to)),
      remove: (file, options) =>
        change("remove", file, fs.remove(file, options)),
    }))
  );

  const services = Layer.mergeAll(
    disk,
    Layer.succeed(Host, {
      ...host,
      run: (argv, options) => {
        if (options?.cwd !== undefined) {
          temporary.add(options.cwd);
        }

        return step(
          host.run(argv, options),
          Effect.succeed({ code: 1, stdout: "", stderr: "it failed once" }),
          readsOnly(argv) ? Effect.void : host.run(argv, options),
          !readsOnly(argv)
        );
      },
      spawnDetached: (argv, options) =>
        step(
          host.spawnDetached(argv, options),
          host.spawnDetached(argv, options),
          Effect.void
        ),
      stop: (pid) => step(host.stop(pid), host.stop(pid), Effect.void),
    }),
    Layer.succeed(Http, {
      ...http,
      request: (url, request, timeoutMs) =>
        step(
          http.request(url, request, timeoutMs),
          Effect.succeedNone,
          http.request(url, request, timeoutMs)
        ),
    })
  ).pipe(Layer.provideMerge(layerFor(env, output, { machine, stdin })));

  const run = Effect.runFork(
    runCli(args).pipe(
      Effect.provide(services),
      Effect.provideService(Clock.Clock, atOnce)
    )
  );

  const code = await Promise.race([
    killed.promise,
    Effect.runPromise(Fiber.join(run)),
  ]);

  const said = { out: out.join(""), err: err.join("") };
  await Effect.runPromise(Fiber.interrupt(run));

  for (const dir of temporary) {
    if (code === null && !isWithin(machine.base, dir)) {
      rmSync(dir, { force: true, recursive: true });
    }
  }

  return { code, steps, ...said };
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

/** Runs `effect` on the fake machine and its own variables, to the end. */
export const runWith = async <A, E>(
  machine: FakeMachine,
  effect: Effect.Effect<A, E, Provided | Output | BunServices.BunServices>
) => {
  const { err, output } = capture();

  const value = await Effect.runPromise(
    effect.pipe(
      Effect.provide(
        Layer.merge(
          Layer.succeed(Output, output),
          HubStore.layer.pipe(Layer.provide(Locations.layer))
        ).pipe(Layer.provideMerge(madeUpLayer(machine)))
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

/** Waits, for two seconds at most, until a spoke started with `start` says it takes requests. */
export const waitForSpoke = async (spoke: { readonly err: () => string }) => {
  await poll(
    () => (spoke.err().includes("spoke:") ? true : undefined),
    100,
    20
  );
};

/** The first thing `look` finds, asked for two seconds at most. Finding nothing fails the test. */
export const waitFor = <T>(look: () => T | undefined) =>
  Effect.promise(async () => {
    const found = await poll(look, 400, 5);

    if (found === undefined) {
      throw new Error("waited two seconds and it did not happen");
    }

    return found;
  });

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

/** Runs `devbox up` with `args` on `m`, with T3 Code unless `args` name apps. */
export const up = async (m: FakeMachine, ...args: readonly string[]) =>
  await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    ["up", ...withT3(args)],
    { machine: m }
  );
