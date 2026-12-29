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
import { lchown, statfs } from "node:fs/promises";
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
import { setTimeout as delay } from "node:timers/promises";

import { Context, Effect, Layer, Option, Result } from "effect";
import type { Scope } from "effect";
import { constVoid } from "effect/Function";

import {
  bootedAtOfStat,
  bootedAtOfSysctl,
  cpuOfStat,
  measure,
  networkOfDev,
} from "./vitals.ts";
import type { Counters, Measured, Vitals } from "./vitals.ts";

export interface Ran {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface RunOptions {
  readonly env?: Readonly<Record<string, string>>;
  readonly cwd?: string;
  readonly stdin?: string;
  /** Whether what it prints goes to this process's own output: all of it, or its stdout alone. */
  readonly inherit?: boolean | "stdout";
  readonly timeoutMs?: number;
  /**
   * The most bytes of each of stdout and stderr to read. Once either reaches it, reading stops and
   * the command is killed, so it never holds more.
   */
  readonly limitBytes?: number;
}

/**
 * How long `run` goes on reading a command's output after the command exits. What it wrote before
 * it exited is in the pipe by then, so only a process it left behind that holds the pipe open is cut
 * off, and `run` returns rather than waiting on that process.
 */
export const READ_AFTER_EXIT_MS = 1000;

const readUpTo = async (
  stream: ReadableStream<Uint8Array>,
  limit: number,
  overflowed: () => void,
  stop: Promise<void>
) => {
  const reader = stream.getReader();
  const stopped = stop.then(() => null);
  const chunks: Uint8Array[] = [];

  const readFrom = async (left: number) => {
    const read = await Promise.race([reader.read(), stopped]);

    if (read === null || read.done) {
      return;
    }

    chunks.push(read.value.subarray(0, left));
    const rest = left - Math.min(left, read.value.length);

    if (rest === 0) {
      overflowed();

      return;
    }

    await readFrom(rest);
  };

  await readFrom(limit);
  await reader.cancel().catch(() => null);

  return new TextDecoder().decode(Buffer.concat(chunks));
};

/** How long a command `run` stops has to end by itself before it is killed. */
export const KILL_AFTER_MS = 5000;

const GIVE_UP_MS = 1000;

const KILLED = 137;

const NOT_FOUND = 127;

const pipeUnless = (inherited: boolean) => (inherited ? "inherit" : "pipe");

const stopper = (child: Bun.Subprocess) => {
  const gone = Promise.withResolvers<number>();
  let timer: NodeJS.Timeout | undefined;

  const stop = () => {
    if (timer !== undefined) {
      return;
    }

    child.kill();
    timer = setTimeout(() => {
      child.kill("SIGKILL");
      timer = setTimeout(() => {
        gone.resolve(KILLED);
      }, GIVE_UP_MS);
    }, KILL_AFTER_MS);
  };

  const exited = Promise.race([child.exited, gone.promise]).finally(() => {
    clearTimeout(timer);
  });

  return { stop, exited };
};

/** A command `talkTo` runs. */
export interface Talking {
  /** Writes `text` to what it reads. One that has ended gets nothing. */
  readonly say: (text: string) => Effect.Effect<void>;
  /** The code it exited with, once it has and `hear` was given all it printed. */
  readonly ended: Effect.Effect<number>;
}

const HELD = [
  "exec 4<&0 </dev/null",
  "{",
  "  trap '' TERM",
  "  read -r _ <&3",
  '  kill -s TERM -- "-$$"',
  "  sleep 2",
  '  kill -s KILL -- "-$$"',
  "} >/dev/null 2>&1 4<&- &",
  "exec 3<&-",
  '"$@" <&4 4<&-',
].join("\n");

const HELD_MS = 2000;

/**
 * Runs `argv` in a process group of its own, under a shell that ends the group once a pipe from this
 * process closes. The kernel closes it however this process ends, so a command that would wait for
 * an answer forever does not outlive the one that would give it.
 */
export const talkTo: Host["Service"]["talkTo"] = (argv, { env, hear }) =>
  Effect.map(
    Effect.acquireRelease(
      Effect.sync(() => {
        const child = spawn("/bin/sh", ["-c", HELD, "devbox-talk", ...argv], {
          cwd: "/",
          detached: true,
          env: { ...process.env, ...env },
          stdio: ["pipe", "pipe", "pipe", "pipe"],
        });

        const gone = Promise.withResolvers<number>();
        const closed = Promise.withResolvers<null>();

        for (const stream of [child.stdout, child.stderr]) {
          stream?.setEncoding("utf-8").on("data", (text: string) => {
            hear(text);
          });
        }

        for (const stream of child.stdio) {
          stream?.on("error", constVoid);
        }

        child.on("error", () => {
          gone.resolve(NOT_FOUND);
        });
        child.on("exit", (code) => {
          gone.resolve(code ?? KILLED);
        });
        child.on("close", () => {
          closed.resolve(null);
        });

        return { child, closed: closed.promise, gone: gone.promise };
      }),
      ({ child, gone }) =>
        Effect.promise(async () => {
          const { pid } = child;

          if (pid === undefined) {
            return;
          }

          kill(-pid, "SIGTERM");
          await Promise.race([gone, delay(HELD_MS, undefined, { ref: false })]);
          kill(-pid, "SIGKILL");
        })
    ),
    ({ child, closed, gone }) => ({
      say: (text) =>
        Effect.sync(() => {
          child.stdin?.write(text);
        }),
      ended: Effect.promise(async () => {
        const code = await gone;
        await Promise.race([
          closed,
          delay(READ_AFTER_EXIT_MS, undefined, { ref: false }),
        ]);

        return code;
      }),
    })
  );

const exitedAWhile = async (exited: Promise<number>) => {
  await exited;
  await delay(READ_AFTER_EXIT_MS, undefined, { ref: false });
};

/** The code of a command `run` stopped at its `timeoutMs`, whatever it exited with: `docker exec` exits with 0 then. */
export const TIMED_OUT = 124;

/** A filesystem's size and what is used of it, in bytes. */
export interface DiskBytes {
  readonly total: number;
  readonly used: number;
}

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
 * How a unit starts the devbox `self` names. A user unit starts in the home, and Bun reads a `.env`
 * and a `bunfig.toml` there unless it is told not to.
 */
export const unitCommand = (self: readonly string[]) => {
  const [bun = "", ...script] = self;

  return script.length === 0
    ? self
    : [bun, "--no-env-file", "--config=/dev/null", ...script];
};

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
    /**
     * The directory the machine's own files are under, such as `proc`: `/`, or the fake machine's
     * directory in a test.
     */
    readonly rootDir: string;
    readonly path: string;
    readonly self: readonly string[];
    readonly systemd: boolean;
    /** Where this process reaches the user's systemd manager, as `runtimeDirOf` finds it, or none. */
    readonly runtimeDir: Effect.Effect<Option.Option<string>>;
    /** `process.platform`, such as linux or darwin. */
    readonly platform: string;
    /** `process.arch`, such as x64 or arm64. */
    readonly arch: string;
    /**
     * Runs `argv` and gives how it exited and what it printed: what it printed by
     * `READ_AFTER_EXIT_MS` after it exited, and at most `limitBytes` of each stream. One past its
     * `timeoutMs` that does not stop when asked is killed, and `run` returns even where the kernel
     * cannot end it, as one that waits on a dead disk.
     */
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
    /**
     * Starts `argv`, which a person has to answer, and gives `hear` what it prints as it comes. It and
     * all it started end with the scope, and with this process, however that ends.
     */
    readonly talkTo: (
      argv: readonly string[],
      options: {
        readonly env: Readonly<Record<string, string>>;
        readonly hear: (text: string) => void;
      }
    ) => Effect.Effect<Talking, never, Scope.Scope>;
    readonly stop: (pid: number) => Effect.Effect<void>;
    readonly answers: (port: number, address: string) => Effect.Effect<boolean>;
    /**
     * Load, memory, and the disk that holds `dir`, with CPU and network since the reading before
     * this one, and when the machine booted: on Linux from `/proc/stat`, on macOS from `sysctl`.
     */
    readonly vitals: (dir: string) => Effect.Effect<Vitals>;
    /**
     * The bytes of the filesystem of type `fs` mounted at `mount`, or none where it cannot be read.
     * One on a disk of this machine, or whose type nobody gives, is read on one of the runtime's
     * threads, one at a time. Any other, such as a network share, is read by a `stat` of its own,
     * so one that hangs holds no thread every other file read needs. An ask while one for the same
     * mount is still out joins it.
     */
    readonly diskOf: (
      mount: string,
      fs?: string
    ) => Effect.Effect<Option.Option<DiskBytes>>;
    /**
     * Gives `file` to `uid` and `gid` without following a link at it, as `lchown` does, and says
     * whether it could. Only root gives a file to another user.
     */
    readonly lchown: (
      file: string,
      uid: number,
      gid: number
    ) => Effect.Effect<boolean>;
    readonly readLine: Effect.Effect<string>;
  }
>()("devbox/machine/Host") {
  static readonly layer = Layer.sync(Host, () => ({
    talkTo,
    hostname: hostname(),
    user:
      Bun.spawnSync(["id", "-un"]).stdout.toString().trim() ||
      userInfo().username,
    uid: process.getuid?.() ?? userInfo().uid,
    pid: process.pid,
    etc: "/etc",
    rootDir: "/",
    path: process.env.PATH ?? "",
    self: Bun.main.endsWith(".ts")
      ? [process.execPath, Bun.main]
      : [process.execPath],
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
          const child = Bun.spawn([...argv], {
            env: { ...process.env, ...options.env },
            cwd: options.cwd ?? "/",
            stdin:
              options.stdin === undefined
                ? "ignore"
                : new Blob([options.stdin]),
            stdout: pipeUnless(Boolean(options.inherit)),
            stderr: pipeUnless(options.inherit === true),
          });

          const { stop: kill, exited } = stopper(child);
          let isLate = false;

          const clock =
            options.timeoutMs === undefined
              ? undefined
              : setTimeout(() => {
                  isLate = true;
                  kill();
                }, options.timeoutMs);

          const ended = exited.then((code) => {
            clearTimeout(clock);

            return isLate ? TIMED_OUT : code;
          });

          const stop = exitedAWhile(exited);

          const limit = options.limitBytes ?? Infinity;

          const [stdout, stderr, code] = await Promise.all([
            child.stdout ? readUpTo(child.stdout, limit, kill, stop) : "",
            child.stderr ? readUpTo(child.stderr, limit, kill, stop) : "",
            ended,
          ]);

          return { code, stdout, stderr } satisfies Ran;
        } catch (error) {
          return {
            code: NOT_FOUND,
            stdout: "",
            stderr: String(error),
          } satisfies Ran;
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
    diskOf: diskReader(),
    lchown: (file, uid, gid) =>
      Effect.promise(async () => {
        try {
          await lchown(file, uid, gid);

          return true;
        } catch {
          return false;
        }
      }),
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

export const firstLine = (text: string) => text.trim().split("\n")[0] ?? "";

/** The short commit `checkout` is at, or why git could not say. */
export const headOf = (checkout: string) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const ran = yield* host.run([
      "git",
      "-C",
      checkout,
      "rev-parse",
      "--short",
      "HEAD",
    ]);

    return ran.code === 0
      ? Result.succeed(ran.stdout.trim())
      : Result.fail(firstLine(ran.stderr) || `git exited with ${ran.code}`);
  });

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

const bootedAtHere = () => {
  const stat = readable("/proc/stat");

  if (stat !== null) {
    return bootedAtOfStat(stat);
  }

  if (process.platform !== "darwin") {
    return null;
  }

  try {
    const ran = Bun.spawnSync(["/usr/sbin/sysctl", "-n", "kern.boottime"]);

    return ran.exitCode === 0 ? bootedAtOfSysctl(ran.stdout.toString()) : null;
  } catch {
    return null;
  }
};

const vitalsReader = () => {
  let last: Measured | null = null;
  let bootedAt: string | null | undefined;

  return (dir: string) =>
    Effect.sync(() => {
      const disk = (() => {
        try {
          return statfsSync(dir);
        } catch {
          return statfsSync("/");
        }
      })();

      const measured = measure(
        {
          load1: loadavg()[0] ?? 0,
          cores: availableParallelism(),
          memory: { total: totalmem(), available: freemem() },
          disk: {
            blocks: disk.blocks,
            free: disk.bfree,
            blockSize: disk.bsize,
          },
          counters: countersHere(),
        },
        last
      );

      ({ last } = measured);

      if (bootedAt === undefined) {
        bootedAt = bootedAtHere();
      }

      return { ...measured.vitals, bootedAt } satisfies Vitals;
    });
};

const bytesOf = (blocks: number, free: number, size: number) =>
  Option.liftPredicate(
    {
      total: blocks * size,
      used: Math.max(0, blocks - free) * size,
    } satisfies DiskBytes,
    ({ total, used }) => Number.isFinite(total + used)
  );

const LOCAL = new Set([
  "bcachefs",
  "btrfs",
  "exfat",
  "ext2",
  "ext3",
  "ext4",
  "f2fs",
  "jfs",
  "ntfs3",
  "reiserfs",
  "ufs",
  "vfat",
  "xfs",
  "zfs",
]);

const STAT = ["stat", "-f", "-c", "%b %f %S", "--"];

const STATED = /^(?<blocks>\d+) (?<free>\d+) (?<size>\d+)$/u;

const statedBy = async (mount: string) => {
  const child = Bun.spawn([...STAT, mount], {
    cwd: "/",
    env: { ...process.env, LC_ALL: "C" },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "ignore",
  });

  child.unref();
  const said = await new Response(child.stdout).text();
  const found = STATED.exec(said.trim())?.groups;

  return found === undefined
    ? Option.none<DiskBytes>()
    : bytesOf(Number(found.blocks), Number(found.free), Number(found.size));
};

const statfsAfter = async (before: Promise<unknown>, mount: string) => {
  await before;
  const { blocks, bfree, bsize } = await statfs(mount);

  return bytesOf(blocks, bfree, bsize);
};

const diskReader = () => {
  const asking = new Map<string, Promise<Option.Option<DiskBytes>>>();
  let local: Promise<unknown> = Promise.resolve();

  const askLocal = async (mount: string) => {
    const asked = statfsAfter(local, mount);
    local = asked.catch(() => null);

    return await asked;
  };

  const ask = async (mount: string, fs: string | undefined) => {
    const out = asking.get(mount);

    if (out !== undefined) {
      return await out;
    }

    const asked = (
      fs === undefined || LOCAL.has(fs) ? askLocal(mount) : statedBy(mount)
    )
      .catch(() => Option.none<DiskBytes>())
      .finally(() => {
        asking.delete(mount);
      });

    asking.set(mount, asked);

    return await asked;
  };

  return (mount: string, fs?: string) =>
    Effect.promise(async () => await ask(mount, fs));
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
