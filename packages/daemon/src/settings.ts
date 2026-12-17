import path from "node:path";

import {
  DaemonConfig,
  daemonConfigFile,
  daemonJoinFile,
  daemonUnloadedFile,
} from "@devbox/machine/daemon-config.ts";
import type { Workspace } from "@devbox/machine/daemon-config.ts";
import { Effect, FileSystem, Option, Schema } from "effect";

import { writeSecret } from "./dial.ts";
import { settleFile, ServiceError } from "./unit.ts";

/**
 * Where devboxd names the workspace user it carries, under its settings directory. With the
 * default `/etc/devbox`, it is the file `devbox up` reads, `carriedUserFile("/etc")`.
 */
export const workspaceFileIn = (etc: string) => path.join(etc, "workspace");

const SettingsJson = Schema.fromJsonString(DaemonConfig);

const settingsIn = (etc: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(daemonConfigFile(etc))
      .pipe(Effect.option);

    return Option.flatMap(text, Schema.decodeUnknownOption(SettingsJson));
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

/**
 * Drops `key` from the keys `daemon.json` trusts as the file holds them now, so a key an `enroll`
 * wrote since devboxd started stays, and when none is left, deletes the join token, so devboxd
 * dials no hub again. Gives the keys left, or none when it could not. Every other setting stays as
 * the file had it.
 */
export const dropTrust = (
  { etc, state }: { readonly etc: string; readonly state: string },
  key: string
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = daemonConfigFile(etc);
    const text = yield* fs.readFileString(file);
    const config = yield* Schema.decodeUnknownEffect(SettingsJson)(text);
    const left = config.trust.filter((trusted) => trusted !== key);

    yield* settleFile(file, settingsText({ ...config, trust: left }), 0o600);

    if (left.length === 0) {
      yield* fs.remove(daemonJoinFile(state), { force: true });
    }

    return left;
  }).pipe(Effect.option);
