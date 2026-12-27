import {
  ALREADY_CONNECTED,
  CONNECT_UNFINISHED,
  DATABASE_DOWN,
  DATABASE_REMOVE_UNFINISHED,
  DATABASE_SETTLING,
  DATABASE_UNWRITTEN,
  ENV_TAKEN,
  NOT_CONNECTED,
} from "@devbox/machine/database.ts";
import type {
  Connection,
  ConnectAsk,
  DisconnectAsk,
} from "@devbox/machine/database.ts";
import { Output } from "@devbox/machine/output.ts";
import { NO_PROJECT, SECRET_UNWRITTEN } from "@devbox/machine/project.ts";
import { Effect, Option, Queue, Redacted, Result } from "effect";

import { DockerError } from "../deploy/docker.ts";
import { refused } from "../deploy/projects.ts";
import type { OwnEnv, Projects, Refused } from "../deploy/projects.ts";
import { joinProjects, serverNow, takeDown } from "./docker.ts";
import { writeDatabase } from "./files.ts";
import { change } from "./keeper.ts";
import type { Kept } from "./keeper.ts";
import {
  addressOf,
  isAddressOf,
  letIn,
  newPassword,
  shutOut,
} from "./logins.ts";
import { connectionOf, reachedBy, withConnection, without } from "./record.ts";
import type { DatabaseRecord } from "./record.ts";

/** What a connection changes of the machine's projects. */
export type ProjectEnvs = Pick<Projects, "setEnv" | "takesEnv">;

const quiet = ({ last, leaving }: DatabaseRecord) => {
  if (leaving) {
    return refused(502, DATABASE_REMOVE_UNFINISHED);
  }

  return last.outcome === "settling"
    ? refused(409, DATABASE_SETTLING)
    : Result.succeed(true);
};

const begin = (
  kept: Kept,
  project: string,
  decide: (before: Connection | undefined) => Result.Result<Connection, Refused>
) =>
  kept.shared.writing.withPermit(
    Effect.gen(function* () {
      const next = Result.flatMap(quiet(kept.record), () =>
        decide(connectionOf(kept.record, project))
      );

      if (Result.isFailure(next)) {
        return Result.fail(next.failure);
      }

      const record = withConnection(kept.record, next.success);

      const written = yield* writeDatabase(kept.places, record).pipe(
        Effect.option
      );

      if (Option.isNone(written)) {
        return refused(500, DATABASE_UNWRITTEN);
      }

      kept.record = record;

      return Result.succeed(next.success);
    })
  );

const unlessUnwritten = <A>(set: Result.Result<A, Refused>) =>
  Result.isFailure(set) && set.failure.error === SECRET_UNWRITTEN
    ? Effect.fail(
        new DockerError({
          message: "devboxd could not write the project's env file",
        })
      )
    : Effect.succeed(set);

const finish = <R>(
  kept: Kept,
  project: string,
  work: Effect.Effect<Result.Result<string, Refused>, DockerError, R>
) =>
  kept.busy.withPermit(Effect.flatMap(work, unlessUnwritten)).pipe(
    Effect.map(Result.map(() => ({ database: kept.name }))),
    Effect.catch(({ message }) =>
      Effect.gen(function* () {
        const out = yield* Output;
        yield* out.log(
          `devboxd: database ${kept.name} and project ${project}: ${message}`
        );

        return refused(502, CONNECT_UNFINISHED);
      })
    )
  );

const envOf = (kept: Kept, project: string, name: string) =>
  ({
    name,
    project,
    isOwn: isAddressOf(kept.name, project),
  }) satisfies OwnEnv;

const LEFT_ALONE = new Set([ENV_TAKEN, NO_PROJECT]);

const clearEnv = (envs: ProjectEnvs, own: OwnEnv) =>
  Effect.map(envs.setEnv(own, null), (set) =>
    Result.isFailure(set) && LEFT_ALONE.has(set.failure.error)
      ? Result.succeed(own.project)
      : set
  );

const networksOf = (kept: Kept) =>
  Effect.map(serverNow(kept.name), (server) =>
    server?.running === true ? Object.keys(server.addresses) : null
  );

/**
 * Connects a project to a database: a login of its own there with a new password, the project's
 * network, and last the address in the project's env file, which its next container gets. One that
 * was cut off is written down as not connected, and the same ask goes on with it, also under another
 * name, once the name from before is out of the env file.
 */
export const connect = (
  kept: Kept,
  envs: ProjectEnvs,
  { env, project, replace }: ConnectAsk
) =>
  Effect.gen(function* () {
    const own = envOf(kept, project, env);
    const target = replace ? { ...own, isOwn: () => true } : own;
    const before = connectionOf(kept.record, project);

    if (before?.connected === true) {
      return refused(409, ALREADY_CONNECTED);
    }

    const free = yield* envs.takesEnv(target);

    if (Result.isFailure(free)) {
      return Result.fail(free.failure);
    }

    if (before !== undefined && before.env !== env) {
      const cleared = yield* clearEnv(envs, envOf(kept, project, before.env));

      if (Result.isFailure(cleared)) {
        return Result.fail(cleared.failure);
      }
    }

    const begun = yield* begin(kept, project, () =>
      kept.isLiveUp
        ? Result.succeed({ env, project, connected: false })
        : refused(409, DATABASE_DOWN)
    );

    if (Result.isFailure(begun)) {
      return Result.fail(begun.failure);
    }

    return yield* finish(
      kept,
      project,
      Effect.gen(function* () {
        const networks = yield* networksOf(kept);

        if (networks === null) {
          return yield* new DockerError({ message: DATABASE_DOWN });
        }

        const password = yield* newPassword;
        yield* letIn(kept.name, project, password);
        yield* joinProjects(kept.name, networks, [
          ...reachedBy(kept.record),
          project,
        ]);

        const set = yield* envs.setEnv(
          target,
          Redacted.make(addressOf(kept.name, project, password))
        );

        if (Result.isSuccess(set)) {
          yield* change(kept, (record) =>
            withConnection(record, { env, project, connected: true })
          );
        }

        return set;
      })
    );
  });

/**
 * Disconnects a project from a database: it is off the project's network and the login is shut at
 * once, and then the address leaves the project's env file, unless someone wrote another value there.
 * What the project stored stays. The container of a database that does not run is taken down, since
 * docker takes one that keeps exiting off no network, and the one `keep` starts joins only the
 * projects that are left. The login stays as it was then, and nothing reaches it.
 */
export const disconnect = (
  kept: Kept,
  envs: ProjectEnvs,
  { project }: DisconnectAsk
) =>
  Effect.gen(function* () {
    const begun = yield* begin(kept, project, (connection) =>
      connection === undefined
        ? refused(404, NOT_CONNECTED)
        : Result.succeed({ ...connection, connected: false })
    );

    if (Result.isFailure(begun)) {
      return Result.fail(begun.failure);
    }

    return yield* finish(
      kept,
      project,
      Effect.gen(function* () {
        const networks = yield* networksOf(kept);

        if (networks === null) {
          yield* takeDown(kept.name);
          yield* Queue.offer(kept.nudge, true);
        } else {
          yield* joinProjects(kept.name, networks, reachedBy(kept.record));
          yield* shutOut(kept.name, project);
        }

        const cleared = yield* clearEnv(
          envs,
          envOf(kept, project, begun.success.env)
        );

        if (Result.isSuccess(cleared)) {
          yield* change(kept, (record) => without(record, project));
        }

        return cleared;
      })
    );
  });
