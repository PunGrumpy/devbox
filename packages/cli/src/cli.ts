#!/usr/bin/env bun
import { leave } from "@devbox/daemon/leave.ts";
import { spoke } from "@devbox/daemon/spoke.ts";
import { workspace } from "@devbox/daemon/workspace.ts";
import { Host } from "@devbox/machine/host.ts";
import { Http } from "@devbox/machine/http.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { machines } from "@devbox/machine/machines.ts";
import { exitCodeOf, Output } from "@devbox/machine/output.ts";
import { pair } from "@devbox/machine/pair.ts";
import { T3Process } from "@devbox/machine/t3-process.ts";
import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Effect, Layer, Schema } from "effect";
import { CliConfig, CliOutput, Command, GlobalFlag } from "effect/cli";

import packageJson from "../package.json" with { type: "json" };
import { backup } from "./backup/command.ts";
import { clean } from "./clean/command.ts";
import { cleanReader } from "./clean/reader.ts";
import { hub } from "./hub/hub.ts";
import { HubStore } from "./hub/store.ts";
import { copy } from "./machine/copy.ts";
import { dotfiles } from "./machine/dotfiles.ts";
import { link } from "./machine/link.ts";
import { serve } from "./machine/serve.ts";
import { newSkillsReader } from "./machine/skills-here.ts";
import { t3Reader } from "./machine/t3-reader.ts";
import { up } from "./machine/up.ts";
import { update } from "./machine/update.ts";
import { migrateRoot } from "./migrate/command.ts";
import { doctor } from "./migrate/doctor.ts";
import { moveThreads } from "./migrate/move-threads.ts";
import { renameRoot } from "./migrate/rename-root.ts";
import { provision } from "./provision/command.ts";

const readers = { cleanReader, skillsReader: newSkillsReader(), t3Reader };

export const devbox = Command.make("devbox").pipe(
  Command.withDescription(
    "Set up machines to run T3 Code and coding agents, link them to the computers you use T3 from, and see them all on one page"
  ),
  Command.withSubcommands([
    provision,
    up,
    update,
    copy,
    dotfiles,
    backup,
    clean,
    serve,
    pair,
    link,
    machines,
    hub,
    spoke(packageJson.version, readers),
    workspace(packageJson.version, readers),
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

export const runCli = (args: readonly string[]) =>
  exitCodeOf(
    Command.runWith(devbox, { version: packageJson.version })(args)
  ).pipe(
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

class FolderGone extends Schema.TaggedError<FolderGone>()("FolderGone", {}) {
  override get message() {
    return "the folder this shell is in is gone";
  }
  get hint() {
    return "run `cd`, then this command again";
  }
}

const inAFolder = Effect.try({
  try: () => process.cwd(),
  catch: () => new FolderGone(),
});

const unwritten = (error: NodeJS.ErrnoException) => {
  if (error.code !== "EPIPE") {
    process.stderr.write(
      `Error: the output could not be written: ${error.message}\n`
    );
  }

  process.exit(1);
};

if (import.meta.main) {
  process.stdout.on("error", unwritten);

  BunRuntime.runMain(
    exitCodeOf(inAFolder).pipe(
      Effect.provide(Output.layer),
      Effect.flatMap((code) =>
        code === 0
          ? Effect.provide(runCli(process.argv.slice(2)), MainLayer)
          : Effect.succeed(code)
      ),
      Effect.flatMap((code) =>
        Effect.sync(() => {
          process.exitCode = code;
        })
      )
    )
  );
}
