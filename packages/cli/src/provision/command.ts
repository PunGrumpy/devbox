import path from "node:path";

import { UsageError } from "@devbox/machine/errors.ts";
import { Host } from "@devbox/machine/host.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { Output } from "@devbox/machine/output.ts";
import { writeWhole } from "@devbox/machine/write-whole.ts";
import { Config, Effect, FileSystem, Option, Redacted, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { Blueprint } from "./blueprint.ts";
import { cloudConfigOf } from "./cloud-config.ts";
import {
  CLOUD_CONFIG_FILE,
  JOIN_VARIABLE,
  resourceOf,
  terraformOf,
} from "./terraform.ts";

const JOIN_ENV = "DEVBOX_JOIN";

const PLAN_FILE = "machine.tfplan";

const STATE_FILE = "terraform.tfstate";

const CODE = /^[A-Za-z0-9_-]{16,128}$/u;

export class ProvisionError extends Schema.TaggedError<ProvisionError>()(
  "ProvisionError",
  { message: Schema.String, hint: Schema.optional(Schema.String) }
) {}

const readBlueprint = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(file)
      .pipe(
        Effect.mapError(
          () =>
            new UsageError({ message: `cannot read a blueprint at ${file}` })
        )
      );

    return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Blueprint))(
      text,
      { onExcessProperty: "error" }
    ).pipe(
      Effect.mapError(
        (error) =>
          new UsageError({
            message: `${file} is not a blueprint: ${error.message}`,
            hint: "docs/provision.md lists every field",
          })
      )
    );
  });

const writeModule = (dir: string, blueprint: Blueprint, keep: boolean) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const mode = Option.some(0o600);

    yield* fs.makeDirectory(dir, { recursive: true, mode: 0o700 });
    yield* writeWhole(
      path.join(dir, "main.tf.json"),
      terraformOf(blueprint, { keep }),
      mode
    );
    yield* writeWhole(
      path.join(dir, CLOUD_CONFIG_FILE),
      cloudConfigOf(blueprint),
      mode
    );
  });

const stateDirOf = ({ name, provider }: Blueprint) =>
  Effect.map(Locations, ({ home }) =>
    path.join(
      home,
      ".local",
      "state",
      "devbox",
      "provision",
      provider.kind,
      name.toLowerCase()
    )
  );

const programHere = Effect.gen(function* () {
  const host = yield* Host;

  for (const program of ["tofu", "terraform"]) {
    if (yield* host.which(program)) {
      return program;
    }
  }

  return yield* new ProvisionError({
    message: "neither OpenTofu nor Terraform is on PATH",
    hint: "install one, such as with `mise use -g opentofu`",
  });
});

const terraformIn = (dir: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const program = yield* programHere;

    const env = { TF_IN_AUTOMATION: "1", TF_INPUT: "0" };

    const run = (args: readonly string[], more: Record<string, string> = {}) =>
      Effect.gen(function* () {
        const ran = yield* host.run([program, ...args], {
          cwd: dir,
          env: { ...env, ...more },
          inherit: true,
        });

        if (ran.code !== 0) {
          return yield* new ProvisionError({
            message: `${program} ${args[0]} failed with exit code ${ran.code}`,
            hint: `its files and state are in ${dir}`,
          });
        }
      });

    const holds = (resource: string) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;

        const listed = yield* host.run([program, "state", "list"], {
          cwd: dir,
          env,
        });

        if (listed.code === 0) {
          return listed.stdout.split("\n").includes(resource);
        }

        if (yield* fs.exists(path.join(dir, STATE_FILE))) {
          return yield* new ProvisionError({
            message: `${program} could not read what devbox made: ${listed.stderr.trim()}`,
            hint: `its state is ${path.join(dir, STATE_FILE)}`,
          });
        }

        return false;
      });

    return { run, holds };
  });

const joinCode = Effect.gen(function* () {
  const code = yield* Config.option(Config.Redacted(JOIN_ENV)).pipe(
    Effect.orElseSucceed(Option.none<Redacted.Redacted>)
  );

  return Option.filter(code, (each) => CODE.test(Redacted.value(each)));
});

const agreed = (question: string, yes: boolean) =>
  yes
    ? Effect.succeed(true)
    : Effect.flatMap(Output, (o) => o.confirm(question));

// WARNING: the plan file holds the join code, so it is removed however this ends.
const planThenApply = (
  dir: string,
  args: readonly string[],
  env: Record<string, string>,
  question: string,
  yes: boolean
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const terraform = yield* terraformIn(dir);

    return yield* Effect.gen(function* () {
      yield* terraform.run(["plan", ...args, `-out=${PLAN_FILE}`], env);

      if (!(yield* agreed(question, yes))) {
        return false;
      }

      yield* terraform.run(["apply", PLAN_FILE]);

      return true;
    }).pipe(
      Effect.ensuring(
        fs
          .remove(path.join(dir, PLAN_FILE), { force: true })
          .pipe(Effect.ignore)
      )
    );
  });

const file = Argument.String("blueprint").pipe(
  Argument.withDescription("the JSON file that describes the machine")
);

const yes = Flag.Boolean("yes").pipe(
  Flag.withDescription("skip the confirmation prompt"),
  Flag.withDefault(false)
);

const render = Command.make(
  "render",
  {
    file,
    out: Flag.String("out").pipe(
      Flag.withDescription("folder to write the Terraform module into")
    ),
  },
  (asked) =>
    Effect.gen(function* () {
      const out = yield* Output;
      const blueprint = yield* readBlueprint(asked.file);
      const dir = path.resolve(asked.out);
      yield* writeModule(dir, blueprint, true);
      yield* out.success(
        `wrote main.tf.json and ${CLOUD_CONFIG_FILE} to ${dir}`
      );
    })
).pipe(
  Command.withDescription(
    "Write the Terraform module and cloud-config for a machine, to run with your own state"
  )
);

const apply = Command.make("apply", { file, yes }, (asked) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const blueprint = yield* readBlueprint(asked.file);
    const dir = yield* stateDirOf(blueprint);
    yield* writeModule(dir, blueprint, true);

    const terraform = yield* terraformIn(dir);
    yield* terraform.run(["init"]);

    const there = yield* terraform.holds(resourceOf(blueprint.provider));
    const code = yield* joinCode;

    if (!there && Option.isNone(code)) {
      return yield* new UsageError({
        message: `a new machine needs a one-time code in ${JOIN_ENV} to join its hub`,
        hint: `make one with New machine on ${blueprint.hub.url}, for the name ${blueprint.name}`,
      });
    }

    const applied = yield* planThenApply(
      dir,
      [],
      Option.match(code, {
        onNone: () => ({}),
        onSome: (each) => ({
          [`TF_VAR_${JOIN_VARIABLE}`]: Redacted.value(each),
        }),
      }),
      there ? `Change ${blueprint.name}?` : `Make ${blueprint.name}?`,
      asked.yes
    );

    if (!applied) {
      return yield* out.log("changed nothing");
    }

    yield* out.success(
      there
        ? `${blueprint.name} is as its blueprint says`
        : `made ${blueprint.name}, which joins ${blueprint.hub.url} once it has booted`
    );
  })
).pipe(
  Command.withDescription(
    `Make the machine a blueprint describes, or change the one it made. A new machine joins its hub with the one-time code in ${JOIN_ENV}`
  )
);

const destroy = Command.make("destroy", { file, yes }, (asked) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const blueprint = yield* readBlueprint(asked.file);
    const dir = yield* stateDirOf(blueprint);

    yield* Effect.gen(function* () {
      yield* writeModule(dir, blueprint, false);

      const terraform = yield* terraformIn(dir);
      yield* terraform.run(["init"]);

      if (!(yield* terraform.holds(resourceOf(blueprint.provider)))) {
        return yield* out.log(`devbox made no ${blueprint.name} from here`);
      }

      const gone = yield* planThenApply(
        dir,
        ["-destroy"],
        {},
        `Destroy ${blueprint.name} and everything on its disk?`,
        asked.yes
      );

      return yield* gone
        ? out.success(
            `destroyed ${blueprint.name}. Remove it on ${blueprint.hub.url} too`
          )
        : out.log("changed nothing");
    }).pipe(Effect.ensuring(Effect.ignore(writeModule(dir, blueprint, true))));
  })
).pipe(
  Command.withDescription("Destroy the machine a blueprint made, and its disk")
);

export const provision = Command.make("provision").pipe(
  Command.withSubcommands([render, apply, destroy]),
  Command.withDescription(
    "Make machines at a cloud provider with OpenTofu or Terraform, set up from their first boot"
  )
);
