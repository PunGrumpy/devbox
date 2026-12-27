import path from "node:path";

import { Source } from "@devbox/machine/backup-plan.ts";
import {
  BackupFailed,
  discover,
  mustNameSnapshot,
  stageSnapshots,
} from "@devbox/machine/backup-run.ts";
import {
  DATABASE_DOWN,
  DATABASE_SETTLING,
  DatabaseName,
  DumpId,
  NO_DATABASE,
} from "@devbox/machine/database.ts";
import type { Host } from "@devbox/machine/host.ts";
import { Output, plural } from "@devbox/machine/output.ts";
import { absolutePath } from "@devbox/machine/paths.ts";
import { NO_DATA, ProjectName } from "@devbox/machine/project.ts";
import { Effect, Schema } from "effect";
import type { FileSystem } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { backUpDatabase, fetchDump } from "./databases/dumps.ts";
import type { WhileUp } from "./databases/dumps.ts";
import { readDatabases } from "./databases/files.ts";
import {
  backUpProject,
  restoreProject,
  verifyProject,
} from "./deploy/backups.ts";
import { volumesOf } from "./deploy/docker.ts";
import { asRootWithSystemd, etcFlag, stateFlag } from "./unit.ts";

const project = Argument.String("project").pipe(
  Argument.withDescription("a project of this machine, such as web"),
  Argument.withSchema(ProjectName)
);

const places = { etc: etcFlag, state: stateFlag };

const run = Command.make(
  "run",
  { ...places, project },
  ({ etc, project: name, state }) =>
    Effect.gen(function* () {
      yield* asRootWithSystemd("backup run");

      if ((yield* volumesOf(name)).length === 0) {
        return yield* new BackupFailed({ message: `${name}: ${NO_DATA}` });
      }

      yield* backUpProject({ etc, state }, name, { byHand: true });
      yield* (yield* Output).success(`backed up ${name}`);
    })
).pipe(
  Command.withDescription(
    "Back up the folders a project keeps to the repository in /etc/devbox/backup/env now, and prune its old backups"
  )
);

const verify = Command.make(
  "verify",
  { ...places, project },
  ({ etc, project: name, state }) =>
    Effect.andThen(
      asRootWithSystemd("backup verify"),
      verifyProject({ etc, state }, name)
    )
).pipe(
  Command.withDescription(
    "Check the repository, then restore the SQLite files of a project's latest backup to a temporary folder and open each one"
  )
);

const restore = Command.make(
  "restore",
  {
    ...places,
    project,
    target: Argument.String("target-dir").pipe(
      Argument.withDescription("a new or empty folder to restore into")
    ),
    snapshot: Flag.String("snapshot").pipe(
      Flag.withDescription("restic snapshot id"),
      Flag.withDefault("latest")
    ),
  },
  ({ etc, project: name, snapshot, state, target }) =>
    Effect.gen(function* () {
      yield* mustNameSnapshot(snapshot);
      yield* asRootWithSystemd("backup restore");
      yield* restoreProject(
        { etc, state },
        { snapshot, into: target, project: name }
      );
    })
).pipe(
  Command.withDescription(
    "Restore a backup of a project into a folder only root opens. It changes no volume and no container"
  )
);

const database = Argument.String("database").pipe(
  Argument.withDescription("a database of this machine, such as main"),
  Argument.withSchema(DatabaseName)
);

const asItIs: WhileUp<FileSystem.FileSystem | Host> = (needsServer) =>
  needsServer;

const runDatabase = Command.make(
  "run",
  {
    ...places,
    database,
    accept: Flag.String("accept").pipe(
      Flag.withDescription(
        "a project whose dumps another machine made, or one before this database: go on from what it has now. Repeat it for more"
      ),
      Flag.withSchema(ProjectName),
      Flag.atLeast(0)
    ),
  },
  ({ accept, database: name, etc, state }) =>
    Effect.gen(function* () {
      yield* asRootWithSystemd("backup database run");
      const { records } = yield* readDatabases({ etc, state });
      const record = records.find((each) => each.name === name);

      if (record === undefined) {
        return yield* new BackupFailed({ message: `${name}: ${NO_DATABASE}` });
      }

      if (record.last.outcome === "settling" || record.leaving) {
        return yield* new BackupFailed({
          message: `${name}: ${DATABASE_SETTLING}`,
        });
      }

      if (record.live === null) {
        return yield* new BackupFailed({
          message: `${name}: ${DATABASE_DOWN}`,
        });
      }

      yield* backUpDatabase({ etc, state }, record, {
        accept,
        whileUp: asItIs,
      });
      yield* (yield* Output).success(`backed up ${name}`);
    })
).pipe(
  Command.withDescription(
    "Dump a database to the repository in /etc/devbox/backup/env now, and prune its old dumps"
  )
);

const fetchDatabase = Command.make(
  "fetch",
  {
    ...places,
    database,
    target: Argument.String("target-dir").pipe(
      Argument.withDescription("a new or empty folder to leave the dump in")
    ),
    dump: Flag.String("snapshot").pipe(
      Flag.withDescription("restic snapshot id"),
      Flag.withSchema(DumpId),
      Flag.withDefault("latest")
    ),
  },
  ({ database: name, dump, etc, state, target }) =>
    Effect.gen(function* () {
      yield* asRootWithSystemd("backup database fetch");

      const fetched = yield* fetchDump(
        { etc, state },
        { dump, database: name },
        target
      );

      const out = yield* Output;
      yield* out.success(
        `left ${plural(fetched.dumps, "file")} in ${fetched.target}`
      );
      yield* out.log(
        "docs/databases.md says how to read one into a server with pg_restore."
      );
    })
).pipe(
  Command.withDescription(
    "Leave a dump of a database in a folder only root opens, one file for each project. It changes no database"
  )
);

const databases = Command.make("database").pipe(
  Command.withSubcommands([runDatabase, fetchDatabase]),
  Command.withDescription(
    "Back up a database of this machine, and bring a dump back"
  )
);

const sourceIn = (named: string) => {
  const at = named.indexOf("=");

  return Schema.decodeUnknownEffect(Source)({
    name: named.slice(0, at),
    path: named.slice(at + 1),
  }).pipe(
    Effect.mapError(
      () =>
        new BackupFailed({
          message: `${JSON.stringify(named)} is not <volume>=<path>`,
        })
    )
  );
};

const stage = Command.make(
  "stage",
  {
    work: Flag.String("work").pipe(
      Flag.withDescription("the folder to leave the snapshots in")
    ),
    sources: Argument.String("volume=path").pipe(
      Argument.withDescription("a volume, and the folder docker keeps it in"),
      Argument.variadic({ min: 1 })
    ),
  },
  ({ sources, work }) =>
    Effect.gen(function* () {
      const plan = yield* discover(
        absolutePath(path.join(work, "sqlite")),
        yield* Effect.forEach(sources, sourceIn)
      );

      yield* stageSnapshots(plan, {
        env: {},
        excludes: path.join(work, "sqlite-excludes"),
        keepsOwners: true,
      });
    })
).pipe(
  Command.withDescription(
    "What a backup runs in its sandbox to snapshot the SQLite files in a project's volumes. Not for you to run"
  )
);

/** `devboxd backup`, for the person at the machine. Of these a hub can ask only for a run. */
export const backup = Command.make("backup").pipe(
  Command.withSubcommands([run, verify, restore, databases, stage]),
  Command.withDescription(
    "Back up the folders of this machine's projects and its databases, check a backup, and bring one back"
  )
);
