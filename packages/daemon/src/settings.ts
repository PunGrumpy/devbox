import path from "node:path";

import {
  DaemonConfig,
  daemonConfigFile,
  daemonJoinFile,
} from "@devbox/machine/daemon-config.ts";
import type { Workspace } from "@devbox/machine/daemon-config.ts";
import { Effect, FileSystem, Option, Schema } from "effect";

import { settleFile, ServiceError } from "./unit.ts";

/**
 * Where devboxd names the workspace user it carries, under its settings directory. With the
 * default `/etc/devbox`, it is the file `devbox up` reads, `carriedUserFile("/etc")`.
 */
export const workspaceFileIn = (etc: string) => path.join(etc, "workspace");

const SettingsJson = Schema.fromJsonString(DaemonConfig);

/**
 * The workspace `<etc>/daemon.json` names, or null when it names none, is not there, or does not
 * hold devboxd's settings.
 */
export const workspaceNamedIn = (etc: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(daemonConfigFile(etc))
      .pipe(Effect.option);

    const config = Option.flatMap(
      text,
      Schema.decodeUnknownOption(SettingsJson)
    );

    return Option.match(config, {
      onNone: () => null,
      onSome: ({ workspace }) => workspace,
    });
  });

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
