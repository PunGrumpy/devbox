import { Database } from "bun:sqlite";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { Output } from "@devbox/machine/output.ts";
import { T3Process } from "@devbox/machine/t3-process.ts";
import {
  Effect,
  FileSystem,
  Layer,
  Option,
  PlatformError,
  Schema,
} from "effect";
import { constVoid } from "effect/Function";

import { runCli } from "../../src/cli.ts";
import { SCHEMA_0_1_6_NIGHTLY_20261031, slug } from "../support/fixture.ts";
import { makeMachine } from "../support/host.ts";
import { layerFor } from "../support/run.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const HOME = "o'brien 100% café";

const PLACES = [
  `${HOME}/dev`,
  `${HOME}/dev-old`,
  `${HOME}/dev/old`,
  `${HOME}/dev.old`,
  `${HOME}/link/dev`,
  "real/dev",
  `${HOME}/it's "$HOME" 50%_\\`,
  `${HOME}/${"long ".repeat(30)}/${"path.".repeat(20)}`,
] as const;

const PROJECTS = ["p-dev", "p-old", "p-in-dev"] as const;

const INSIDE = ["", "/", "/sub", "/sub dir/é"] as const;

const CLAUDE_HOMES = [".claude", ".claude-a", ".claude-b"] as const;

const HOWS = ["live", "live", "live", "live", "alias", "copy", "dry"] as const;

const FOLDERS = ["moves", "leaves a link", "stays"] as const;

const BLOCKS = ["folder", "file", "same", "link"] as const;

const LONGEST_NAME = 200;

const HALF_COPY = ".devbox-migrate.tmp";

const HALFWAY = new Set(["kill", "fail"]);

const WORKS = new Set(["is beaten", "no hard links", "says yes"]);

const ANOTHER = "of another";

const AT = ["kill", "fail", "t3 opens", "t3 writes"] as const;

const THROUGHOUT = [
  "refuse",
  "is beaten",
  "no hard links",
  "says no",
  "says yes",
] as const;

type Trouble =
  | { readonly how: (typeof AT)[number]; readonly at: number }
  | { readonly how: (typeof THROUGHOUT)[number] };

interface Run {
  readonly how: (typeof HOWS)[number];
  readonly trouble: Trouble | null;
}

interface Rename extends Run {
  readonly do: "rename";
  readonly project: number;
  readonly to: number;
  readonly folder: (typeof FOLDERS)[number];
}

interface Move extends Run {
  readonly do: "move";
  readonly to: number;
  readonly from: readonly number[];
  readonly thread: number | null;
}

type Step =
  | {
      readonly do: "session";
      readonly project: number;
      readonly inside: number;
      readonly home: number;
      readonly codex: boolean;
    }
  | {
      readonly do: "says";
      readonly session: number;
      readonly memory: boolean;
    }
  | {
      readonly do: "block";
      readonly session: number;
      readonly to: number;
      readonly kind: (typeof BLOCKS)[number];
    }
  | { readonly do: "t3"; readonly open: boolean }
  | Rename
  | Move;

const KINDS = [
  "session",
  "session",
  "says",
  "says",
  "says",
  "block",
  "t3",
  "rename",
  "rename",
  "rename",
  "rename",
  "move",
] as const satisfies readonly Step["do"][];

const troubleOf = (random: Random) => {
  if (random.chance(0.4)) {
    return null;
  }

  return random.chance(0.6)
    ? ({
        how: random.pick(AT),
        at: 1 + random.int(random.pick([8, 40])),
      } satisfies Trouble)
    : ({ how: random.pick(THROUGHOUT) } satisfies Trouble);
};

const runOf = (random: Random) =>
  ({
    how: random.pick(HOWS),
    trouble: troubleOf(random),
  }) satisfies Run;

const placeOf = (random: Random) =>
  random.int(random.pick([PROJECTS.length, PLACES.length]));

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  session: (random) => ({
    do: "session",
    project: random.int(PROJECTS.length),
    inside: random.int(INSIDE.length),
    home: random.int(CLAUDE_HOMES.length),
    codex: random.chance(0.15),
  }),
  says: (random) => ({
    do: "says",
    session: random.int(6),
    memory: random.chance(0.3),
  }),
  block: (random) => ({
    do: "block",
    session: random.int(6),
    to: placeOf(random),
    kind: random.pick(BLOCKS),
  }),
  t3: (random) => ({ do: "t3", open: random.chance(0.4) }),
  rename: (random) => ({
    do: "rename",
    project: random.int(PROJECTS.length),
    to: placeOf(random),
    folder: random.pick(FOLDERS),
    ...runOf(random),
  }),
  move: (random) => ({
    do: "move",
    to: random.int(PROJECTS.length),
    from: Array.from({ length: 1 + random.int(2) }, () =>
      random.int(PROJECTS.length)
    ),
    thread: random.chance(0.3) ? random.int(6) : null,
    ...runOf(random),
  }),
};

interface ProjectRow {
  readonly id: string;
  readonly root: string;
}

interface ThreadRow {
  readonly id: string;
  readonly project: string;
  readonly payload: string;
}

interface SessionRow {
  readonly id: string;
  readonly driver: string;
  readonly payload: string;
}

interface State {
  readonly projects: readonly ProjectRow[];
  readonly threads: readonly ThreadRow[];
  readonly sessions: readonly SessionRow[];
  readonly tasks: readonly { readonly id: string; readonly project: string }[];
}

const AROUND = `"n":12345678901234567890,"note":"cd ${PLACES[0]} && ls \\u00e9"`;

const threadPayload = (id: string, project: string, worktree: string | null) =>
  `{"id":"${id}","projectId":"${project}","worktreePath":${JSON.stringify(worktree)},${AROUND}}`;

const sessionPayload = (id: string, cwd: string) =>
  `{"id":"${id}","cwd":${JSON.stringify(cwd)},${AROUND}}`;

const Payload = Schema.fromJsonString(Schema.Struct({ cwd: Schema.String }));

const cwdOf = (session: SessionRow) =>
  Schema.decodeUnknownSync(Payload)(session.payload).cwd;

const ThreadPayload = Schema.fromJsonString(
  Schema.Struct({ worktreePath: Schema.NullOr(Schema.String) })
);

const worktreeOf = (thread: ThreadRow) =>
  Schema.decodeUnknownSync(ThreadPayload)(thread.payload).worktreePath;

const withDatabase = <A>(file: string, ask: (db: Database) => A) => {
  const db = new Database(file, { strict: true });

  try {
    return ask(db);
  } finally {
    db.close();
  }
};

const stateOf = (file: string) =>
  withDatabase(
    file,
    (db) =>
      ({
        projects: db
          .query<ProjectRow, []>(
            "SELECT project_id AS id, workspace_root AS root FROM projection_projects ORDER BY id"
          )
          .all(),
        threads: db
          .query<ThreadRow, []>(
            "SELECT thread_id AS id, project_id AS project, payload_json AS payload FROM orchestration_v2_projection_threads ORDER BY id"
          )
          .all(),
        sessions: db
          .query<SessionRow, []>(
            "SELECT provider_session_id AS id, driver, payload_json AS payload FROM orchestration_v2_projection_provider_sessions ORDER BY id"
          )
          .all(),
        tasks: db
          .query<State["tasks"][number], []>(
            "SELECT task_id AS id, project_id AS project FROM scheduled_tasks ORDER BY id"
          )
          .all(),
      }) satisfies State
  );

const same = (a: State, b: State) => JSON.stringify(a) === JSON.stringify(b);

const isUnder = (file: string, root: string) =>
  file === root || file.startsWith(`${root}/`);

const isLink = (file: string) =>
  lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink() === true;

const isFolder = (file: string) =>
  lstatSync(file, { throwIfNoEntry: false })?.isDirectory() === true;

const leadsTo: (file: string) => string = (file) => {
  let at = "/";

  for (const part of file.split("/").filter((each) => each !== "")) {
    const next = path.join(at, part);
    at = isLink(next) ? leadsTo(path.resolve(at, readlinkSync(next))) : next;
  }

  return at;
};

const claudeName = (cwd: string) => {
  const name = slug(cwd);

  if (name.length <= LONGEST_NAME) {
    return name;
  }

  let hash = 0;

  for (const unit of new Uint16Array(
    new Uint8Array(Buffer.from(cwd, "utf16le")).buffer
  )) {
    hash = Number(BigInt.asIntN(32, BigInt(hash) * 31n + BigInt(unit)));
  }

  return `${name.slice(0, LONGEST_NAME)}-${Math.abs(hash).toString(36)}`;
};

type Tree = ReadonlyMap<string, string>;

const treeOf = (roots: readonly string[]) => {
  const tree = new Map<string, string>();

  const add = (at: string) => {
    if (isLink(at)) {
      tree.set(at, `link ${readlinkSync(at)}`);
    } else if (isFolder(at)) {
      tree.set(at, "folder");

      for (const name of readdirSync(at)) {
        add(path.join(at, name));
      }
    } else if (existsSync(at)) {
      const { mode, mtimeMs } = statSync(at);
      tree.set(at, `${mode} ${mtimeMs} ${readFileSync(at, "utf-8")}`);
    }
  };

  for (const root of roots) {
    add(root);
  }

  return tree;
};

const diskFull = (method: string, file: string) =>
  PlatformError.systemError({
    method,
    _tag: "Unknown",
    module: "FileSystem",
    description: "no space left on device",
    pathOrDescriptor: file,
  });

const noLink = (file: string) =>
  PlatformError.systemError({
    _tag: "PermissionDenied",
    module: "FileSystem",
    method: "link",
    pathOrDescriptor: file,
    cause: Object.assign(new Error("EPERM"), { code: "EPERM" }),
  });

interface Session {
  readonly id: string;
  readonly home: number;
  readonly codex: boolean;
  wrote: string | null;
}

const world = () => {
  const base = realpathSync(
    mkdtempSync(path.join(tmpdir(), "devbox-search-migrate-"))
  );

  const machine = makeMachine();
  const home = path.join(base, HOME);
  const userdata = path.join(home, ".t3/userdata");
  const live = path.join(userdata, "statev2.sqlite");
  const alias = path.join(base, "alias.sqlite");
  const copy = path.join(base, "copy.sqlite");
  const backups = path.join(base, "back'ups");
  const at = (place: number) => path.join(base, PLACES[place] ?? PLACES[0]);
  const homes = CLAUDE_HOMES.map((name) => path.join(home, name));
  const sessions: Session[] = [];
  const seen = new Set<string>();
  const t3 = { open: false };
  let turns = 0;

  for (const dir of [userdata, path.join(base, "real"), ...homes]) {
    mkdirSync(dir, { recursive: true });
  }

  symlinkSync(path.join(base, "real"), path.join(home, "link"));
  symlinkSync(live, alias);
  writeFileSync(
    path.join(userdata, "settings.json"),
    JSON.stringify({
      providerInstances: Object.fromEntries(
        CLAUDE_HOMES.slice(1).map((name) => [
          name,
          { driver: "claudeAgent", config: { homePath: `~/${name}` } },
        ])
      ),
    })
  );
  withDatabase(live, (db) => {
    db.run("PRAGMA journal_mode = WAL");
    db.run(SCHEMA_0_1_6_NIGHTLY_20261031);

    for (const [i, id] of PROJECTS.entries()) {
      mkdirSync(at(i), { recursive: true });
      db.query(
        "INSERT INTO projection_projects (project_id, title, workspace_root) VALUES (?, ?, ?)"
      ).run(id, `title of ${id}`, at(i));
      db.query(
        "INSERT INTO scheduled_tasks (task_id, project_id) VALUES (?, ?)"
      ).run(`task of ${id}`, id);
    }
  });

  const addSession = (project: number, inside: string, driver: string) => {
    const id = `s-${turns}`;
    turns += 1;
    withDatabase(live, (db) => {
      const row = db
        .query<{ root: string }, [string]>(
          "SELECT workspace_root AS root FROM projection_projects WHERE project_id = ?"
        )
        .get(PROJECTS[project] ?? PROJECTS[0]);

      const cwd = `${row?.root ?? ""}${inside}`;

      db.query(
        "INSERT INTO orchestration_v2_projection_threads (thread_id, project_id, title, payload_json) VALUES (?, ?, ?, ?)"
      ).run(
        `t${id}`,
        PROJECTS[project] ?? PROJECTS[0],
        "a thread",
        threadPayload(
          `t${id}`,
          PROJECTS[project] ?? PROJECTS[0],
          inside.length > 1 ? cwd : null
        )
      );
      db.query(
        "INSERT INTO orchestration_v2_projection_provider_sessions (provider_session_id, thread_id, driver, payload_json) VALUES (?, ?, ?, ?)"
      ).run(id, `t${id}`, driver, sessionPayload(id, cwd));
    });

    return id;
  };

  const claudeFolder = (homeIndex: number, cwd: string) =>
    path.join(homes[homeIndex] ?? "", "projects", claudeName(leadsTo(cwd)));

  const says = (session: Session | undefined, memory: boolean) => {
    const row = stateOf(live).sessions.find(({ id }) => id === session?.id);

    if (session === undefined || row === undefined || session.codex) {
      return;
    }

    const folder = claudeFolder(session.home, cwdOf(row));

    if (
      !existsSync(cwdOf(row)) ||
      (lstatSync(folder, { throwIfNoEntry: false }) !== undefined &&
        !isFolder(folder))
    ) {
      return;
    }

    turns += 1;
    mkdirSync(path.join(folder, "memory"), { recursive: true });
    const transcript = path.join(folder, `${session.id}.jsonl`);

    if (!isFolder(transcript) && !isLink(transcript)) {
      writeFileSync(transcript, `turn ${turns}\n`, { flag: "a", mode: 0o600 });
      utimesSync(transcript, turns, turns);
      session.wrote = folder;
    }

    if (memory) {
      const fact = path.join(folder, "memory/MEMORY.md");
      writeFileSync(fact, `fact ${turns}\n`);
      utimesSync(fact, turns, turns);
    }
  };

  const starts = (
    project: number,
    inside: string,
    {
      home: homeIndex,
      codex,
    }: { readonly home: number; readonly codex: boolean }
  ) => {
    const session: Session = {
      codex,
      id: addSession(project, inside, codex ? "codex" : "claudeAgent"),
      home: homeIndex,
      wrote: null,
    };

    sessions.push(session);
    const row = stateOf(live).sessions.find(({ id }) => id === session.id);
    const cwd = leadsTo(row === undefined ? base : cwdOf(row));
    mkdirSync(cwd, { recursive: true });
    says(session, false);
  };

  const files = () =>
    treeOf([
      ...homes,
      ...PLACES.map((_, i) => at(i)),
      path.join(base, "outside"),
    ]);

  const run = async (args: readonly string[], trouble: Trouble | null) => {
    const liveBefore = stateOf(live);
    const said: string[] = [];
    const count = { all: 0, disk: 0 };
    let midway: State | null = null;
    let beatenAt: string | null = null;
    let over = false;

    const happens = () => {
      count.all += 1;

      if (trouble === null || !("at" in trouble) || trouble.at !== count.all) {
        return;
      }

      if (trouble.how === "kill") {
        over = true;
      }

      if (!same(stateOf(live), liveBefore)) {
        return;
      }

      if (trouble.how === "t3 opens") {
        t3.open = true;
        midway = stateOf(live);
      }

      if (trouble.how === "t3 writes") {
        sessions.push({
          id: addSession(0, "", "claudeAgent"),
          home: 0,
          codex: false,
          wrote: null,
        });
        midway = stateOf(live);
      }
    };

    const dies = Effect.die("killed");

    const change = <A, R>(
      method: string,
      file: string,
      effect: Effect.Effect<A, PlatformError.PlatformError, R>,
      half: Effect.Effect<unknown, unknown, R> = Effect.void
    ) =>
      Effect.suspend(() => {
        if (over) {
          return dies;
        }

        happens();
        count.disk += 1;

        if (over) {
          return Effect.andThen(Effect.ignore(half), dies);
        }

        return trouble?.how === "fail" && trouble.at === count.disk
          ? Effect.andThen(
              Effect.ignore(half),
              Effect.fail(diskFull(method, file))
            )
          : effect;
      });

    const beat = (file: string) =>
      Effect.sync(() => {
        if (
          trouble?.how === "is beaten" &&
          beatenAt === null &&
          !file.endsWith(".sqlite")
        ) {
          writeFileSync(file, ANOTHER);
          utimesSync(file, 1, 1);
          beatenAt = file;
        }
      });

    const disk = Layer.effect(
      FileSystem.FileSystem,
      Effect.map(FileSystem.FileSystem, (fs) => ({
        ...fs,
        makeDirectory: (dir, options) =>
          change("makeDirectory", dir, fs.makeDirectory(dir, options)),
        writeFileString: (file, text, options) =>
          change(
            "writeFileString",
            file,
            fs.writeFileString(file, text, options),
            fs.writeFileString(file, "", options)
          ),
        copyFile: (from, to) =>
          change(
            "copyFile",
            to,
            fs.copyFile(from, to),
            fs.writeFileString(to, "tu")
          ),
        utimes: (file, atime, mtime) =>
          change("utimes", file, fs.utimes(file, atime, mtime)),
        link: (from, to) =>
          change(
            "link",
            to,
            Effect.andThen(
              beat(to),
              trouble?.how === "no hard links"
                ? Effect.fail(noLink(to))
                : fs.link(from, to)
            )
          ),
        rename: (from, to) =>
          change("rename", to, Effect.andThen(beat(to), fs.rename(from, to))),
        remove: (file, options) =>
          change("remove", file, fs.remove(file, options)),
      }))
    );

    const asks = trouble?.how === "says no" || trouble?.how === "says yes";

    const output = Output.make({
      stdout: constVoid,
      stderr: (text) => {
        if (!over) {
          said.push(text);
          happens();
        }

        if (over) {
          throw new Error("killed");
        }
      },
      paint: (_, text) => text,
      stdoutColor: false,
      interactive: asks,
      readAnswer: Effect.succeed(trouble?.how === "says yes" ? "y\n" : "\n"),
      pickMany: () => Effect.succeed([]),
    });

    const services = Layer.mergeAll(
      disk,
      Layer.succeed(T3Process, {
        running: Effect.sync(() =>
          t3.open ? Option.some({ pid: 4242, version: null }) : Option.none()
        ),
      })
    ).pipe(
      Layer.provideMerge(
        layerFor(
          {
            HOME: home,
            T3_HOME: path.join(home, ".t3"),
            T3_BACKUP_DIR: backups,
          },
          output,
          { machine }
        )
      )
    );

    const code = await Effect.runPromise(
      runCli(["migrate", ...args, ...(asks ? [] : ["--yes"])]).pipe(
        Effect.provide(services),
        Effect.catchCause(() => Effect.succeed(1))
      )
    );

    return {
      code: over ? null : code,
      said,
      midway,
      beatenAt,
      liveBefore,
    };
  };

  return {
    base,
    machine,
    at,
    homes,
    live,
    alias,
    copy,
    backups,
    sessions,
    seen,
    t3,
    claudeFolder,
    says,
    starts,
    files,
    run,
  };
};

type World = ReturnType<typeof world>;

const targetOf = (w: World, how: Run["how"]) =>
  ({ live: w.live, dry: w.live, alias: w.alias, copy: w.copy })[how];

const flagsOf = (w: World, how: Run["how"]) => [
  ...(how === "alias" || how === "copy" ? ["--db", targetOf(w, how)] : []),
  ...(how === "dry" ? [] : ["--apply"]),
];

const backupsOf = (w: World) =>
  existsSync(w.backups) ? readdirSync(w.backups) : [];

const wrongBackup = (
  file: string,
  held: readonly State[],
  halfToo: boolean
) => {
  if (!file.endsWith(".sqlite")) {
    return halfToo ? null : "half a backup was left";
  }

  if (statSync(file).size === 0) {
    return "a backup that was never written has the name of a good one";
  }

  if (statSync(file).mode % 0o100 !== 0) {
    return "another user can read a backup";
  }

  return held.some((state) => same(stateOf(file), state))
    ? null
    : "a backup does not hold what the database held";
};

const firstWrong = <A>(all: Iterable<A>, wrong: (each: A) => string | null) => {
  for (const each of all) {
    const why = wrong(each);

    if (why !== null) {
      return why;
    }
  }

  return null;
};

const brokenBackup = (w: World, held: readonly State[], halfToo: boolean) => {
  const fresh = backupsOf(w).filter((name) => !w.seen.has(name));

  for (const name of fresh) {
    w.seen.add(name);
  }

  return firstWrong(fresh, (name) =>
    wrongBackup(path.join(w.backups, name), held, halfToo)
  );
};

const brokenFiles = (
  w: World,
  before: Tree,
  after: Tree,
  { mayCopy, halfToo }: { readonly mayCopy: boolean; readonly halfToo: boolean }
) => {
  const wrongNew = ([file, holds]: readonly [string, string]) => {
    if (before.has(file) || holds === "folder") {
      return null;
    }

    const projects = w.homes
      .map((home) => path.join(home, "projects"))
      .find((each) => isUnder(file, each));

    if (!mayCopy || projects === undefined) {
      return "a file appeared where none belongs";
    }

    if (holds.endsWith(ANOTHER)) {
      return null;
    }

    if (file.endsWith(HALF_COPY)) {
      return halfToo ? null : "half a copy was left";
    }

    const [, ...inside] = path.relative(projects, file).split("/");

    return [...before].some(
      ([from, held]) =>
        held === holds &&
        isUnder(from, projects) &&
        from.endsWith(`/${inside.join("/")}`)
    )
      ? null
      : "a copy differs from the file it came from";
  };

  return (
    firstWrong(before, ([file, held]) =>
      after.get(file) === held ? null : "a file that was there changed"
    ) ?? firstWrong(after, wrongNew)
  );
};

interface Carry {
  readonly from: string;
  readonly to: string;
}

const leftBehind = (
  carries: readonly Carry[],
  before: Tree,
  after: Tree,
  said: string
) =>
  firstWrong(carries, ({ from, to }) => {
    const isLinked = before.get(from)?.startsWith("link ") === true;

    if (from !== to && isLinked && !said.includes(`${from} is a symlink`)) {
      return "a Claude folder that is a symlink was skipped without a word";
    }

    const carried = [...before].filter(
      ([file, held]) =>
        file.startsWith(`${from}/`) &&
        !file.endsWith(HALF_COPY) &&
        held !== "folder"
    );

    return firstWrong(carried, ([file, held]) => {
      const there = path.join(to, path.relative(from, file));

      return after.get(there) === held || said.includes(there)
        ? null
        : "a transcript was left behind without a word";
    });
  });

const refusing = (file: string, refuse: boolean) => {
  withDatabase(file, (db) => {
    for (const table of [
      "orchestration_v2_projection_threads",
      "orchestration_v2_projection_provider_sessions",
    ]) {
      db.run(`DROP TRIGGER IF EXISTS no_${table}`);

      if (refuse) {
        db.run(
          `CREATE TRIGGER no_${table} BEFORE UPDATE ON ${table} BEGIN SELECT RAISE(ABORT, 'refused'); END`
        );
      }
    }
  });
};

const overwritten = (file: string | null) =>
  file === null || readFileSync(file, "utf-8") === ANOTHER
    ? null
    : "a file that appeared at the destination was overwritten";

const brokenRestore = (file: string, held: State, said: string) => {
  const line = /restore with: (?<line>.+)/u.exec(said)?.groups?.line;

  if (line === undefined) {
    return null;
  }

  writeFileSync(file, "lost");
  const ran = Bun.spawnSync(["sh", "-c", line]);

  return ran.exitCode === 0 &&
    readFileSync(file, "latin1") !== "lost" &&
    same(stateOf(file), held)
    ? null
    : "the restore command does not restore";
};

interface Asked {
  readonly args: readonly string[];
  readonly expected: (state: State) => State;
  readonly usage: boolean;
  readonly carries: readonly Carry[];
}

const mustNotWrite = ({ how, trouble }: Run, isOpen: boolean) => {
  if (how === "dry") {
    return "a dry run wrote something";
  }

  if (isOpen && how !== "copy") {
    return "the database was written while T3 Code was open";
  }

  return trouble?.how === "says no" ? "a write went on after a no" : null;
};

interface Wrote {
  readonly database: boolean;
  readonly backup: boolean;
  readonly now: State;
  readonly expected: State;
}

const brokenWrite = (
  { database, backup, now, expected }: Wrote,
  forbidden: string | null
) => {
  if (forbidden !== null && database) {
    return forbidden;
  }

  if (database && !same(now, expected)) {
    return "the database holds what no whole write gives";
  }

  return database && !backup
    ? "the database was written without a backup"
    : null;
};

const brokenAnswer = (
  code: number | null,
  mustFail: boolean,
  trouble: Trouble | null
) => {
  if (code === 0) {
    return mustFail ? "what must be refused was taken" : null;
  }

  return mustFail || (trouble !== null && !WORKS.has(trouble.how))
    ? null
    : "a command failed for no reason";
};

const readied = (w: World, how: Run["how"]) => {
  if (how === "copy") {
    rmSync(w.copy, { force: true });
    withDatabase(w.live, (db) => {
      db.query("VACUUM INTO ?").run(w.copy);
    });
  }

  return targetOf(w, how);
};

const brokenLive = (w: World, how: Run["how"], held: State) =>
  how === "copy" && !same(stateOf(w.live), held)
    ? "a rehearsal on a copy wrote to the live database"
    : null;

const finish = async (
  w: World,
  args: readonly string[],
  file: string,
  first: Awaited<ReturnType<World["run"]>>,
  expected: State
) => {
  if (first.code === 0) {
    return same(stateOf(file), expected)
      ? null
      : "a command that worked did not do what it says";
  }

  const again = await w.run(args, null);
  first.said.push(...again.said);

  return same(stateOf(file), expected)
    ? null
    : "the same command did not finish what a run that stopped began";
};

const command = async (w: World, step: Run, asked: Asked) => {
  const { how, trouble } = step;
  const isLive = how === "live" || how === "alias";
  const wasOpen = w.t3.open;
  const args = [...asked.args, ...flagsOf(w, how)];
  const file = readied(w, how);
  const saved = new Set(backupsOf(w));
  const halfToo = HALFWAY.has(trouble?.how ?? "");

  const start = stateOf(file);
  const files = w.files();
  refusing(file, trouble?.how === "refuse");
  const first = await w.run(args, trouble);
  const live = first.midway ?? first.liveBefore;
  const base = how === "copy" ? start : live;
  const expected = asked.expected(base);
  const now = stateOf(file);

  const looks = (held: readonly State[]) =>
    brokenFiles(w, files, w.files(), { halfToo, mayCopy: isLive }) ??
    brokenBackup(w, held, halfToo);

  const wrote = {
    now,
    expected,
    database: !same(now, base),
    backup: backupsOf(w).some((name) => !saved.has(name)),
  } satisfies Wrote;

  const isRefused = asked.usage || (isLive && wasOpen);

  const left =
    looks([start, base]) ??
    brokenRestore(file, start, first.said.join("")) ??
    overwritten(first.beatenAt);

  const why =
    left ??
    brokenLive(w, how, live) ??
    brokenWrite(wrote, mustNotWrite(step, w.t3.open)) ??
    brokenAnswer(first.code, isRefused, trouble);

  if (why !== null) {
    return why;
  }

  w.t3.open = wasOpen;
  refusing(file, false);

  if (how === "dry" || isRefused) {
    return null;
  }

  return (
    (await finish(w, args, file, first, expected)) ??
    looks([start, base, expected]) ??
    (isLive
      ? leftBehind(asked.carries, files, w.files(), first.said.join(""))
      : null)
  );
};

const renamed = (state: State, project: string, to: string) => {
  const from = state.projects.find(({ id }) => id === project)?.root ?? "";

  return {
    ...state,
    projects: state.projects.map((row) =>
      row.id === project ? { ...row, root: to } : row
    ),
    threads: state.threads.map((row) => {
      const worktree = worktreeOf(row);

      return worktree !== null && isUnder(worktree, from)
        ? {
            ...row,
            payload: threadPayload(
              row.id,
              row.project,
              `${to}${worktree.slice(from.length)}`
            ),
          }
        : row;
    }),
    sessions: state.sessions.map((row) =>
      isUnder(cwdOf(row), from)
        ? {
            ...row,
            payload: sessionPayload(
              row.id,
              `${to}${cwdOf(row).slice(from.length)}`
            ),
          }
        : row
    ),
  } satisfies State;
};

const moveFolder = (from: string, to: string, how: Rename["folder"]) => {
  const isTaken = existsSync(to) || isLink(to);

  if (
    how === "stays" ||
    !isFolder(from) ||
    isTaken ||
    isUnder(leadsTo(to), leadsTo(from))
  ) {
    return;
  }

  mkdirSync(leadsTo(path.dirname(to)), { recursive: true });
  renameSync(from, to);

  if (how === "leaves a link") {
    symlinkSync(to, from);
  }
};

const rename = async (w: World, step: Rename) => {
  const project = PROJECTS[step.project] ?? PROJECTS[0];
  const to = w.at(step.to);
  const { projects, sessions } = stateOf(w.live);
  const from = projects.find(({ id }) => id === project)?.root ?? "";
  const usage = isUnder(from, to) || isUnder(to, from);

  const moving = w.sessions.flatMap((session) => {
    const row = sessions.find(({ id }) => id === session.id);
    const cwd = row === undefined ? "" : cwdOf(row);

    return !session.codex && isUnder(cwd, from) ? [{ session, cwd }] : [];
  });

  const places = [from, ...moving.map(({ cwd }) => cwd)].flatMap((cwd) =>
    w.homes.map((_, home) => ({ cwd, home, folder: w.claudeFolder(home, cwd) }))
  );

  if (!usage) {
    moveFolder(from, to, step.folder);
  }

  const isRelinked = leadsTo(from) === leadsTo(to);
  const movedTo = (cwd: string) => `${to}${cwd.slice(from.length)}`;

  const carries = [
    ...places.map(({ cwd, home, folder }) => ({
      from: folder,
      to: w.claudeFolder(home, movedTo(cwd)),
    })),
    ...moving.flatMap(({ session, cwd }) =>
      isRelinked && session.wrote !== null
        ? [
            {
              from: session.wrote,
              to: w.claudeFolder(session.home, movedTo(cwd)),
            },
          ]
        : []
    ),
  ];

  const why = await command(w, step, {
    carries,
    usage,
    args: ["rename-root", "--project", project, "--to", to],
    expected: (state) => (usage ? state : renamed(state, project, to)),
  });

  if (why !== null) {
    return why;
  }

  const isMoved = stateOf(w.live).projects.some(
    ({ id, root }) => id === project && root === to
  );

  for (const { session, cwd } of moving) {
    if (isMoved && session.wrote !== null) {
      session.wrote = w.claudeFolder(session.home, movedTo(cwd));
    }
  }

  return null;
};

const move = async (w: World, step: Move) => {
  const into = PROJECTS[step.to] ?? PROJECTS[0];
  const from = step.from.map((i) => PROJECTS[i] ?? PROJECTS[0]);
  const { threads } = stateOf(w.live);
  const only = step.thread === null ? null : `t${w.sessions[step.thread]?.id}`;

  const isMoving = ({ id, project }: ThreadRow) =>
    from.some((each) => each === project) && (only === null || only === id);

  const usage =
    from.includes(into) || (only !== null && !threads.some(isMoving));

  return await command(w, step, {
    usage,
    carries: [],
    args: [
      "move-threads",
      "--to",
      into,
      ...from.flatMap((each) => ["--from", each]),
      ...(only === null ? [] : ["--thread", only]),
    ],
    expected: (state) => ({
      ...state,
      threads: state.threads.map((row) =>
        !usage && isMoving(row)
          ? {
              ...row,
              project: into,
              payload: threadPayload(row.id, into, worktreeOf(row)),
            }
          : row
      ),
    }),
  });
};

const block = (w: World, step: Extract<Step, { readonly do: "block" }>) => {
  const session = w.sessions[step.session];
  const state = stateOf(w.live);
  const row = state.sessions.find(({ id }) => id === session?.id);

  if (session === undefined || session.wrote === null || row === undefined) {
    return;
  }

  const root = state.projects
    .map((project) => project.root)
    .find((each) => isUnder(cwdOf(row), each));

  if (root === undefined) {
    return;
  }

  const cwd = `${w.at(step.to)}${cwdOf(row).slice(root.length)}`;
  const folder = w.claudeFolder(session.home, cwd);
  const outside = path.join(w.base, "outside");
  const file = path.join(folder, `${session.id}.jsonl`);

  if (step.kind === "link") {
    if (!existsSync(folder)) {
      mkdirSync(outside, { recursive: true });
      mkdirSync(path.dirname(folder), { recursive: true });
      symlinkSync(outside, folder);
    }

    return;
  }

  if (existsSync(file) || isLink(folder)) {
    return;
  }

  mkdirSync(step.kind === "folder" ? file : folder, { recursive: true });

  if (step.kind === "file") {
    writeFileSync(file, ANOTHER);
    utimesSync(file, 1, 1);
  }

  const mine = path.join(session.wrote, `${session.id}.jsonl`);

  if (step.kind === "same" && existsSync(mine)) {
    copyFileSync(mine, file);
    utimesSync(file, statSync(mine).atime, statSync(mine).mtime);
  }
};

/**
 * However `devbox migrate` stops, the database holds what it held or all of what was asked, and the
 * same command run again finishes. What it did not do, it says: each Claude file of a project that
 * moved is where Claude Code looks next, or named. No file that was there changes. A write has a
 * backup from just before it that only its owner reads, and the command it prints restores that. A
 * dry run, a no, a wrong command line and an open T3 Code write nothing, and a run on a copy
 * leaves the live database and the Claude files alone.
 */
export const migrate: Search<Step> = {
  steps: (random) => [
    ...PROJECTS.map(
      (_, project) =>
        ({
          project,
          do: "session",
          inside: 0,
          home: random.int(CLAUDE_HOMES.length),
          codex: false,
        }) satisfies Step
    ),
    ...Array.from({ length: 3 + random.int(8) }, () =>
      STEPS[random.pick(KINDS)](random)
    ),
  ],

  broken: async (steps) => {
    const w = world();

    const play = async (step: Step) => {
      switch (step.do) {
        case "session": {
          w.starts(step.project, INSIDE[step.inside] ?? "", step);

          return null;
        }

        case "says": {
          w.says(w.sessions[step.session], step.memory);

          return null;
        }

        case "block": {
          block(w, step);

          return null;
        }

        case "t3": {
          w.t3.open = step.open;

          return null;
        }

        case "rename": {
          return await rename(w, step);
        }

        case "move": {
          return await move(w, step);
        }

        default: {
          return step satisfies never;
        }
      }
    };

    try {
      return await firstBroken(steps, play);
    } finally {
      rmSync(w.base, { recursive: true, force: true });
      rmSync(w.machine.base, { recursive: true, force: true });
    }
  },
};
