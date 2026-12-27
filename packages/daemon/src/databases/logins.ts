import { randomBytes } from "node:crypto";

import { Host } from "@devbox/machine/host.ts";
import { Effect } from "effect";

import { DockerError, reasonOf } from "../deploy/docker.ts";
import { serverOf } from "./docker.ts";

const SQL_MS = 15_000;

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

/** A password nobody has yet, of letters an address and SQL take as they are. */
export const newPassword = Effect.sync(() =>
  randomBytes(32).toString("base64url")
);

// WARNING: the statements hold a password, so they go in on stdin, where no list of processes shows them, and neither PostgreSQL's log nor psql's errors may repeat one that failed.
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
          "set log_min_error_statement = panic;",
          "set log_statement = none;",
          "set log_min_duration_statement = -1;",
          ...statements,
          "",
        ].join("\n"),
      }
    );

    if (ran.code !== 0) {
      return yield* new DockerError({ message: reasonOf(ran) });
    }
  });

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
    `alter role ${login} with login nosuperuser nocreatedb nocreaterole noreplication nobypassrls password '${password}';`,
    `select 'create database ${login} owner ${login}' where not exists (select from pg_database where datname = '${login}') \\gexec`,
    `revoke all on database ${login} from public;`,
  ]);
};

/** Ends what `project` has open in `database`, and lets it log in no more. Its data stays. */
export const shutOut = (database: string, project: string) => {
  const login = loginOf(project);

  return asOwner(database, [
    `select 'alter role ${login} with nologin password null' where exists (select from pg_roles where rolname = '${login}') \\gexec`,
    `select format('select pg_terminate_backend(%s)', pid) from pg_stat_activity where usename = '${login}' \\gexec`,
  ]);
};
