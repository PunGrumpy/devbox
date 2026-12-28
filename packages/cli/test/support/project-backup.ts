import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import {
  backupDir,
  backupEnvFile,
  backupFiles,
} from "@devbox/daemon/deploy/backup-files.ts";
import { volumeOf } from "@devbox/daemon/deploy/docker.ts";
import { JAIL_UNIT } from "@devbox/daemon/deploy/jail.ts";
import { parseEnv } from "@devbox/machine/backup.ts";
import type { Ran, Host } from "@devbox/machine/host.ts";
import { lockFile } from "@devbox/machine/lock.ts";
import type { ProjectSpec } from "@devbox/machine/project.ts";
import { Effect } from "effect";
import type { FileSystem } from "effect";
import { constUndefined } from "effect/Function";

import { withBackupTools } from "./backup.ts";
import type { FakeRepo } from "./backup.ts";
import { mountpointIn } from "./docker.ts";
import { ok } from "./host.ts";
import { aSecond, serverWith, WEB } from "./projects.ts";
import type { Hub, Server } from "./projects.ts";
import { devboxd } from "./run.ts";

/** A project that keeps `/app/data`. */
export const KEEPING: ProjectSpec = { ...WEB, data: ["/app/data"] };

/** The password of every repository here. */
export const PASSWORD = 'made-up "pass" $HOME \\ word';

/** What a person writes to set up backups to a bucket. */
export const BUCKET = `RESTIC_REPOSITORY=s3:https://acct.storage.example.com/projects/box
RESTIC_PASSWORD=${PASSWORD}
AWS_ACCESS_KEY_ID=made-up-id
AWS_SECRET_ACCESS_KEY=made-up-key
AWS_DEFAULT_REGION=auto
`;

/** A command devboxd ran in its sandbox. */
export interface InJail {
  readonly argv: readonly string[];
  readonly properties: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

/** A machine whose projects are backed up, and what ran there. */
export interface BackedServer extends Server {
  readonly repo: FakeRepo;
  readonly jails: InJail[];
  /** Every command devboxd ran as root outside a sandbox. */
  readonly bare: (readonly string[])[];
  /** What a command in the sandbox does instead, or undefined for what it is. */
  inJail: (argv: readonly string[]) => Effect.Effect<Ran> | undefined;
}

/** Sets backups up on a machine, as a person does. */
export const setUpBackups = ({ etc }: Server, env = BUCKET) => {
  mkdirSync(path.join(etc, "backup"), { recursive: true });
  writeFileSync(path.join(etc, "backup/env"), env, { mode: 0o600 });
};

const move = (from: string, to: string) =>
  Effect.sync(() => {
    if (existsSync(from)) {
      renameSync(from, to);
    }
  });

/**
 * Runs `during` as if nobody had set backups up yet. How many seconds go by in there depends on this
 * computer, and devboxd backs up a project it never did as soon as it looks.
 */
export const beforeSetUp = <A, E, R>(
  server: Server,
  during: Effect.Effect<A, E, R>
) => {
  const file = backupEnvFile(server);
  const held = `${file}.held`;

  return Effect.acquireUseRelease(
    move(file, held),
    () => during,
    () => move(held, file)
  );
};

/**
 * Runs `during` while another backup runs on the machine, so devboxd starts none of its own, however
 * many seconds go by in there.
 */
export const whileAnotherRuns = <A, E, R>(
  server: Server,
  during: Effect.Effect<A, E, R>
) =>
  Effect.acquireUseRelease(
    Effect.orDie(lockFile(path.join(backupDir(server), "lock"))),
    () => during,
    (lock) =>
      Effect.sync(() => {
        lock.close();
      })
  );

/** Leaves `projects` backed up when the clock began, so none is due before the first night. */
export const backedUpBefore = (
  server: Server,
  ...projects: readonly string[]
) => {
  for (const project of projects) {
    const { dir, last } = backupFiles(server, project);
    mkdirSync(dir, { recursive: true });
    writeFileSync(last, '{"last":"ok","at":"1970-01-01T00:00:00.001Z"}');
  }
};

const environmentIn = (file: string) => {
  const { values } = parseEnv(readFileSync(file, "utf-8"));

  return Object.fromEntries(
    Object.entries(values).map(([name, value]) => [
      name,
      value.replaceAll(/\\(?<escaped>["\\$`])/gu, "$<escaped>"),
    ])
  );
};

const spawned = async (
  argv: readonly string[],
  env: Readonly<Record<string, string>>
) => {
  const child = Bun.spawn([...argv], {
    env: { PATH: process.env.PATH, ...env },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });

  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return { code, stderr, stdout } satisfies Ran;
};

/**
 * A machine with docker, restic, sqlite3 and systemd, and backups of projects not set up yet. The
 * sandbox runs its command on the same machine. With `real`, restic and sqlite3 are this computer's.
 */
export const backedServer = (real = false) => {
  const server = serverWith();
  const { m } = server;
  m.self = ["/opt/devboxd/devboxd"];
  const { respond: byDocker } = m;
  const repo = withBackupTools(m);
  const { respond: byTools } = m;
  let depth = 0;

  const backed: BackedServer = {
    ...server,
    repo,
    bare: [],
    inJail: constUndefined,
    jails: [],
  };

  m.respond = (argv, env) => {
    if (depth === 0) {
      backed.bare.push(argv);
    }

    if (argv[0] === "systemctl") {
      return ok();
    }

    return byDocker(argv, env) ?? byTools(argv, env);
  };

  const jailed = (argv: readonly string[]) => {
    const at = argv.indexOf("--");

    const inner = argv.slice(at + 1).map((arg) => arg.replaceAll("$$", "$"));

    const properties = argv
      .slice(0, at)
      .flatMap((arg) =>
        arg.startsWith("--property=") ? [arg.slice("--property=".length)] : []
      );

    const file = properties
      .find((each) => each.startsWith("EnvironmentFile="))
      ?.slice("EnvironmentFile=".length);

    const env = file === undefined ? {} : environmentIn(file);
    backed.jails.push({ argv: inner, env, properties });

    const isSelf = m.self.every((arg, i) => inner[i] === arg);

    const itself = Effect.promise(async () => {
      const { code, err, out } = await devboxd(m, inner.slice(m.self.length));

      return { code, stderr: err, stdout: out } satisfies Ran;
    });

    return Effect.acquireUseRelease(
      Effect.sync(() => {
        depth += 1;
      }),
      () =>
        backed.inJail(inner) ?? (isSelf ? itself : m.host.run(inner, { env })),
      () =>
        Effect.sync(() => {
          depth -= 1;
        })
    );
  };

  m.respondLater = (argv, env = {}) => {
    if (argv.includes(`--unit=${JAIL_UNIT}`)) {
      return jailed(argv);
    }

    if (real && (argv[0] === "restic" || argv[0] === "sqlite3")) {
      return Effect.promise(async () => await spawned(argv, env));
    }
  };

  return backed;
};

/** The folder on the machine that holds `at` of a project's container. */
export const folderOf = ({ m }: Server, project = "web", at = "/app/data") =>
  mountpointIn(m.base, volumeOf(project, at));

/** Waits until no backup of `project` runs, and gives how they stand. */
export const rested = (hub: Hub, project = "web") =>
  Effect.gen(function* () {
    for (let round = 0; round < 4000; round += 1) {
      yield* aSecond;
      const { backup } = yield* hub.project(project);

      if (backup?.running !== true) {
        return backup;
      }

      yield* Effect.promise(async () => {
        await Bun.sleep(4);
      });
    }

    throw new Error(`a backup of ${project} did not end`);
  }) satisfies Effect.Effect<unknown, unknown, FileSystem.FileSystem | Host>;

/** Asks for a backup of `project`, as a hub does. */
export const askBackup = (hub: Hub, project = "web") =>
  hub.ask("backup-project", { project });

/** Asks for a backup of `project` and waits for its end. */
export const backedUp = (hub: Hub, project = "web") =>
  Effect.andThen(askBackup(hub, project), rested(hub, project));
