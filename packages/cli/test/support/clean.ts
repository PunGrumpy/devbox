import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import type { Proc } from "@devbox/machine/host.ts";
import type { Reason } from "@devbox/machine/storage.ts";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Clock, Effect, FileSystem, Layer, Option, Schema } from "effect";
import { constVoid } from "effect/Function";

import { clear } from "../../src/clean/clear.ts";
import type { List } from "../../src/clean/list.ts";
import { look } from "../../src/clean/look.ts";
import { makeOwn, placesHere } from "../../src/clean/places.ts";
import { runCli } from "../../src/cli.ts";
import { write } from "./files.ts";
import { makeMachine } from "./host.ts";
import { capture, layerFor } from "./run.ts";

/** Whether devbox can look at the machine the tests run on. */
export const canLook = process.platform === "linux";

/** A home of a test's own, with all that `devbox clean` would look at under one folder. */
export interface CleanHome {
  readonly base: string;
  readonly home: string;
  readonly t3: string;
  readonly env: Record<string, string>;
  /** What the machine says runs, besides what the table of processes shows. */
  processes: readonly Proc[];
  /** Who devbox runs as, when that is not whose files these are. */
  uid?: number;
  /** What time it is for devbox, when that is not what time it is. */
  now?: () => number;
  /**
   * Told of each line of the record once it is on the disk, and so before what it says is done. It is
   * where a test comes between two steps.
   */
  onLine: (line: typeof Written.Type) => void;
}

export const makeHome = () => {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(), "devbox-clean-")));
  const home = path.join(base, "home");
  const t3 = path.join(home, ".t3");
  mkdirSync(path.join(home, "code"), { recursive: true });
  mkdirSync(path.join(base, "bin"));
  mkdirSync(path.join(base, "proc"));
  symlinkSync("/proc/self", path.join(base, "proc", "self"));
  symlinkSync("/proc/self", path.join(base, "proc", String(process.pid)));

  const of: CleanHome = {
    base,
    home,
    t3,
    env: {
      HOME: home,
      T3_HOME: t3,
      PATH: [path.join(base, "bin"), process.env.PATH ?? ""].join(":"),
      XDG_CACHE_HOME: path.join(home, ".cache"),
      XDG_CONFIG_HOME: path.join(home, ".config"),
      XDG_DATA_HOME: path.join(home, ".local", "share"),
    },
    processes: [{ pid: 1, argv: ["/sbin/init"] }],
    onLine: constVoid,
  };

  return of;
};

/** The file of the record. */
export const recordOf = ({ home }: CleanHome) =>
  path.join(home, ".devbox-logs", "clean", "record.jsonl");

const Written = Schema.Struct({
  step: Schema.String,
  name: Schema.optional(Schema.String),
  kind: Schema.optional(Schema.String),
  aside: Schema.optional(Schema.NullOr(Schema.String)),
  again: Schema.optional(Schema.NullOr(Schema.String)),
});

const WrittenText = Schema.fromJsonString(Written);

/** The lines of the record, oldest first, without one that was cut short. */
export const recordIn = (of: CleanHome) =>
  readFileSync(recordOf(of), "utf-8")
    .split("\n")
    .flatMap((line) =>
      Option.toArray(Schema.decodeUnknownOption(WrittenText)(line))
    );

const watched = (of: CleanHome) =>
  Layer.effect(
    FileSystem.FileSystem,
    Effect.map(FileSystem.FileSystem, (fs) => ({
      ...fs,
      open: (...asked: Parameters<typeof fs.open>) =>
        Effect.map(fs.open(...asked), (file) => {
          if (asked[0] !== recordOf(of)) {
            return file;
          }

          const { stat, sync } = file;

          return {
            ...file,
            stat,
            read: (into) => file.read(into),
            readAlloc: (size) => file.readAlloc(size),
            seek: (offset, from) => file.seek(offset, from),
            truncate: (length) => file.truncate(length),
            write: (bytes) => file.write(bytes),
            writeAll: (bytes) => file.writeAll(bytes),
            sync: Effect.tap(sync, () =>
              Effect.sync(() => {
                recordIn(of).slice(-1).forEach(of.onLine);
              })
            ),
          } satisfies FileSystem.File;
        }),
    }))
  ).pipe(Layer.provide(BunServices.layer));

const hostOf = (of: CleanHome) =>
  Layer.effect(
    Host,
    Effect.map(Host, (host) => ({
      ...host,
      path: of.env.PATH ?? "",
      platform: "linux",
      processes: Effect.sync(() => of.processes),
      rootDir: of.base,
      uid: of.uid ?? host.uid,
      which: (name: string) =>
        Effect.sync(() => Bun.which(name, { PATH: of.env.PATH }) !== null),
    }))
  ).pipe(Layer.provide(Host.layer));

const clockOf = ({ now }: CleanHome) =>
  Layer.effect(
    Clock.Clock,
    Effect.map(Clock.Clock, (clock) =>
      now === undefined
        ? clock
        : ({
            currentTimeMillis: Effect.sync(now),
            currentTimeMillisUnsafe: now,
            currentTimeNanos: Effect.sync(() => BigInt(now()) * 1_000_000n),
            currentTimeNanosUnsafe: () => BigInt(now()) * 1_000_000n,
            monotonicTimeNanos: clock.monotonicTimeNanos,
            monotonicTimeNanosUnsafe: () => clock.monotonicTimeNanosUnsafe(),
            sleep: (duration) => clock.sleep(duration),
          } satisfies Clock.Clock)
    )
  );

const layerOf = (of: CleanHome, output = capture().output, stdin?: string) =>
  Layer.mergeAll(
    layerFor(of.env, output, { machine: makeMachine(), stdin }),
    hostOf(of),
    clockOf(of),
    watched(of)
  );

type Provided = Layer.Success<ReturnType<typeof layerOf>>;

/** Runs `effect` as devbox would on the machine of a made-up home. */
export const inHome = async <A, E>(
  of: CleanHome,
  effect: Effect.Effect<A, E, Provided>
) => await Effect.runPromise(effect.pipe(Effect.provide(layerOf(of))));

/** Looks at a made-up home. */
export const lookIn = async (of: CleanHome) =>
  await inHome(
    of,
    Effect.gen(function* () {
      const places = yield* placesHere;
      yield* makeOwn(places);

      return yield* look(places);
    })
  );

/** Clears lines of a list, and says of each why it stayed, or null when it went. */
export const clearIn = async (
  of: CleanHome,
  asked: { readonly list: string; readonly lines: string; readonly from?: List }
) =>
  await inHome(
    of,
    Effect.gen(function* () {
      const said: Record<string, Reason | null> = {};

      const ended = yield* clear(yield* placesHere, {
        ...asked,
        run: "a-run",
        hear: ({ name }, why) =>
          Effect.sync(() => {
            said[name] = why;
          }),
      });

      return { ...ended, said };
    })
  );

/**
 * Runs `devbox clean` with `args` in a made-up home. With `answers` it is on a terminal, and `stdin` is
 * what is piped into it.
 */
export const cleanCli = async (
  of: CleanHome,
  args: readonly string[],
  answers?: readonly string[],
  stdin?: string
) => {
  const { err, out, output } = capture(undefined, answers);

  const code = await Effect.runPromise(
    runCli(["clean", ...args]).pipe(Effect.provide(layerOf(of, output, stdin)))
  );

  return { code, err: err.join(""), out: out.join("") };
};

/** Compiles devbox as a release does, and runs that `devbox clean` with `args` in a made-up home. */
export const compiledCli = (of: CleanHome, args: readonly string[]) => {
  const file = path.join(of.base, "devbox");

  const built = Bun.spawnSync(
    [process.execPath, "run", "build", "--outfile", file],
    { cwd: path.join(import.meta.dir, "..", "..") }
  );

  if (!built.success) {
    throw new Error(built.stderr.toString());
  }

  const ran = Bun.spawnSync([file, "clean", ...args], { env: of.env });

  return { code: ran.exitCode, err: ran.stderr.toString() };
};

const SETTINGS = {
  GIT_AUTHOR_EMAIL: "someone@example.com",
  GIT_AUTHOR_NAME: "someone",
  GIT_COMMITTER_EMAIL: "someone@example.com",
  GIT_COMMITTER_NAME: "someone",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_EDITOR: "true",
};

/** Runs Git as the person whose home it is, and gives what it said. */
export const git = (dir: string, ...args: readonly string[]) => {
  const ran = Bun.spawnSync(
    ["git", "-C", dir, "-c", "protocol.file.allow=always", ...args],
    { env: { ...SETTINGS, HOME: "/nowhere", PATH: process.env.PATH } }
  );

  if (ran.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")}: ${ran.stderr.toString()}`);
  }

  return ran.stdout.toString().trim();
};

export interface Repo {
  readonly main: string;
  readonly remote: string;
  readonly trees: string;
}

export const commit = (dir: string, files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files)) {
    write(path.join(dir, name), text);
  }

  git(dir, "add", "-A");
  git(dir, "commit", "-qm", Object.keys(files).join(" "));
};

const IGNORED = ["node_modules", "dist", ".env*", "*.local", "data", ""];

/** A repo with a remote, both in the made-up home, and one commit on `main`. */
export const makeRepo = ({ base, home }: CleanHome, name: string) => {
  const repo = {
    main: path.join(home, "code", name),
    remote: path.join(base, "remotes", `${name}.git`),
    trees: path.join(home, "trees", name),
  } satisfies Repo;

  mkdirSync(repo.remote, { recursive: true });
  mkdirSync(repo.trees, { recursive: true });
  git(repo.remote, "init", "-q", "--bare", "-b", "main");
  git(base, "init", "-q", "-b", "main", repo.main);
  git(repo.main, "remote", "add", "origin", repo.remote);
  commit(repo.main, { ".gitignore": IGNORED.join("\n"), "a.txt": linesOf(60) });
  git(repo.main, "push", "-q", "-u", "origin", "main");

  return repo;
};

export const linesOf = (count: number, over: Record<number, string> = {}) =>
  Array.from({ length: count }, (_, i) =>
    [over[i] ?? `line ${i}`, "\n"].join("")
  ).join("");

const LONG_AGO = new Date("2026-01-01T00:00:00Z");

/** The worktrees of a repo that are locked, by the name of their branch. */
export const lockedIn = ({ main }: Pick<Repo, "main">) =>
  git(main, "worktree", "list", "--porcelain")
    .split("\n\n")
    .filter((tree) => /^locked/mu.test(tree))
    .flatMap(
      (tree) =>
        /^branch refs\/heads\/(?<name>.+)$/mu.exec(tree)?.groups?.name ?? []
    );

/** Has Git forget each worktree whose folder it does not find, as a commit in the repo may do. */
export const tidyRepo = (dir: string) =>
  git(dir, "worktree", "prune", "--expire=now");

/** Makes a worktree look as if nobody used it since `at`. */
export const age = (tree: string, at = LONG_AGO) => {
  const gitdir = git(tree, "rev-parse", "--absolute-git-dir");

  for (const name of ["index", "HEAD", path.join("logs", "HEAD")]) {
    const file = path.join(gitdir, name);

    if (existsSync(file)) {
      utimesSync(file, at, at);
    }
  }
};

/** Makes a worktree on a branch of its name, or on none, that nobody used for a long time. */
export const addTree = (
  { main, trees }: Repo,
  name: string,
  { at = path.join(trees, name), branch = true } = {}
) => {
  const on = branch ? ["-b", name] : ["--detach"];
  git(main, "worktree", "add", "-q", ...on, at, "origin/main");
  age(at);

  return at;
};

/** Brings the work of a branch into `main` as a forge does, and pushes it. */
export const land = (
  { main }: Repo,
  how: "merge" | "rebase" | "squash",
  branch: string
) => {
  if (how === "merge") {
    git(main, "merge", "-q", "--no-ff", "-m", "merge", branch);
  } else if (how === "rebase") {
    git(main, "cherry-pick", `main..${branch}`);
  } else {
    git(main, "merge", "-q", "--squash", branch);
    git(main, "commit", "-qm", "squash");
  }

  git(main, "push", "-q", "origin", "main");
};

/** Every file and folder of a made-up home but devbox's own, with its size, its times and where it points. */
export const filesIn = ({ base }: CleanHome) => {
  const ran = Bun.spawnSync(
    [
      ["find", base, "-path", "*/.devbox-logs", "-prune", "-o"],
      ["-name", "asked", "-o", "-printf"],
      [String.raw`%p %y %s %T@ %C@ %l\n`],
    ].flat(),
    { env: { PATH: process.env.PATH } }
  );

  return ran.stdout.toString().split("\n").toSorted();
};

/** Runs a program with nothing of the environment but where programs are and who commits. */
export const sh = (...argv: readonly string[]) => {
  const ran = Bun.spawnSync([...argv], {
    env: { ...SETTINGS, HOME: "/nowhere", PATH: process.env.PATH },
  });

  if (ran.exitCode !== 0) {
    throw new Error(`${argv.join(" ")}: ${ran.stderr.toString()}`);
  }
};

const asleep: Bun.Subprocess[] = [];

/** Has a program sleep in a folder, until `endSleep`, and shows it in the table of processes. */
export const sleepIn = ({ base }: CleanHome, dir: string) => {
  const sleeper = Bun.spawn(["sleep", "60"], { cwd: dir });
  asleep.push(sleeper);
  const pid = String(sleeper.pid);
  symlinkSync(`/proc/${pid}`, path.join(base, "proc", pid));
};

export const endSleep = () => {
  for (const each of asleep.splice(0)) {
    each.kill();
  }
};

/** The folders a clear left aside under `dir`, which is none when it is done. */
export const asideIn = (dir: string) =>
  readdirSync(dir).filter((name) => name.startsWith(".devbox-clearing-"));

/** Puts a program in the made-up home's path that is a script of a test. */
export const putProgram = (
  { base }: CleanHome,
  name: string,
  script: string
) => {
  writeFileSync(path.join(base, "bin", name), `#!/bin/sh\n${script}\n`, {
    mode: 0o755,
  });
};

const OWNERS = {
  bun: { asks: "pm cache", dir: ".bun/install/cache", holds: "", clears: "-" },
  pnpm: {
    asks: "store path",
    dir: ".local/share/pnpm/store/v10",
    holds: "files/00/a",
    clears: "store prune --store-dir",
  },
  npm: {
    asks: "config get cache",
    dir: ".npm",
    holds: "_cacache/content-v2/a",
    clears: "cache clean --force --cache",
  },
  uv: {
    asks: "cache dir",
    dir: ".cache/uv",
    holds: "archive-v0/a",
    clears: "cache prune --cache-dir",
  },
  pip: {
    asks: "cache dir",
    dir: ".cache/pip",
    holds: "http-v2/a",
    clears: "cache purge --cache-dir",
  },
  go: {
    asks: "env GOCACHE",
    dir: ".cache/go-build",
    holds: "00/a",
    clears: "clean -cache",
  },
} as const;

export const CACHE_BYTES = 16_384;

/**
 * Puts a cache of each owner in the made-up home, and a program of its name that says where it is and
 * empties it when asked. Each writes what it was asked, and from which folder, in `asked`.
 */
export const putCaches = (
  of: CleanHome,
  owners: readonly string[] = Object.keys(OWNERS)
) => {
  const asked = path.join(of.base, "asked");
  write(asked);

  const dirs = Object.entries(OWNERS)
    .filter(([name]) => owners.includes(name))
    .map(([name, { asks, clears, dir, holds }]) => {
      const cache = path.join(of.home, dir);

      const file = path.join(
        cache,
        holds === "" ? "left-pad@1.3.0@@@1/index.js" : holds
      );

      write(file, "x".repeat(CACHE_BYTES));

      putProgram(
        of,
        name,
        [
          `echo "${name} $* in $(ls -A | wc -l)" >> ${asked}`,
          `case "$*" in`,
          `"${asks}") echo "${cache}" ;;`,
          `"${clears}"*) rm -rf "${path.dirname(file)}" ;;`,
          "*) exit 1 ;;",
          "esac",
        ].join("\n")
      );

      return [name, cache] as const;
    });

  return { asked, dirs: Object.fromEntries(dirs) };
};
