import path from "node:path";

import {
  DaemonConfig,
  daemonConfigFile,
  daemonUnloadedFile,
} from "@devbox/machine/daemon-config.ts";
import type { Workspace } from "@devbox/machine/daemon-config.ts";
import { Host } from "@devbox/machine/host.ts";
import { lockFile } from "@devbox/machine/lock.ts";
import { Effect, FileSystem, Option, Schema } from "effect";

import { writeSecret } from "./dial.ts";
import { settleFile, ServiceError } from "./unit.ts";

/**
 * Where devboxd names the workspace user it carries, under its settings directory. With the
 * default `/etc/devbox`, it is the file `devbox up` reads, `carriedUserFile("/etc")`.
 */
export const workspaceFileIn = (etc: string) => path.join(etc, "workspace");

/** The file whose lock an `enroll` or a leave holds while it changes what devboxd reads. */
export const settingsLockFile = (rootDir: string) =>
  path.join(rootDir, "run", "devboxd.lock");

/**
 * Runs `change` while no other devboxd process changes the settings or the join token, and fails at
 * once when one does. A killed `enroll` holds up nothing, as `lockFile` says.
 */
export const aloneWithSettings = <A, E, R>(change: Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Effect.flatMap(Host, ({ rootDir }) =>
      lockFile(settingsLockFile(rootDir)).pipe(
        Effect.mapError(({ held, message }) =>
          held
            ? new ServiceError({
                message: `cannot lock ${settingsLockFile(rootDir)}: an enroll or a leave is changing devboxd's settings`,
                hint: "run this again in a minute",
              })
            : new ServiceError({
                message: `cannot lock ${settingsLockFile(rootDir)}: ${message}`,
              })
        )
      )
    ),
    () => change,
    (lock) =>
      Effect.sync(() => {
        lock.close();
      })
  );

/** `daemon.json`'s text, read as devboxd's settings. */
export const SettingsJson = Schema.fromJsonString(DaemonConfig);

const settingsIn = (etc: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(daemonConfigFile(etc))
      .pipe(Effect.option);

    return Option.flatMap(text, Schema.decodeUnknownOption(SettingsJson));
  });

/**
 * The settings an `enroll` starts from: what `<etc>/daemon.json` holds, or none when it is not there.
 * One that is there and does not hold them fails, since nobody can tell what it allowed.
 */
export const settingsBefore = (etc: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = daemonConfigFile(etc);
    const before = yield* settingsIn(etc);
    const there = yield* fs.exists(file).pipe(Effect.orElseSucceed(() => true));

    if (Option.isNone(before) && there) {
      return yield* new ServiceError({
        message: `${file} does not hold devboxd's settings, so this run cannot tell which keys and ops to keep`,
        hint: "mend it, or remove it and run this again with every --trust, --ops and --name this machine needs",
      });
    }

    return before;
  });

/**
 * The workspace `<etc>/daemon.json` names, or null when it names none, is not there, or does not
 * hold devboxd's settings.
 */
export const workspaceNamedIn = (etc: string) =>
  Effect.map(settingsIn(etc), (config) =>
    Option.match(config, {
      onNone: () => null,
      onSome: ({ workspace }) => workspace,
    })
  );

/** The hub `<etc>/daemon.json` names, or none when it is not there or does not hold its settings. */
export const hubNamedIn = (etc: string) =>
  Effect.map(settingsIn(etc), (config) =>
    Option.map(config, ({ hubUrl }) => hubUrl)
  );

/** Says on disk that devboxd has yet to start on what `enroll` is about to change. */
export const markUnloaded = (state: string) =>
  writeSecret(daemonUnloadedFile(state), "").pipe(
    Effect.mapError(
      (error) =>
        new ServiceError({
          message: `cannot write ${daemonUnloadedFile(state)}: ${error.reason._tag}`,
        })
    )
  );

/** Whether an `enroll` before this one changed something and never saw devboxd start on it. */
export const isUnloaded = (state: string) =>
  Effect.flatMap(FileSystem.FileSystem, (fs) =>
    fs.exists(daemonUnloadedFile(state)).pipe(Effect.orElseSucceed(() => false))
  );

/** Says on disk that devboxd has started on everything `enroll` changed. */
export const markLoaded = (state: string) =>
  Effect.flatMap(FileSystem.FileSystem, (fs) =>
    fs.remove(daemonUnloadedFile(state), { force: true }).pipe(
      Effect.mapError(
        (error) =>
          new ServiceError({
            message: `cannot remove ${daemonUnloadedFile(state)}: ${error.reason._tag}`,
          })
      )
    )
  );

/** `daemon.json`'s text for `config`, as `enroll` writes it and `leave` writes it again. */
export const settingsText = (config: DaemonConfig) =>
  `${JSON.stringify(Schema.encodeSync(DaemonConfig)(config), null, 2)}\n`;

/**
 * Leaves `<etc>/workspace` holding the user `workspace` names and a newline, `0644`, or removes it
 * when `workspace` is null. Gives whether it changed the file.
 */
export const settleWorkspaceFile = (etc: string, workspace: Workspace | null) =>
  Effect.gen(function* () {
    const file = workspaceFileIn(etc);

    if (workspace !== null) {
      return yield* settleFile(file, `${workspace.user}\n`, 0o644);
    }

    const fs = yield* FileSystem.FileSystem;
    const there = yield* fs.exists(file).pipe(Effect.orElseSucceed(() => true));

    yield* fs.remove(file, { force: true }).pipe(
      Effect.mapError(
        (error) =>
          new ServiceError({
            message: `cannot remove ${file}: ${error.reason._tag}`,
          })
      )
    );

    return there;
  });
