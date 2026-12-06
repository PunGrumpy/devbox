#!/usr/bin/env bun
import { leave } from "@devbox/daemon/leave.ts";
import { spoke } from "@devbox/daemon/spoke.ts";
import { hintOf } from "@devbox/machine/errors.ts";
import { Host } from "@devbox/machine/host.ts";
import { Http } from "@devbox/machine/http.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { machines } from "@devbox/machine/machines.ts";
import { Output } from "@devbox/machine/output.ts";
import { pair } from "@devbox/machine/pair.ts";
import { T3Process } from "@devbox/machine/t3-process.ts";
import { BunRuntime, BunServices } from "@effect/platform-bun";
import { Cause, Effect, Layer, Runtime } from "effect";
import {
  CliConfig,
  CliError,
  CliOutput,
  Command,
  GlobalFlag,
} from "effect/cli";

import packageJson from "../package.json" with { type: "json" };
import { backup } from "./backup/command.ts";
import { hub } from "./hub/hub.ts";
import { HubStore } from "./hub/store.ts";
import { link } from "./machine/link.ts";
import { serve } from "./machine/serve.ts";
import { up } from "./machine/up.ts";
import { update } from "./machine/update.ts";
import { migrateRoot } from "./migrate/command.ts";
import { doctor } from "./migrate/doctor.ts";
import { moveThreads } from "./migrate/move-threads.ts";
import { renameRoot } from "./migrate/rename-root.ts";

export const devbox = Command.make("devbox").pipe(
  Command.withDescription(
    "Set up machines to run T3 Code and coding agents, link them to the computers you use T3 from, and see them all on one page"
  ),
  Command.withSubcommands([
    up,
    update,
    backup,
    serve,
    pair,
    link,
    machines,
    hub,
    spoke,
    leave,
    migrateRoot.pipe(
      Command.withSubcommands([doctor, moveThreads, renameRoot])
    ),
  ])
);

const presenter = Layer.effect(
  CliOutput.Presenter,
  Effect.gen(function* () {
    const out = yield* Output;

    const formatter = CliOutput.defaultFormatter({
      colors: out.stdoutColor,
      globalFlags: "summary",
    });

    return {
      present: (event) => {
        if (event._tag === "Help") {
          return out.stdout(`${formatter.formatHelpDoc(event.helpDoc)}\n`);
        }

        if (event._tag === "Version") {
          return out.stdout(`${event.version}\n`);
        }

        return Effect.forEach(
          event.errors,
          (error) =>
            out.error(
              error.message,
              `run \`${event.commandPath.join(" ")} --help\``
            ),
          { discard: true }
        );
      },
    };
  })
);

const isHelp = (error: unknown): error is CliError.ShowHelp =>
  CliError.isCliError(error) && error._tag === "ShowHelp";

export const runCli = (args: readonly string[]) =>
  Command.runWith(devbox, { version: packageJson.version })(args).pipe(
    Effect.as(0),
    Effect.catch((error) =>
      Effect.gen(function* () {
        if (isHelp(error)) {
          return error.errors.length === 0 ? 0 : 2;
        }

        yield* (yield* Output).error(error.message, hintOf(error));

        return Runtime.getErrorExitCode(error);
      })
    ),
    Effect.catchCause((cause) =>
      Effect.gen(function* () {
        yield* (yield* Output).error(String(Cause.squash(cause)));

        return 1;
      })
    ),
    Effect.provide(
      Layer.mergeAll(
        presenter,
        CliConfig.layer({ builtIns: [GlobalFlag.Help, GlobalFlag.Version] })
      )
    )
  );

export const MainLayer = Layer.mergeAll(
  Output.layer,
  Locations.layer,
  Host.layer,
  Http.layer,
  HubStore.layer.pipe(Layer.provide(Locations.layer)),
  T3Process.layer.pipe(Layer.provide(Locations.layer))
).pipe(Layer.provideMerge(BunServices.layer));

/** Runs the command line this process was started with, and leaves its status as the exit code. */
export const main = () => {
  BunRuntime.runMain(
    runCli(process.argv.slice(2)).pipe(
      Effect.flatMap((code) =>
        Effect.sync(() => {
          process.exitCode = code;
        })
      ),
      Effect.provide(MainLayer)
    )
  );
};

if (import.meta.main) {
  main();
}
