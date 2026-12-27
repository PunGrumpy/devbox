import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { databasesHere } from "@devbox/daemon/databases/databases.ts";
import type { Databases } from "@devbox/daemon/databases/databases.ts";
import {
  DATABASES_NETWORK,
  databaseVolumeOf,
  serverOf,
} from "@devbox/daemon/databases/docker.ts";
import { VOLUME_OF_ANOTHER } from "@devbox/machine/database.ts";
import type { Database, DatabaseAsk } from "@devbox/machine/database.ts";
import { Host } from "@devbox/machine/host.ts";
import { Output } from "@devbox/machine/output.ts";
import { BunServices } from "@effect/platform-bun";
import { Effect, Layer, Result } from "effect";

import { check } from "./support/local-worker.ts";

const NAME = "smoke";
const WITHIN_MS = 300_000;

const MAKE = {
  act: "make",
  database: NAME,
  engine: "postgresql",
  version: "18",
  by: "database smoke",
} satisfies DatabaseAsk;

const docker = async (...args: readonly string[]) => {
  const child = Bun.spawn(["docker", ...args], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });

  const [said, why] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);

  const code = await child.exited;

  return { code, said: said.trim(), why: why.trim() };
};

const heard = async (word: string, args: readonly string[]) => {
  const child = Bun.spawn(["docker", ...args], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "ignore",
    timeout: WITHIN_MS,
  });

  const decoder = new TextDecoder();
  let said = "";

  for await (const chunk of child.stdout) {
    said += decoder.decode(chunk, { stream: true });

    if (said.includes(word)) {
      break;
    }
  }

  child.kill();
};

const sql = async (query: string) =>
  await docker(
    "exec",
    serverOf(NAME),
    "psql",
    "--username",
    "postgres",
    "--tuples-only",
    "--no-align",
    "--command",
    query
  );

const taken = (databases: Databases, ask: DatabaseAsk) =>
  Effect.map(databases.settle(ask), (result) => {
    check(
      Result.isSuccess(result),
      `devboxd takes the ${ask.act}`,
      JSON.stringify(result)
    );
  });

const ended = (databases: Databases) =>
  Effect.gen(function* () {
    const until = performance.now() + WITHIN_MS;

    while (performance.now() < until) {
      const [now] = yield* databases.list;

      const isUp = now?.running === true || now?.last.outcome === "failed";

      if (now !== undefined && isUp && now.last.outcome !== "settling") {
        return now satisfies Database;
      }

      yield* Effect.sleep(200);
    }

    throw new Error("the database did not settle in time");
  });

const cutOffFirstStart = (databases: Databases) =>
  Effect.gen(function* () {
    const since = String(Math.floor(Date.now() / 1000));
    yield* taken(databases, MAKE);

    yield* Effect.promise(async () => {
      await heard("start", [
        "events",
        "--since",
        since,
        "--filter",
        `container=${serverOf(NAME)}`,
        "--format",
        "{{.Action}}",
      ]);
      await heard("bootstrap script", ["logs", "--follow", serverOf(NAME)]);
      const killed = await docker("kill", serverOf(NAME));
      check(killed.code === 0, "its first start is killed halfway", killed.why);
    });
  });

const goesOn = (databases: Databases) =>
  Effect.gen(function* () {
    const first = yield* ended(databases);

    const whole = yield* Effect.promise(
      async () => await sql("select count(*) from pg_database")
    );

    check(
      first.last.outcome === "settled" && whole.said === "3",
      "started again, devboxd makes it from an empty volume and it works",
      JSON.stringify({ first, whole })
    );

    yield* Effect.promise(async () => {
      await sql("create table kept (x int)");
      await sql("insert into kept values (42)");
      const ports = await docker("port", serverOf(NAME));
      check(ports.said === "", "it has no port on the machine", ports.said);
    });

    yield* taken(databases, { act: "update", database: NAME, by: MAKE.by });
    const same = yield* ended(databases);

    check(
      same.last.outcome === "settled" && same.image === first.image,
      "an update to the image it runs changes nothing",
      JSON.stringify(same)
    );
  });

const comesBack = (databases: Databases) =>
  Effect.gen(function* () {
    const gone = yield* databases.remove(NAME);
    check(Result.isSuccess(gone), "devboxd removes it", JSON.stringify(gone));

    const left = yield* Effect.promise(
      async () =>
        await Promise.all([
          docker("container", "inspect", serverOf(NAME)),
          docker("image", "ls", "--quiet", `devbox-db/${NAME}`),
          docker("volume", "inspect", databaseVolumeOf(NAME)),
        ])
    );

    check(
      left[0].code !== 0 && left[1].said === "" && left[2].code === 0,
      "its container and image are gone, and its volume is not",
      JSON.stringify(left)
    );

    const other = yield* databases.settle({ ...MAKE, version: "19" });

    check(
      Result.isFailure(other) && other.failure.error === VOLUME_OF_ANOTHER,
      "another version is refused on that volume",
      JSON.stringify(other)
    );

    yield* taken(databases, MAKE);
    const back = yield* ended(databases);

    const row = yield* Effect.promise(
      async () => await sql("select x from kept")
    );

    check(
      back.last.outcome === "settled" && row.said === "42",
      "a new one of the same name and version has its data",
      JSON.stringify({ back, row })
    );

    yield* databases.remove(NAME);
  });

const base = await mkdtemp(path.join(tmpdir(), "devbox-database-smoke-"));

const daemon = async <E>(
  use: (databases: Databases) => Effect.Effect<void, E>
) => {
  await Effect.runPromise(
    databasesHere({ state: path.join(base, "state") }).pipe(
      Effect.flatMap(use),
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(Output.layer, Host.layer).pipe(
          Layer.provideMerge(BunServices.layer)
        )
      )
    )
  );
};

const mine = await docker("volume", "inspect", databaseVolumeOf(NAME));
const answers = await docker("version");

if (mine.code === 0 || answers.code !== 0) {
  console.error(
    mine.code === 0
      ? `${databaseVolumeOf(NAME)} is here already, and the database smoke would remove it`
      : "the database smoke needs a docker that answers"
  );
  process.exit(1);
}

try {
  await daemon(cutOffFirstStart);
  await daemon((databases) =>
    Effect.andThen(goesOn(databases), comesBack(databases))
  );
  console.log("database smoke passed");
} finally {
  await docker("container", "rm", "--force", serverOf(NAME));
  await docker("volume", "rm", databaseVolumeOf(NAME));
  await docker("network", "rm", DATABASES_NETWORK);
  await rm(base, { recursive: true, force: true });
}
