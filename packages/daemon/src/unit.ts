import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import { systemdQuote } from "@devbox/machine/settings.ts";
import { newNonce } from "@devbox/machine/signed.ts";
import { DAEMON_UNIT } from "@devbox/machine/unit-names.ts";
import { CLEAN_STOP } from "@devbox/machine/workspace-unit.ts";
import { WORKSPACE_SOCKET } from "@devbox/machine/workspace.ts";
import { Effect, FileSystem, Option, Schema } from "effect";
import { Flag } from "effect/cli";

/** Where `devboxd` writes its own unit, under the machine's `/etc`. */
export const daemonUnitPath = (systemEtc: string) =>
  path.join(systemEtc, "systemd", "system", DAEMON_UNIT);

/** Where `devboxd` keeps its record of root actions, under the machine's `/`. */
export const daemonLogDir = (rootDir: string) =>
  path.join(rootDir, "var", "log", "devbox");

const Dir = Schema.String.pipe(
  Schema.check(
    Schema.makeFilter(
      (dir: string) =>
        path.resolve(dir) === dir ||
        "expected a full path with no . or .. part and no / at its end, such as /etc/devbox"
    )
  )
);

/** Where `devboxd` reads `daemon.json` from unless `--etc` says otherwise. */
export const DEFAULT_ETC = "/etc/devbox";

/** Where `devboxd` keeps its join token unless `--state` says otherwise. */
export const DEFAULT_STATE = "/var/lib/devbox";

/** `--etc`, the directory `devboxd` reads `daemon.json` from. */
export const etcFlag = Flag.String("etc").pipe(
  Flag.withDescription(
    "the directory devboxd reads daemon.json from (default /etc/devbox)"
  ),
  Flag.withSchema(Dir),
  Flag.withDefault(DEFAULT_ETC)
);

/** `--state`, the directory `devboxd` keeps its join token in. */
export const stateFlag = Flag.String("state").pipe(
  Flag.withDescription(
    "the directory devboxd keeps its join token in (default /var/lib/devbox)"
  ),
  Flag.withSchema(Dir),
  Flag.withDefault(DEFAULT_STATE)
);

/** `--runtime`, the directory systemd makes for `devboxd`, where it binds the workspace's socket. */
export const runtimeFlag = Flag.String("runtime").pipe(
  Flag.withDescription(
    "the directory devboxd binds the workspace agent's socket in, which systemd makes for it (default /run/devboxd)"
  ),
  Flag.withSchema(Dir),
  Flag.withDefault(path.dirname(WORKSPACE_SOCKET))
);

/** Where `devboxd` keeps its settings and its state. */
export interface Places {
  readonly etc: string;
  readonly state: string;
}

const RUNTIME_DIRECTORY = [
  "RuntimeDirectory=devboxd",
  "RuntimeDirectoryMode=0755",
];

/**
 * The unit that keeps `devboxd run` running as root, started as `self` is. It names no `User=`, so
 * systemd runs it as root. With a workspace, systemd makes `/run/devboxd` for it, `root:root 0755`,
 * where devboxd binds the agent's socket, and removes it each time devboxd stops.
 */
export const daemonUnitFile = (
  self: readonly string[],
  { etc, state }: Places,
  workspace: boolean
) =>
  [
    "[Unit]",
    "Description=devboxd, which reports this machine to a devbox hub",
    "After=network-online.target",
    "Wants=network-online.target",
    "",
    "[Service]",
    "Type=simple",
    `ExecStart=${[...self, "run", "--etc", etc, "--state", state].map(systemdQuote).join(" ")}`,
    CLEAN_STOP,
    "Restart=always",
    "RestartSec=5",
    ...(workspace ? RUNTIME_DIRECTORY : []),
    "",
    "[Install]",
    "WantedBy=multi-user.target",
    "",
  ].join("\n");

/** What `devboxd` could not do to install, run or remove its service, and what to do about it. */
export class ServiceError extends Schema.TaggedError<ServiceError>()(
  "ServiceError",
  {
    message: Schema.String,
    hint: Schema.optional(Schema.String),
  }
) {}

/** Refuses `devboxd <command>` unless it runs as root on a machine whose systemd runs. */
export const asRootWithSystemd = (command: string) =>
  Effect.gen(function* () {
    const host = yield* Host;

    if (host.uid !== 0) {
      return yield* new ServiceError({
        message: `devboxd ${command} must run as root, since devboxd is a system service`,
        hint: `run it with sudo: sudo devboxd ${command}`,
      });
    }

    if (!host.systemd) {
      return yield* new ServiceError({
        message: `devboxd ${command} needs systemd, and it does not run on this machine`,
      });
    }
  });

/** `systemctl` on the system manager, as root, failing with the first line it says when it fails. */
export const systemctl = (...args: readonly string[]) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const ran = yield* host.run(["systemctl", ...args]);

    if (ran.code !== 0) {
      const [first = ""] = ran.stderr.trim().split("\n");
      const said = first === "" ? `exit ${ran.code}` : first;

      return yield* new ServiceError({
        message: `systemctl ${args.join(" ")} failed: ${said}`,
        hint: `see why with: journalctl -u ${DAEMON_UNIT}`,
      });
    }

    return ran.stdout.trim();
  });

/** What `systemctl <verb> <unit>` says, such as active or enabled, whatever its exit code. */
export const unitSays = (verb: "is-active" | "is-enabled") =>
  Effect.gen(function* () {
    const host = yield* Host;
    const ran = yield* host.run(["systemctl", verb, DAEMON_UNIT]);

    return ran.stdout.trim();
  });

const cannot =
  (what: string, file: string) =>
  (error: { readonly reason: { readonly _tag: string } }) =>
    new ServiceError({
      message: `cannot ${what} ${file}: ${error.reason._tag}`,
    });

/** Whether `file` holds exactly `text`. */
export const holds = (file: string, text: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const now = yield* fs.readFileString(file).pipe(Effect.option);

    return Option.contains(now, text);
  });

/**
 * Leaves `file` holding `text` with `mode`, and says whether it had to write it. A file already
 * holding `text` keeps its bytes, and gets `mode` back if it lost it. A write goes to a new file
 * that is renamed into place, so a reader sees the old text or the new, never half of one.
 */
export const settleFile = (file: string, text: string, mode: number) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    if (yield* holds(file, text)) {
      yield* fs
        .chmod(file, mode)
        .pipe(Effect.mapError(cannot("set the mode of", file)));

      return false;
    }

    const temp = `${file}.${newNonce()}`;

    yield* fs.makeDirectory(path.dirname(file), { recursive: true }).pipe(
      Effect.andThen(fs.writeFileString(temp, text, { flag: "wx", mode })),
      Effect.andThen(fs.chmod(temp, mode)),
      Effect.andThen(fs.rename(temp, file)),
      Effect.tapError(() =>
        fs.remove(temp, { force: true }).pipe(Effect.ignore)
      ),
      Effect.mapError(cannot("write", file))
    );

    return true;
  });
