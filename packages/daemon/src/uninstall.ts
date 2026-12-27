import { rmdir } from "node:fs/promises";
import path from "node:path";

import {
  daemonConfigFile,
  daemonJoinFile,
  daemonTradedFile,
  daemonUnloadedFile,
} from "@devbox/machine/daemon-config.ts";
import { Host } from "@devbox/machine/host.ts";
import { Output } from "@devbox/machine/output.ts";
import { DAEMON_UNIT } from "@devbox/machine/unit-names.ts";
import { Effect, FileSystem, Option, Schema } from "effect";
import { Command } from "effect/cli";

import {
  aloneWithSettings,
  settingsLockFile,
  workspaceFileIn,
} from "./settings.ts";
import {
  asRootWithSystemd,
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
          `stopped and disabled ${DAEMON_UNIT}, and kept its files. Run \`sudo systemctl enable --now ${DAEMON_UNIT}\` to start it again`
        )
      : out.log(`${DAEMON_UNIT} is not installed, so there is nothing to stop`);
  })
).pipe(
  Command.withDescription(
    "Stop reporting to the hub: stop and disable devboxd.service, and keep its settings and join token"
  )
);

const removeIfThere = (
  target: string,
  { recursive }: { readonly recursive: boolean }
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;

    const there = yield* fs
      .exists(target)
      .pipe(Effect.orElseSucceed(() => false));

    if (there) {
      yield* fs.remove(target, { recursive, force: true }).pipe(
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

const NONCE = /^[\w-]{24}$/u;

const isWriteOf = (file: string) => (entry: string) => {
  const name = path.basename(file);

  return (
    entry === name ||
    (entry.startsWith(`${name}.`) && NONCE.test(entry.slice(name.length + 1)))
  );
};

const ownFiles = (written: readonly string[]) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const found = yield* Effect.forEach(written, (file) =>
      fs.readDirectory(path.dirname(file)).pipe(
        Effect.orElseSucceed(() => []),
        Effect.map((entries) =>
          entries
            .filter(isWriteOf(file))
            .map((entry) => path.join(path.dirname(file), entry))
        )
      )
    );

    return found.flat();
  });

const Errno = Schema.Struct({ code: Schema.String });

const KEPT_BECAUSE = new Map([
  ["ENOTEMPTY", "it holds files devboxd did not write"],
  ["EEXIST", "it holds files devboxd did not write"],
  ["EBUSY", "it is a mount point"],
]);

const removeIfEmpty = (dir: string) =>
  Effect.gen(function* () {
    const out = yield* Output;

    const code = yield* Effect.tryPromise({
      try: async () => {
        await rmdir(dir);
      },
      catch: Schema.decodeUnknownOption(Errno),
    }).pipe(
      Effect.as(""),
      Effect.catch((error) =>
        Effect.succeed(
          Option.match(error, {
            onNone: () => "an unknown error",
            onSome: (e) => e.code,
          })
        )
      )
    );

    const kept = KEPT_BECAUSE.get(code);

    if (code === "") {
      yield* out.log(`removed ${dir}`);
    } else if (kept !== undefined) {
      yield* out.log(`kept ${dir}, since ${kept}`);
    } else if (code !== "ENOENT") {
      return yield* new ServiceError({
        message: `cannot remove ${dir}: ${code}`,
      });
    }
  });

const removeAll = (etc: string, state: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const stopped = yield* stopUnit;
    const unit = daemonUnitPath(host.etc);
    const binary = host.self.length === 1 ? host.self : [];

    const own = yield* ownFiles([
      daemonConfigFile(etc),
      workspaceFileIn(etc),
      daemonJoinFile(state),
      daemonTradedFile(state),
      daemonUnloadedFile(state),
    ]);

    yield* Effect.forEach(
      [...own, unit],
      (file) => removeIfThere(file, { recursive: false }),
      { discard: true }
    );

    if (stopped) {
      yield* systemctl("daemon-reload");
    }

    yield* removeIfThere(daemonLogDir(host.rootDir), { recursive: true });
    yield* Effect.forEach(new Set([etc, state]), removeIfEmpty, {
      discard: true,
    });
    yield* Effect.forEach(
      [...binary, settingsLockFile(host.rootDir)],
      (file) => removeIfThere(file, { recursive: false }),
      { discard: true }
    );
  });

/**
 * `devboxd uninstall`: what `disconnect` does, then removes the files it wrote in its settings and
 * state directories, the unit, the log of root actions, and the compiled binary it runs from. The
 * binary goes last, so one that stopped half way can be run again to finish. Each of those two
 * directories goes only once it is empty, so one that holds other files stays as it was. A devboxd
 * run from a checkout keeps its checkout. It refuses while an enroll or a leave is at work.
 */
export const uninstall = Command.make(
  "uninstall",
  { etc: etcFlag, state: stateFlag },
  ({ etc, state }) =>
    Effect.gen(function* () {
      yield* asRootWithSystemd("uninstall");
      yield* aloneWithSettings(removeAll(etc, state));
      const out = yield* Output;
      yield* out.success("devboxd is uninstalled from this machine");
    })
).pipe(
  Command.withDescription(
    "Remove devboxd from this machine: its service, settings, join token, log, and its own binary. A settings or state directory that holds other files is kept"
  )
);
