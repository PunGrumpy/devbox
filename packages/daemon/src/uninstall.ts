import { Host } from "@devbox/machine/host.ts";
import { Output } from "@devbox/machine/output.ts";
import { Effect, FileSystem } from "effect";
import { Command } from "effect/cli";

import {
  asRootWithSystemd,
  DAEMON_UNIT,
  daemonLogDir,
  daemonUnitPath,
  etcFlag,
  ServiceError,
  stateFlag,
  systemctl,
} from "./unit.ts";

const stopUnit = Effect.gen(function* () {
  const host = yield* Host;
  const fs = yield* FileSystem.FileSystem;

  const installed = yield* fs
    .exists(daemonUnitPath(host.etc))
    .pipe(Effect.orElseSucceed(() => false));

  if (installed) {
    yield* systemctl("disable", "--now", DAEMON_UNIT);
  }

  return installed;
});

/** `devboxd disconnect`: stops and disables `devboxd.service`, and keeps every file. */
export const disconnect = Command.make("disconnect", {}, () =>
  Effect.gen(function* () {
    yield* asRootWithSystemd("disconnect");
    const out = yield* Output;

    yield* (yield* stopUnit)
      ? out.success(
          `stopped and disabled ${DAEMON_UNIT}, and kept its files. Run \`sudo devboxd enroll\` to start it again`
        )
      : out.log(`${DAEMON_UNIT} is not installed, so there is nothing to stop`);
  })
).pipe(
  Command.withDescription(
    "Stop reporting to the hub: stop and disable devboxd.service, and keep its settings and join token"
  )
);

const removeIfThere = (target: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;

    const there = yield* fs
      .exists(target)
      .pipe(Effect.orElseSucceed(() => false));

    if (there) {
      yield* fs.remove(target, { recursive: true, force: true }).pipe(
        Effect.mapError(
          (error) =>
            new ServiceError({
              message: `cannot remove ${target}: ${error.reason._tag}`,
            })
        )
      );
      yield* out.log(`removed ${target}`);
    }
  });

/**
 * `devboxd uninstall`: what `disconnect` does, then removes the unit, the settings, the state, the
 * log of root actions, and the compiled binary it runs from. A devboxd run from a checkout keeps
 * its checkout.
 */
export const uninstall = Command.make(
  "uninstall",
  { etc: etcFlag, state: stateFlag },
  ({ etc, state }) =>
    Effect.gen(function* () {
      yield* asRootWithSystemd("uninstall");
      const host = yield* Host;
      const out = yield* Output;
      const unitFile = daemonUnitPath(host.etc);

      const stopped = yield* stopUnit;
      const binary = host.self.length === 1 ? host.self : [];

      yield* Effect.forEach(
        [unitFile, etc, state, daemonLogDir(host.rootDir), ...binary],
        removeIfThere,
        { discard: true }
      );

      if (stopped) {
        yield* systemctl("daemon-reload");
      }

      yield* out.success("devboxd is uninstalled from this machine");
    })
).pipe(
  Command.withDescription(
    "Remove devboxd from this machine: its service, settings, join token, log, and its own binary"
  )
);
