import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import type { Proc, Ran } from "@devbox/machine/host.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { Output } from "@devbox/machine/output.ts";
import { BunServices } from "@effect/platform-bun";
import {
  Cause,
  ConfigProvider,
  Effect,
  Exit,
  FileSystem,
  Layer,
  Option,
  PlatformError,
} from "effect";
import { constVoid } from "effect/Function";

import {
  BackupRefused,
  restoreBackup,
  runBackup,
  verifyBackup,
} from "../../src/backup/run.ts";
import { envFile, sourcesFile, write } from "../support/backup.ts";
import { makeMachine } from "../support/host.ts";
import type { FakeMachine } from "../support/host.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const STATE = ".local/state/devbox/backup";
const STAGE = `${STATE}/sqlite`;
const SQLITE = "SQLite format 3\0";
const GRACE_MS = 10_000;

const SOURCES = [
  "codex ~/.codex\ngemini ~/.gemini\nclaude-json ~/.claude.json\ngrok ~/.grok\n",
  "home ~\n",
] as const;

const FILES = [
  { at: ".codex/state.sqlite", database: true },
  { at: ".codex/a b/$HOME [1]*.db", database: true },
  { at: ".codex/notes.sqlite", database: false },
  { at: ".gemini/tmp/deep/chat.db", database: true },
  { at: ".claude.json", database: false },
] as const;

const PIDS = [4242, 4243, 4244] as const;

const DEVBOX = ["bun", "/opt/devbox/packages/cli/src/cli.ts"] as const;

const OTHERS = [
  ["/usr/bin/python3", "serve.py"],
  ["/usr/bin/python3", "serve.py", "backup"],
  ["restic", "backup", "/srv"],
  [...DEVBOX, "backup", "restore", "/srv/restored"],
  [...DEVBOX, "hub"],
] as const satisfies readonly (readonly string[])[];

const LOCKS = [
  "",
  "not a pid\n",
  "0\n",
  "-1\n",
  "99999999999999999999999\n",
  ...PIDS.map((pid) => `${pid}\n`),
  ...PIDS.map(String),
  "4242 4243\n",
] as const;

const AGES = [0, GRACE_MS + 1000, 86_400_000, -86_400_000] as const;

const MANIFESTS = [
  { path: "/home", relative: "../../../../../../../../outside/up.db" },
  { path: "/../../../../../../../../outside", relative: "up.db" },
  { path: "outside", relative: "inside.db" },
  { path: "", relative: "" },
  { path: "/", relative: "." },
  { path: "~/.codex", relative: "new/dir/state.db" },
  { path: "~/.gemini", relative: "../.codex/state.db" },
  { path: "~/.local", relative: "x.db" },
] as const;

const LINKS = [
  ".codex",
  ".gemini",
  ".gemini/tmp",
  ".local",
  ".local/state",
  STATE,
  STAGE,
  `${STAGE}/codex`,
  `${STAGE}/.manifest.json`,
  FILES[0].at,
  FILES[3].at,
] as const;

const TARGETS = ["outside", "file", "home", "nowhere"] as const;

type Step =
  | { readonly do: "write"; readonly file: number; readonly text: number }
  | { readonly do: "lock"; readonly holds: string; readonly ageMs: number }
  | { readonly do: "older"; readonly pid: number }
  | { readonly do: "olderEnds" }
  | { readonly do: "other"; readonly pid: number; readonly argv: number }
  | {
      readonly do: "start";
      readonly pid: number;
      readonly verify: boolean;
    }
  | { readonly do: "go"; readonly run: number; readonly times: number }
  | { readonly do: "turns"; readonly runs: readonly number[] }
  | { readonly do: "kill"; readonly run: number }
  | { readonly do: "fail"; readonly run: number }
  | { readonly do: "wait"; readonly ms: number }
  | {
      readonly do: "restore";
      readonly manifest: number | null;
      readonly link: number | null;
      readonly to: (typeof TARGETS)[number];
    };

const KINDS = [
  "write",
  "lock",
  "older",
  "olderEnds",
  "other",
  "start",
  "start",
  "start",
  "go",
  "go",
  "go",
  "go",
  "go",
  "turns",
  "turns",
  "kill",
  "fail",
  "wait",
  "restore",
] as const satisfies readonly Step["do"][];

const either = (random: Random, of: number) =>
  random.chance(0.5) ? random.int(of) : null;

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  write: (random) => ({
    do: "write",
    file: random.int(FILES.length),
    text: random.int(1000),
  }),
  lock: (random) => ({
    do: "lock",
    holds: random.pick(LOCKS),
    ageMs: random.pick(AGES),
  }),
  older: (random) => ({ do: "older", pid: random.pick(PIDS) }),
  olderEnds: () => ({ do: "olderEnds" }),
  other: (random) => ({
    do: "other",
    pid: random.pick(PIDS),
    argv: random.int(OTHERS.length),
  }),
  start: (random) => ({
    do: "start",
    pid: random.pick(PIDS),
    verify: random.chance(0.2),
  }),
  go: (random) => ({
    do: "go",
    run: random.int(3),
    times: random.pick([1, 1, 2, 3, 5, 8, 13, 30, 100]),
  }),
  turns: (random) => ({
    do: "turns",
    runs: Array.from({ length: 2 + random.int(30) }, () => random.int(2)),
  }),
  kill: (random) => ({ do: "kill", run: random.int(3) }),
  fail: (random) => ({ do: "fail", run: random.int(3) }),
  wait: (random) => ({ do: "wait", ms: random.pick([1000, GRACE_MS + 1]) }),
  restore: (random) => ({
    do: "restore",
    manifest: either(random, MANIFESTS.length),
    link: either(random, LINKS.length),
    to: random.pick(TARGETS),
  }),
};

type Kept = { readonly text: string } | { readonly link: string };

type Snapshot = ReadonlyMap<string, Kept>;

interface ResticLock {
  readonly run: Run | null;
  readonly exclusive: boolean;
}

interface Repo {
  exists: boolean;
  snapshot: Snapshot | null;
  locks: ResticLock[];
}

interface Run {
  readonly pid: number;
  readonly verify: boolean;
  next: PromiseWithResolvers<null> | null;
  waiting: PromiseWithResolvers<void>;
  state: "going" | "killed" | "ended";
  failsNext: boolean;
  failed: boolean;
  working: boolean;
  crossed: boolean;
  mayRefuse: boolean;
  exit: Exit.Exit<void, unknown> | null;
}

const ok = (stdout = "") => ({ stdout, code: 0, stderr: "" }) satisfies Ran;

const no = (code: number, stderr: string) =>
  ({ code, stderr, stdout: "" }) satisfies Ran;

const keptAt = (file: string) =>
  lstatSync(file).isSymbolicLink()
    ? ({ link: readlinkSync(file) } satisfies Kept)
    : ({ text: readFileSync(file, "latin1") } satisfies Kept);

const treeOf: (at: string) => readonly (readonly [string, Kept | null])[] = (
  at
) => {
  if (
    !existsSync(at) &&
    !readdirSync(path.dirname(at)).includes(path.basename(at))
  ) {
    return [];
  }

  return lstatSync(at).isDirectory()
    ? [
        [at, null],
        ...readdirSync(at)
          .toSorted()
          .flatMap((name) => treeOf(path.join(at, name))),
      ]
    : [[at, keptAt(at)]];
};

const resticExcludes = (text: string) => {
  const lines = text
    .split("\n")
    .filter((line) => line !== "")
    .map((line) =>
      line.replaceAll("$$", "$").replaceAll(/\\(?<char>.)/gu, "$<char>")
    );

  const whole = new Set(lines.filter((line) => !line.startsWith("*")));
  const ends = lines.filter((line) => line.startsWith("*"));

  return (file: string) =>
    whole.has(file) || ends.some((line) => file.endsWith(line.slice(1)));
};

const EXCLUSIVE = new Set(["forget", "check"]);

const resticDoes = (repo: Repo, args: readonly string[]) => {
  const [command = ""] = args;

  if (command === "init") {
    repo.exists = true;

    return ok();
  }

  if (command === "backup") {
    const excluded = args
      .flatMap((arg, i) => (args[i - 1] === "--exclude-file" ? [arg] : []))
      .map((file) => resticExcludes(readFileSync(file, "utf-8")));

    const roots = args.slice(args.lastIndexOf("--exclude-file") + 2);

    repo.snapshot = new Map(
      roots
        .flatMap(treeOf)
        .flatMap(([file, kept]) =>
          kept === null || excluded.some((is) => is(file))
            ? []
            : [[file, kept] as const]
        )
    );

    return ok();
  }

  if (command === "restore") {
    const target = args[args.indexOf("--target") + 1] ?? "";
    const include = args.includes("--include") ? (args.at(-1) ?? "") : "";

    if (repo.snapshot === null) {
      return no(1, "Fatal: no matching ID found for prefix latest");
    }

    for (const [file, kept] of repo.snapshot) {
      if (file === include || file.startsWith(`${include}/`)) {
        const to = path.join(target, file);
        mkdirSync(path.dirname(to), { recursive: true });

        if ("link" in kept) {
          symlinkSync(kept.link, to);
        } else {
          writeFileSync(to, kept.text, "latin1");
        }
      }
    }
  }

  return ok();
};

const sqliteDoes = (args: readonly string[]) => {
  const said = args.at(-1) ?? "";
  const to = /^\.backup "(?<to>.*)"$/u.exec(said)?.groups?.to;

  if (to === undefined) {
    return readFileSync(args[0] ?? "", "latin1").startsWith(SQLITE)
      ? ok("ok\n")
      : no(1, "file is not a database");
  }

  const live = args.at(-2) ?? "";

  if (!existsSync(live)) {
    return no(1, "unable to open database file");
  }

  writeFileSync(
    to.replaceAll(/\\(?<char>["\\])/gu, "$<char>"),
    readFileSync(live)
  );

  return ok();
};

const plainOutput = Output.make({
  stdout: constVoid,
  stderr: constVoid,
  paint: (_, text) => text,
  stdoutColor: false,
  interactive: false,
  readAnswer: Effect.die("no terminal in a search"),
  pickMany: () => Effect.succeed([]),
});

const diskFull = PlatformError.systemError({
  _tag: "Unknown",
  module: "FileSystem",
  method: "write",
  description: "no space left on device",
});

const world = () => {
  const m = makeMachine();
  const repo: Repo = { exists: false, snapshot: null, locks: [] };
  const runs: Run[] = [];
  const others = new Map<number, readonly string[]>();
  const state = path.join(m.home, STATE);
  const lock = path.join(state, "lock");
  let older: number | null = null;
  let overlapped = false;
  let restores = 0;

  const going = () => runs.filter((run) => run.state === "going");

  const processes = () =>
    [
      ...going().map(({ pid, verify }) => ({
        pid,
        argv: [...DEVBOX, "backup", verify ? "verify" : "run"],
      })),
      ...[...others].map(([pid, argv]) => ({ pid, argv })),
    ] satisfies readonly Proc[];

  const arrive = (run: Run) =>
    Effect.promise(async () => {
      const next = Promise.withResolvers<null>();
      run.next = next;
      run.waiting.resolve();
      await next.promise;
    });

  const works = (run: Run) => {
    overlapped ||= run.crossed || older !== null;
    run.working = true;

    for (const other of going()) {
      other.crossed ||= other !== run && other.working;
    }
  };

  const stepOf =
    (run: Run) =>
    <A, E, R>(at: string, effect: Effect.Effect<A, E, R>) =>
      at.startsWith(state) ? Effect.andThen(arrive(run), effect) : effect;

  const changing =
    (run: Run) =>
    <A, R>(
      at: string,
      effect: Effect.Effect<A, PlatformError.PlatformError, R>
    ) =>
      stepOf(run)(
        at,
        Effect.suspend(() => {
          if (at.startsWith(path.join(m.home, STAGE))) {
            works(run);
          }

          if (!run.failsNext) {
            return effect;
          }

          run.failsNext = false;
          run.failed = true;

          return Effect.fail(diskFull);
        })
      );

  const shut = (exclusive: boolean) =>
    repo.locks.some((held) => exclusive || held.exclusive);

  const restic = (run: Run, args: readonly string[]) =>
    Effect.gen(function* () {
      const [command = ""] = args;

      if (command === "unlock") {
        repo.locks = repo.locks.filter((held) => held.run?.state === "going");
      }

      run.failed ||=
        command === "check" && (!repo.exists || repo.snapshot === null);

      if (!repo.exists && command !== "init") {
        return no(
          10,
          "Fatal: repository does not exist\nIs there a repository at the following location?"
        );
      }

      if (command === "unlock" || command === "init") {
        return resticDoes(repo, args);
      }

      const exclusive = EXCLUSIVE.has(command);

      if (shut(exclusive)) {
        return no(11, "unable to create lock in backend: already locked");
      }

      const held = { run, exclusive } satisfies ResticLock;
      repo.locks.push(held);
      yield* arrive(run);
      works(run);
      const ran = resticDoes(repo, args);
      repo.locks = repo.locks.filter((other) => other !== held);

      return ran;
    });

  const hostOf = (run: Run) =>
    ({
      ...m.host,
      pid: run.pid,
      which: () => Effect.succeed(true),
      processes: Effect.andThen(arrive(run), Effect.sync(processes)),
      run: ([command, ...args]) =>
        Effect.andThen(
          arrive(run),
          Effect.suspend(() => {
            works(run);

            if (run.failsNext) {
              run.failsNext = false;
              run.failed = true;

              return Effect.succeed(no(1, "made-up failure"));
            }

            return command === "restic"
              ? restic(run, args)
              : Effect.sync(() => sqliteDoes(args));
          })
        ),
    }) satisfies FakeMachine["host"];

  const diskOf = (run: Run) =>
    Layer.effect(
      FileSystem.FileSystem,
      Effect.map(FileSystem.FileSystem, (fs) => {
        const reads = stepOf(run);
        const changes = changing(run);

        return {
          ...fs,
          readFileString: (at, encoding) =>
            reads(at, fs.readFileString(at, encoding)),
          readDirectory: (at, options) =>
            reads(at, fs.readDirectory(at, options)),
          stat: (at) => reads(at, fs.stat(at)),
          makeDirectory: (at, options) =>
            changes(at, fs.makeDirectory(at, options)),
          writeFileString: (at, text, options) =>
            changes(
              at,
              Effect.andThen(
                options?.flag === "wx" && at.startsWith(state)
                  ? Effect.andThen(
                      fs.writeFileString(at, "", options),
                      arrive(run)
                    )
                  : Effect.void,
                fs.writeFileString(at, text, {
                  ...options,
                  flag: at.startsWith(state) ? "w" : options?.flag,
                })
              )
            ),
          rename: (from, to) => changes(from, fs.rename(from, to)),
          remove: (at, options) => changes(at, fs.remove(at, options)),
        } satisfies FileSystem.FileSystem;
      })
    );

  const servicesFor = (host: FakeMachine["host"]) =>
    Layer.mergeAll(
      Layer.succeed(Output, plainOutput),
      Layer.succeed(Host, host),
      Locations.layer
    ).pipe(
      Layer.provideMerge(BunServices.layer),
      Layer.provideMerge(
        ConfigProvider.layer(ConfigProvider.fromEnv({ env: { HOME: m.home } }))
      )
    );

  const youngLock = () =>
    existsSync(lock) &&
    lstatSync(lock).isFile() &&
    !/^\d+$/u.test(readFileSync(lock, "utf-8").trim()) &&
    Math.abs(Date.now() - lstatSync(lock).mtimeMs) < GRACE_MS;

  const look = () => {
    const more = going().length > 1 || older !== null || youngLock();

    for (const run of going()) {
      run.mayRefuse ||= more;
    }
  };

  const begin = (pid: number, verify: boolean) => {
    const run: Run = {
      pid,
      verify,
      next: null,
      waiting: Promise.withResolvers(),
      state: "going",
      failsNext: false,
      failed: false,
      working: false,
      crossed: false,
      mayRefuse: false,
      exit: null,
    };

    others.delete(pid);
    runs.push(run);
    look();

    void (async () => {
      run.exit = await Effect.runPromiseExit(
        (verify ? verifyBackup : runBackup).pipe(
          Effect.provide(
            diskOf(run).pipe(Layer.provideMerge(servicesFor(hostOf(run))))
          )
        )
      );
      run.state = "ended";
      run.waiting.resolve();
    })();

    return run;
  };

  const verdictOn = (run: Run) => {
    if (overlapped) {
      return "two runs overlapped";
    }

    if (run.exit === null || Exit.isSuccess(run.exit) || run.failed) {
      return null;
    }

    const error = Option.getOrUndefined(Cause.findErrorOption(run.exit.cause));

    if (error instanceof BackupRefused) {
      return run.mayRefuse ? null : "refused a run with no other going";
    }

    const said =
      error instanceof Error ? error.message : Cause.pretty(run.exit.cause);

    return `a run failed: ${said.replaceAll(m.base, "").replaceAll(/verify-\w+/gu, "verify")}`;
  };

  const go: (run: Run, times: number) => Promise<string | null> = async (
    run,
    times
  ) => {
    await run.waiting.promise;

    if (run.state !== "going") {
      return verdictOn(run);
    }

    if (times === 0) {
      return null;
    }

    look();
    run.waiting = Promise.withResolvers();
    const { next } = run;
    run.next = null;
    next?.resolve(null);
    await run.waiting.promise;
    look();

    return overlapped ? verdictOn(run) : await go(run, times - 1);
  };

  const age = (ms: number) => {
    if (existsSync(lock)) {
      const at = new Date(lstatSync(lock).mtimeMs - ms);
      utimesSync(lock, at, at);
    }
  };

  const isAlone = () => older === null && going().length === 0;

  const isFree = (pid: number) =>
    pid !== older && going().every((run) => run.pid !== pid);

  const standIn = (pid: number, argv: readonly string[]) => {
    if (isFree(pid)) {
      others.set(pid, argv);
    }
  };

  const leave = (holds: string, ageMs: number) => {
    if (isAlone()) {
      rmSync(lock, { recursive: true, force: true });
      write(lock, holds);
      age(ageMs);
    }
  };

  const startOlder = (pid: number) => {
    if (isAlone()) {
      older = pid;
      others.set(pid, [...DEVBOX, "backup", "run"]);
      rmSync(lock, { recursive: true, force: true });
      write(lock, `${pid}\n`);
    }
  };

  const endOlder = (killed: boolean) => {
    if (older !== null) {
      others.delete(older);
      older = null;

      if (!killed) {
        rmSync(lock, { recursive: true, force: true });
      }
    }
  };

  return {
    m,
    repo,
    isFree,
    standIn,
    leave,
    startOlder,
    endOlder,
    going,
    begin,
    go,
    age,
    runs,
    services: servicesFor({
      ...m.host,
      which: () => Effect.succeed(true),
      run: ([, ...args]) => Effect.sync(() => resticDoes(repo, args)),
    }),
    target: () => {
      restores += 1;

      return path.join(m.base, `restored-${restores}`);
    },
  };
};

type World = ReturnType<typeof world>;

const textOf = (file: number, text: number) =>
  `${FILES[file]?.database === true ? SQLITE : ""}made up ${text}\n`;

const around = (w: World, target: string) =>
  JSON.stringify(
    treeOf(w.m.base).filter(
      ([file]) => file !== w.m.base && !file.startsWith(target)
    )
  );

const tampered = (
  w: World,
  snapshot: Snapshot,
  { manifest, link, to }: Extract<Step, { readonly do: "restore" }>
) => {
  const files = new Map(snapshot);
  const listed = path.join(w.m.home, STAGE, ".manifest.json");
  const entry = manifest === null ? undefined : MANIFESTS[manifest];
  const linked = link === null ? undefined : LINKS[link];

  if (entry !== undefined) {
    const at = entry.path.replace("~", w.m.home);
    const { relative } = entry;
    files.set(listed, {
      text: JSON.stringify([{ source: "codex", path: at, relative }]),
    });
    files.set(
      path.join(
        w.m.home,
        STAGE,
        "codex",
        relative === "" ? path.basename(at) : relative
      ),
      { text: SQLITE }
    );
  }

  if (linked !== undefined) {
    const at = path.join(w.m.home, linked);

    for (const file of files.keys()) {
      if (file === at || file.startsWith(`${at}/`)) {
        files.delete(file);
      }
    }

    files.set(at, {
      link: {
        outside: path.join(w.m.base, "outside"),
        file: path.join(w.m.base, "outside/file"),
        home: at,
        nowhere: path.join(w.m.base, "nowhere/at/all"),
      }[to],
    });
  }

  return files;
};

const restoring = async (w: World, target: string) => {
  const exit = await Effect.runPromiseExit(
    restoreBackup(target, "latest").pipe(Effect.provide(w.services))
  );

  return Exit.isSuccess(exit);
};

const restore = async (
  w: World,
  step: Extract<Step, { readonly do: "restore" }>
) => {
  const { snapshot } = w.repo;

  if (snapshot === null) {
    return null;
  }

  const target = w.target();
  mkdirSync(path.join(w.m.base, "outside/state/devbox/backup"), {
    recursive: true,
  });
  const before = around(w, target);
  w.repo.snapshot = tampered(w, snapshot, step);
  await restoring(w, target);
  w.repo.snapshot = snapshot;
  const after = around(w, target);
  rmSync(target, { recursive: true, force: true });

  return before === after
    ? null
    : "a restore changed something outside its folder";
};

const kill = (w: World, run: Run | undefined) => {
  if (run !== undefined) {
    run.state = "killed";
  }

  return w;
};

const lastRun = async (w: World, pid: number) => {
  for (const run of w.going()) {
    kill(w, run);
  }

  w.endOlder(true);
  w.age(GRACE_MS + 1);
  const why = await w.go(w.begin(pid, false), Number.POSITIVE_INFINITY);

  if (why !== null) {
    return `after every other run was gone, ${why}`;
  }

  const target = w.target();

  if (!(await restoring(w, target))) {
    return "a backup did not restore";
  }

  if (
    FILES.some(
      ({ at, database }) =>
        database && w.repo.snapshot?.has(path.join(w.m.home, at)) === true
    )
  ) {
    return "a run copied a live database besides its snapshot";
  }

  const missing = FILES.find(({ at }) => {
    const live = path.join(w.m.home, at);
    const back = path.join(target, live);

    return (
      !existsSync(back) ||
      readFileSync(back, "latin1") !== readFileSync(live, "latin1")
    );
  });

  return missing === undefined
    ? null
    : `a run that worked did not back up ${missing.database ? "a database" : "a file"} as it is now`;
};

interface Start {
  readonly do: "sources";
  readonly which: number;
}

/**
 * Two runs of `devbox backup` never overlap, and a run is refused only while another goes or a lock
 * with no pid is younger than 10 seconds. Once every other run ended or was killed, a run works
 * whatever they left and whatever another program does under a pid, and what it backed up restores
 * to the files as they are. A restore of any snapshot changes nothing outside its folder.
 */
export const backup: Search<Step | Start> = {
  steps: (random) => [
    { do: "sources", which: random.chance(0.2) ? 1 : 0 },
    ...Array.from({ length: 4 + random.int(24) }, () =>
      STEPS[random.pick(KINDS)](random)
    ),
  ],

  broken: async (steps) => {
    const w = world();
    const { home } = w.m;
    envFile(home, "RESTIC_REPOSITORY=/made-up\nRESTIC_PASSWORD=made-up\n");
    write(path.join(home, ".config/devbox/backup/excludes"), "node_modules\n");
    sourcesFile(home, SOURCES[0]);

    for (const [i, { at }] of FILES.entries()) {
      write(path.join(home, at), textOf(i, 0));
    }

    const play = async (step: Step | Start) => {
      switch (step.do) {
        case "sources": {
          sourcesFile(home, SOURCES[step.which] ?? SOURCES[0]);

          return null;
        }

        case "write": {
          const { at } = FILES[step.file] ?? FILES[0];
          write(path.join(home, at), textOf(step.file, step.text));

          return null;
        }

        case "lock": {
          w.leave(step.holds, step.ageMs);

          return null;
        }

        case "older": {
          w.startOlder(step.pid);

          return null;
        }

        case "olderEnds": {
          w.endOlder(false);

          return null;
        }

        case "other": {
          w.standIn(step.pid, OTHERS[step.argv] ?? OTHERS[0]);

          return null;
        }

        case "start": {
          return w.isFree(step.pid)
            ? await w.go(w.begin(step.pid, step.verify), 0)
            : null;
        }

        case "go": {
          const run = w.going()[step.run];

          return run === undefined ? null : await w.go(run, step.times);
        }

        case "turns": {
          return await firstBroken(step.runs, async (at) => {
            const run = w.going()[at];

            return run === undefined ? null : await w.go(run, 1);
          });
        }

        case "kill": {
          kill(w, w.going()[step.run]);

          return null;
        }

        case "fail": {
          const run = w.going()[step.run];

          if (run !== undefined) {
            run.failsNext = true;
          }

          return null;
        }

        case "wait": {
          w.age(step.ms);

          return null;
        }

        case "restore": {
          return await restore(w, step);
        }

        default: {
          return step satisfies never;
        }
      }
    };

    try {
      return (
        (await firstBroken(steps, play)) ??
        (await lastRun(w, w.runs.at(-1)?.pid ?? PIDS[0]))
      );
    } finally {
      rmSync(w.m.base, { recursive: true, force: true });
    }
  },
};
