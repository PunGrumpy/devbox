import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { databaseImageOf, serverOf } from "@devbox/daemon/databases/docker.ts";
import { isAddressOf, loginOf } from "@devbox/daemon/databases/logins.ts";
import { DatabaseRecordJson } from "@devbox/daemon/databases/record.ts";
import type { DatabaseRecord } from "@devbox/daemon/databases/record.ts";
import { networkOf } from "@devbox/daemon/deploy/docker.ts";
import { lastRun } from "@devbox/machine/backup.ts";
import type { ProjectSpec } from "@devbox/machine/project.ts";
import { BunServices } from "@effect/platform-bun";
import { Effect, Schema } from "effect";

import { dumpingServer, keeps, rowsOf } from "../support/database-backup.ts";
import { letsIn, publish } from "../support/databases.ts";
import type { Behaviour } from "../support/docker.ts";
import {
  folderOf,
  KEEPING,
  PASSWORD,
  setUpBackups,
} from "../support/project-backup.ts";
import { devboxd } from "../support/run.ts";
import { living, looksAt, troubleAt } from "./living.ts";
import type { Trouble } from "./living.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const START = Date.parse("2026-12-01T00:00:00Z");

const PROJECTS = ["web", "api"] as const;

const DATABASES = ["main", "copy", "more"] as const;

const LAST = "last";

const IMAGE = "ghcr.io/example/app:1";

const IMAGE_DIGEST = `ghcr.io/example/app@sha256:${"9".repeat(64)}`;

const ENV = "DATABASE_URL";

const WORDS = [
  "backup",
  "exec",
  "image",
  "network",
  "pg_dump",
  "pg_restore",
  "psql",
  "pull",
  "rename",
  "restore",
  "rm",
  "run",
  "stop",
  "tag",
  "update",
  "volume",
] as const;

const troubleIn = troubleAt(WORDS);

const TWO_DAYS_MS = 48 * 60 * 60_000;

const A_NIGHT_MS = 10 * 60_000;

type DatabaseName = (typeof DATABASES)[number];

type ProjectName = (typeof PROJECTS)[number];

type Step =
  | { readonly do: "goes wrong"; readonly how: Trouble }
  | { readonly do: "make"; readonly database: DatabaseName }
  | { readonly do: "update"; readonly database: DatabaseName }
  | {
      readonly do: "connect" | "disconnect" | "write";
      readonly database: DatabaseName;
      readonly project: ProjectName;
    }
  | { readonly do: "write a file"; readonly project: ProjectName }
  | { readonly do: "remove"; readonly database: DatabaseName }
  | { readonly do: "dump"; readonly database: DatabaseName }
  | { readonly do: "back up"; readonly project: ProjectName }
  | {
      readonly do: "restore";
      readonly from: DatabaseName;
      readonly database: DatabaseName;
    }
  | { readonly do: "push"; readonly behaviour: Behaviour }
  | { readonly do: "wait"; readonly ms: number }
  | { readonly do: "exits"; readonly database: DatabaseName }
  | { readonly do: "repository is down"; readonly down: boolean }
  | { readonly do: "some is unread"; readonly some: boolean }
  | { readonly do: "a dump stops"; readonly stops: boolean };

type Kind = Step["do"];

const databaseIn = (random: Random) =>
  random.chance(0.6) ? "main" : random.pick(DATABASES);

const STEPS: Readonly<Record<Kind, (random: Random) => Step>> = {
  make: (random) => ({ do: "make", database: random.pick(DATABASES) }),
  update: (random) => ({ do: "update", database: databaseIn(random) }),
  connect: (random) => ({
    do: "connect",
    database: databaseIn(random),
    project: random.pick(PROJECTS),
  }),
  disconnect: (random) => ({
    do: "disconnect",
    database: databaseIn(random),
    project: random.pick(PROJECTS),
  }),
  write: (random) => ({
    do: "write",
    database: databaseIn(random),
    project: random.pick(PROJECTS),
  }),
  "write a file": (random) => ({
    do: "write a file",
    project: random.pick(PROJECTS),
  }),
  remove: (random) => ({ do: "remove", database: random.pick(DATABASES) }),
  dump: (random) => ({ do: "dump", database: databaseIn(random) }),
  "back up": (random) => ({ do: "back up", project: random.pick(PROJECTS) }),
  restore: (random) => ({
    do: "restore",
    from: databaseIn(random),
    database: random.pick(["copy", "more"]),
  }),
  push: (random) => ({
    do: "push",
    behaviour: random.pick(["well", "well", "exits", "never-ready"]),
  }),
  wait: (random) => ({
    do: "wait",
    ms: random.pick([500, 3000, 30_000, 70_000, 300_000]),
  }),
  "goes wrong": (random) => ({ do: "goes wrong", how: troubleIn(random) }),
  exits: (random) => ({ do: "exits", database: databaseIn(random) }),
  "repository is down": (random) => ({
    do: "repository is down",
    down: random.chance(0.6),
  }),
  "some is unread": (random) => ({
    do: "some is unread",
    some: random.chance(0.6),
  }),
  "a dump stops": (random) => ({
    do: "a dump stops",
    stops: random.chance(0.6),
  }),
};

const isClock = (step: Step) =>
  step.do === "goes wrong" && step.how.do === "clock is set";

const FAULTS = new Set<Kind>([
  "goes wrong",
  "exits",
  "push",
  "repository is down",
  "some is unread",
  "a dump stops",
]);

const COMMON = [
  "wait",
  "wait",
  "wait",
  "write",
  "write",
  "connect",
  "exits",
] as const satisfies readonly Kind[];

const OF_DATABASES = [
  ...COMMON,
  "make",
  "make",
  "update",
  "update",
  "update",
  "connect",
  "disconnect",
  "remove",
  "push",
  "push",
  "dump",
] as const satisfies readonly Kind[];

const OF_RESTORES = [
  ...COMMON,
  "write a file",
  "write a file",
  "dump",
  "dump",
  "dump",
  "back up",
  "back up",
  "restore",
  "restore",
  "restore",
  "remove",
  "repository is down",
  "some is unread",
  "some is unread",
  "a dump stops",
] as const satisfies readonly Kind[];

const by = "octocat";

const specOf = (name: ProjectName) =>
  ({
    ...KEEPING,
    name,
    source: { kind: "image", image: IMAGE },
    domains: [`${name}.example.com`],
  }) satisfies ProjectSpec;

const filesUnder: (dir: string) => readonly string[] = (dir) =>
  existsSync(dir)
    ? readdirSync(dir, { recursive: true, withFileTypes: true }).flatMap(
        (entry) =>
          entry.isFile() ? [path.join(entry.parentPath, entry.name)] : []
      )
    : [];

const LONG_STEPS = new Set(["find", "pull", "restore"]);

interface Told {
  readonly holds: boolean;
  readonly count: number;
  readonly text: string;
}

const passwordIn = (address: string | undefined) =>
  /^postgresql:\/\/[^:]+:(?<password>[^@]+)@/u.exec(address ?? "")?.groups
    ?.password;

const world = () => {
  const server = dumpingServer();
  const { docker, etc, m, repo, state } = server;
  const dir = path.join(state, "databases");
  const written = new Map<string, Map<string, string>>();
  const held = new Set([""]);
  const passwords = new Set<string>();
  let broke: string | null = null;
  let made = 0;
  let versions = 1;
  let isFaulty = false;

  const must = (holds: boolean, why: string) => {
    broke ??= holds ? null : why;
  };

  const records = () =>
    (existsSync(dir) ? readdirSync(dir) : [])
      .filter((name) => name.endsWith(".json"))
      .map((name) =>
        Schema.decodeUnknownSync(DatabaseRecordJson)(
          readFileSync(path.join(dir, name), "utf-8")
        )
      );

  const recordOf = (name: string) =>
    records().find((record) => record.name === name);

  const addressIn = (project: string) =>
    new RegExp(`^${ENV}=(?<address>.*)$`, "mu")
      .exec(readFileSync(path.join(etc, "projects", `${project}.env`), "utf-8"))
      ?.groups?.address?.replaceAll(/^["']|["']$/gu, "");

  const notePasswords = () => {
    for (const project of PROJECTS) {
      const password = passwordIn(addressIn(project));

      if (password !== undefined) {
        passwords.add(password);
      }
    }
  };

  const checkRows = () => {
    for (const [database, logins] of written) {
      must(
        [...logins].every(
          ([project, rows]) => rowsOf(server, database, project) === rows
        ),
        "what a project stored in a database is gone"
      );
    }
  };

  const checkSnapshots = () => {
    must(
      repo.snapshots.every(
        ({ isWhole, tags }) =>
          isWhole || tags.every((tag) => tag.endsWith(".partial"))
      ),
      "a backup that did not read every file may be the latest"
    );
  };

  const box = living(server, START, (argv) => {
    looks.ran(argv);
    checkRows();
    checkSnapshots();
    notePasswords();
  });

  const looks = looksAt("devbox.database", box);
  const told = new Map<string, Told>();

  const checkLooks = () => {
    for (const { last, leaving, name } of records()) {
      const isLate = looks.isLate(name);
      must(
        !isLate || leaving || LONG_STEPS.has(last.step ?? ""),
        "devboxd left a database alone while it waited for something else"
      );
    }
  };

  const checkTold = (kind: "databases" | "projects", name: string) => {
    const tag = `${kind.slice(0, -1)}-${name}`;
    const file = path.join(state, "backup", kind, name, "last.json");
    const text = existsSync(file) ? readFileSync(file, "utf-8") : "";
    const holds = kind === "projects" || (written.get(name)?.size ?? 0) > 0;

    const count = repo.snapshots.filter(({ tags }) =>
      tags.includes(tag)
    ).length;

    const before = told.get(tag);

    must(
      before?.holds !== true ||
        text === before.text ||
        !text.includes('"ok"') ||
        count > before.count,
      "a backup said it worked and is not there to restore"
    );
    told.set(tag, { count, holds, text });
  };

  const checkMeanwhile = () => {
    checkLooks();

    for (const name of PROJECTS) {
      checkTold("projects", name);
    }

    for (const name of DATABASES) {
      checkTold("databases", name);
    }
  };

  repo.now = () => new Date(box.clocks.wall()).toISOString();

  const isUp = ({ live, name }: DatabaseRecord) => {
    const container = docker.containers.get(serverOf(name));

    return (
      live !== null &&
      container?.running === true &&
      container.image === databaseImageOf(name, live)
    );
  };

  const write = (database: string, project: string) => {
    const record = recordOf(database);

    if (
      record === undefined ||
      !isUp(record) ||
      record.last.outcome === "settling" ||
      rowsOf(server, database, project) === undefined
    ) {
      return;
    }

    made += 1;
    const rows = `row ${made}`;
    const logins = written.get(database) ?? new Map<string, string>();
    held.add(rows);
    logins.set(project, rows);
    written.set(database, logins);
    keeps(server, rows, { database, project });
  };

  const checkConnections = (record: DatabaseRecord) => {
    const at = serverOf(record.name);

    for (const { project } of record.projects.filter(
      ({ connected }) => connected
    )) {
      const address = addressIn(project) ?? "";
      const verifier = docker.logins.get(at)?.get(loginOf(project));
      must(
        isAddressOf(record.name, project)(address) &&
          letsIn(verifier, passwordIn(address) ?? ""),
        "a connected project cannot log in"
      );
      must(
        docker.networks.get(networkOf(project))?.has(at) === true,
        "a connected project cannot reach its database"
      );
    }
  };

  const checkDatabase = (record: DatabaseRecord) => {
    const { from, last, leaving, live, name } = record;
    const isRestored = from !== null && last.outcome === "settled";
    must(!leaving, "a removal never ended");
    must(
      last.outcome !== "settling",
      "what was asked of a database never ended"
    );
    must(
      isFaulty || from !== null || last.outcome === "settled",
      "what nothing stood in the way of failed"
    );
    must(live === null || isUp(record), "a database does not run");
    must(
      !isRestored ||
        PROJECTS.every((project) =>
          held.has(rowsOf(server, name, project) ?? "")
        ),
      "a restore brought what nobody stored"
    );
    checkConnections(record);
  };

  const checkImages = (all: readonly DatabaseRecord[]) => {
    const wanted = new Set([
      ...all.flatMap(({ live, name }) =>
        live === null ? [] : [databaseImageOf(name, live)]
      ),
      ...PROJECTS.map((project) => `devbox/${project}:1`),
      IMAGE_DIGEST,
    ]);

    for (const image of docker.images.keys()) {
      must(
        wanted.has(image),
        image.startsWith("devbox-db/")
          ? "an image of a database was left behind"
          : "an image was left behind under the name it was pulled as"
      );
    }
  };

  const isOpen = (at: string) =>
    at
      .split("/")
      .every(
        (_, i, parts) =>
          statSync(path.join(state, ...parts.slice(0, i + 1))).mode % 0o100 !==
          0
      );

  const checkFiles = (names: ReadonlySet<string>) => {
    const files = filesUnder(state)
      .filter((file) => !file.endsWith(".tmp"))
      .map((file) => path.relative(state, file));

    for (const at of files) {
      must(
        !/^backup\/.*\/(?:work|restore|restic\.env)/u.test(at),
        "what a backup or a restore works on was left behind"
      );
      must(
        !at.startsWith("databases/") ||
          names.has(path.basename(at).replace(/\.\w+$/u, "")),
        "a file of a database was left behind"
      );
      must(
        /^proxy\/|\.pub$/u.test(at) || !isOpen(at),
        "others can read a file of devboxd's"
      );
    }
  };

  const checkSecrets = () => {
    const said = [...m.calls.map((argv) => argv.join(" ")), ...box.out].join(
      "\n"
    );

    must(
      ![PASSWORD, ...passwords].some((secret) => said.includes(secret)),
      "a secret is in a command or a log"
    );
  };

  const checkRest = () => {
    const all = records();
    const names = new Set(all.map(({ name }) => name));

    for (const record of all) {
      checkDatabase(record);
    }

    must(
      [...docker.containers.keys()].every(
        (name) =>
          !name.startsWith("devbox--db-") ||
          names.has(name.slice("devbox--db-".length))
      ),
      "a database's container was left behind"
    );
    checkRows();
    checkImages(all);
    checkFiles(names);
    checkSecrets();
  };

  const writeFile = (project: ProjectName) => {
    const folder = folderOf(server, project);

    if (existsSync(folder)) {
      made += 1;
      writeFileSync(path.join(folder, "a.txt"), `file ${made}`);
    }
  };

  const exits = (database: DatabaseName) => {
    const container = docker.containers.get(serverOf(database));

    if (container !== undefined) {
      container.running = false;
    }
  };

  const act = async (step: Step) => {
    switch (step.do) {
      case "make": {
        await box.ask(({ databases }) =>
          databases.settle({
            by,
            act: "make",
            database: step.database,
            engine: "postgresql",
            version: "18",
          })
        );
        break;
      }

      case "update": {
        await box.ask(({ databases }) =>
          databases.settle({ by, act: "update", database: step.database })
        );
        break;
      }

      case "connect": {
        await box.ask(({ databases }) =>
          databases.settle({
            by,
            act: "connect",
            database: step.database,
            env: ENV,
            project: step.project,
            replace: false,
          })
        );
        break;
      }

      case "disconnect": {
        await box.ask(({ databases }) =>
          databases.settle({
            by,
            act: "disconnect",
            database: step.database,
            project: step.project,
          })
        );
        break;
      }

      case "write": {
        write(step.database, step.project);
        break;
      }

      case "write a file": {
        writeFile(step.project);
        break;
      }

      case "remove": {
        await box.ask(({ databases }) => databases.remove(step.database));
        break;
      }

      case "dump": {
        await box.ask(({ databases }) =>
          databases.backUp({ by, act: "dump", database: step.database })
        );
        break;
      }

      case "back up": {
        await box.ask(({ projects }) => projects.backUp(step.project));
        break;
      }

      case "restore": {
        await box.ask(({ databases }) =>
          databases.backUp({
            by,
            act: "restore",
            database: step.database,
            dump: "latest",
            engine: "postgresql",
            from: step.from,
            version: "18",
            without: [],
          })
        );
        break;
      }

      case "push": {
        versions += 1;
        publish(server, versions.toString(16), step.behaviour);
        break;
      }

      case "wait": {
        await box.pass(step.ms);
        break;
      }

      case "exits": {
        exits(step.database);
        break;
      }

      case "repository is down": {
        repo.fails = step.down ? "Fatal: the storage does not answer" : null;
        break;
      }

      case "some is unread": {
        repo.readsSome = step.some;
        break;
      }

      case "a dump stops": {
        docker.dumpStops = step.stops;
        break;
      }

      case "goes wrong": {
        await box.goesWrong(step.how);
        break;
      }

      default: {
        return step satisfies never;
      }
    }
  };

  const isBusy = () => {
    checkMeanwhile();

    return records().some(
      ({ last, leaving }) => leaving || last.outcome === "settling"
    );
  };

  const heal = async () => {
    docker.dumpStops = false;
    repo.fails = null;
    repo.readsSome = false;
    await act({ do: "push", behaviour: "well" });
    await box.heals(isBusy);
    must(!isBusy(), "what was asked of a database never ended");
    box.clocks.set(TWO_DAYS_MS);
    await box.pass(A_NIGHT_MS);
  };

  const wentAt = async (kind: string, name: string) =>
    await Effect.runPromise(
      lastRun(path.join(state, "backup", kind, name, "last.json")).pipe(
        Effect.map((run) => (run.last === "ok" ? Date.parse(run.at) : 0)),
        Effect.provide(BunServices.layer)
      )
    );

  const backsUp = async (kind: "databases" | "projects", name: string) => {
    const from = box.clocks.wall();

    await (kind === "databases"
      ? act({ do: "dump", database: "main" })
      : act({ do: "back up", project: name === "web" ? "web" : "api" }));

    must(
      await box.passUntil(async () => (await wentAt(kind, name)) >= from),
      "a backup nothing stands in the way of does not work"
    );
  };

  const checkProjectBackup = async () => {
    const file = path.join(folderOf(server), "a.txt");
    writeFileSync(file, "the last file");
    await backsUp("projects", "web");
    const target = path.join(m.base, "restored");

    const { code } = await devboxd(m, [
      "backup",
      "restore",
      "web",
      target,
      "--etc",
      etc,
      "--state",
      state,
    ]);

    must(
      code === 0 &&
        readFileSync(path.join(target, file), "utf-8") === "the last file",
      "a restore did not bring a project's latest backup"
    );
  };

  const checkDatabaseBackup = async () => {
    const main = recordOf("main");

    if (main === undefined || !isUp(main)) {
      return;
    }

    for (const project of PROJECTS) {
      write("main", project);
    }

    await backsUp("databases", "main");
    await box.ask(({ databases }) =>
      databases.backUp({
        by,
        act: "restore",
        database: LAST,
        dump: "latest",
        engine: "postgresql",
        from: "main",
        version: "18",
        without: [],
      })
    );
    await box.passUntil(() => !isBusy());

    for (const project of PROJECTS) {
      must(
        rowsOf(server, LAST, project) === rowsOf(server, "main", project),
        "a restore did not bring a database's latest dump"
      );
    }
  };

  return {
    start: async () => {
      setUpBackups(server);
      docker.registry.set(IMAGE, IMAGE_DIGEST);
      publish(server, "1");
      mkdirSync(path.join(etc, "projects"), { recursive: true });

      for (const name of PROJECTS) {
        writeFileSync(path.join(etc, "projects", `${name}.env`), "KEY=x\n", {
          mode: 0o600,
        });
      }

      await box.start();

      await Array.fromAsync(PROJECTS, async (name) => {
        await box.ask(({ projects }) =>
          projects.settle({ by, spec: specOf(name) })
        );
      });

      await act({ do: "make", database: "main" });
      await box.pass(10_000);

      await Array.fromAsync(PROJECTS, async (project) => {
        await act({ do: "connect", database: "main", project });
      });
    },
    play: async (step: Step) => {
      isFaulty ||= FAULTS.has(step.do) && !isClock(step);
      await act(step);
      checkMeanwhile();

      return broke;
    },
    end: async () => {
      await heal();
      checkRest();

      if (broke === null) {
        await checkProjectBackup();
        await checkDatabaseBackup();
        checkRest();
      }

      return broke;
    },
    out: box.out,
    close: async () => {
      await box.stop();
      rmSync(m.base, { recursive: true, force: true });
    },
  };
};

const broken = async (steps: readonly Step[]) => {
  const { close, end, play, start } = world();

  try {
    await start();

    return (await firstBroken(steps, play)) ?? (await end());
  } finally {
    await close();
  }
};

const stepsOf = (kinds: readonly [Kind, ...Kind[]]) => (random: Random) =>
  Array.from({ length: 4 + random.int(16) }, () =>
    STEPS[random.chance(0.35) ? "goes wrong" : random.pick(kinds)](random)
  );

/**
 * Whatever is asked of a machine's databases and goes wrong meanwhile, what a project stored stays,
 * a connected one can log in, and once things stop going wrong each database runs as its record
 * says, with nothing left behind.
 */
export const databases: Search<Step> = {
  broken,
  steps: stepsOf(OF_DATABASES),
};

/**
 * However a backup or a restore is cut off, no backup that missed a file is ever the latest, one that
 * says it worked is there to restore, a restore brings only what was stored and changes nothing of
 * where it came from, and the next of each works.
 */
export const restores: Search<Step> = {
  broken,
  steps: stepsOf(OF_RESTORES),
};
