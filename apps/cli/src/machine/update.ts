import { Effect, FileSystem, Option, Schema } from "effect";
import { Command } from "effect/cli";

import { Locations } from "../migrate/locations.ts";
import { Output } from "../output.ts";
import { lastSetUp, pathsOf } from "./config.ts";
import { Host } from "./host.ts";
import { processEnv, settingsFor } from "./settings.ts";

export class UpdateFailed extends Schema.TaggedError<UpdateFailed>()(
  "UpdateFailed",
  {
    message: Schema.String,
    hint: Schema.optional(Schema.String),
  }
) {}

const firstLine = (text: string) => text.trim().split("\n")[0] ?? "";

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
    "Update mise, its unpinned tools, and everything `devbox up` installs, with the flags of the last `devbox up`"
  )
);
