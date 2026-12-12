import { readFileSync } from "node:fs";

import { runDaemon } from "@devbox/daemon/main.ts";
import { Host } from "@devbox/machine/host.ts";
import { Http } from "@devbox/machine/http.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { Output } from "@devbox/machine/output.ts";
import { T3Process } from "@devbox/machine/t3-process.ts";
import type { RunningServer } from "@devbox/machine/t3-process.ts";
import { BunServices } from "@effect/platform-bun";
import { ConfigProvider, Effect, Fiber, Layer, Option } from "effect";

import { runCli } from "../../src/cli.ts";
import { tokenFile } from "../../src/hub/secrets.ts";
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

const capture = (pick?: readonly (readonly string[])[]) => {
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

const layerFor = (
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

/** The header that logs a request in to the hub that runs with this HOME, once it has started. */
export const asOwner = (home: string) => ({
  authorization: `Bearer ${readFileSync(tokenFile(home), "utf-8").trim()}`,
});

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
