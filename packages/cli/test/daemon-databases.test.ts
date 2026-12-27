import { describe, expect, test } from "bun:test";
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { actionLogFile } from "@devbox/daemon/action-log.ts";
import {
  databaseVolumeOf,
  DATABASES_NETWORK,
  serverOf,
} from "@devbox/daemon/databases/docker.ts";
import { MAX_STARTS } from "@devbox/daemon/databases/keeper.ts";
import { databaseBackupFiles } from "@devbox/daemon/deploy/backup-files.ts";
import {
  DATABASE_NAME_REFUSED,
  DATABASE_REFUSED,
  DATABASE_REMOVE_UNFINISHED,
  DATABASE_SETTLING,
  DATABASE_TAKEN,
  NO_DATABASE,
  NO_DOCKER_FOR_DATABASES,
  VOLUME_OF_ANOTHER,
} from "@devbox/machine/database.ts";
import { TIMED_OUT } from "@devbox/machine/host.ts";
import { Effect, Fiber } from "effect";

import { write } from "./support/backup.ts";
import {
  digestOf,
  machine,
  made,
  make,
  ownOf,
  publish,
  refusal,
  remove,
  settled,
  TAG,
  update,
  updated,
} from "./support/databases.ts";
import { mountpointIn } from "./support/docker.ts";
import {
  aSecond,
  daemon,
  goBy,
  heldAt,
  heldPull,
  runningOn,
  WEB,
} from "./support/projects.ts";
import type { Hub, Server } from "./support/projects.ts";

const allGone = (hub: Hub) =>
  Effect.gen(function* () {
    for (let round = 0; round < 4000; round += 1) {
      yield* aSecond;

      if ((yield* hub.databases).length === 0) {
        return;
      }
    }

    throw new Error("the machine still reports a database");
  });

const dataIn = ({ m }: Server) =>
  path.join(mountpointIn(m.base, databaseVolumeOf("main")), "a-row");

const serverIn = ({ docker }: Server) =>
  docker.containers.get(serverOf("main"));

const filesIn = ({ state }: Server) =>
  existsSync(path.join(state, "databases"))
    ? readdirSync(path.join(state, "databases")).toSorted()
    : [];

const lineOf = ({ m }: Server, ...words: readonly string[]) =>
  m.calls.findIndex((argv) => words.every((word) => argv.includes(word)));

describe("a database a hub makes", () => {
  test("runs the newest image by its digest, and is said to work only once it takes connections", async () => {
    const server = machine();

    const { value } = await daemon(server, made);

    expect(value).toMatchObject({
      name: "main",
      engine: "postgresql",
      version: "18",
      image: digestOf("a"),
      running: true,
      volume: databaseVolumeOf("main"),
      last: {
        askedBy: "octocat",
        outcome: "settled",
        step: null,
        why: null,
      },
    });
    expect(serverIn(server)?.args.at(-1)).toBe(ownOf("a"));
    expect(server.docker.images.get(ownOf("a"))).toBe(digestOf("a"));
    expect(server.docker.images.has(TAG)).toBe(false);
    expect(lineOf(server, "pg_isready")).toBeGreaterThan(lineOf(server, "run"));
  });

  test("gets no port of the machine's, no way out, and only the rights its image needs", async () => {
    const server = machine();
    await daemon(server, made);
    const args = serverIn(server)?.args ?? [];

    for (const flag of ["--publish", "-p", "--privileged"]) {
      expect(args).not.toContain(flag);
    }

    expect(args).toContain("no-new-privileges");
    expect(args[args.indexOf("--cap-drop") + 1]).toBe("ALL");
    expect([...(server.docker.networks.get(DATABASES_NETWORK) ?? [])]).toEqual([
      serverOf("main"),
    ]);

    const network = server.m.calls.find(
      (argv) => argv[1] === "network" && argv[2] === "create"
    );

    expect(network).toContain("--internal");
    expect(network).toContain("com.docker.network.bridge.enable_icc=false");
  });

  test("has a password only root can read, which no command, log or answer holds", async () => {
    const server = machine();
    const { value } = await daemon(server, made);
    const file = path.join(server.state, "databases/main.password");
    const password = readFileSync(file, "utf-8").trim();
    const log = readFileSync(actionLogFile(server.m.base), "utf-8");

    expect(statSync(file).mode % 0o1000).toBe(0o600);
    expect(password.length).toBeGreaterThan(40);
    expect(JSON.stringify(server.m.calls)).not.toContain(password);
    expect(JSON.stringify(value)).not.toContain(password);
    expect(log).not.toContain(password);
    expect(log).toContain('"database":"main"');
  });

  test("starts again at each boot once it works, and not before", async () => {
    const server = machine();
    await daemon(server, made);
    const args = serverIn(server)?.args ?? [];

    expect(args[args.indexOf("--restart") + 1]).toBe("no");
    expect(serverIn(server)?.restart).toBe("unless-stopped");
  });

  test("starts on an empty volume each time until it works, and says why it does not", async () => {
    const server = machine("exits");

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        const failed = yield* made(hub);
        writeFileSync(dataIn(server), "half of its first files");
        publish(server, "b");
        const works = yield* updated(hub);

        return { failed, works };
      })
    );

    expect(value.failed).toMatchObject({
      image: null,
      running: false,
      last: { outcome: "failed", step: "start" },
    });
    expect(value.failed.last.why).toContain(
      `exited with code 3 each of the ${MAX_STARTS} times`
    );
    expect(value.works).toMatchObject({
      image: digestOf("b"),
      running: true,
      last: { outcome: "settled" },
    });
    expect(existsSync(dataIn(server))).toBe(false);
  });

  test("goes on being made by a devboxd that starts in the middle", async () => {
    const server = machine();
    await daemon(server, (hub) => Effect.andThen(make(hub), aSecond));
    const { value } = await daemon(server, settled);

    expect(value).toMatchObject({
      running: true,
      last: { outcome: "settled" },
    });
  });

  test("is refused by a name the machine already has, and changes nothing", async () => {
    const server = machine();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* made(hub);
        const again = yield* make(hub);

        return { again, now: yield* settled(hub) };
      })
    );

    expect(refusal(value.again)).toEqual([409, DATABASE_TAKEN]);
    expect(value.now.image).toBe(digestOf("a"));
  });

  test("is refused, and nothing is written, while docker does not answer", async () => {
    const server = machine();
    server.docker.answers = false;
    const { value } = await daemon(server, make);

    expect(refusal(value)).toEqual([409, NO_DOCKER_FOR_DATABASES]);
    expect(filesIn(server)).toEqual([]);
  });

  test("is refused for an image, an engine, a version or a name devboxd does not know", async () => {
    const server = machine();

    const FIELDS = {
      act: "make",
      database: "main",
      engine: "postgresql",
      version: "18",
      by: "octocat",
    };

    const { value } = await daemon(server, (hub) =>
      Effect.forEach(
        [
          { ...FIELDS, engine: "ghcr.io/example/postgres" },
          { ...FIELDS, version: "17" },
          { ...FIELDS, version: "18@sha256:0" },
          { ...FIELDS, act: "restore" },
          { ...FIELDS, database: "../main" },
          { ...FIELDS, database: "--rm" },
        ],
        (fields) => hub.ask("database", fields)
      )
    );

    expect(value.map(refusal)).toEqual([
      [400, DATABASE_REFUSED],
      [400, DATABASE_REFUSED],
      [400, DATABASE_REFUSED],
      [400, DATABASE_REFUSED],
      [400, DATABASE_NAME_REFUSED],
      [400, DATABASE_NAME_REFUSED],
    ]);
    expect(server.m.calls.flat()).not.toContain("run");
  });
});

describe("a database a hub updates", () => {
  test("has the new image on the machine before the old server stops, and keeps its data", async () => {
    const server = machine();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* made(hub);
        writeFileSync(dataIn(server), "kept");
        publish(server, "b");
        server.m.calls.length = 0;

        return yield* updated(hub);
      })
    );

    expect(value).toMatchObject({
      image: digestOf("b"),
      running: true,
      last: { outcome: "settled" },
    });
    expect(readFileSync(dataIn(server), "utf-8")).toBe("kept");
    expect(lineOf(server, "pull", TAG)).toBeLessThan(
      lineOf(server, "container", "stop")
    );
    expect(lineOf(server, "container", "stop")).toBeLessThan(
      lineOf(server, "run")
    );
    expect(runningOn(server.docker)).toEqual([serverOf("main")]);
    expect([...server.docker.images.keys()]).toEqual([ownOf("b")]);
  });

  test("goes back to the image from before, on the same data, when the new one does not work", async () => {
    const outcomes = await Promise.all(
      (["exits", "never-ready"] as const).map(async (behaviour) => {
        const server = machine();

        const { value } = await daemon(server, (hub) =>
          Effect.gen(function* () {
            yield* made(hub);
            writeFileSync(dataIn(server), "kept");
            publish(server, "b", behaviour);

            return yield* updated(hub);
          })
        );

        return {
          value,
          data: readFileSync(dataIn(server), "utf-8"),
          runs: serverIn(server)?.args.at(-1),
          restart: serverIn(server)?.restart,
        };
      })
    );

    for (const { data, restart, runs, value } of outcomes) {
      expect(value).toMatchObject({
        image: digestOf("a"),
        running: true,
        last: { outcome: "failed" },
      });
      expect([data, restart, runs]).toEqual([
        "kept",
        "unless-stopped",
        ownOf("a"),
      ]);
    }

    expect(outcomes.map(({ value }) => value.last.step)).toEqual([
      "start",
      "check",
    ]);
    expect(outcomes[1]?.value.last.why).toBe(
      "it took no connections for 120 seconds"
    );
  });

  test("is not stopped when it already runs the newest image, or when none can be pulled", async () => {
    const server = machine();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* made(hub);
        const startedAt = serverIn(server)?.startedAt;
        const same = yield* updated(hub);
        server.docker.registry.clear();
        const unpulled = yield* updated(hub);

        return {
          same,
          unpulled,
          startedAt: [startedAt, serverIn(server)?.startedAt],
        };
      })
    );

    expect(value.same.last.outcome).toBe("settled");
    expect(value.unpulled).toMatchObject({
      image: digestOf("a"),
      running: true,
      last: { outcome: "failed", step: "find" },
    });
    expect(value.startedAt[0]).toBe(value.startedAt[1]);
  });

  test("is refused while the last ask is on its way, and where there is no such database", async () => {
    const server = machine("never-ready");

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        const none = yield* update(hub);
        yield* make(hub);
        const busy = yield* update(hub);
        const removing = yield* remove(hub);

        return [none, busy, removing];
      })
    );

    expect(value.map(refusal)).toEqual([
      [404, NO_DATABASE],
      [409, DATABASE_SETTLING],
      [409, DATABASE_SETTLING],
    ]);
  });

  test("gets its image again, the same one, when someone cleared the images", async () => {
    const server = machine();
    await daemon(server, made);
    server.docker.containers.clear();
    server.docker.images.clear();
    publish(server, "b");
    const { value } = await daemon(server, settled);

    expect(value).toMatchObject({ image: digestOf("a"), running: true });
    expect(lineOf(server, "pull", digestOf("a"))).toBeGreaterThan(-1);
  });

  test("starts again when its container is gone, and never on an empty volume", async () => {
    const server = machine();
    await daemon(server, made);
    writeFileSync(dataIn(server), "kept");
    server.docker.containers.clear();
    const back = await daemon(server, settled);

    expect(back.value.running).toBe(true);
    expect(readFileSync(dataIn(server), "utf-8")).toBe("kept");

    server.docker.containers.clear();
    server.docker.volumes.clear();
    const lost = await daemon(server, settled);

    expect(lost.value.running).toBe(false);
    expect(lost.err).toContain(
      `its volume ${databaseVolumeOf("main")} is gone from this machine`
    );
    expect([...server.docker.volumes]).toEqual([]);
  });
});

describe("the name an image of a database was pulled as", () => {
  test("goes at the next look, or with the last database, when docker did not take it off at once", async () => {
    const left = await Promise.all(
      [() => goBy(60), remove].map(async (then) => {
        const server = machine();
        const { docker, m, state } = server;
        const pulled = path.join(state, "pulled");
        const { respond } = m;

        m.respond = (argv, env) =>
          argv[2] === "rm" && argv.at(-1) === TAG
            ? { code: TIMED_OUT, stderr: "", stdout: "" }
            : respond(argv, env);

        const { value } = await daemon(server, (hub) =>
          Effect.gen(function* () {
            yield* made(hub);
            const before = existsSync(pulled) && docker.images.has(TAG);
            m.respond = respond;
            yield* then(hub);

            return before;
          })
        );

        return [value, existsSync(pulled), docker.images.has(TAG)];
      })
    );

    expect(left).toEqual([
      [true, false, false],
      [true, false, false],
    ]);
  });
});

describe("a database beside a project", () => {
  test("starts again when its container is gone, also while the project's image is pulled", async () => {
    const server = machine();
    const image = "ghcr.io/example/web:1";
    server.docker.registry.set(
      image,
      `ghcr.io/example/web@sha256:${"d".repeat(64)}`
    );
    const release = heldPull(server, image);

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* made(hub);
        yield* hub.settle({ ...WEB, source: { image, kind: "image" } });
        yield* goBy(60);
        server.docker.containers.clear();
        yield* goBy(60);
        const running = runningOn(server.docker);
        const { deployment } = yield* hub.project();
        release();

        return { deployment, running };
      })
    );

    expect(value.running).toEqual([serverOf("main")]);
    expect(value.deployment.next).toBe("1");
  });
});

const isRemoval = (argv: readonly string[]) =>
  argv.includes("rm") && argv.at(-1) === serverOf("main");

const looksForDocker = (argv: readonly string[]) => argv[1] === "version";

describe("a database a hub removes", () => {
  test("takes its image off the machine, and leaves it to another database that runs it", async () => {
    const server = machine();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* make(hub, "18", "other");
        yield* made(hub);
        const gone = yield* remove(hub);

        return gone.status;
      })
    );

    expect(value).toBe(200);
    expect([...server.docker.images.keys()]).toEqual([ownOf("a", "other")]);
    expect(runningOn(server.docker)).toEqual([serverOf("other")]);
  });

  test("leaves its volume, which a new one of the same name and version opens again", async () => {
    const server = machine();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* made(hub);
        writeFileSync(dataIn(server), "kept");
        const gone = yield* remove(hub);
        const left = yield* hub.databases;
        const files = filesIn(server);
        const running = runningOn(server.docker);
        const other = yield* make(hub, "19");
        const back = yield* made(hub);

        return { back, files, gone, left, other, running };
      })
    );

    expect([value.gone.status, value.gone.text]).toEqual([
      200,
      '{"removed":"main"}',
    ]);
    expect([value.left, value.files, value.running]).toEqual([[], [], []]);
    expect(refusal(value.other)).toEqual([409, VOLUME_OF_ANOTHER]);
    expect(value.back.running).toBe(true);
    expect(readFileSync(dataIn(server), "utf-8")).toBe("kept");
    expect(serverIn(server)?.args.join(" ")).not.toContain("PASSWORD");
  });

  test("takes its volume too when it never worked", async () => {
    const server = machine("exits");

    const { value } = await daemon(server, (hub) =>
      Effect.andThen(made(hub), remove(hub))
    );

    expect(value.status).toBe(200);
    expect([...server.docker.volumes]).toEqual([]);
    expect([...server.docker.containers]).toEqual([]);
  });

  test("is written down once when two ask, and both hear that it went", async () => {
    const server = machine();
    const file = path.join(server.state, "databases/main.json");

    const { calls } = server.m;

    const release = heldAt(server, isRemoval);

    const askedUntil = (
      hub: Hub,
      isThere: (argv: readonly string[]) => boolean
    ) =>
      Effect.gen(function* () {
        const before = calls.length;
        const asking = yield* Effect.forkChild(remove(hub));
        yield* Effect.repeat(aSecond, {
          until: () => calls.slice(before).some(isThere),
        });

        return asking;
      });

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* made(hub);
        const first = yield* askedUntil(hub, isRemoval);
        const { ino } = statSync(file);
        const second = yield* askedUntil(hub, looksForDocker);
        yield* aSecond;
        const isSame = statSync(file).ino === ino;
        release();

        const said = [yield* Fiber.join(first), yield* Fiber.join(second)];

        return { isSame, said: said.map(({ text }) => text) };
      })
    );

    expect(value).toEqual({
      isSame: true,
      said: ['{"removed":"main"}', '{"removed":"main"}'],
    });
    expect(filesIn(server)).toEqual([]);
  });

  test("takes with it what a restore that was cut off had brought", async () => {
    const server = machine();
    const { restore } = databaseBackupFiles(server, "main");

    await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* made(hub);
        write(path.join(restore, "project_web.dump"), "half of it");
        yield* remove(hub);
      })
    );

    expect(existsSync(restore)).toBe(false);
  });

  test("goes on being removed by the next devboxd when docker stopped halfway", async () => {
    const server = machine();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* made(hub);
        server.docker.isStuck = true;
        const asked = yield* remove(hub);
        server.docker.isStuck = false;

        return asked;
      })
    );

    expect(refusal(value)).toEqual([502, DATABASE_REMOVE_UNFINISHED]);

    await daemon(server, allGone);
    expect(filesIn(server)).toEqual([]);
    expect([...server.docker.containers]).toEqual([]);
    expect([...server.docker.volumes.keys()]).toEqual([
      databaseVolumeOf("main"),
    ]);
  });
});
