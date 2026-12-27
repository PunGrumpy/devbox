import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";

import { Host } from "@devbox/machine/host.ts";
import { Effect } from "effect";

import { DockerError, reasonOf } from "../deploy/docker.ts";
import { serverOf } from "./docker.ts";

const SQL_MS = 15_000;

/** The most sessions one project may have open in a database, which leaves room for the others. */
export const MOST_SESSIONS = 40;

const ROUNDS = 4096;

/**
 * The login a project has in a database's server, and the one database there it owns. The prefix
 * keeps a project named `postgres` from getting the owner's login.
 */
export const loginOf = (project: string) =>
  `project_${project.replaceAll("-", "_")}`;

const beforePassword = (project: string) => `postgresql://${loginOf(project)}:`;

const afterPassword = (database: string, project: string) =>
  `@${serverOf(database)}:5432/${loginOf(project)}`;

/** The address `project` reaches its part of `database` at. */
export const addressOf = (
  database: string,
  project: string,
  password: string
) => `${beforePassword(project)}${password}${afterPassword(database, project)}`;

/** Whether `value` is an address `addressOf` gave `project` for `database`, whatever its password. */
export const isAddressOf =
  (database: string, project: string) => (value: string) =>
    value.startsWith(beforePassword(project)) &&
    value.includes(afterPassword(database, project));

/** A password nobody has yet, of letters an address takes as they are. */
export const newPassword = Effect.sync(() =>
  randomBytes(32).toString("base64url")
);

const keyed = (key: Buffer, text: string) =>
  createHmac("sha256", key).update(text).digest();

// WARNING: PostgreSQL gets this and never the password, since its log repeats the statement a server process died in, whatever that session set.
const verifierOf = (password: string) => {
  const salt = randomBytes(16);
  const salted = pbkdf2Sync(password, salt, ROUNDS, 32, "sha256");

  const stored = createHash("sha256")
    .update(keyed(salted, "Client Key"))
    .digest("base64");

  const server = keyed(salted, "Server Key").toString("base64");

  return `SCRAM-SHA-256$${ROUNDS}:${salt.toString("base64")}$${stored}:${server}`;
};

const asOwner = (database: string, statements: readonly string[]) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const ran = yield* host.run(
      [
        "docker",
        "exec",
        "--interactive",
        "--user",
        "postgres",
        serverOf(database),
        "psql",
        "--no-psqlrc",
        "--quiet",
        "--set",
        "ON_ERROR_STOP=1",
        "--set",
        "VERBOSITY=terse",
        "--dbname",
        "postgres",
      ],
      {
        timeoutMs: SQL_MS,
        stdin: [
          "set lock_timeout = '5s';",
          "set statement_timeout = '10s';",
          ...statements,
          "",
        ].join("\n"),
      }
    );

    if (ran.code !== 0) {
      return yield* new DockerError({ message: reasonOf(ran) });
    }
  });

const endSessions = (login: string) =>
  `select pg_terminate_backend(pid, 2000) from pg_stat_activity where usename = '${login}';`;

/**
 * Lets `project` log in to `database` with `password` and no other, and has a database there that
 * it owns. Done twice it changes only the password, and a project that comes back finds its data. It
 * may open no other project's database.
 */
export const letIn = (database: string, project: string, password: string) => {
  const login = loginOf(project);

  return asOwner(database, [
    "revoke connect on database postgres, template1 from public;",
    `select 'create role ${login}' where not exists (select from pg_roles where rolname = '${login}') \\gexec`,
    endSessions(login),
    `alter role ${login} with login nosuperuser nocreatedb nocreaterole noreplication nobypassrls connection limit ${MOST_SESSIONS} password '${verifierOf(password)}';`,
    `select 'create database ${login} owner ${login}' where not exists (select from pg_database where datname = '${login}') \\gexec`,
    `revoke all on database ${login} from public;`,
  ]);
};

/**
 * Ends what `project` has open in `database`, and lets it log in no more. Its data stays. Its sessions
 * end before the login is shut too, since one that is changing its own login keeps devboxd from it.
 */
export const shutOut = (database: string, project: string) => {
  const login = loginOf(project);

  return asOwner(database, [
    endSessions(login),
    `select 'alter role ${login} with nologin password null' where exists (select from pg_roles where rolname = '${login}') \\gexec`,
    endSessions(login),
  ]);
};
