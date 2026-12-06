import { lastSetUp, pathsOf } from "@devbox/machine/config.ts";
import { checkoutOf, Host } from "@devbox/machine/host.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { Output } from "@devbox/machine/output.ts";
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

const headOf = (checkout: string) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const ran = yield* host.run([
      "git",
      "-C",
      checkout,
      "rev-parse",
      "--short",
      "HEAD",
    ]);

    return ran.code === 0
      ? Result.succeed(ran.stdout.trim())
      : Result.fail(firstLine(ran.stderr) || `git exited with ${ran.code}`);
  });

const updateDevbox = Effect.gen(function* () {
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

  const pulled = yield* host.run(
    ["git", "-C", checkout, "pull", "-q", "--ff-only"],
    { timeoutMs: PULL_MS }
  );

  if (pulled.code !== 0) {
    const why = firstLine(pulled.stderr) || `git exited with ${pulled.code}`;

    yield* out.log(
      `devbox: could not fast-forward ${checkout}, staying on ${before.success} (${why})`
    );

    return;
  }

  const after = Result.getOrElse(yield* headOf(checkout), () => "a new commit");

  if (after === before.success) {
    yield* out.log(`devbox: ${before.success} is current`);

    return;
  }

  yield* out.log(`devbox: updated from ${before.success} to ${after}`);

  const installed = yield* host.run(
    [
      host.self[0] ?? "bun",
      "install",
      "--frozen-lockfile",
      "--production",
      "--filter",
      "devbox",
      "--silent",
    ],
    { cwd: checkout, inherit: true }
  );

  if (installed.code !== 0) {
    return yield* new UpdateFailed({
      message: `devbox's dependencies did not install after the update to ${after}`,
      hint: `run \`bun install --frozen-lockfile --production --filter devbox\` in ${checkout} to see why`,
    });
  }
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

export const update = Command.make("update", {}, () =>
  Effect.gen(function* () {
    const host = yield* Host;
    const { home } = yield* Locations;
    const setUp = yield* lastSetUp(home);

    if (Option.isNone(setUp)) {
      return yield* new UpdateFailed({
        message: "devbox up has not recorded how it set this machine up",
        hint: "run `devbox up` with this machine's flags once, then `devbox update`",
      });
    }

    yield* updateDevbox;
    yield* updateMise(setUp.value.data);

    const up = yield* host.run([...host.self, "up", ...setUp.value.up], {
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
    "Update devbox itself, mise, its unpinned tools, and everything `devbox up` installs, with the flags of the last `devbox up`"
  )
);
