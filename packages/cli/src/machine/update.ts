import { lastSetUp, pathsOf } from "@devbox/machine/config.ts";
import { checkoutOf, headOf, Host } from "@devbox/machine/host.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { Output } from "@devbox/machine/output.ts";
import {
  OWED_DEPENDENCIES,
  owe,
  readOwed,
  settle,
} from "@devbox/machine/owed.ts";
import { processEnv, settingsFor } from "@devbox/machine/settings.ts";
import { Effect, FileSystem, Option, Result, Schema } from "effect";
import { Command } from "effect/cli";

export class UpdateFailed extends Schema.TaggedError<UpdateFailed>()(
  "UpdateFailed",
  {
    message: Schema.String,
    hint: Schema.optional(Schema.String),
  }
) {}

const firstLine = (text: string) => text.trim().split("\n")[0] ?? "";

const PULL_MS = 5 * 60 * 1000;

const Manifest = Schema.fromJsonString(
  Schema.Struct({
    engines: Schema.Struct({ bun: Schema.String }),
  })
);

const fetchFor = (git: readonly string[]) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const fetched = yield* host.run([...git, "fetch", "-q"], {
      timeoutMs: PULL_MS,
    });

    if (fetched.code !== 0) {
      return fetched;
    }

    const manifest = yield* host.run([
      ...git,
      "show",
      "@{upstream}:packages/cli/package.json",
    ]);

    const needs = Option.map(
      Schema.decodeUnknownOption(Manifest)(manifest.stdout),
      ({ engines }) => engines.bun
    );

    if (
      Option.isSome(needs) &&
      !Bun.semver.satisfies(Bun.version, needs.value)
    ) {
      return yield* new UpdateFailed({
        message: `the new devbox needs Bun ${needs.value}, and this is Bun ${Bun.version}. Nothing changed`,
        hint: "run `bun upgrade`, then `devbox update` again",
      });
    }

    return fetched;
  });

const updateDevbox = Effect.gen(function* () {
  const { home } = yield* Locations;
  const host = yield* Host;
  const out = yield* Output;
  const found = checkoutOf(host.self);

  if (Option.isNone(found)) {
    yield* out.log(
      "devbox: not run from a checkout, so its code stays as it is"
    );

    return;
  }

  const checkout = found.value;
  const before = yield* headOf(checkout);

  if (Result.isFailure(before)) {
    yield* out.log(
      `devbox: git cannot read ${checkout} (${before.failure}), so its code stays as it is`
    );

    return;
  }

  const git = ["git", "-C", checkout];
  const fetched = yield* fetchFor(git);
  const owed = (yield* readOwed(home)).has(OWED_DEPENDENCIES);
  yield* owe(home, OWED_DEPENDENCIES).pipe(Effect.ignore);

  const pulled =
    fetched.code === 0
      ? yield* host.run([...git, "merge", "-q", "--ff-only", "@{upstream}"])
      : fetched;

  const after = Result.getOrElse(yield* headOf(checkout), () => "a new commit");
  const moved = after !== before.success;

  if (moved) {
    yield* out.log(`devbox: updated from ${before.success} to ${after}`);
  } else if (pulled.code === 0) {
    yield* out.log(`devbox: ${before.success} is current`);
  } else {
    const why = firstLine(pulled.stderr) || `git exited with ${pulled.code}`;

    yield* out.log(
      `devbox: could not fast-forward ${checkout}, staying on ${before.success} (${why})`
    );
  }

  if (!moved && !owed) {
    yield* settle(home, OWED_DEPENDENCIES);

    return;
  }

  const installed = yield* host.run(
    [
      host.self[0] ?? "bun",
      "install",
      "--frozen-lockfile",
      "--production",
      "--filter",
      "devbox",
      "--omit=peer",
      "--silent",
    ],
    { cwd: checkout, inherit: true }
  );

  if (installed.code !== 0) {
    return yield* new UpdateFailed({
      message: `devbox's dependencies did not install after the update to ${after}`,
      hint: `run \`bun install --frozen-lockfile --production --filter devbox --omit=peer\` in ${checkout} to see why`,
    });
  }

  yield* settle(home, OWED_DEPENDENCIES);
});

const updateMise = (data: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const out = yield* Output;
    const fs = yield* FileSystem.FileSystem;
    const { mise } = pathsOf(data);

    if (!(yield* fs.exists(mise).pipe(Effect.orElseSucceed(() => false)))) {
      yield* out.log(`mise: not at ${mise}, skipped`);

      return;
    }

    const env = processEnv(settingsFor(data), host.path);
    const self = yield* host.run([mise, "self-update", "--yes"], { env });

    yield* out.log(
      self.code === 0
        ? "mise: is current"
        : `mise: did not update itself, skipped (${firstLine(self.stderr)})`
    );

    const tools = yield* host.run([mise, "upgrade", "--yes"], {
      env,
      inherit: true,
    });

    if (tools.code !== 0) {
      return yield* new UpdateFailed({
        message: "mise upgrade failed",
        hint: `run \`${mise} upgrade\` to see why`,
      });
    }

    yield* out.log("mise: tools are current, pinned versions untouched");
  });

const recorded = Effect.gen(function* () {
  const { home } = yield* Locations;
  const setUp = yield* lastSetUp(home);

  return yield* Option.match(setUp, {
    onNone: () =>
      new UpdateFailed({
        message: "devbox up has not recorded how it set this machine up",
        hint: "run `devbox up` with this machine's flags once, then `devbox update`",
      }),
    onSome: Effect.succeed,
  });
});

export const update = Command.make("update", {}, () =>
  Effect.gen(function* () {
    const host = yield* Host;
    const { data } = yield* recorded;

    yield* updateDevbox;
    yield* updateMise(data);

    const { up: flags } = yield* recorded;

    const up = yield* host.run([...host.self, "up", ...flags, "--restart"], {
      inherit: true,
    });

    if (up.code !== 0) {
      return yield* new UpdateFailed({
        message: `devbox up ended with status ${up.code}`,
      });
    }
  })
).pipe(
  Command.withDescription(
    "Update devbox itself, mise, its unpinned tools, and everything `devbox up` installs, with the flags of the last `devbox up`. A new T3 Code restarts, which ends the agent sessions open in it"
  )
);
