import { databaseImageOf } from "@devbox/daemon/databases/docker.ts";
import { Effect } from "effect";

import type { Behaviour } from "./docker.ts";
import { aSecond, errorIn, serverWith } from "./projects.ts";
import type { Hub, Server } from "./projects.ts";

/** The image PostgreSQL 18 comes from. */
export const TAG = "postgres:18-trixie";

/** The digest of an image a test published as `version`. */
export const digestOf = (version: string) =>
  `postgres@sha256:${version.repeat(64).slice(0, 64)}`;

/** The name `database` has that image under. */
export const ownOf = (version: string, database = "main") =>
  databaseImageOf(database, digestOf(version));

/** Has the registry give `version` as the newest image, which behaves as told. */
export const publish = (
  { docker }: Server,
  version: string,
  behaviour: Behaviour = "well"
) => {
  docker.registry.set(TAG, digestOf(version));
  docker.behaviours.set(digestOf(version), behaviour);
};

/** A machine whose registry has version a. */
export const machine = (behaviour: Behaviour = "well") => {
  const server = serverWith();
  publish(server, "a", behaviour);

  return server;
};

/** Asks for a database. */
export const make = (hub: Hub, version = "18", database = "main") =>
  hub.ask("database", {
    database,
    version,
    act: "make",
    engine: "postgresql",
    by: "octocat",
  });

/** Asks for the newest image of `main`. */
export const update = (hub: Hub) =>
  hub.ask("database", { act: "update", database: "main", by: "octocat" });

/** Asks to remove `main`. */
export const remove = (hub: Hub) =>
  hub.ask("remove-database", { database: "main" });

/** Waits until what was last asked of `main` has ended. */
export const settled = (hub: Hub) =>
  Effect.gen(function* () {
    for (let round = 0; round < 4000; round += 1) {
      yield* aSecond;

      const now = (yield* hub.databases).find(({ name }) => name === "main");

      if (now === undefined) {
        throw new Error("the machine reports no database main");
      }

      if (now.last.outcome !== "settling" && round > 3) {
        return now;
      }
    }

    throw new Error("main was still on its way");
  });

/** Makes `main` and waits until that ended. */
export const made = (hub: Hub) => Effect.andThen(make(hub), settled(hub));

/** Updates `main` and waits until that ended. */
export const updated = (hub: Hub) => Effect.andThen(update(hub), settled(hub));

/** The status of an answer, and why it refused. */
export const refusal = ({
  status,
  text,
}: {
  readonly status: number;
  readonly text: string;
}) => [status, errorIn(text)];
