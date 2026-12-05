import { spawn } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statfsSync,
} from "node:fs";
import {
  availableParallelism,
  cpus,
  freemem,
  hostname,
  loadavg,
  totalmem,
  userInfo,
} from "node:os";
import path from "node:path";

import { Context, Effect, Layer, Option } from "effect";

import { cpuOfStat, networkOfDev, vitalsOf } from "../spoke/vitals.ts";
import type { Counters, Vitals } from "../spoke/vitals.ts";

export interface Ran {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface RunOptions {
  readonly env?: Readonly<Record<string, string>>;
  readonly cwd?: string;
  readonly stdin?: string;
  readonly inherit?: boolean;
  readonly timeoutMs?: number;
}

export const TIMED_OUT = 124;

export interface Proc {
  readonly pid: number;
  readonly argv: readonly string[];
}

const RECORD_EXIT = [
  'exit_file="$1"',
  "shift",
  '"$@"',
  "code=$?",
  `printf '{"code":%d,"endedAt":"%s"}\\n' "$code" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$exit_file.tmp"`,
  'mv -f "$exit_file.tmp" "$exit_file"',
].join("\n");

/**
 * `argv` wrapped in a shell that runs it, then writes how it ended to `exit` as
 * `{"code":<n>,"endedAt":"<ISO time>"}`. The shell renames the file into place, so a reader never
 * sees half of one, and it outlives whatever started it, so the record does not depend on that
 * process. Its command line holds `exit`, which tells its process apart from any other.
 */
export const recordingExit = (argv: readonly string[], exit: string) => [
  "/bin/sh",
  "-c",
  RECORD_EXIT,
  "devbox-run",
  exit,
  ...argv,
];

/**
 * The checkout a devbox started as `bun <checkout>/packages/cli/src/cli.ts` runs from. A compiled
 * devbox runs from no checkout.
 */
export const checkoutOf = (self: readonly string[]) => {
  const [, script, ...rest] = self;

  return script === undefined || rest.length > 0
    ? Option.none<string>()
    : Option.some(path.resolve(path.dirname(script), "../../.."));
};

const MOVED_FROM = path.join("apps", "cli", "src", "cli.ts");
const MOVED_TO = path.join("packages", "cli", "src", "cli.ts");

/**
 * The command that starts this devbox again: the runtime and the script it was given, or the
 * binary alone when devbox is compiled. A machine set up before the CLI moved starts it through
 * `apps/cli/src/cli.ts`, which only passes on to `packages/cli/src/cli.ts`. This names the new
 * path, so the units the next `devbox up` writes stop going through the old one.
 */
export const selfOf = (exec: string, main: string) => {
  if (!main.endsWith(".ts")) {
    return [exec];
  }

  return [
    exec,
    main.endsWith(`${path.sep}${MOVED_FROM}`)
      ? `${main.slice(0, -MOVED_FROM.length)}${MOVED_TO}`
      : main,
  ];
};

/**
 * The directory through which a process of user `uid` reaches that user's systemd manager:
 * `$XDG_RUNTIME_DIR`, else `/run/user/<uid>` when it exists. A process a login session started has
 * the variable; one a system unit started as the user, with `User=`, does not, though the user's
 * manager answers in that directory all the same while it runs.
 */
export const runtimeDirOf = (
  fromEnv: string | undefined,
  uid: number,
  exists: (dir: string) => boolean
) => {
  if (fromEnv !== undefined && fromEnv !== "") {
    return Option.some(fromEnv);
  }

  const dir = `/run/user/${uid}`;

  return exists(dir) ? Option.some(dir) : Option.none<string>();
};

/** Whether `entry` is `dir` or a directory under it. */
export const isWithin = (dir: string, entry: string) => {
  const relative = path.relative(dir, entry);

  return !relative.startsWith("..") && !path.isAbsolute(relative);
};

const real = (dir: string) => {
  try {
    return realpathSync(dir);
  } catch {
    return path.resolve(dir);
  }
};

/** `searchPath` without its entries at or under `dir`, each seen through the links in its path. */
export const pathOutside = (searchPath: string, dir: string) =>
  searchPath
    .split(path.delimiter)
    .filter((entry) => entry !== "" && !isWithin(real(dir), real(entry)))
    .join(path.delimiter);

const bracketed = (address: string) =>
  address.includes(":") ? `[${address}]` : address;

export class Host extends Context.Service<
  Host,
  {
    readonly hostname: string;
    readonly user: string;
    readonly uid: number;
    /** This process's id. */
    readonly pid: number;
    readonly etc: string;
    readonly path: string;
    readonly self: readonly string[];
    readonly systemd: boolean;
    /** Where this process reaches the user's systemd manager, as `runtimeDirOf` finds it, or none. */
    readonly runtimeDir: Effect.Effect<Option.Option<string>>;
    /** `process.platform`, such as linux or darwin. */
    readonly platform: string;
    /** `process.arch`, such as x64 or arm64. */
    readonly arch: string;
    readonly run: (
      argv: readonly string[],
      options?: RunOptions
    ) => Effect.Effect<Ran>;
    /**
     * Whether `name` is a program on PATH. With `outside`, a PATH entry at or under that directory
     * does not count.
     */
    readonly which: (
      name: string,
      options?: { readonly outside?: string }
    ) => Effect.Effect<boolean>;
    readonly processes: Effect.Effect<readonly Proc[]>;
    readonly spawnDetached: (
      argv: readonly string[],
      options: {
        readonly env: Readonly<Record<string, string>>;
        readonly log: string;
        /** A file the exit code is written to when the command ends, as `recordingExit` does. */
        readonly exit?: string;
        /**
         * A file the command reads as its input, opened before this returns, so the caller may
         * delete it then. Without one, the command reads nothing.
         */
        readonly stdin?: string;
      }
    ) => Effect.Effect<number>;
    readonly stop: (pid: number) => Effect.Effect<void>;
    readonly answers: (port: number, address: string) => Effect.Effect<boolean>;
    /**
     * Load, memory, and the disk that holds `dir`, with CPU and network since the reading before
     * this one.
     */
    readonly vitals: (dir: string) => Effect.Effect<Vitals>;
    readonly readLine: Effect.Effect<string>;
  }
>()("devbox/machine/Host") {
  static readonly layer = Layer.sync(Host, () => ({
    hostname: hostname(),
    user:
      Bun.spawnSync(["id", "-un"]).stdout.toString().trim() ||
      userInfo().username,
    uid: process.getuid?.() ?? userInfo().uid,
    pid: process.pid,
    etc: "/etc",
    path: process.env.PATH ?? "",
    self: selfOf(process.execPath, Bun.main),
    systemd: existsSync("/run/systemd/system"),
    runtimeDir: Effect.sync(() =>
      runtimeDirOf(
        process.env.XDG_RUNTIME_DIR,
        process.getuid?.() ?? userInfo().uid,
        existsSync
      )
    ),
    platform: process.platform,
    arch: process.arch,
    run: (argv, options = {}) =>
      Effect.promise(async () => {
        try {
          const started = performance.now();
          const output = options.inherit === true ? "inherit" : "pipe";

          const child = Bun.spawn([...argv], {
            env: { ...process.env, ...options.env },
            cwd: options.cwd ?? "/",
            stdin:
              options.stdin === undefined
                ? "ignore"
                : new Blob([options.stdin]),
            stdout: output,
            stderr: output,
            timeout: options.timeoutMs,
          });

          const [stdout, stderr, code] = await Promise.all([
            child.stdout ? new Response(child.stdout).text() : "",
            child.stderr ? new Response(child.stderr).text() : "",
            child.exited,
          ]);

          return {
            code: timedOut(options.timeoutMs, started, code) ? TIMED_OUT : code,
            stdout,
            stderr,
          } satisfies Ran;
        } catch (error) {
          return { code: 127, stdout: "", stderr: String(error) } satisfies Ran;
        }
      }),
    which: (name, options) =>
      Effect.sync(() => {
        const searchPath = process.env.PATH ?? "";
        const outside = options?.outside;

        return (
          Bun.which(name, {
            PATH:
              outside === undefined
                ? searchPath
                : pathOutside(searchPath, outside),
          }) !== null
        );
      }),
    processes: Effect.sync(() =>
      existsSync("/proc") ? fromProc() : procsOf(psList())
    ),
    spawnDetached: (argv, { env, log, exit, stdin }) =>
      Effect.sync(() => {
        mkdirSync(path.dirname(log), { recursive: true });
        const fd = openSync(log, "a");
        const input = stdin === undefined ? "ignore" : openSync(stdin, "r");

        const [command = "", ...args] =
          exit === undefined ? argv : recordingExit(argv, exit);

        try {
          const child = spawn(command, args, {
            detached: true,
            cwd: "/",
            stdio: [input, fd, fd],
            env: { ...process.env, ...env },
          });

          child.unref();

          return child.pid ?? 0;
        } finally {
          closeSync(fd);

          if (input !== "ignore") {
            closeSync(input);
          }
        }
      }),
    stop: (pid) =>
      Effect.gen(function* () {
        signal(pid, "SIGTERM");

        for (let i = 0; i < 50 && alive(pid); i += 1) {
          yield* Effect.sleep("200 millis");
        }

        if (alive(pid)) {
          signal(pid, "SIGKILL");
        }
      }),
    answers: (port, address) =>
      Effect.promise(async () => {
        try {
          const response = await fetch(
            `http://${bracketed(address)}:${port}/`,
            {
              redirect: "manual",
              signal: AbortSignal.timeout(2000),
            }
          );

          return response.status < 500;
        } catch {
          return false;
        }
      }),
    vitals: vitalsReader(),
    readLine: Effect.suspend(() => {
      const decoder = new TextDecoder();
      let line = "";

      const sink = new WritableStream<Uint8Array>({
        write: (chunk) => {
          line += decoder.decode(chunk);

          if (line.includes("\n")) {
            throw new Error("read a whole line");
          }
        },
      });

      return Effect.tryPromise(async () => {
        await Bun.file("/dev/tty").stream().pipeTo(sink);
      }).pipe(
        Effect.ignore,
        Effect.map(() => line.split("\n")[0] ?? "")
      );
    }),
  }));
}

const readable = (file: string) => {
  try {
    return readFileSync(file, "utf-8");
  } catch {
    return null;
  }
};

const cpuOfCores = () => {
  const ticks = cpus().map(({ times }) => ({
    busy: times.user + times.nice + times.sys + times.irq,
    total: times.user + times.nice + times.sys + times.irq + times.idle,
  }));

  const total = ticks.reduce((sum, each) => sum + each.total, 0);

  return total > 0
    ? { busy: ticks.reduce((sum, each) => sum + each.busy, 0), total }
    : null;
};

const countersHere = () => {
  const stat = readable("/proc/stat");
  const dev = readable("/proc/net/dev");

  return {
    at: performance.now(),
    cpu: stat === null ? cpuOfCores() : cpuOfStat(stat),
    network: dev === null ? null : networkOfDev(dev),
  } satisfies Counters;
};

const vitalsReader = () => {
  let counted: Counters | null = null;

  return (dir: string) =>
    Effect.sync(() => {
      const disk = (() => {
        try {
          return statfsSync(dir);
        } catch {
          return statfsSync("/");
        }
      })();

      const counters = countersHere();
      const previous = counted;
      counted = counters;

      return vitalsOf(
        {
          load1: loadavg()[0] ?? 0,
          cores: availableParallelism(),
          memory: { total: totalmem(), available: freemem() },
          disk: {
            blocks: disk.blocks,
            free: disk.bfree,
            blockSize: disk.bsize,
          },
          counters,
        },
        previous
      );
    });
};

const fromProc = () =>
  readdirSync("/proc").flatMap((entry) => {
    if (!/^\d+$/u.test(entry)) {
      return [];
    }

    try {
      const argv = readFileSync(`/proc/${entry}/cmdline`, "utf-8")
        .split("\0")
        .slice(0, -1);

      return [{ pid: Number(entry), argv }];
    } catch {
      return [];
    }
  });

const psList = () =>
  Bun.which("ps") === null
    ? ""
    : Bun.spawnSync(["ps", "-axww", "-o", "pid=,args="]).stdout.toString();

/**
 * Processes as `ps -o pid=,args=` lists them, where there is no /proc, as on macOS. Its command
 * lines are split at spaces, so an argument that holds one comes back in pieces.
 */
export const procsOf = (listed: string) =>
  listed.split("\n").flatMap((line) => {
    const trimmed = line.trimStart();
    const space = trimmed.indexOf(" ");
    const pid = Number(trimmed.slice(0, space));

    if (space <= 0 || !Number.isInteger(pid)) {
      return [];
    }

    return [
      {
        pid,
        argv: trimmed
          .slice(space + 1)
          .split(" ")
          .filter((arg) => arg !== ""),
      } satisfies Proc,
    ];
  });

const timedOut = (limit: number | undefined, started: number, code: number) =>
  limit !== undefined && code !== 0 && performance.now() - started >= limit;

const kill = (pid: number, name: NodeJS.Signals | 0) => {
  try {
    process.kill(pid, name);

    return true;
  } catch {
    return false;
  }
};

const alive = (pid: number) => kill(pid, 0);

const signal = (pid: number, name: NodeJS.Signals) => {
  if (!kill(-pid, name)) {
    kill(pid, name);
  }
};
