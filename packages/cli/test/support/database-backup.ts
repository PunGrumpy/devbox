import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { serverOf } from "@devbox/daemon/databases/docker.ts";
import { loginOf } from "@devbox/daemon/databases/logins.ts";
import type { Ran } from "@devbox/machine/host.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { Effect } from "effect";

import { publish } from "./databases.ts";
import { ok } from "./host.ts";
import { backedServer } from "./project-backup.ts";
import { aSecond } from "./projects.ts";
import type { Hub, Server } from "./projects.ts";

interface Snapshot {
  readonly id: string;
  readonly host: string;
  /** When restic says it was made. */
  readonly time: string;
  readonly tags: readonly string[];
  /** What it holds, by its path under the folder of the machine it is of. */
  readonly files: ReadonlyMap<string, string>;
}

/** A restic repository that keeps what it is given, and may be shared by machines. */
export interface Bucket {
  isMade: boolean;
  /** What restic says when it fails, or null while it works. */
  fails: string | null;
  /** Whether restic cannot read all it is to back up, and keeps what it read. */
  readsSome: boolean;
  /** The logins whose snapshots restic can neither make nor read. */
  readonly spoils: Set<string>;
  readonly snapshots: Snapshot[];
}

/** A repository nobody made yet. */
export const bucket = () => {
  const made: Bucket = {
    fails: null,
    isMade: false,
    readsSome: false,
    spoils: new Set(),
    snapshots: [],
  };

  return made;
};

const failed = (stderr: string, code = 1) =>
  ({ code, stderr, stdout: "" }) satisfies Ran;

const flagIn = (args: readonly string[], flag: string) =>
  args[args.indexOf(flag) + 1] ?? "";

const retag = (repo: Bucket, id: string | undefined, tag: string) => {
  for (const [at, snapshot] of repo.snapshots.entries()) {
    if (snapshot.id === id) {
      repo.snapshots[at] = { ...snapshot, tags: [tag] };
    }
  }
};

const givenBack = (repo: Bucket, base: string, args: readonly string[]) => {
  const found = repo.snapshots.find(({ id }) => id === args[1]);

  if (found === undefined) {
    return failed(`Fatal: failed to find snapshot: no snapshot found`);
  }

  if (found.tags.some((tag) => repo.spoils.has(tag))) {
    return failed("Fatal: pack not found");
  }

  for (const [file, text] of found.files) {
    const to = path.join(flagIn(args, "--target"), base, file);

    if (`${base}${file}`.startsWith(`${flagIn(args, "--include")}/`)) {
      mkdirSync(path.dirname(to), { recursive: true });
      writeFileSync(to, text);
    }
  }

  return ok();
};

const restic = (repo: Bucket, base: string, args: readonly string[]) => {
  const [verb] = args;

  if (repo.fails !== null) {
    return failed(repo.fails);
  }

  if (verb === "cat") {
    return repo.isMade ? ok() : failed("Fatal: repository does not exist", 10);
  }

  if (verb === "init") {
    repo.isMade = true;
  }

  const host = flagIn(args, "--host");
  const tag = flagIn(args, "--tag");

  const own = repo.snapshots.filter(
    (each) =>
      each.host === host &&
      tag.split(",").every((one) => each.tags.includes(one))
  );

  if (verb === "backup") {
    if (tag.split(",").some((one) => repo.spoils.has(one))) {
      return failed("Fatal: unable to save snapshot");
    }

    const stage = args.at(-1) ?? "";

    const files = new Map(
      readdirSync(stage).map((name) => {
        const file = path.join(stage, name);

        return [file.slice(base.length), readFileSync(file, "utf-8")] as const;
      })
    );

    const id = String(repo.snapshots.length + 1).padStart(8, "0");
    const time = `${flagIn(args, "--time").replace(" ", "T")}Z`;
    repo.snapshots.push({
      files,
      host,
      id,
      time,
      tags: tag.split(","),
    });

    if (repo.readsSome) {
      return { code: 3, stderr: "", stdout: `snapshot ${id} saved\n` };
    }
  }

  if (verb === "tag") {
    retag(repo, args.at(-1), flagIn(args, "--set"));
  }

  if (verb === "snapshots") {
    return ok(
      JSON.stringify(
        own.map(({ id, tags, time }) => ({
          id,
          tags,
          time,
          short_id: id,
        }))
      )
    );
  }

  if (verb === "restore") {
    return givenBack(repo, base, args);
  }

  return ok();
};

/** A machine with docker, where PostgreSQL comes from version a, and restic on `repo`. */
export const dumpingServer = (repo = bucket()) => {
  const server = { ...backedServer(), repo };
  publish(server, "a");
  const { respond } = server.m;
  server.m.respond = (argv, env) =>
    argv[0] === "restic"
      ? restic(repo, server.m.base, argv.slice(1))
      : respond(argv, env);

  return server;
};

/** A machine `dumpingServer` made. */
export type DumpingServer = ReturnType<typeof dumpingServer>;

/** What `project` keeps in `database`, or undefined where it has nothing there. */
export const rowsOf = (
  { docker }: Server,
  database = "main",
  project = "web"
) => docker.rows.get(serverOf(database))?.get(loginOf(project));

/** Has `project` keep `rows` in `database`. */
export const keeps = (
  { docker }: Server,
  rows: string,
  { database = "main", project = "web" } = {}
) => {
  const server = serverOf(database);
  const held = docker.rows.get(server) ?? new Map<string, string>();
  held.set(loginOf(project), rows);
  docker.rows.set(server, held);
};

/** Asks for something of the backups of databases, as a hub does. */
export const askBackup = (hub: Hub, fields: Fields) =>
  hub.ask("backup-database", { by: "octocat", ...fields });

/** Asks for a dump of `main`. */
export const dump = (hub: Hub, database = "main") =>
  askBackup(hub, { act: "dump", database });

/** Asks for `database`, a new one, from a dump of `main`, the newest one unless `fields` say. */
export const restore = (hub: Hub, database: string, fields: Fields = {}) =>
  askBackup(hub, {
    act: "restore",
    database,
    engine: "postgresql",
    from: "main",
    version: "18",
    ...fields,
  });

/** How the backups of a database stand. */
export const backupOf = (hub: Hub, database = "main") =>
  Effect.map(
    hub.databases,
    (databases) => databases.find(({ name }) => name === database)?.backup
  );

/** Waits until no backup of a database runs, and gives how they stand. */
export const rested = (hub: Hub, database = "main") =>
  Effect.gen(function* () {
    for (let round = 0; round < 4000; round += 1) {
      yield* aSecond;
      const backup = yield* backupOf(hub, database);

      if (backup?.running !== true) {
        return backup;
      }
    }

    throw new Error(`the backup of ${database} did not end`);
  });

/** Dumps `main` and waits until that ended. */
export const dumped = (hub: Hub) => Effect.andThen(dump(hub), rested(hub));

/** The names in a folder, or nothing where it is not there. */
export const namesIn = (dir: string) =>
  existsSync(dir) ? readdirSync(dir).toSorted() : [];
