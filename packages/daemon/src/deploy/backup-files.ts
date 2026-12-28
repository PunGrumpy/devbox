import path from "node:path";

import { BackupFailed, mustBeOwn } from "@devbox/machine/backup-run.ts";
import type { Repository } from "@devbox/machine/backup-run.ts";
import { namesRepository, parseEnv } from "@devbox/machine/backup.ts";
import { Host } from "@devbox/machine/host.ts";
import { absolutePath } from "@devbox/machine/paths.ts";
import { Effect, FileSystem, Option } from "effect";

import type { ProjectPlaces } from "./files.ts";

/** Where the backups of projects are set up, and where devboxd keeps what it writes for them. */
export type BackupPlaces = Pick<ProjectPlaces, "etc" | "state">;

/** The file a person writes the repository, its password and its keys in, which only root reads. */
export const backupEnvFile = ({ etc }: BackupPlaces) =>
  path.join(etc, "backup", "env");

/** The folder devboxd keeps what it writes for backups in. */
export const backupDir = ({ state }: BackupPlaces) =>
  path.join(state, "backup");

/** The folders under `backupDir` with one for each thing of a kind devboxd backs up. */
export const BACKED_UP = ["projects", "databases"] as const;

/** What devboxd writes for the backups of `project`. */
export const backupFiles = (places: BackupPlaces, project: string) => {
  const dir = path.join(backupDir(places), "projects", project);
  const work = path.join(dir, "work");

  return {
    dir,
    work,
    last: path.join(dir, "last.json"),
    begun: path.join(dir, "begun"),
    stage: absolutePath(path.join(work, "sqlite")),
    excludes: path.join(work, "sqlite-excludes"),
    env: path.join(dir, "restic.env"),
  };
};

/**
 * What devboxd writes for the backups of `database`, and the folder it puts one to restore in. `begun`
 * is a folder with a file for each login whose backups began here.
 */
export const databaseBackupFiles = (places: BackupPlaces, database: string) => {
  const dir = path.join(backupDir(places), "databases", database);
  const work = path.join(dir, "work");

  return {
    dir,
    work,
    last: path.join(dir, "last.json"),
    begun: path.join(dir, "begun"),
    dumps: path.join(dir, "dumps.json"),
    restore: path.join(dir, "restore"),
    stage: absolutePath(path.join(work, "dump")),
  };
};

const PASSWORD_FILE = "RESTIC_PASSWORD_FILE";

const TAKEN = /^(?:\/|local:\/|(?:azure|b2|rest|s3|swift):)/u;

type Env = Readonly<Record<string, string>>;

const envText = (places: BackupPlaces) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    return yield* fs
      .readFileString(backupEnvFile(places))
      .pipe(Effect.orElseSucceed(() => ""));
  });

/** Whether someone set backups of projects up here: the env file names a repository. */
export const isSetUp = (places: BackupPlaces) =>
  Effect.map(envText(places), (text) => namesRepository(parseEnv(text)));

/** What the env file sets, whatever else is wrong with it, to keep out of what devboxd says. */
export const envHere = (places: BackupPlaces) =>
  Effect.map(envText(places), (text) => parseEnv(text).values satisfies Env);

const mustBeRoots = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* mustBeOwn(file);

    const mode = Option.map(
      yield* fs.stat(file).pipe(Effect.option),
      (info) => info.mode % 0o100
    );

    if (Option.exists(mode, (others) => others !== 0)) {
      return yield* new BackupFailed({
        message: `others than root may open ${file}`,
        hint: `run: sudo chmod 600 ${file}`,
      });
    }
  });

const passwordIn = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* mustBeRoots(file);

    return yield* fs.readFileString(file).pipe(
      Effect.map((text) => text.trim()),
      Effect.mapError(
        () => new BackupFailed({ message: `devboxd cannot read ${file}` })
      )
    );
  });

const mustHave = (tools: readonly string[]) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const missing = yield* Effect.filter(tools, (name) =>
      Effect.map(host.which(name), (found) => !found)
    );

    if (missing.length > 0) {
      return yield* new BackupFailed({
        message: `${missing.join(" and ")} ${missing.length === 1 ? "is" : "are"} not installed`,
        hint: `run: sudo apt-get install ${missing.join(" ")}`,
      });
    }
  });

/** The snapshots of `project` in a repository, told from every other's by this tag. */
export const tagOf = (project: string) => `project-${project}`;

/** The snapshots of `database` in a repository, told from every other's by this tag. */
export const databaseTagOf = (database: string) => `database-${database}`;

/**
 * The repository in the env file, for the snapshots under `tag`, once the machine has `tools`.
 * The password comes in the environment, wherever the file said it was.
 */
export const repositoryFor = (
  places: BackupPlaces,
  tag: string,
  tools: readonly string[]
) =>
  Effect.gen(function* () {
    const machine = yield* Host;
    const file = backupEnvFile(places);
    const { invalid, values } = parseEnv(yield* envText(places));

    if (invalid.length > 0) {
      return yield* new BackupFailed({
        message: `line ${invalid.join(", ")} of ${file} is not NAME=value`,
      });
    }

    if (!namesRepository({ values })) {
      return yield* new BackupFailed({
        message: `RESTIC_REPOSITORY is not set in ${file}`,
      });
    }

    yield* mustBeRoots(file);

    if (!TAKEN.test(values.RESTIC_REPOSITORY ?? "")) {
      return yield* new BackupFailed({
        message: `devboxd does not back up to the kind of repository ${file} names`,
        hint: "it takes s3:, b2:, azure:, swift:, rest: and a full path",
      });
    }

    yield* mustHave(tools);
    const { [PASSWORD_FILE]: passwordFile = "", ...others } = values;

    const password: Env =
      passwordFile === ""
        ? {}
        : { RESTIC_PASSWORD: yield* passwordIn(passwordFile) };

    const named = values.RESTIC_HOST ?? "";
    const host = named === "" ? machine.hostname : named;

    return {
      host,
      tag,
      env: {
        ...others,
        ...password,
        RESTIC_CACHE_DIR: path.join(backupDir(places), "cache"),
        RESTIC_HOST: host,
      },
      shows: false,
    } satisfies Repository;
  });

/** The folder a repository is in, or null for one that is not on this machine. */
export const repositoryFolder = ({ env }: Pick<Repository, "env">) => {
  const { RESTIC_REPOSITORY: named = "" } = env;
  const folder = named.replace(/^local:/u, "");

  return folder.startsWith("/") ? path.resolve(folder) : null;
};

/** `env` as systemd reads an `EnvironmentFile=`. */
export const environmentFile = (env: Env) =>
  Object.entries(env)
    .map(
      ([name, value]) => `${name}="${value.replaceAll(/["\\$`]/gu, "\\$&")}"\n`
    )
    .join("");
