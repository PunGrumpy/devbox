import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { backupSetupHere } from "@devbox/daemon/backup-here.ts";
import { agentsFile } from "@devbox/machine/agents.ts";
import { appsFile } from "@devbox/machine/apps.ts";
import type { BackupPlace } from "@devbox/machine/backup-settings.ts";
import { backupPaths, parseEnv } from "@devbox/machine/backup.ts";
import { TIMED_OUT } from "@devbox/machine/host.ts";
import type { Ran } from "@devbox/machine/host.ts";
import { BACKUP_SETTINGS, seal } from "@devbox/machine/seal.ts";
import { toolsFile } from "@devbox/machine/tools.ts";
import { unitFilePath } from "@devbox/machine/unit-scope.ts";
import { Effect } from "effect";

import { makeSqlite } from "./backup.ts";
import { dataOf, recordUp, write } from "./files.ts";
import { makeMachine, ok, SELF } from "./host.ts";
import type { FakeMachine } from "./host.ts";
import { devbox, devboxInTrouble, runWith } from "./run.ts";
import type { Trouble } from "./run.ts";

interface Snapshot {
  readonly id: string;
  readonly at: string;
  readonly host: string;
}

interface Folder {
  readonly password: string;
  readonly snapshots: Snapshot[];
}

/**
 * A made-up S3 storage at `address`. `restic` on a machine it is given to answers as restic 0.18.1
 * did when it was asked the same of a real S3 server, word for word where devbox reads the words.
 */
export interface Storage {
  readonly address: string;
  /** What each bucket holds, by its folders. */
  readonly buckets: Map<string, Map<string, Folder>>;
  /** Each key id with its secret, and whether it may write or only read. */
  readonly keys: Map<string, { secret: string; mayWrite: boolean }>;
  /** Whether it answers at all. */
  up: boolean;
  /** Whether restic lists the size of a snapshot, as since 0.17. */
  listsSizes: boolean;
  /** How `restic backup` goes, or null for well. */
  failsBackup: Ran | null;
}

export const STORAGE = "https://storage.example.com";

const WORD = "made-up-word-for-the-backups";

export const PLACE: BackupPlace = {
  endpoint: STORAGE,
  region: "auto",
  bucket: "agent-backup",
  folder: "edge-7",
  keyId: "made-up-key-id",
  secret: "made-up/secret+key=",
  password: WORD,
};

const fail = (code: number, stderr: string) =>
  ({ code, stderr, stdout: "" }) satisfies Ran;

const WHERE =
  /^s3:(?<address>https:\/\/[^/]+)\/(?<bucket>[^/]+)\/(?<folder>.+)$/u;

const passwordIn = (env: Readonly<Record<string, string>>) => {
  const file = env.RESTIC_PASSWORD_FILE ?? "";

  return file === ""
    ? (env.RESTIC_PASSWORD ?? "")
    : readFileSync(file, "utf-8").trim();
};

const optionIn = (args: readonly string[], name: string) =>
  args[args.indexOf(name) + 1] ?? "";

const within = (folder: Folder, storage: Storage, args: readonly string[]) => {
  const [verb] = args;

  if (verb === "backup") {
    if (storage.failsBackup !== null) {
      return storage.failsBackup;
    }

    const made = folder.snapshots.length + 1;

    folder.snapshots.push({
      id: made.toString(16).padStart(8, "0"),
      at: `2026-12-${String(made).padStart(2, "0")}T03:31:07.691676940+07:00`,
      host: optionIn(args, "--host"),
    });

    return ok();
  }

  if (verb === "snapshots") {
    return ok(
      JSON.stringify(
        folder.snapshots
          .filter(({ host }) => host === optionIn(args, "--host"))
          .map(({ at, id }, i) => ({
            time: at,
            id: id.padEnd(64, "0"),
            short_id: id,
            tags: ["agent-backup"],
            summary: storage.listsSizes
              ? { total_bytes_processed: 1000 + i }
              : undefined,
          }))
      )
    );
  }

  return verb === "stats"
    ? ok('{"total_size":4096,"total_file_count":3}')
    : ok();
};

const restic = (
  storage: Storage,
  args: readonly string[],
  env: Readonly<Record<string, string>>
) => {
  const { address, bucket, folder } =
    WHERE.exec(env.RESTIC_REPOSITORY ?? "")?.groups ?? {};

  if (address !== storage.address || !storage.up) {
    return fail(
      TIMED_OUT,
      `Stat(<config/>) returned error, retrying after 752ms: Stat: Head "${address}/${bucket}/${folder}/config": dial tcp: lookup nowhere.example.com on 203.0.113.1:53: no such host`
    );
  }

  const key = storage.keys.get(env.AWS_ACCESS_KEY_ID ?? "");
  const at = `Is there a repository at the following location?\n${env.RESTIC_REPOSITORY}\n`;

  if (key === undefined || key.secret !== env.AWS_SECRET_ACCESS_KEY) {
    return fail(
      1,
      `Stat(<config/>) failed: Stat: Access Denied.\nFatal: unable to open config file: Stat: Access Denied.\n${at}`
    );
  }

  const folders = storage.buckets.get(bucket ?? "");
  const found = folders?.get(folder ?? "");

  if (args[0] === "init") {
    if (folders === undefined) {
      return fail(
        1,
        `Fatal: create repository at ${env.RESTIC_REPOSITORY} failed: Fatal: unable to open repository at ${env.RESTIC_REPOSITORY}: client.MakeBucket: The specified bucket does not exist\n`
      );
    }

    if (!key.mayWrite) {
      return fail(
        1,
        `Fatal: create key in repository at ${env.RESTIC_REPOSITORY} failed: client.PutObject: Access Denied\n`
      );
    }

    folders.set(folder ?? "", { password: passwordIn(env), snapshots: [] });

    return ok();
  }

  if (found === undefined) {
    return fail(
      10,
      `Fatal: repository does not exist: unable to open config file: Stat: The specified key does not exist.\n${at}`
    );
  }

  if (found.password !== passwordIn(env)) {
    return fail(12, "Fatal: wrong password or no key found\n");
  }

  if (!key.mayWrite) {
    return fail(
      1,
      "Save(<lock/f88d1c2d05>) failed: client.PutObject: Access Denied\nunable to create lock in backend: client.PutObject: Access Denied\n"
    );
  }

  return within(found, storage, args);
};

/** A storage with the bucket `PLACE` names, empty, whose keys may write in it. */
export const emptyStorage = () => {
  const storage: Storage = {
    address: STORAGE,
    buckets: new Map([[PLACE.bucket, new Map<string, Folder>()]]),
    keys: new Map([[PLACE.keyId, { secret: PLACE.secret, mayWrite: true }]]),
    up: true,
    listsSizes: true,
    failsBackup: null,
  };

  return storage;
};

const envFor = (m: FakeMachine) => ({ HOME: m.home, PATH: "/usr/bin:/bin" });

const upOn = (m: FakeMachine, args: readonly string[]) =>
  Effect.promise(async () => {
    const { code, err, out } = await devbox(envFor(m), args, { machine: m });

    return { code, stderr: err, stdout: out } satisfies Ran;
  });

/** What `m` tells a hub to seal its backup settings to. */
export const sealToOf = async (m: FakeMachine) => {
  const { value } = await runWith(m, backupSetupHere(m.home));

  if (value.sealTo === undefined) {
    throw new Error("the machine kept no key");
  }

  return value.sealTo;
};

/** `place` as the hub's page seals it for `m` now. */
export const sealedFor = async (m: FakeMachine, place: BackupPlace = PLACE) =>
  await seal(await sealToOf(m), BACKUP_SETTINGS, JSON.stringify(place));

/** Runs `devbox backup setup` on `m` with `stdin`, as the run a hub's ask starts does. */
export const setUpWith = async (m: FakeMachine, stdin: string) =>
  await devbox(envFor(m), ["backup", "setup"], { machine: m, stdin });

/** What a run that ends exits with. */
export const codeOf = async (ran: Promise<{ readonly code: number }>) => {
  const { code } = await ran;

  return code;
};

/** Runs `devbox backup setup` with one thing going wrong, as `devboxInTrouble` does. */
export const setUpInTrouble = async (
  m: FakeMachine,
  stdin: string,
  trouble?: Trouble
) => await devboxInTrouble(m, envFor(m), ["backup", "setup"], trouble, stdin);

/** Runs `devbox backup run` on `m`, as its timer does. */
export const backUpOn = async (m: FakeMachine) =>
  await devbox(envFor(m), ["backup", "run"], { machine: m });

/** How the backups on `m` are set up, as it tells a hub. */
export const backupsOn = async (m: FakeMachine) => {
  const { value } = await runWith(m, backupSetupHere(m.home));

  return value;
};

/** What the next backup on `m` runs with: what its env file holds, and the password it names. */
export const settingsOn = (m: FakeMachine) => {
  const { env } = backupPaths(m.home);

  if (!existsSync(env)) {
    return {};
  }

  const { values } = parseEnv(readFileSync(env, "utf-8"));
  const file = values.RESTIC_PASSWORD_FILE ?? "";

  return {
    repository: values.RESTIC_REPOSITORY,
    keyId: values.AWS_ACCESS_KEY_ID,
    password: existsSync(file) ? readFileSync(file, "utf-8").trim() : undefined,
  };
};

/** Has a `devbox up` on `m` only put the backup timer in place, which is all a set up asks of it. */
export const quickUp = (m: FakeMachine) => {
  m.respondLater = (argv) =>
    isUp(argv)
      ? Effect.sync(() => {
          for (const unit of ["devbox-backup.timer", "devbox-backup.service"]) {
            write(unitFilePath("user", unit, m), `${unit}\n`);
          }

          m.units.set("user:devbox-backup.timer", {
            active: true,
            enabled: true,
          });

          return ok();
        })
      : undefined;
};

const isUp = (argv: readonly string[]) =>
  SELF.every((word, i) => argv[i] === word) && argv[SELF.length] === "up";

const NOTHING = ["--agents", "none", "--apps", "none", "--tools", "none"];

/**
 * A machine `devbox up` set up, with something for a backup to take, that reaches `storage`. A
 * `devbox up` that something on it runs is a real one, on this same machine.
 */
export const machineReaching = (
  storage: Storage,
  options?: Parameters<typeof makeMachine>[0]
) => {
  const m = makeMachine(options ?? { systemd: true, userBus: true });

  recordUp(m, ["--data", dataOf(m), ...NOTHING]);
  write(agentsFile(dataOf(m)), '{"agents":[]}\n');
  write(appsFile(dataOf(m)), '{"apps":[]}\n');
  write(toolsFile(dataOf(m)), '{"tools":[]}\n');
  makeSqlite(path.join(dataOf(m), ".claude", "memory.sqlite"), 1);
  m.binaries.add("restic");
  m.binaries.add("sqlite3");

  m.answer = (url) =>
    url === storage.address && storage.up
      ? { status: 403, body: "" }
      : undefined;

  const { respond } = m;

  m.respond = (argv, env = {}) => {
    const [command, ...args] = argv;

    if (command === "restic") {
      return restic(storage, args, env);
    }

    if (command === "sqlite3") {
      const dest = /^\.backup "(?<dest>.*)"$/u.exec(args.at(-1) ?? "")?.groups
        ?.dest;

      if (dest === undefined) {
        return ok("ok\n");
      }

      makeSqlite(dest, 1);

      return ok();
    }

    return respond(argv, env);
  };

  m.respondLater = (argv) =>
    isUp(argv) ? upOn(m, argv.slice(SELF.length)) : undefined;

  return m;
};
