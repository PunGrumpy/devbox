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

const BLOCKS = ["folder", "file", "same", "unended", "torn", "link"] as const;

const MEMORIES = ["adds", "cuts", "edits"] as const;

const TABLES = `
CREATE TABLE orchestration_v2_projection_checkpoint_scopes (scope_id TEXT PRIMARY KEY, payload_json TEXT NOT NULL);
CREATE TABLE orchestration_v2_projection_provider_threads (provider_thread_id TEXT PRIMARY KEY, thread_id TEXT, payload_json TEXT NOT NULL);
`;

const LONGEST_NAME = 200;

const HALF_COPY = ".devbox-migrate.tmp";

const HALF_BACKUP = ".partial";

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
      readonly memory: (typeof MEMORIES)[number] | null;
    }
  | {
      readonly do: "block";
      readonly session: number;
      readonly to: number;
      readonly kind: (typeof BLOCKS)[number];
    }
  | {
      readonly do: "aside";
      readonly session: number;
      readonly at: number;
      readonly is: "said" | "moved out";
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
  "aside",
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

const STEPS = {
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
    memory: random.chance(0.5) ? random.pick(MEMORIES) : null,
  }),
  block: (random) => ({
    do: "block",
    session: random.int(6),
    to: random.int(PLACES.length),
    kind: random.pick(BLOCKS),
  }),
  aside: (random) => ({
    do: "aside",
    session: random.int(6),
    at: random.int(PLACES.length),
    is: random.pick(["said", "moved out"]),
  }),
  t3: (random) => ({ do: "t3", open: random.chance(0.4) }),
  rename: (random) => ({
    do: "rename",
    project: random.int(PROJECTS.length),
    to: random.int(PLACES.length),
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
} satisfies {
  readonly [Do in Step["do"]]: (
    random: Random
  ) => Extract<Step, { readonly do: Do }>;
};

const trip = (random: Random) => {
  const project = random.int(2);
  const away = random.pick([4, 6, 7]);

  const trips = Array.from({ length: 2 + random.int(3) }, (_, i) => {
    const [from, to] = i % 2 === 0 ? [project, away] : [away, project];

    return [
      { ...STEPS.rename(random), project, to } satisfies Step,
      ...Array.from({ length: random.int(4) }, () => ({
        ...STEPS.says(random),
        session: project,
      })),
      ...(random.chance(0.3)
        ? [{ ...STEPS.aside(random), session: project, at: from }]
        : []),
    ];
  });

  return [
    { do: "says", session: project, memory: "adds" } satisfies Step,
    ...(random.chance(0.4)
      ? [{ ...STEPS.block(random), session: project, to: away }]
      : []),
    ...trips.flat(),
  ];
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

interface ScopeRow {
  readonly id: string;
  readonly payload: string;
}

interface State {
  readonly projects: readonly ProjectRow[];
  readonly threads: readonly ThreadRow[];
  readonly sessions: readonly SessionRow[];
  readonly scopes: readonly ScopeRow[];
  readonly tasks: readonly { readonly id: string; readonly project: string }[];
}

const AROUND = `"n":12345678901234567890,"note":"cd ${PLACES[0]} && ls \\u00e9"`;

const threadPayload = (id: string, project: string, worktree: string | null) =>
  `{"id":"${id}","projectId":"${project}","worktreePath":${JSON.stringify(worktree)},${AROUND}}`;

const sessionPayload = (id: string, cwd: string) =>
  `{"id":"${id}","cwd":${JSON.stringify(cwd)},${AROUND}}`;

const scopePayload = (id: string, cwd: string, repository: string | null) =>
  `{"id":"${id}","cwd":${JSON.stringify(cwd)},"repositoryPath":${JSON.stringify(repository)},${AROUND}}`;

const Payload = Schema.fromJsonString(Schema.Struct({ cwd: Schema.String }));

const cwdOf = (session: SessionRow) =>
  Schema.decodeUnknownSync(Payload)(session.payload).cwd;

const ThreadPayload = Schema.fromJsonString(
  Schema.Struct({ worktreePath: Schema.NullOr(Schema.String) })
);

const worktreeOf = (thread: ThreadRow) =>
  Schema.decodeUnknownSync(ThreadPayload)(thread.payload).worktreePath;

const ScopePayload = Schema.fromJsonString(
  Schema.Struct({
    cwd: Schema.String,
    repositoryPath: Schema.NullOr(Schema.String),
  })
);

const withDatabase = <A>(file: string, ask: (db: Database) => A) => {
  const db = new Database(file, { strict: true });

  try {
    db.run("PRAGMA synchronous = OFF");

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
        scopes: db
          .query<ScopeRow, []>(
            "SELECT scope_id AS id, payload_json AS payload FROM orchestration_v2_projection_checkpoint_scopes ORDER BY id"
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

const placesBeforeLinks = (file: string) => {
  const parts = file.split("/").slice(1);

  return parts.flatMap((part, i) => {
    const at = path.join(leadsTo(`/${parts.slice(0, i).join("/")}`), part);

    return isLink(at) ? [path.join(at, ...parts.slice(i + 1))] : [];
  });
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

const titleOf = (id: string) => `talk ${id} is about`;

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
    db.run(TABLES);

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

      const root = row?.root ?? "";
      const cwd = `${root}${inside}`;
      const isWorktree = inside.length > 1;

      db.query(
        "INSERT INTO orchestration_v2_projection_threads (thread_id, project_id, title, payload_json) VALUES (?, ?, ?, ?)"
      ).run(
        `t${id}`,
        PROJECTS[project] ?? PROJECTS[0],
        titleOf(id),
        threadPayload(
          `t${id}`,
          PROJECTS[project] ?? PROJECTS[0],
          isWorktree ? cwd : null
        )
      );
      db.query(
        "INSERT INTO orchestration_v2_projection_provider_sessions (provider_session_id, thread_id, driver, payload_json) VALUES (?, ?, ?, ?)"
      ).run(id, `t${id}`, driver, sessionPayload(id, cwd));
      db.query(
        "INSERT INTO orchestration_v2_projection_provider_threads (provider_thread_id, thread_id, payload_json) VALUES (?, ?, ?)"
      ).run(`p${id}`, `t${id}`, `{"nativeThreadRef":{"nativeId":"${id}"}}`);
      db.query(
        "INSERT INTO orchestration_v2_projection_checkpoint_scopes (scope_id, payload_json) VALUES (?, ?)"
      ).run(`c${id}`, scopePayload(`c${id}`, cwd, isWorktree ? root : null));
    });

    return id;
  };

  const folderNamed = (homeIndex: number, cwd: string) =>
    path.join(homes[homeIndex] ?? "", "projects", claudeName(cwd));

  const claudeFolder = (homeIndex: number, cwd: string) =>
    folderNamed(homeIndex, leadsTo(cwd));

  const addTurn = (transcript: string) => {
    turns += 1;
    writeFileSync(transcript, `turn ${turns}\n`, { flag: "a", mode: 0o600 });
    utimesSync(transcript, turns, turns);
  };

  const remembers = (fact: string, how: (typeof MEMORIES)[number]) => {
    const [first, ...rest] = existsSync(fact)
      ? readFileSync(fact, "utf-8").split(/(?<=\n)/u)
      : [];

    turns += 1;
    const next = `fact ${turns}\n`;

    const kept = {
      adds: [first, ...rest, next],
      cuts: [first ?? next],
      edits: [next, ...rest],
    }[how];

    writeFileSync(fact, kept.join(""));
    utimesSync(fact, turns, turns);
  };

  const says = (
    session: Session | undefined,
    memory: (typeof MEMORIES)[number] | null
  ) => {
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

    mkdirSync(path.join(folder, "memory"), { recursive: true });
    const transcript = path.join(folder, `${session.id}.jsonl`);

    if (!isFolder(transcript) && !isLink(transcript)) {
      addTurn(transcript);
      session.wrote = folder;
    }

    if (memory !== null) {
      remembers(path.join(folder, "memory/MEMORY.md"), memory);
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
    says(session, null);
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
          !existsSync(file) &&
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
        chmod: (file, mode) => change("chmod", file, fs.chmod(file, mode)),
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
    folderNamed,
    claudeFolder,
    addTurn,
    says,
    starts,
    files,
    run,
  };
};

type World = ReturnType<typeof world>;

const isOnLive = (how: Run["how"]) => how === "live" || how === "alias";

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
  const { mode, size } = statSync(file);

  if (mode % 0o100 !== 0) {
    return "another user can read a backup";
  }

  if (file.endsWith(HALF_BACKUP)) {
    return halfToo ? null : "half a backup was left";
  }

  if (size === 0) {
    return "a backup that was never written has the name of a good one";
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

const textOf = (held: string | undefined) =>
  /^\d+ [\d.]+ (?<text>[^]*)$/u.exec(held ?? "")?.groups?.text;

const hasEveryLineOf = (
  longer: string | undefined,
  shorter: string | undefined
) =>
  longer !== undefined &&
  shorter !== undefined &&
  `${longer}\n`.startsWith(shorter.replace(/\n?$/u, "\n"));

const isCarried = (
  before: Tree,
  projects: string,
  file: string,
  holds: string | undefined
) => {
  const [, ...inside] = path.relative(projects, file).split("/");

  return [...before].some(
    ([from, held]) =>
      held === holds &&
      isUnder(from, projects) &&
      from.endsWith(`/${inside.join("/")}`)
  );
};

const brokenFiles = (
  w: World,
  before: Tree,
  after: Tree,
  { mayCopy, halfToo }: { readonly mayCopy: boolean; readonly halfToo: boolean }
) => {
  const projectsOf = (file: string) =>
    w.homes
      .map((home) => path.join(home, "projects"))
      .find((each) => isUnder(file, each));

  const hasGrown = (file: string, held: string) => {
    const projects = projectsOf(file);
    const holds = after.get(file);

    return (
      mayCopy &&
      projects !== undefined &&
      hasEveryLineOf(textOf(holds), textOf(held)) &&
      isCarried(before, projects, file, holds)
    );
  };

  const wrongNew = ([file, holds]: readonly [string, string]) => {
    if (before.has(file) || holds === "folder") {
      return null;
    }

    const projects = projectsOf(file);

    if (!mayCopy || projects === undefined) {
      return "a file appeared where none belongs";
    }

    if (holds.endsWith(ANOTHER)) {
      return null;
    }

    if (file.endsWith(HALF_COPY)) {
      return halfToo ? null : "half a copy was left";
    }

    return isCarried(before, projects, file, holds)
      ? null
      : "a copy differs from the file it came from";
  };

  return (
    firstWrong(before, ([file, held]) =>
      after.get(file) === held || hasGrown(file, held)
        ? null
        : "a file that was there lost a line"
    ) ?? firstWrong(after, wrongNew)
  );
};

interface Carry {
  readonly from: string;
  readonly to: string;
}

const isTalk = (file: string) => file.endsWith(".jsonl");

const partedIn = (carries: readonly Carry[], files: Tree) =>
  carries.flatMap(({ from, to }) =>
    [...files.keys()]
      .filter((file) => file.startsWith(`${from}/`) && isTalk(file))
      .flatMap((src) => {
        const dest = path.join(to, path.relative(from, src));
        const texts = [src, dest].map((file) => textOf(files.get(file)));
        const [here, there] = texts;

        return texts.includes(undefined) ||
          hasEveryLineOf(here, there) ||
          hasEveryLineOf(there, here)
          ? []
          : [{ src, dest, title: titleOf(path.basename(src, ".jsonl")) }];
      })
  );

const isThere = (file: string, held: string, arrived: string | undefined) =>
  arrived === held ||
  ((isTalk(file) || textOf(arrived) === textOf(held)) &&
    hasEveryLineOf(textOf(arrived), textOf(held)));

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

      return isThere(file, held, after.get(there)) || said.includes(there)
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

const mustNotWrite = (
  { how, trouble }: Run,
  isOpen: boolean,
  isParted: boolean
) => {
  if (how === "dry") {
    return "a dry run wrote something";
  }

  if (isParted) {
    return "a project was renamed though its talk went on in both folders";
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

const brokenStop = (
  parted: ReturnType<typeof partedIn>,
  run: {
    readonly code: number | null;
    readonly said: string;
    readonly wrote: boolean;
  }
) => {
  if (run.code !== 1 || run.wrote) {
    return "talk that went on in both folders did not stop the rename in time";
  }

  return firstWrong(parted, ({ title, src, dest }) =>
    [title, src, dest].every((each) => run.said.includes(each))
      ? null
      : "talk that went on in both folders was not named"
  );
};

interface Stopped {
  readonly file: string;
  readonly args: readonly string[];
  readonly first: Awaited<ReturnType<World["run"]>>;
  readonly expected: State;
  readonly hadNothingToDo: boolean;
  readonly parted: (files: Tree) => ReturnType<typeof partedIn>;
}

const finish = async (
  w: World,
  { file, args, first, expected, hadNothingToDo, parted }: Stopped
) => {
  if (first.code === 0) {
    return hadNothingToDo || same(stateOf(file), expected)
      ? null
      : "a command that worked did not do what it says";
  }

  const found = stateOf(file);
  const saved = backupsOf(w).length;
  const again = await w.run(args, null);
  first.said.push(...again.said);
  const apart = parted(w.files());

  if (apart.length > 0) {
    return brokenStop(apart, {
      code: again.code,
      said: again.said.join(""),
      wrote: !same(stateOf(file), found) || backupsOf(w).length > saved,
    });
  }

  return same(stateOf(file), expected)
    ? null
    : "the same command did not finish what a run that stopped began";
};

const foundNothing = (
  { midway, liveBefore }: Stopped["first"],
  { expected }: Asked,
  wrote: Wrote
) =>
  !wrote.database && midway !== null && same(expected(liveBefore), liveBefore);

const command = async (w: World, step: Run, asked: Asked) => {
  const { how, trouble } = step;
  const isLive = isOnLive(how);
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

  const looks = (after: Tree, held: readonly State[]) =>
    brokenFiles(w, files, after, { halfToo, mayCopy: isLive }) ??
    brokenBackup(w, held, halfToo);

  const wrote = {
    now,
    expected,
    database: !same(now, base),
    backup: backupsOf(w).some((name) => !saved.has(name)),
  } satisfies Wrote;

  const carries = isLive ? asked.carries : [];
  const parted = (tree: Tree) => partedIn(carries, tree);
  const midway = w.files();
  const isParted = parted(midway).length > 0;
  const isRefused = asked.usage || (isLive && wasOpen);

  const left =
    looks(midway, [start, base]) ??
    brokenRestore(file, start, first.said.join("")) ??
    overwritten(first.beatenAt);

  const why =
    left ??
    brokenLive(w, how, live) ??
    brokenWrite(wrote, mustNotWrite(step, w.t3.open, isParted)) ??
    brokenAnswer(first.code, isRefused || isParted, trouble);

  if (why !== null) {
    return why;
  }

  w.t3.open = wasOpen;
  refusing(file, false);

  if (how === "dry" || isRefused) {
    return null;
  }

  const unfinished = await finish(w, {
    file,
    args,
    first,
    expected,
    parted,
    hadNothingToDo: foundNothing(first, asked, wrote),
  });

  const after = w.files();

  return (
    unfinished ??
    looks(after, [start, base, expected]) ??
    leftBehind(carries, files, after, first.said.join(""))
  );
};

const renamed = (state: State, project: string, to: string) => {
  const from = state.projects.find(({ id }) => id === project)?.root ?? "";

  const rebased = (file: string) =>
    isUnder(file, from) ? `${to}${file.slice(from.length)}` : file;

  return {
    ...state,
    projects: state.projects.map((row) =>
      row.id === project ? { ...row, root: to } : row
    ),
    threads: state.threads.map((row) => {
      const worktree = worktreeOf(row);

      return {
        ...row,
        payload: threadPayload(
          row.id,
          row.project,
          worktree === null ? null : rebased(worktree)
        ),
      };
    }),
    sessions: state.sessions.map((row) => ({
      ...row,
      payload: sessionPayload(row.id, rebased(cwdOf(row))),
    })),
    scopes: state.scopes.map((row) => {
      const { cwd, repositoryPath } = Schema.decodeUnknownSync(ScopePayload)(
        row.payload
      );

      return {
        ...row,
        payload: scopePayload(
          row.id,
          rebased(cwd),
          repositoryPath === null ? null : rebased(repositoryPath)
        ),
      };
    }),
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

  const cwds = [from, ...moving.map(({ cwd }) => cwd)];

  const inEachHome = (cwd: string, folderOf: (home: number) => string) =>
    w.homes.map((_, home) => ({ cwd, home, folder: folderOf(home) }));

  const places = cwds.flatMap((cwd) =>
    inEachHome(cwd, (home) => w.claudeFolder(home, cwd))
  );

  if (!usage) {
    moveFolder(from, to, step.folder);
  }

  const movedTo = (cwd: string) => `${to}${cwd.slice(from.length)}`;

  const placesNow = cwds.flatMap((cwd) =>
    inEachHome(cwd, (home) => w.claudeFolder(home, cwd)).filter(
      ({ home, folder }) => folder !== w.claudeFolder(home, movedTo(cwd))
    )
  );

  const isRelinked = leadsTo(from) === leadsTo(to);

  const hidden = cwds.flatMap((cwd) =>
    placesBeforeLinks(cwd).flatMap((place) =>
      inEachHome(cwd, (home) => w.folderNamed(home, place))
    )
  );

  const wrote = moving.flatMap(({ session: { home, wrote: folder }, cwd }) =>
    folder === null ? [] : [{ cwd, home, folder }]
  );

  const carries = [
    ...places,
    ...placesNow,
    ...(isRelinked ? [...hidden, ...wrote] : []),
  ].map(({ cwd, home, folder }) => ({
    from: folder,
    to: w.claudeFolder(home, movedTo(cwd)),
  }));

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

const besideOf = (w: World, index: number, place: number) => {
  const session = w.sessions[index];
  const state = stateOf(w.live);
  const row = state.sessions.find(({ id }) => id === session?.id);

  if (session === undefined || session.wrote === null || row === undefined) {
    return null;
  }

  const root = state.projects
    .map((project) => project.root)
    .find((each) => isUnder(cwdOf(row), each));

  if (root === undefined) {
    return null;
  }

  const cwd = `${w.at(place)}${cwdOf(row).slice(root.length)}`;
  const folder = w.claudeFolder(session.home, cwd);
  const name = `${session.id}.jsonl`;

  return {
    folder,
    file: path.join(folder, name),
    mine: path.join(session.wrote, name),
  };
};

const aside = (w: World, step: Extract<Step, { readonly do: "aside" }>) => {
  const file = besideOf(w, step.session, step.at)?.file ?? "";

  if (textOf(treeOf([file]).get(file)) === undefined) {
    return;
  }

  if (step.is === "said") {
    w.addTurn(file);
  } else {
    rmSync(file);
  }
};

const block = (w: World, step: Extract<Step, { readonly do: "block" }>) => {
  const beside = besideOf(w, step.session, step.to);

  if (beside === null) {
    return;
  }

  const { folder, file, mine } = beside;
  const outside = path.join(w.base, "outside");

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
  } else if (step.kind !== "folder" && existsSync(mine)) {
    const text = readFileSync(mine, "utf-8");
    const less = { same: 0, unended: 1, torn: 2 }[step.kind];
    copyFileSync(mine, file);
    writeFileSync(file, text.slice(0, text.length - less));
    utimesSync(file, statSync(mine).atime, statSync(mine).mtime);
  }
};

/**
 * However `devbox migrate` stops, the database holds what it held or all of what was asked, and the
 * same command run again finishes. What it did not do, it says: each Claude file of a project that
 * moved is where Claude Code looks next, or named. No line of a file that was there is lost, and
 * talk that went on in both folders stops the rename before it writes, and is named. A write has a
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
    ...(random.chance(0.5)
      ? trip(random)
      : Array.from({ length: 3 + random.int(8) }, () =>
          STEPS[random.pick(KINDS)](random)
        )),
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

        case "aside": {
          aside(w, step);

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
