import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import { ENGINE } from "@/lib/databases";
import type { DatabaseName, DatabaseVersion } from "@/lib/databases";
import { opPath, settle } from "@/lib/ops";
import { WAIT_MS } from "@/lib/wait";

const HTTP_OK = 200;
const HTTP_ACCEPTED = 202;

interface Asking {
  readonly body: Readonly<Record<string, boolean | string | readonly string[]>>;
  readonly database: DatabaseName;
  readonly fallback: string;
  readonly op: "backup-database" | "database";
}

const ask = async (
  { body, database: { machine, name }, fallback, op }: Asking,
  request: FetchLike
) =>
  await settle(
    request(opPath(machine, op), {
      body: JSON.stringify({ ...body, database: name }),
      cache: "no-store",
      headers: { "content-type": "application/json" },
      method: "POST",
      signal: AbortSignal.timeout(WAIT_MS[op]),
    }),
    (status) => (status === HTTP_ACCEPTED || status === HTTP_OK ? name : null),
    fallback,
    `${machine} may have started. The database's page shows whether it did.`
  );

/** Has a machine make a new, empty database. It answers before the database is up. */
export const requestDatabase = async (
  database: DatabaseName,
  version: DatabaseVersion,
  request: FetchLike = askOnce
) =>
  await ask(
    {
      database,
      body: { version, act: "make", engine: ENGINE },
      fallback: `${database.machine} did not take the database.`,
      op: "database",
    },
    request
  );

/**
 * Has a machine bring a database to the newest image of its version, which is also how one that
 * failed is tried again, a restore from the same dump among them.
 */
export const requestUpdate = async (
  database: DatabaseName,
  request: FetchLike = askOnce
) =>
  await ask(
    {
      database,
      body: { act: "update" },
      fallback: `${database.machine} did not start that.`,
      op: "database",
    },
    request
  );

/** A project to connect, and the name its env file gets the address under. */
export interface ConnectAsked {
  readonly env: string;
  readonly project: string;
  /** Whether the address may take the place of a value the project set under that name. */
  readonly replace: boolean;
}

/** Has a machine write a database's address to a project's env file, which its next deploy reads. */
export const requestConnect = async (
  database: DatabaseName,
  { env, project, replace }: ConnectAsked,
  request: FetchLike = askOnce
) =>
  await ask(
    {
      database,
      body: { env, project, replace, act: "connect" },
      fallback: `${database.machine} did not connect ${project}.`,
      op: "database",
    },
    request
  );

/** Has a machine take a database away from a project. What the project stored stays in it. */
export const requestDisconnect = async (
  database: DatabaseName,
  project: string,
  request: FetchLike = askOnce
) =>
  await ask(
    {
      database,
      body: { project, act: "disconnect" },
      fallback: `${database.machine} did not disconnect ${project}.`,
      op: "database",
    },
    request
  );

/** Has a machine back a database up now. */
export const requestDump = async (
  database: DatabaseName,
  request: FetchLike = askOnce
) =>
  await ask(
    {
      database,
      body: { act: "dump" },
      fallback: `${database.machine} did not start the backup.`,
      op: "backup-database",
    },
    request
  );

/** What a new database is made from: a dump of another, and the projects to leave out of it. */
export interface RestoreAsked {
  readonly dump: string;
  readonly from: string;
  readonly version: DatabaseVersion;
  readonly without: readonly string[];
}

/** Has a machine make a new database from a dump of another, which stays as it is. */
export const requestRestore = async (
  database: DatabaseName,
  { dump, from, version, without }: RestoreAsked,
  request: FetchLike = askOnce
) => {
  const body = { dump, from, version, act: "restore", engine: ENGINE };

  return await ask(
    {
      database,
      body: without.length === 0 ? body : { ...body, without },
      fallback: `${database.machine} did not start the restore.`,
      op: "backup-database",
    },
    request
  );
};

/** Takes a database off its machine. Its volume stays there, and its dumps in the repository. */
export const requestDatabaseRemoval = async (
  { machine, name }: DatabaseName,
  request: FetchLike = askOnce
) =>
  await settle(
    request(
      `${opPath(machine, "database")}?${new URLSearchParams({ database: name }).toString()}`,
      {
        cache: "no-store",
        method: "DELETE",
        signal: AbortSignal.timeout(WAIT_MS["remove-database"]),
      }
    ),
    (status) => (status === HTTP_OK ? name : null),
    `${machine} did not remove the database.`,
    `${machine} may have removed the database. It leaves this page once it is gone.`
  );
