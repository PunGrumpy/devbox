import { describe, expect, test } from "bun:test";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

import { databaseVolumeOf, serverOf } from "@devbox/daemon/databases/docker.ts";
import { loginOf } from "@devbox/daemon/databases/logins.ts";
import { DUE_MS, SPREAD_MS } from "@devbox/daemon/deploy/backing-up.ts";
import { databaseBackupFiles } from "@devbox/daemon/deploy/backup-files.ts";
import { LOCK_LOOK_MS } from "@devbox/machine/backup-run.ts";
import {
  DATABASE_BACKUP_REFUSED,
  DATABASE_DOWN,
  DATABASE_DUMPING,
  DATABASE_NAME_REFUSED,
  DATABASE_SETTLING,
  DATABASE_TAKEN,
  NO_DATABASE,
  NO_DATABASE_BACKUP,
  VOLUME_LEFT,
} from "@devbox/machine/database.ts";
import { Effect } from "effect";
import { TestClock } from "effect/testing";

import {
  askBackup,
  backupOf,
  dump,
  dumped,
  dumpingServer,
  keeps,
  namesIn,
  rested,
  restore,
  rowsOf,
} from "./support/database-backup.ts";
import type { DumpingServer } from "./support/database-backup.ts";
import {
  made,
  make,
  publish,
  refusal,
  remove,
  settled,
  update,
} from "./support/databases.ts";
import { mountpointIn } from "./support/docker.ts";
import {
  beforeSetUp,
  BUCKET,
  PASSWORD,
  setUpBackups,
  whileAnotherRuns,
} from "./support/project-backup.ts";
import { aSecond, daemon, goBy, WEB } from "./support/projects.ts";
import type { Hub } from "./support/projects.ts";
import { devboxdOnTestClock } from "./support/run.ts";

const DAY_MS = 24 * 60 * 60_000;

const HOUR_MS = 60 * 60_000;

const NIGHT_MS = 20.5 * HOUR_MS;

const SHARED_MS = 10 * 60_000;

const connect = (hub: Hub, database = "main") =>
  hub.ask("database", {
    database,
    act: "connect",
    by: "octocat",
    project: "web",
  });

const inUse = (server: DumpingServer, hub: Hub, rows = "first") =>
  beforeSetUp(
    server,
    Effect.gen(function* () {
      yield* hub.settle(WEB);
      yield* hub.settled();
      yield* made(hub);
      yield* connect(hub);
      keeps(server, rows);
    })
  );

const backed = () => {
  const server = dumpingServer();
  setUpBackups(server);

  return server;
};

const cli = async (server: DumpingServer, ...args: readonly string[]) =>
  await devboxdOnTestClock(server.m, [
    "backup",
    "database",
    ...args,
    "--etc",
    server.etc,
    "--state",
    server.state,
  ]);

const held = (server: DumpingServer, word: string) => {
  const { respondLater } = server.m;
  const { promise, resolve } = Promise.withResolvers<null>();
  server.m.respondLater = (argv, env) =>
    argv.includes(word)
      ? Effect.promise(async () => {
          await promise;

          return (
            server.m.respond(argv, env) ?? { code: 1, stderr: "", stdout: "" }
          );
        })
      : respondLater(argv, env);

  return () => {
    server.m.respondLater = respondLater;
    resolve(null);
  };
};

const untilRun = ({ m }: DumpingServer, word: string) =>
  Effect.gen(function* () {
    for (let round = 0; round < 4000; round += 1) {
      if (m.calls.some((argv) => argv.includes(word))) {
        return;
      }

      yield* aSecond;
    }

    throw new Error(`devboxd ran no ${word}`);
  });

describe("a dump a hub asks for", () => {
  test("is refused, and not shown, while nobody set backups up on the machine", async () => {
    const server = dumpingServer();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* made(hub);
        const asked = [yield* dump(hub), yield* restore(hub, "copy")];

        return { asked: asked.map(refusal), backup: yield* backupOf(hub) };
      })
    );

    expect(value.asked).toEqual([
      [409, NO_DATABASE_BACKUP],
      [409, NO_DATABASE_BACKUP],
    ]);
    expect(value.backup).toBeNull();
  });

  test("shows that it runs, then when it ended and the dumps there are, the newest first", async () => {
    const server = backed();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* inUse(server, hub);
        const before = yield* backupOf(hub);
        const release = held(server, "pg_dump");
        const asked = yield* dump(hub);
        yield* aSecond;
        const during = yield* backupOf(hub);
        release();
        yield* rested(hub);

        return { asked, before, during, after: yield* dumped(hub) };
      })
    );

    expect(value.before).toEqual({
      dumps: [],
      last: { last: "never" },
      running: false,
    });
    expect(value.asked.text).toBe('{"database":"main"}');
    expect(value.during?.running).toBe(true);
    expect(value.after).toMatchObject({
      dumps: [{ id: "00000002" }, { id: "00000001" }],
      last: { last: "ok" },
      running: false,
    });

    const [newest, first] = value.after?.dumps ?? [];
    expect(Date.parse(newest?.at ?? "")).toBeGreaterThan(
      Date.parse(first?.at ?? "")
    );
  });

  test("holds what each project keeps, and leaves no copy of it on the machine", async () => {
    const server = backed();

    await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* inUse(server, hub);
        keeps(server, "of the api", { project: "api" });
        yield* dumped(hub);
      })
    );

    const { dir, stage } = databaseBackupFiles(server, "main");
    const at = stage.slice(server.m.base.length);

    expect(
      server.repo.snapshots.map(({ files, tags: [tag, login] }) => [
        tag,
        login,
        files.get(`${at}/${login}.dump`),
        files.size,
      ])
    ).toEqual([
      ["database-main", "project_web", "dump of first", 2],
      ["database-main", "project_api", "dump of of the api", 2],
    ]);
    expect(namesIn(dir)).toEqual(["begun", "dumps.json", "last.json"]);
  });

  test("keeps the server from being stopped or removed until the dump is read, and no longer", async () => {
    const server = backed();
    publish(server, "b");

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* beforeSetUp(server, made(hub));
        keeps(server, "rows");
        const release = held(server, "pg_dump");
        yield* dump(hub);
        yield* untilRun(server, "pg_dump");

        const during = [
          yield* dump(hub),
          yield* update(hub),
          yield* remove(hub),
        ];

        release();
        yield* rested(hub);
        const after = yield* remove(hub);

        return { during: during.map(refusal), after: after.status };
      })
    );

    expect(value).toEqual({
      after: 200,
      during: [
        [409, DATABASE_DUMPING],
        [409, DATABASE_DUMPING],
        [409, DATABASE_DUMPING],
      ],
    });
  });

  test("that fails says so without the repository's address or password, and leaves the dumps from before", async () => {
    const server = backed();

    const { err, value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* inUse(server, hub);
        yield* dumped(hub);
        server.docker.dumpFails.add("project_web");
        const undumped = yield* dumped(hub);
        server.docker.dumpFails.clear();
        server.repo.fails = `Fatal: cannot open ${BUCKET} with ${PASSWORD}`;

        return { undumped, unsent: yield* dumped(hub) };
      })
    );

    for (const backup of [value.undumped, value.unsent]) {
      expect(backup).toMatchObject({
        dumps: [{ id: "00000001" }],
        last: { last: "failed" },
      });
    }

    expect(err).toContain("connection to server was lost");
    expect(err).not.toContain(PASSWORD);
    expect(err).not.toContain("storage.example.com");
  });

  test("of one project that cannot be dumped takes nothing from the others, or from what it had", async () => {
    const server = backed();

    const { err, value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* inUse(server, hub);
        keeps(server, "first of the api", { project: "api" });
        yield* dumped(hub);
        keeps(server, "second");
        keeps(server, "second of the api", { project: "api" });
        server.docker.dumpFails.add("project_web");
        const backup = yield* dumped(hub);
        server.docker.dumpFails.clear();
        yield* restore(hub, "copy");
        const copy = yield* settled(hub, "copy");

        return { backup, copy: copy.last.outcome };
      })
    );

    expect(value.backup).toMatchObject({
      dumps: [{ id: "00000003" }, { id: "00000002" }],
      last: { last: "failed" },
    });
    expect(err).toContain(
      "devboxd could not dump web: pg_dump: error: connection to server"
    );
    expect(value.copy).toBe("settled");
    expect(rowsOf(server, "copy", "web")).toBe("first");
    expect(rowsOf(server, "copy", "api")).toBe("second of the api");
  });

  test("that was stopped halfway is never one to restore, though docker says it went well", async () => {
    const server = backed();
    server.docker.dumpStops = true;

    const { err, value } = await daemon(server, (hub) =>
      Effect.andThen(inUse(server, hub), dumped(hub))
    );

    expect(value).toMatchObject({ dumps: [], last: { last: "failed" } });
    expect(err).toContain(
      "devboxd could not dump web: it was stopped before it ended"
    );
    expect(server.repo.snapshots).toEqual([]);
  });

  test("made while another machine uploads to the repository is the newest one there all the same", async () => {
    const server = backed();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* inUse(server, hub);
        yield* dumped(hub);
        server.repo.isShared = true;
        keeps(server, "second");
        yield* dump(hub);

        for (let waited = 0; waited < SHARED_MS; waited += LOCK_LOOK_MS) {
          yield* TestClock.adjust(LOCK_LOOK_MS);
          yield* aSecond;
        }

        const backup = yield* rested(hub);
        yield* restore(hub, "copy");
        yield* settled(hub, "copy");

        return backup;
      })
    );

    expect(value?.last.last).toBe("ok");
    expect(value?.dumps).toHaveLength(2);
    expect(rowsOf(server, "copy", "web")).toBe("second");
  });

  test("that restic could not read all of is set aside, and the one from before is still the newest", async () => {
    const server = backed();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* inUse(server, hub);
        yield* dumped(hub);
        server.repo.readsSome = true;
        const partial = yield* dumped(hub);
        server.repo.readsSome = false;
        keeps(server, "second");
        yield* restore(hub, "copy");
        yield* settled(hub, "copy");

        return partial;
      })
    );

    expect(value?.last.last).toBe("failed");
    expect(server.repo.snapshots[1]?.tags).toEqual(["database-main.partial"]);
    expect(rowsOf(server, "copy")).toBe("first");
  });

  test("that restic said it tagged and did not is a failed one, with the tag it misses in the log", async () => {
    const server = backed();
    server.repo.keepsTags = true;

    const { err, value } = await daemon(server, (hub) =>
      Effect.andThen(inUse(server, hub), dumped(hub))
    );

    expect(value).toMatchObject({ dumps: [], last: { last: "failed" } });
    expect(err).toContain("the tag database-main,project_web");
  });

  test("leaves the newest three of those set aside to the next good one, and none that is over a month old", async () => {
    const left = await Promise.all(
      [
        ["1970-01-01", "1969-12-31", "1969-12-30", "1969-12-29", "1969-12-28"],
        ["1970-01-01", "1969-12-10", "1969-11-20"],
      ].map(async (days) => {
        const server = backed();
        server.repo.snapshots.push(
          ...days.map((day, at) => ({
            files: new Map(),
            host: "box-1.example.internal",
            id: `0000000${at}`,
            isWhole: false,
            tags: ["database-main.partial"],
            time: `${day}T00:00:00Z`,
          }))
        );
        await daemon(server, (hub) =>
          Effect.andThen(inUse(server, hub), dumped(hub))
        );

        return server.repo.snapshots.flatMap(({ tags, time }) =>
          tags.includes("database-main.partial") ? [time.slice(0, 10)] : []
        );
      })
    );

    expect(left).toEqual([
      ["1970-01-01", "1969-12-31", "1969-12-30"],
      ["1970-01-01", "1969-12-10"],
    ]);
  });

  test("from a clock that was ahead is named in the log while it is the newest", async () => {
    const server = backed();
    server.repo.snapshots.push({
      files: new Map(),
      host: "box-1.example.internal",
      id: "0000000f",
      isWhole: true,
      tags: ["database-main", "project_web"],
      time: "2030-01-01T00:00:00Z",
    });

    const { err } = await daemon(server, (hub) =>
      Effect.andThen(inUse(server, hub), dumped(hub))
    );

    expect(err).toContain(
      "the dump 0000000f says it is of 2030-01-01T00:00:00.000Z"
    );
  });

  test("never takes the place of the night's within two days", async () => {
    const server = backed();
    await daemon(server, (hub) =>
      Effect.andThen(inUse(server, hub), dumped(hub))
    );

    const forget = server.m.calls.find((argv) => argv[1] === "forget");

    expect(forget?.join(" ")).toContain(
      "--tag database-main --group-by host,tags --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --keep-within 2d"
    );
  });

  test("is not begun when the disk may not hold it", async () => {
    const server = backed();
    const { work } = databaseBackupFiles(server, "main");
    server.m.disks.set(work, { total: 1000, used: 950 });

    const { err, value } = await daemon(server, (hub) =>
      Effect.andThen(inUse(server, hub), dumped(hub))
    );

    expect(value?.last.last).toBe("failed");
    expect(err).toContain(
      "devboxd could not dump web: it may take 1 MiB, and the disk of"
    );
    expect(server.m.calls.some((argv) => argv.includes("pg_dump"))).toBe(false);
  });

  test("is refused of a database the machine does not hold, one on its way, and one that is down", async () => {
    const server = backed();
    publish(server, "a", "never-ready");

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        const unknown = yield* dump(hub);
        yield* make(hub);
        const early = yield* dump(hub);
        publish(server, "a");
        yield* settled(hub);
        const container = server.docker.containers.get(serverOf("main"));

        if (container !== undefined) {
          container.running = false;
          container.restarting = true;
        }

        yield* TestClock.adjust(40_000);
        yield* aSecond;

        return [unknown, early, yield* dump(hub)].map(refusal);
      })
    );

    expect(value).toEqual([
      [404, NO_DATABASE],
      [409, DATABASE_SETTLING],
      [409, DATABASE_DOWN],
    ]);
  });
});

describe("a database made from a dump", () => {
  test("holds what the dump held, and the one it is of goes on as it was", async () => {
    const server = backed();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* inUse(server, hub);
        yield* dumped(hub);
        keeps(server, "second");
        yield* dumped(hub);
        keeps(server, "third");

        return yield* whileAnotherRuns(
          server,
          Effect.gen(function* () {
            yield* restore(hub, "newest");
            yield* restore(hub, "older", { dump: "00000001" });

            return {
              made: [
                yield* settled(hub, "newest"),
                yield* settled(hub, "older"),
              ],
              left: namesIn(databaseBackupFiles(server, "older").dir),
            };
          })
        );
      })
    );

    expect(
      value.made.map(({ last, running }) => [last.outcome, running])
    ).toEqual([
      ["settled", true],
      ["settled", true],
    ]);
    expect(value.made.map(({ from }) => from)).toEqual([
      { database: "main", dump: "00000002", without: [] },
      { database: "main", dump: "00000001", without: [] },
    ]);
    expect(rowsOf(server, "newest")).toBe("second");
    expect(rowsOf(server, "older")).toBe("first");
    expect(rowsOf(server, "main")).toBe("third");
    expect(value.left).toEqual([]);
  });

  test("lets a project in only once it is connected, which then finds its data", async () => {
    const server = backed();

    await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* inUse(server, hub);
        yield* dumped(hub);
        yield* whileAnotherRuns(
          server,
          Effect.andThen(restore(hub, "copy"), settled(hub, "copy"))
        );
      })
    );

    const last = server.m.calls.findLast((argv) => argv.includes("psql"));

    expect(server.m.stdin.get(last?.join(" ") ?? "")).toContain(
      "alter role project_web with nologin;"
    );

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* settled(hub, "copy");

        return yield* hub.ask("database", {
          act: "connect",
          by: "octocat",
          database: "copy",
          env: "COPY_URL",
          project: "web",
        });
      })
    );

    expect(value.status).toBe(200);
    expect(rowsOf(server, "copy")).toBe("first");
  });

  test("is read in by the project's own login, since a dump holds functions the project wrote", async () => {
    const server = backed();

    await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* inUse(server, hub);
        yield* dumped(hub);
        yield* restore(hub, "copy");
        yield* settled(hub, "copy");
      })
    );

    const reads = server.m.calls.filter((argv) => argv.includes("pg_restore"));

    expect(reads).toHaveLength(1);
    expect(reads[0]).toContain("--username=project_web");
  });

  test("goes on from the beginning in a devboxd that starts in the middle, and never works half read", async () => {
    const server = backed();

    await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* inUse(server, hub);
        yield* dumped(hub);
      })
    );

    held(server, "pg_restore");

    const { value: halfway } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* restore(hub, "copy");
        yield* Effect.repeat(aSecond, { times: 30 });
        const list = yield* hub.databases;

        return list.find(({ name }) => name === "copy");
      })
    );

    expect(halfway?.last).toMatchObject({
      outcome: "settling",
      step: "restore",
    });

    server.m.respondLater = () => {};

    keeps(server, "half", { database: "copy" });
    keeps(server, "second");
    const newer = await cli(server, "run", "main");
    expect(newer.err).toContain("backed up main");
    expect(server.repo.snapshots).toHaveLength(2);

    const { value } = await daemon(server, (hub) => settled(hub, "copy"));

    expect(value.last.outcome).toBe("settled");
    expect(rowsOf(server, "copy")).toBe("first");
  });

  test("says why it could not be made, and is tried again with an update or removed whole", async () => {
    const server = backed();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* inUse(server, hub);
        yield* dumped(hub);
        server.docker.dumpFails.add("project_web");
        yield* restore(hub, "copy");
        const broken = yield* settled(hub, "copy");
        server.docker.dumpFails.clear();
        yield* hub.ask("database", {
          act: "update",
          by: "octocat",
          database: "copy",
        });
        const again = yield* settled(hub, "copy");
        yield* restore(hub, "none", { from: "other" });
        const none = yield* settled(hub, "none");
        yield* restore(hub, "wrong", { dump: "00000001", from: "other" });
        const wrong = yield* settled(hub, "wrong");
        yield* hub.ask("remove-database", { database: "wrong" });

        return { again, broken, none, wrong };
      })
    );

    expect(value.broken.last).toMatchObject({
      outcome: "failed",
      step: "restore",
    });
    expect(value.broken.last.why).toContain("connection to server was lost");
    expect(value.again.last.outcome).toBe("settled");
    expect(rowsOf(server, "copy")).toBe("first");
    expect(value.none.last.why).toContain(
      "the repository has no dump of other"
    );
    expect(value.wrong.last.why).toBe("00000001 is no dump of other");
    expect(server.docker.volumes.has(serverOf("wrong"))).toBe(false);
  });

  test("is not one that works when a project's dump cannot be read, and can be made without that project", async () => {
    const server = backed();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* inUse(server, hub);
        keeps(server, "of the api", { project: "api" });
        yield* dumped(hub);
        server.docker.dumpFails.add("project_web");
        yield* restore(hub, "whole");
        const whole = yield* settled(hub, "whole");
        yield* restore(hub, "others", { without: "web" });

        const others = yield* settled(hub, "others");
        expect(others.from?.without).toEqual(["web"]);

        return [whole.last, others.last];
      })
    );

    expect(value[0]?.outcome).toBe("failed");
    expect(value[0]?.why).toBe(
      "devboxd could not read the dumps of web, so leave them out to get the others: pg_dump: error: connection to server was lost"
    );
    expect(value[1]?.outcome).toBe("settled");
    expect(rowsOf(server, "others", "api")).toBe("of the api");
    expect(rowsOf(server, "others", "web")).toBeUndefined();
  });

  test("names the project whose snapshot restic cannot read, and tried the others", async () => {
    const server = backed();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* inUse(server, hub);
        keeps(server, "of the api", { project: "api" });
        yield* dumped(hub);
        server.repo.spoils.add("project_api");
        yield* restore(hub, "copy");

        return (yield* settled(hub, "copy")).last;
      })
    );

    expect(value.why).toContain("could not read the dumps of api, so leave");
    expect(value.why).toContain("Fatal: pack not found");
    expect(rowsOf(server, "copy")).toBe("first");
  });

  test("is never taken for whole when reading it was stopped halfway, or the disk may not hold it", async () => {
    const server = backed();
    const full = mountpointIn(server.m.base, databaseVolumeOf("full"));
    server.m.disks.set(full, { total: 1000, used: 950 });

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* inUse(server, hub);
        yield* dumped(hub);
        server.docker.dumpStops = true;
        yield* restore(hub, "copy");
        const copy = yield* settled(hub, "copy");
        server.docker.dumpStops = false;
        yield* restore(hub, "full");

        return [copy.last, (yield* settled(hub, "full")).last];
      })
    );

    expect(value.map(({ outcome }) => outcome)).toEqual(["failed", "failed"]);
    expect(value[0]?.why).toContain("it was stopped before it ended");
    expect(value[1]?.why).toContain("it may take 1 MiB");
  });

  test("is of the machine's own dumps, whatever id is named", async () => {
    const other = backed();
    setUpBackups(other, `${BUCKET}RESTIC_HOST=other\n`);
    await daemon(other, (hub) =>
      Effect.andThen(inUse(other, hub, "a secret"), dumped(hub))
    );
    const server = dumpingServer(other.repo);
    setUpBackups(server);

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* restore(hub, "copy", { dump: "00000001" });

        return yield* settled(hub, "copy");
      })
    );

    expect(value.last.why).toBe("00000001 is no dump of main");
    expect(rowsOf(server, "copy")).toBeUndefined();
  });

  test("may be of a newer version than the dump, and not of an older one", async () => {
    const server = backed();
    server.docker.registry.set(
      "postgres:19-trixie",
      `postgres@sha256:${"9".repeat(64)}`
    );

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* inUse(server, hub);
        yield* dumped(hub);
        yield* restore(hub, "newer", { version: "19" });
        const newer = yield* settled(hub, "newer");
        yield* dump(hub, "newer");
        yield* rested(hub, "newer");
        yield* restore(hub, "older", { from: "newer" });

        return [newer.last, (yield* settled(hub, "older")).last];
      })
    );

    expect(value[0]?.outcome).toBe("settled");
    expect(value[1]?.why).toBe(
      "devboxd could not read the dumps of web: its dump is of version 19, and a database of version 18 cannot take it"
    );
  });

  test("is refused by a name in use or with data left, and changes nothing", async () => {
    const server = backed();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* beforeSetUp(server, made(hub));
        yield* dumped(hub);
        const taken = yield* restore(hub, "main");
        yield* remove(hub);

        return [taken, yield* restore(hub, "main")].map(refusal);
      })
    );

    expect(value).toEqual([
      [409, DATABASE_TAKEN],
      [409, VOLUME_LEFT],
    ]);
  });

  test("is refused when it names no database, no dump or a version nobody knows", async () => {
    const server = backed();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        const replies = [
          yield* restore(hub, "../main"),
          yield* restore(hub, "copy", { from: "--all" }),
          yield* restore(hub, "copy", { dump: "--target" }),
          yield* restore(hub, "copy", { version: "17" }),
          yield* askBackup(hub, { act: "drop", database: "main" }),
        ];

        return replies.map(refusal);
      })
    );

    expect(value).toEqual([
      [400, DATABASE_NAME_REFUSED],
      [400, DATABASE_NAME_REFUSED],
      [400, DATABASE_BACKUP_REFUSED],
      [400, DATABASE_BACKUP_REFUSED],
      [400, DATABASE_BACKUP_REFUSED],
    ]);
  });
});

describe("the dumps of each night", () => {
  test("are one of each database that ever worked, and one that is on its way is waited for", async () => {
    const server = backed();
    server.docker.registry.set(
      "postgres:19-trixie",
      `postgres@sha256:${"9".repeat(64)}`
    );
    server.docker.behaviours.set(`postgres@sha256:${"9".repeat(64)}`, "exits");

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NIGHT_MS - HOUR_MS);
        yield* beforeSetUp(
          server,
          Effect.gen(function* () {
            yield* made(hub);
            keeps(server, "rows");
            yield* make(hub, "19", "broken");
            yield* settled(hub, "broken");
          })
        );
        const counts: number[] = [];

        const aWhile = Effect.gen(function* () {
          for (let look = 0; look < 3; look += 1) {
            yield* TestClock.adjust(DUE_MS);
            yield* goBy(12);
          }

          counts.push(server.repo.snapshots.length);
        });

        yield* aWhile;
        yield* aWhile;

        for (const night of [0, 1]) {
          yield* TestClock.setTime(night * DAY_MS + NIGHT_MS + SPREAD_MS);
          yield* aWhile;
        }

        return counts;
      })
    );

    expect(value).toEqual([1, 1, 2, 3]);
    expect(new Set(server.repo.snapshots.flatMap(({ tags }) => tags))).toEqual(
      new Set(["database-main", "project_web"])
    );
  });

  test("are each one moment to go back to, whoever was new or could not be dumped that night", async () => {
    const server = backed();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* inUse(server, hub, "web 1");
        keeps(server, "shop 1", { project: "shop" });
        yield* dumped(hub);
        keeps(server, "web 2");
        keeps(server, "api 2", { project: "api" });
        server.docker.dumpFails.add("project_shop");
        yield* dumped(hub);
        server.docker.dumpFails.clear();
        keeps(server, "web 3");
        const { dumps } = (yield* dumped(hub)) ?? { dumps: [] };
        yield* restore(hub, "second", { dump: dumps[1]?.id ?? "" });
        yield* settled(hub, "second");

        return dumps.length;
      })
    );

    expect(value).toBe(3);
    expect(
      ["web", "api", "shop"].map((project) => rowsOf(server, "second", project))
    ).toEqual(["web 2", "api 2", "shop 1"]);
  });

  test("name every project that could not be dumped before they say why", async () => {
    const server = backed();
    const projects = Array.from({ length: 9 }, (_, i) => `project-${i}`);

    const { err } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* beforeSetUp(server, made(hub));

        for (const project of projects) {
          keeps(server, "rows", { project });
          server.docker.dumpFails.add(loginOf(project));
        }

        yield* dumped(hub);
      })
    );

    expect(err).toContain(`devboxd could not dump ${projects.join(", ")}: `);
  });

  test("go on past a project restic cannot take, and name each that failed", async () => {
    const server = backed();
    server.repo.spoils.add("project_shop");
    server.docker.dumpFails.add("project_api");

    const { err } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* inUse(server, hub);
        keeps(server, "of the api", { project: "api" });
        keeps(server, "of the shop", { project: "shop" });
        yield* dumped(hub);
      })
    );

    expect(err).toContain("devboxd could not dump api, shop: ");
    expect(server.repo.snapshots.map(({ tags }) => tags[1])).toEqual([
      "project_web",
    ]);
  });

  test("leave alone those of a project a restore left out, until someone says to go on", async () => {
    const old = backed();
    await daemon(old, (hub) =>
      Effect.gen(function* () {
        yield* inUse(old, hub, "precious");
        keeps(old, "of the api", { project: "api" });
        yield* dumped(hub);
      })
    );
    const server = dumpingServer(old.repo);
    setUpBackups(server);

    const { err, value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* restore(hub, "main", { without: "web" });
        yield* settled(hub);
        keeps(server, "");

        return yield* dumped(hub);
      })
    );

    const loginsNow = () =>
      server.repo.snapshots.map(({ tags }) => tags[1] ?? "").toSorted();

    expect(value?.last.last).toBe("failed");
    expect(err).toContain("the repository has backups of web");
    expect(loginsNow().filter((login) => login === "project_web")).toHaveLength(
      1
    );
    expect(
      loginsNow().filter((login) => login === "project_api").length
    ).toBeGreaterThan(1);

    const refused = await cli(server, "run", "main");

    expect(refused.err).toContain("run main --accept web");
    expect(loginsNow().filter((login) => login === "project_web")).toHaveLength(
      1
    );

    const ran = await cli(server, "run", "main", "--accept", "web");

    expect(ran.err).toContain("backed up main");
    expect(loginsNow().filter((login) => login === "project_web")).toHaveLength(
      2
    );
  });

  test("of a new machine never take the place of the old one's, until its database is restored", async () => {
    const old = backed();
    await daemon(old, (hub) => Effect.andThen(inUse(old, hub), dumped(hub)));

    const empty = dumpingServer(old.repo);
    setUpBackups(empty);

    const { err, value } = await daemon(empty, (hub) =>
      Effect.gen(function* () {
        yield* beforeSetUp(empty, made(hub));
        keeps(empty, "");

        return yield* dumped(hub);
      })
    );

    expect(value?.last.last).toBe("failed");
    expect(err).toContain(
      "devboxd could not dump web: the repository has backups of web that this machine did not make, so restore one if you want it, then run: sudo devboxd backup database run main --accept web"
    );
    expect(old.repo.snapshots).toHaveLength(1);

    const replaced = dumpingServer(old.repo);
    setUpBackups(replaced);

    const { value: after } = await daemon(replaced, (hub) =>
      Effect.gen(function* () {
        yield* restore(hub, "main");
        yield* settled(hub);

        return yield* dumped(hub);
      })
    );

    expect(rowsOf(replaced)).toBe("first");
    expect(after?.last.last).toBe("ok");
    expect(old.repo.snapshots).toHaveLength(2);
  });
});

describe("a database made again with nothing in it", () => {
  test("never takes the place of the dumps of the one before", async () => {
    const server = backed();

    const { err, value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* beforeSetUp(server, made(hub));
        keeps(server, "first");
        yield* dumped(hub);
        yield* remove(hub);
        server.docker.volumes.delete(databaseVolumeOf("main"));
        server.docker.rows.delete(serverOf("main"));
        yield* beforeSetUp(server, made(hub));
        keeps(server, "");
        const backup = yield* dumped(hub);

        return backup?.last.last;
      })
    );

    expect(value).toBe("failed");
    expect(err).toContain("that this machine did not make");
    expect(server.repo.snapshots).toHaveLength(1);
  });
});

describe("devboxd backup database", () => {
  test("run refuses a database that is on its way, so half a restore never becomes the newest dump", async () => {
    const old = backed();
    await daemon(old, (hub) => Effect.andThen(inUse(old, hub), dumped(hub)));
    const server = dumpingServer(old.repo);
    setUpBackups(server);
    held(server, "pg_restore");
    await daemon(server, (hub) =>
      Effect.andThen(restore(hub, "main"), untilRun(server, "pg_restore"))
    );
    server.m.respondLater = () => {};

    keeps(server, "half");

    const ran = await cli(server, "run", "main");

    expect(ran.code).toBe(1);
    expect(ran.err).toContain(`main: ${DATABASE_SETTLING}`);
    expect(server.repo.snapshots).toHaveLength(1);
  });

  test("fetch removes nothing, whatever it is pointed at", async () => {
    const server = backed();
    await daemon(server, (hub) =>
      Effect.andThen(inUse(server, hub), dumped(hub))
    );
    const file = path.join(server.m.base, "precious");
    writeFileSync(file, "keep me");

    const ontoFile = await cli(server, "fetch", "main", file);
    const none = await cli(server, "fetch", "other", file);

    expect([ontoFile.code, none.code]).toEqual([1, 1]);
    expect(none.err).toContain("the repository has no dump of other");
    expect(readFileSync(file, "utf-8")).toBe("keep me");
  });

  test("run dumps one also where the repository has dumps of another machine, and says when there is none", async () => {
    const old = backed();
    await daemon(old, (hub) => Effect.andThen(inUse(old, hub), dumped(hub)));
    const server = dumpingServer(old.repo);
    setUpBackups(server);
    await daemon(server, (hub) => beforeSetUp(server, made(hub)));
    keeps(server, "of the new one");

    const typo = await cli(server, "run", "main", "--accept", "wep");
    const ran = await cli(server, "run", "main", "--accept", "web");
    const none = await cli(server, "run", "other");

    expect(typo.err).toContain("main keeps nothing of wep");
    expect(ran.err).toContain("backed up main");
    expect(server.repo.snapshots).toHaveLength(2);
    expect(none.code).toBe(1);
    expect(none.err).toContain(`other: ${NO_DATABASE}`);
  });

  test("fetch leaves the dump in a folder only root opens, without docker", async () => {
    const server = backed();
    await daemon(server, (hub) =>
      Effect.andThen(inUse(server, hub), dumped(hub))
    );
    server.docker.answers = false;
    const target = path.join(server.m.base, "fetched");

    const fetched = await cli(server, "fetch", "main", target);
    const again = await cli(server, "fetch", "main", target);

    expect(fetched.err).toContain("left 1 file in");
    expect(namesIn(target)).toEqual(["project_web.dump"]);
    expect(readFileSync(path.join(target, "project_web.dump"), "utf-8")).toBe(
      "dump of first"
    );
    expect(statSync(target).mode % 0o1000).toBe(0o700);
    expect(again.err).toContain("is not empty");
  });
});
