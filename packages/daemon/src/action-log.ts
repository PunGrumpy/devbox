import { constants } from "node:fs";
import { mkdir, open } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import path from "node:path";

import { Effect, Option, Schema } from "effect";

import { daemonLogDir } from "./unit.ts";

/** Where devboxd records every op a hub asked of it, under the machine's `/`. */
export const actionLogFile = (rootDir: string) =>
  path.join(daemonLogDir(rootDir), "actions.log");

/** Why devboxd did not write its action log, which it then writes nothing through. */
export class ActionLogError extends Schema.TaggedError<ActionLogError>()(
  "ActionLogError",
  { message: Schema.String }
) {}

const together = (...flags: readonly number[]) =>
  flags.reduce((all, flag) => all + flag, 0);

const DIR_FLAGS = together(
  constants.O_RDONLY,
  constants.O_DIRECTORY,
  constants.O_NOFOLLOW
);

const FILE_FLAGS = together(
  constants.O_WRONLY,
  constants.O_APPEND,
  constants.O_CREAT,
  constants.O_NOFOLLOW
);

const ownUid = () => process.geteuid?.() ?? -1;

const refuse = (message: string) => {
  throw new Error(message);
};

const checkedDir = async (dir: string) => {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const handle = await open(dir, DIR_FLAGS);

  try {
    const stat = await handle.stat();

    if (!stat.isDirectory() || stat.uid !== ownUid()) {
      refuse(`${dir} is not a directory devboxd's user owns`);
    }

    await handle.chmod(0o700);

    return handle;
  } catch (error) {
    await handle.close();
    throw error;
  }
};

const inDir = (dir: FileHandle, dirPath: string, name: string) =>
  path.join(
    process.platform === "linux" ? `/proc/self/fd/${dir.fd}` : dirPath,
    name
  );

const appendChecked = async (file: string, text: string) => {
  const dirPath = path.dirname(file);
  const dir = await checkedDir(dirPath);

  try {
    const handle = await open(
      inDir(dir, dirPath, path.basename(file)),
      FILE_FLAGS,
      0o600
    );

    try {
      const stat = await handle.stat();

      if (!stat.isFile() || stat.uid !== ownUid() || stat.nlink !== 1) {
        refuse(`${file} is not a file devboxd's user owns alone`);
      }

      await handle.chmod(0o600);
      await handle.appendFile(text);
    } finally {
      await handle.close();
    }
  } finally {
    await dir.close();
  }
};

const Thrown = Schema.Struct({ message: Schema.String });

const checked = (write: () => Promise<void>) =>
  Effect.tryPromise({
    try: write,
    catch: Schema.decodeUnknownOption(Thrown),
  }).pipe(
    Effect.mapError(
      (thrown) =>
        new ActionLogError({
          message: Option.match(thrown, {
            onNone: () => "an unknown error",
            onSome: ({ message }) => message,
          }),
        })
    )
  );

/**
 * Leaves the action log's directory a real directory, not a link, that this process's user owns,
 * with mode 0700, made if it was missing. Fails, and changes nothing, on a link or another owner.
 */
export const settleActionLogDir = (rootDir: string) =>
  checked(async () => {
    const dir = await checkedDir(daemonLogDir(rootDir));
    await dir.close();
  });

/**
 * Appends `text` to the action log `file`, and fails without writing a byte unless its directory
 * passes `settleActionLogDir`'s checks and the file is a regular file, not a link, that this
 * process's user owns under one name. Each write checks again and sets 0700 and 0600 back. Nothing
 * is opened through a link: the directory is opened first, and on Linux the file is opened inside
 * that open directory, by its `/proc/self/fd` path, so swapping the directory for a link while it
 * writes reaches nothing else. On Linux it never opens the file by its path: without `/proc` the
 * write fails, and so the op is refused. Elsewhere, where there is no `/proc`, it opens it by path.
 */
export const appendToActionLog = (file: string, text: string) =>
  checked(async () => {
    await appendChecked(file, text);
  });
