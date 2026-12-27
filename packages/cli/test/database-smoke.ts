import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { databasesHere } from "@devbox/daemon/databases/databases.ts";
import type { Databases } from "@devbox/daemon/databases/databases.ts";
import {
  DATABASES_NETWORK,
  databaseVolumeOf,
  serverOf,
} from "@devbox/daemon/databases/docker.ts";
import { loginOf } from "@devbox/daemon/databases/logins.ts";
import { networkOf } from "@devbox/daemon/deploy/docker.ts";
import { VISITOR_PORTS } from "@devbox/daemon/deploy/files.ts";
import { projectsHere } from "@devbox/daemon/deploy/projects.ts";
import { VOLUME_OF_ANOTHER } from "@devbox/machine/database.ts";
import type {
  Database,
  DatabaseAsk,
  RestoreAsk,
} from "@devbox/machine/database.ts";
import { Host } from "@devbox/machine/host.ts";
import { Http } from "@devbox/machine/http.ts";
import { Output } from "@devbox/machine/output.ts";
import { BunServices } from "@effect/platform-bun";
import { Effect, Layer, Result } from "effect";

import { check } from "./support/local-worker.ts";

const NAME = "smoke";
const WITHIN_MS = 300_000;
const FIRST = "db-smoke-first";
const SECOND = "db-smoke-second";
const COPY = "smoke-copy";
const PROJECTS = [FIRST, SECOND];

const MAKE = {
  act: "make",
  database: NAME,
  engine: "postgresql",
  version: "18",
  by: "database smoke",
} satisfies DatabaseAsk;

const base = await mkdtemp(path.join(tmpdir(), "devbox-database-smoke-"));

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

const ended = (databases: Databases, name = NAME) =>
  Effect.gen(function* () {
    const until = performance.now() + WITHIN_MS;

    while (performance.now() < until) {
      const list = yield* databases.list;
      const now = list.find((each) => each.name === name);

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

const addressOf = async (project: string, name = "DATABASE_URL") => {
  const env = await readFile(
    path.join(base, "etc/projects", `${project}.env`),
    "utf-8"
  );

  return (
    env
      .split("\n")
      .find((line) => line.startsWith(`${name}=`))
      ?.slice(name.length + 1) ?? ""
  );
};

const query = async (from: string, address: string, statement: string) => {
  const { said: image } = await docker(
    "image",
    "ls",
    "--format",
    "{{.Repository}}:{{.Tag}}",
    `devbox-db/${NAME}`
  );

  return await docker(
    "run",
    "--rm",
    "--network",
    networkOf(from),
    "--env",
    `DATABASE_URL=${address}`,
    "--env",
    "PGCONNECT_TIMEOUT=5",
    image,
    "sh",
    "-c",
    'psql "$DATABASE_URL" --tuples-only --no-align --quiet --command "$1"',
    "sh",
    statement
  );
};

const connect = (project: string) =>
  ({
    project,
    act: "connect",
    database: NAME,
    env: "DATABASE_URL",
    replace: false,
    by: MAKE.by,
  }) satisfies DatabaseAsk;

const disconnect = (project: string) =>
  ({
    project,
    act: "disconnect",
    database: NAME,
    by: MAKE.by,
  }) satisfies DatabaseAsk;

const usesItsOwn = async () => {
  const first = await addressOf(FIRST);

  const made = await query(
    FIRST,
    first,
    "create table mine (x int); insert into mine values (7); select x from mine"
  );

  check(made.said === "7", "a connected project uses its database", made.why);

  await docker("network", "create", networkOf(SECOND));
  const outside = await query(SECOND, first, "select 1");

  check(
    outside.why.includes("could not translate host name"),
    "a project that is not connected does not find it",
    JSON.stringify(outside)
  );
};

const opensNoOther = async () => {
  const second = await addressOf(SECOND);

  const others = await Promise.all(
    [loginOf(FIRST), "postgres", "template1"].map(
      async (name) =>
        await query(
          SECOND,
          `${second.slice(0, second.lastIndexOf("/"))}/${name}`,
          "select 1"
        )
    )
  );

  check(
    others.every(({ why }) => why.includes("permission denied")),
    "a project opens no database but its own",
    JSON.stringify(others)
  );

  const ran = await query(SECOND, second, "copy (select 1) to program 'id'");

  check(
    ran.why.includes("permission denied"),
    "a project's login runs no program",
    JSON.stringify(ran)
  );
};

const connects = (databases: Databases) =>
  Effect.gen(function* () {
    yield* taken(databases, connect(FIRST));
    yield* Effect.promise(usesItsOwn);
    yield* taken(databases, connect(SECOND));
    yield* Effect.promise(async () => {
      await opensNoOther();
      await docker("rm", "--force", serverOf(NAME));
    });
  });

const holdsOpen = async (project: string, statements: string) => {
  const address = await addressOf(project);

  const session = Bun.spawn(
    [
      "docker",
      "exec",
      serverOf(NAME),
      "psql",
      address.replace(serverOf(NAME), "127.0.0.1"),
      "--command",
      `${statements}select pg_sleep(60)`,
    ],
    { stdout: "ignore", stderr: "ignore" }
  );

  const sleeps = `from pg_stat_activity where usename = '${loginOf(project)}' and wait_event = 'PgSleep'`;
  await sql(
    `do $$ begin for i in 1..100 loop perform pg_sleep(0.1), pg_stat_clear_snapshot(); exit when exists (select ${sleeps}); end loop; end $$`
  );
  const held = await sql(`select count(*) ${sleeps}`);
  check(held.said === "1", "a project holds a session open", held.why);

  return session;
};

const ACCEPTS =
  "for i in $(seq 600); do pg_isready --quiet --host 127.0.0.1 && exit 0; sleep 0.1; done; exit 1";

const accepts = async () => {
  const { code } = await docker("exec", serverOf(NAME), "sh", "-c", ACCEPTS);
  check(code === 0, "a server that was killed takes connections again");
};

const staysConnected = (databases: Databases) =>
  Effect.gen(function* () {
    yield* ended(databases);
    yield* Effect.promise(accepts);
    const first = yield* Effect.promise(async () => await addressOf(FIRST));

    const session = yield* Effect.promise(async () => {
      const again = await query(FIRST, first, "select x from mine");

      check(
        again.said === "7",
        "it reaches a new container of the same database",
        again.why
      );

      return await holdsOpen(FIRST, "");
    });

    const disconnectedAt = performance.now();
    yield* taken(databases, disconnect(FIRST));

    yield* Effect.promise(async () => {
      const closed = await session.exited;
      const tookMs = performance.now() - disconnectedAt;

      check(
        closed !== 0 && tookMs < 30_000,
        "disconnected, its open session ends",
        `${closed} after ${tookMs} ms`
      );

      const [off, shut] = await Promise.all([
        query(FIRST, first, "select 1"),
        query(SECOND, first, "select 1"),
      ]);

      check(
        off.why.includes("could not translate host name") &&
          shut.why.includes("FATAL"),
        "it finds the database no more, and its login is shut",
        JSON.stringify({ off, shut })
      );
    });

    yield* taken(databases, connect(FIRST));

    yield* Effect.promise(async () => {
      const back = await addressOf(FIRST);
      const second = await addressOf(SECOND);
      const again = await query(FIRST, back, "select x from mine");

      check(
        again.said === "7" && back !== first,
        "connected again, it has a new password and finds what it stored",
        again.why
      );

      const { said, why } = await docker("logs", serverOf(NAME));

      const isIn = [first, back, second]
        .map((address) => new URL(address).password)
        .some((password) => `${said}${why}`.includes(password));

      check(!isIn, "no password is in PostgreSQL's log", "one is");
    });

    yield* taken(databases, disconnect(FIRST));

    const holding = yield* Effect.promise(
      async () =>
        await holdsOpen(
          SECOND,
          `begin; alter role ${loginOf(SECOND)} password 'mine'; `
        )
    );

    yield* taken(databases, disconnect(SECOND));

    yield* Effect.promise(async () => {
      await holding.exited;

      const { said } = await sql(
        `select rolcanlogin from pg_roles where rolname = '${loginOf(SECOND)}'`
      );

      check(said === "f", "one that held its own login is shut out too", said);
    });
  });

const GUARDED = [
  "create extension pg_trgm",
  "create function guarded(int) returns boolean language plpgsql as $$ begin if current_setting('is_superuser') = 'on' then raise 'a superuser ran it'; end if; return true; end $$",
  "create table careful (x int check (guarded(x)))",
  "insert into careful values (8)",
  "create table hidden (x int)",
  "insert into hidden values (9)",
  "alter table hidden enable row level security",
  "alter table hidden force row level security",
].join("; ");

const UNREADABLE = [
  `set role ${loginOf(SECOND)}`,
  "create table other (x int)",
  "create function looks(int) returns boolean language plpgsql as $$ begin return (select count(*) from other) >= 0; end $$",
  "create table looking (x int check (looks(x)))",
  "insert into looking values (1)",
].join("; ");

const asSecond = async (statements: string) =>
  await docker(
    "exec",
    serverOf(NAME),
    "psql",
    "--username",
    "postgres",
    "--dbname",
    loginOf(SECOND),
    "--set",
    "ON_ERROR_STOP=1",
    "--command",
    statements
  );

const dumps = (databases: Databases) =>
  Effect.gen(function* () {
    const asked = yield* databases.backUp({
      act: "dump",
      database: NAME,
      by: MAKE.by,
    });

    check(
      Result.isSuccess(asked),
      "devboxd takes the dump",
      JSON.stringify(asked)
    );

    return yield* isBackedUp(databases);
  });

const copies = (
  databases: Databases,
  ask: Pick<RestoreAsk, "dump" | "without">
) =>
  Effect.gen(function* () {
    const restored = yield* databases.backUp({
      ...ask,
      act: "restore",
      database: COPY,
      from: NAME,
      engine: "postgresql",
      version: "18",
      by: MAKE.by,
    });

    check(
      Result.isSuccess(restored),
      "devboxd takes the restore",
      JSON.stringify(restored)
    );

    return yield* ended(databases, COPY);
  });

const dropsCopy = (databases: Databases) =>
  Effect.map(databases.remove(COPY), (gone) => {
    check(
      Result.isSuccess(gone),
      "the new one is removed",
      JSON.stringify(gone)
    );
  });

const outlivesOne = (databases: Databases) =>
  Effect.gen(function* () {
    const broken = yield* Effect.promise(
      async () =>
        await asSecond(
          `alter database ${loginOf(SECOND)} set local_preload_libraries = 'none'`
        )
    );

    check(broken.code === 0, "a project shuts its database to all", broken.why);
    const backup = yield* dumps(databases);

    check(
      backup.last.last === "failed" && backup.dumps.length === 2,
      "the others are dumped, and the backup is a failed one",
      JSON.stringify(backup)
    );
  });

const isBackedUp = (databases: Databases) =>
  Effect.gen(function* () {
    const until = performance.now() + WITHIN_MS;

    while (performance.now() < until) {
      const list = yield* databases.list;
      const backup = list.find(({ name }) => name === NAME)?.backup;

      if (backup?.running === false) {
        return backup;
      }

      yield* Effect.sleep(200);
    }

    throw new Error("the backup did not end in time");
  });

const restores = (databases: Databases) =>
  Effect.gen(function* () {
    yield* taken(databases, connect(FIRST));

    yield* Effect.promise(async () => {
      const first = await addressOf(FIRST);
      const made = await query(FIRST, first, GUARDED);
      check(made.code === 0, "a project fills its database", made.why);
    });

    const made = yield* Effect.promise(async () => await asSecond(UNREADABLE));
    check(made.code === 0, "another makes a dump nobody can read", made.why);
    const backup = yield* dumps(databases);

    check(
      backup.last.last === "ok" && backup.dumps.length === 1,
      "the dump is in the repository",
      JSON.stringify(backup)
    );

    yield* Effect.promise(
      async () =>
        await query(FIRST, await addressOf(FIRST), "update mine set x = 0")
    );

    const dump = backup.dumps[0]?.id ?? "latest";
    const whole = yield* copies(databases, { dump, without: [] });

    check(
      whole.last.outcome === "failed" &&
        whole.last.why?.includes(`the dumps of ${SECOND},`) === true,
      "one that cannot be read whole is not called one that works",
      JSON.stringify(whole)
    );

    yield* dropsCopy(databases);
    const copy = yield* copies(databases, { dump, without: [SECOND] });

    check(
      copy.last.outcome === "settled",
      "a new database is made from the dump",
      JSON.stringify(copy)
    );

    yield* taken(databases, {
      ...connect(FIRST),
      database: COPY,
      env: "COPY_URL",
    });

    yield* Effect.promise(async () => {
      const [copied, now] = await Promise.all([
        addressOf(FIRST, "COPY_URL").then(
          async (address) =>
            await query(
              FIRST,
              address,
              "alter table hidden no force row level security; select (select x from mine), (select x from careful), (select x from hidden), similarity('a', 'a')"
            )
        ),
        addressOf(FIRST).then(
          async (address) => await query(FIRST, address, "select x from mine")
        ),
      ]);

      check(
        copied.said === "7|8|9|1",
        "a project connected to it finds what the dump held",
        copied.why || copied.said
      );
      check(now.said === "0", "the one that runs is as it was", now.why);
    });

    yield* taken(databases, disconnect(FIRST));
    yield* taken(databases, { ...disconnect(FIRST), database: COPY });
    yield* dropsCopy(databases);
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

const daemon = async <E>(
  use: (databases: Databases) => Effect.Effect<void, E>
) => {
  await Effect.runPromise(
    projectsHere({
      etc: path.join(base, "etc"),
      state: path.join(base, "state"),
      ports: VISITOR_PORTS,
    }).pipe(
      Effect.flatMap((projects) =>
        databasesHere(
          { etc: path.join(base, "etc"), state: path.join(base, "state") },
          projects
        )
      ),
      Effect.flatMap(use),
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(Output.layer, Host.layer, Http.layer).pipe(
          Layer.provideMerge(BunServices.layer)
        )
      )
    )
  );
};

const writeProject = async (project: string) => {
  const dir = path.join(base, "state/projects");
  await mkdir(dir, { recursive: true });
  const at = new Date().toISOString();

  const release = {
    id: "1",
    spec: {
      name: project,
      source: { kind: "image", image: "example/none:1" },
      port: 3000,
      health: "/",
      domains: [`${project}.example.com`],
      https: false,
      data: [],
    },
    of: null,
    back: null,
    askedAt: at,
    askedBy: MAKE.by,
    endedAt: at,
    outcome: "failed",
    step: "build",
    why: "the smoke deploys nothing",
  };

  const record = {
    name: project,
    releases: [release],
    deployment: { live: null, kept: null, next: null },
    leaving: false,
    passed: null,
  };

  await writeFile(path.join(dir, `${project}.json`), JSON.stringify(record));
};

const held = await Promise.all([
  docker("volume", "inspect", databaseVolumeOf(NAME)),
  docker("volume", "inspect", databaseVolumeOf(COPY)),
  ...PROJECTS.map(
    async (project) => await docker("network", "inspect", networkOf(project))
  ),
]);

const isHeld = held.some(({ code }) => code === 0);
const answers = await docker("version");

if (isHeld || answers.code !== 0) {
  console.error(
    isHeld
      ? `${databaseVolumeOf(NAME)}, ${databaseVolumeOf(COPY)} or a network of ${PROJECTS.join(" or ")} is here already, and the database smoke would remove it`
      : "the database smoke needs a docker that answers"
  );
  process.exit(1);
}

try {
  await Promise.all(PROJECTS.map(writeProject));
  await mkdir(path.join(base, "etc/backup"), { recursive: true });
  await writeFile(
    path.join(base, "etc/backup/env"),
    `RESTIC_REPOSITORY=${path.join(base, "repository")}\nRESTIC_PASSWORD=made-up-password\n`,
    { mode: 0o600 }
  );
  await daemon(cutOffFirstStart);
  await daemon((databases) =>
    Effect.andThen(goesOn(databases), connects(databases))
  );
  await daemon((databases) =>
    staysConnected(databases).pipe(
      Effect.andThen(restores(databases)),
      Effect.andThen(outlivesOne(databases)),
      Effect.andThen(comesBack(databases))
    )
  );
  console.log("database smoke passed");
} finally {
  await docker("container", "rm", "--force", serverOf(NAME), serverOf(COPY));
  await docker("volume", "rm", databaseVolumeOf(NAME), databaseVolumeOf(COPY));
  await docker("network", "rm", DATABASES_NETWORK, ...PROJECTS.map(networkOf));
  await rm(base, { recursive: true, force: true });
}
