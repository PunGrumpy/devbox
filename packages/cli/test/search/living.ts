import {
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { setImmediate } from "node:timers/promises";

import { databasesHere } from "@devbox/daemon/databases/databases.ts";
import type { Databases } from "@devbox/daemon/databases/databases.ts";
import { VISITOR_PORTS } from "@devbox/daemon/deploy/files.ts";
import { JAIL_UNIT } from "@devbox/daemon/deploy/jail.ts";
import { projectsHere } from "@devbox/daemon/deploy/projects.ts";
import type { Asking, Projects } from "@devbox/daemon/deploy/projects.ts";
import { Host, TIMED_OUT } from "@devbox/machine/host.ts";
import type { Ran } from "@devbox/machine/host.ts";
import { Http } from "@devbox/machine/http.ts";
import {
  Clock,
  Duration,
  Effect,
  Fiber,
  FileSystem,
  Layer,
  PlatformError,
} from "effect";
import type { Result } from "effect";
import { constVoid } from "effect/Function";

import type { Server } from "../support/projects.ts";
import { capture, daemonLayer } from "../support/run.ts";
import { makeClocks } from "./clocks.ts";
import { noSpace } from "./process.ts";
import type { Random } from "./search.ts";

const TURNS_BEFORE_QUIET = 3;

const LOOKS_MS = 150_000;

const MOST_LOOKS = 18;

const KILLED = Effect.die("killed");

type Run = Host["Service"]["run"];

type Argv = Parameters<Run>[0];

type RunOptions = Parameters<Run>[1];

/** What devboxd answered to one ask, or null while it has not, or died before it could. */
export interface Asked<A> {
  answer: Result.Result<A, { readonly status: number }> | null;
}

interface Dies {
  readonly word: string;
  readonly after: boolean;
}

interface World {
  diesIn: number | null;
  diesAt: Dies | null;
  goesOn: boolean;
  isFull: boolean;
  slowMs: number;
  slowFor: number;
  pullMs: number;
  keepsTags: boolean;
}

/**
 * What goes wrong on a machine, whatever is asked of it. devboxd dies after so many `things` it does,
 * or before or after the next command with `word` in it, `rename` being the end of a write. Where
 * docker `goesOn`, it does what devboxd had it do all the same. While restic keeps tags, it gives no
 * snapshot another one and ends well.
 */
export type Trouble =
  | {
      readonly do: "dies in";
      readonly things: number;
      readonly goesOn: boolean;
    }
  | {
      readonly do: "dies at";
      readonly word: string;
      readonly after: boolean;
      readonly goesOn: boolean;
    }
  | { readonly do: "dies"; readonly goesOn: boolean }
  | {
      readonly do: "docker is slow";
      readonly ms: number;
      readonly times: number;
    }
  | { readonly do: "a pull is long"; readonly ms: number }
  | { readonly do: "restic keeps tags"; readonly keeps: boolean }
  | { readonly do: "docker is down"; readonly down: boolean }
  | { readonly do: "disk is full"; readonly full: boolean }
  | { readonly do: "clock is set"; readonly ms: number };

const MINUTE_MS = 60_000;

const HOUR_MS = 60 * MINUTE_MS;

const KINDS = [
  "dies in",
  "dies at",
  "dies at",
  "dies at",
  "dies at",
  "dies",
  "docker is slow",
  "docker is slow",
  "a pull is long",
  "restic keeps tags",
  "docker is down",
  "disk is full",
  "clock is set",
] as const satisfies readonly Trouble["do"][];

/** Makes a `Trouble` from a seed, one that dies at a command at one with a word of `words` in it. */
export const troubleAt = (words: readonly [string, ...string[]]) => {
  const troubles: Readonly<Record<Trouble["do"], (random: Random) => Trouble>> =
    {
      "dies in": (random) => ({
        do: "dies in",
        things: random.int(60),
        goesOn: random.chance(0.5),
      }),
      "dies at": (random) => ({
        do: "dies at",
        word: random.pick(words),
        after: random.chance(0.5),
        goesOn: random.chance(0.5),
      }),
      dies: (random) => ({ do: "dies", goesOn: random.chance(0.5) }),
      "docker is slow": (random) => ({
        do: "docker is slow",
        ms: random.pick([2000, 16_000, 40_000, 70_000]),
        times: 1 + random.int(12),
      }),
      "a pull is long": (random) => ({
        do: "a pull is long",
        ms: random.pick([10 * MINUTE_MS, 25 * MINUTE_MS]),
      }),
      "restic keeps tags": (random) => ({
        do: "restic keeps tags",
        keeps: random.chance(0.6),
      }),
      "docker is down": (random) => ({
        do: "docker is down",
        down: random.chance(0.6),
      }),
      "disk is full": (random) => ({
        do: "disk is full",
        full: random.chance(0.6),
      }),
      "clock is set": (random) => ({
        do: "clock is set",
        ms: random.pick([-24 * HOUR_MS, -HOUR_MS, 0, HOUR_MS, 24 * HOUR_MS]),
      }),
    };

  return (random: Random) => troubles[random.pick(KINDS)](random);
};

interface Late {
  readonly isJail: boolean;
  readonly forget: () => void;
}

interface Life {
  readonly projects: Projects;
  readonly databases: Databases;
  readonly fork: (effect: Effect.Effect<void>) => void;
}

const onDisk = <A>(method: string, file: string, then: () => A) =>
  Effect.try({
    try: then,
    catch: (cause) =>
      PlatformError.systemError({
        _tag:
          cause instanceof Error && "code" in cause && cause.code === "ENOENT"
            ? "NotFound"
            : "Unknown",
        module: "FileSystem",
        pathOrDescriptor: file,
        cause,
        method,
      }),
  });

const isJailed = (argv: Argv) => argv.includes(`--unit=${JAIL_UNIT}`);

const isDocker = (argv: Argv) =>
  argv[0] === "docker" || (argv[0] === "/bin/sh" && argv.includes("docker"));

const isPull = (argv: Argv) => isDocker(argv) && argv.includes("pull");

const isTag = (argv: Argv) => argv[0] === "restic" && argv[1] === "tag";

const isSlow = (argv: Argv) =>
  isDocker(argv) || isJailed(argv) || argv[0] === "restic";

/**
 * devboxd's projects and databases on the fake machine, on a clock of its own. It may die between any
 * two things it does to the machine, and starts again once time passes or someone asks it something.
 * What docker is slow at and outlasts its limit is given up on and done all the same, late. `ran`
 * hears of each command as it ends, and `read` of each file as devboxd reads it. `calmFor` is how
 * long devboxd has run with a docker that answers at once, but for a pull. A long pull ends with the
 * devboxd that asked for it, as docker gives up one whose client went.
 */
export const living = (
  { docker, etc, m, state }: Server,
  at: number,
  ran: (argv: Argv, how: Ran) => void,
  read: (file: string) => void = constVoid
) => {
  const clocks = makeClocks(at);
  const { err, out, output } = capture();
  const late = new Set<Late>();

  const world: World = {
    diesAt: null,
    diesIn: null,
    goesOn: false,
    isFull: false,
    keepsTags: false,
    pullMs: 0,
    slowFor: 0,
    slowMs: 0,
  };

  let inFlight = 0;
  let did = 0;
  let calmFrom = 0;

  const quiet: (left?: number) => Promise<void> = async (
    left = TURNS_BEFORE_QUIET
  ) => {
    const before = did;
    await setImmediate();

    if (inFlight > 0 || did !== before) {
      await quiet();
    } else if (left > 1) {
      await quiet(left - 1);
    }
  };

  const counted = <A, E, R>(then: Effect.Effect<A, E, R>) =>
    Effect.suspend(() => {
      inFlight += 1;

      return Effect.ensuring(
        then,
        Effect.sync(() => {
          inFlight -= 1;
          did += 1;
        })
      );
    });

  const now = (argv: Argv, options: RunOptions) =>
    counted(
      Effect.tap(m.host.run(argv, options), (how) =>
        Effect.sync(() => {
          ran(argv, how);
        })
      )
    );

  const isJailBusy = () => [...late].some((each) => each.isJail);

  const goOn = (ms: number, argv: Argv, options: RunOptions) => {
    const one: Late = {
      isJail: isJailed(argv),
      forget: clocks.at(ms, () => {
        late.delete(one);
        Effect.runFork(now(argv, options));
      }),
    };

    late.add(one);
  };

  const stopJail = () => {
    for (const one of late) {
      if (one.isJail) {
        one.forget();
        late.delete(one);
      }
    }
  };

  const begin = () => {
    const dying = new Set<() => void>();
    let isDead = false;

    const alive = <A, E, R>(then: Effect.Effect<A, E, R>) =>
      Effect.suspend(() => (isDead ? KILLED : then));

    const waits = (ms: number, killed: (left: number) => void) =>
      alive(
        Effect.callback<null>((resume) => {
          const due = clocks.steady() + ms;

          const dies = () => {
            killed(due - clocks.steady());
            resume(KILLED);
          };

          const forget = clocks.at(ms, () => {
            dying.delete(dies);
            did += 1;
            resume(Effect.succeed(null));
          });

          dying.add(dies);

          return Effect.sync(() => {
            dying.delete(dies);
            forget();
          });
        })
      );

    const diesNow = (words: readonly string[], after: boolean) => {
      const { diesAt } = world;

      if (diesAt?.after === after && words.includes(diesAt.word)) {
        world.diesAt = null;
        isDead = true;
      }
    };

    const dyingAt = <A, E, R>(
      words: readonly string[],
      then: Effect.Effect<A, E, R>
    ) =>
      Effect.suspend(() => {
        diesNow(words, false);

        return isDead
          ? KILLED
          : Effect.tap(then, () => {
              diesNow(words, true);

              return isDead ? KILLED : Effect.void;
            });
      });

    const acts = <A, E, R>(then: Effect.Effect<A, E, R>) =>
      Effect.suspend(() => {
        if (world.diesIn !== null && !isDead) {
          world.diesIn -= 1;
          isDead = world.diesIn < 0;
        }

        if (isDead) {
          world.diesIn = null;

          return KILLED;
        }

        did += 1;

        return then;
      });

    const reads = <A, E, R>(then: Effect.Effect<A, E, R>) =>
      alive(counted(then));

    const writes = <A, R>(
      file: string,
      then: Effect.Effect<A, PlatformError.PlatformError, R>
    ) =>
      acts(
        Effect.suspend(() =>
          world.isFull
            ? Effect.fail(noSpace("writeFileString", file))
            : counted(then)
        )
      );

    const disk = Layer.effect(
      FileSystem.FileSystem,
      Effect.map(FileSystem.FileSystem, (fs) => ({
        ...fs,
        exists: (file) => reads(onDisk("exists", file, () => existsSync(file))),
        stat: (...asked) => reads(fs.stat(...asked)),
        realPath: (...asked) => reads(fs.realPath(...asked)),
        readFile: (...asked) => reads(fs.readFile(...asked)),
        readFileString: (file) =>
          reads(
            onDisk("readFileString", file, () => {
              read(file);

              return readFileSync(file, "utf-8");
            })
          ),
        readDirectory: (dir, options) =>
          reads(
            options?.recursive === true
              ? fs.readDirectory(dir, options)
              : onDisk("readDirectory", dir, () => readdirSync(dir))
          ),
        makeDirectory: (...asked) => acts(counted(fs.makeDirectory(...asked))),
        chmod: (...asked) => acts(counted(fs.chmod(...asked))),
        remove: (file, options) =>
          acts(
            counted(
              onDisk("remove", file, () => {
                rmSync(file, options);
              })
            )
          ),
        rename: (from, to) =>
          acts(
            dyingAt(
              ["rename"],
              counted(
                onDisk("rename", from, () => {
                  renameSync(from, to);
                })
              )
            )
          ),
        writeFileString: (file, text, options) => {
          const puts = (what: string, how?: typeof options) =>
            onDisk("writeFileString", file, () => {
              writeFileSync(file, what, how);
            });

          return options?.flag === "a"
            ? writes(file, puts(text, options))
            : Effect.andThen(
                acts(counted(puts("", options))),
                writes(file, puts(text))
              );
        },
      }))
    );

    const slowly = (argv: Argv, options: RunOptions) => {
      const { slowMs: ms } = world;
      const limit = options?.timeoutMs ?? Number.POSITIVE_INFINITY;
      world.slowFor -= 1;
      calmFrom = clocks.steady() + ms;

      const waited = waits(Math.min(ms, limit), (left) => {
        if ((world.goesOn && isDocker(argv)) || isJailed(argv)) {
          goOn(left + Math.max(0, ms - limit), argv, options);
        }
      });

      return Effect.andThen(
        waited,
        Effect.suspend(() => {
          if (ms < limit) {
            return now(argv, options);
          }

          if (isDocker(argv) || isJailed(argv)) {
            goOn(ms - limit, argv, options);
          }

          return Effect.succeed({ code: TIMED_OUT, stdout: "", stderr: "" });
        })
      );
    };

    const run: Run = (argv, options) =>
      acts(
        dyingAt(
          argv,
          Effect.suspend(() => {
            if (argv[0] === "systemctl" && argv.includes(JAIL_UNIT)) {
              stopJail();
            }

            if (isJailed(argv) && isJailBusy()) {
              return Effect.succeed({
                code: 1,
                stdout: "",
                stderr: `Unit ${JAIL_UNIT} was already loaded`,
              });
            }

            if (world.keepsTags && isTag(argv)) {
              return counted(
                Effect.succeed({
                  code: 0,
                  stderr: "",
                  stdout: "no snapshots were modified\n",
                })
              );
            }

            if (world.pullMs > 0 && isPull(argv)) {
              const { pullMs } = world;
              world.pullMs = 0;

              return Effect.andThen(
                waits(pullMs, constVoid),
                Effect.suspend(() => now(argv, options))
              );
            }

            return world.slowFor > 0 && isSlow(argv)
              ? slowly(argv, options)
              : now(argv, options);
          })
        )
      );

    const layer = Layer.mergeAll(
      disk,
      Layer.succeed(Host, { ...m.host, run }),
      Layer.succeed(Http, {
        ...m.http,
        request: (...asked) => acts(m.http.request(...asked)),
      })
    ).pipe(Layer.provideMerge(daemonLayer(m, output, { HOME: m.home })));

    const clock: Clock.Clock = {
      ...clocks.clock,
      sleep: (duration) => {
        const ms = Duration.toMillis(duration);

        return ms > 0 ? Effect.asVoid(waits(ms, constVoid)) : Effect.yieldNow;
      },
    };

    const up = Promise.withResolvers<Life | null>();

    const fiber = Effect.runFork(
      Effect.gen(function* () {
        const context = yield* Effect.context();

        const projects = yield* projectsHere({
          etc,
          state,
          ports: VISITOR_PORTS,
        });

        const databases = yield* databasesHere({ etc, state }, projects);

        up.resolve({
          projects,
          databases,
          fork: (effect) => {
            Effect.runForkWith(context)(Effect.uninterruptible(effect));
          },
        });

        return yield* Effect.never;
      }).pipe(
        Effect.scoped,
        Effect.provide(layer),
        Effect.provideService(Clock.Clock, clock)
      )
    );

    const ended = Effect.runPromise(Fiber.await(fiber));

    fiber.addObserver(() => {
      up.resolve(null);
    });

    const allDie: () => Promise<void> = async () => {
      const [dies] = dying;

      if (dies !== undefined) {
        dying.delete(dies);
        dies();
        await allDie();
      }
    };

    return {
      isDead: () => isDead,
      up: up.promise,
      end: async () => {
        isDead = true;
        await allDie();
        fiber.interruptUnsafe();
        await quiet();
        await allDie();
        await ended;
        await quiet();
      },
    };
  };

  let one: ReturnType<typeof begin> | null = null;
  let life: Life | null = null;

  const stop = async () => {
    await one?.end();
    one = null;
    life = null;
  };

  const start = async () => {
    one = begin();
    calmFrom = Math.max(calmFrom, clocks.steady());
    life = await one.up;
    await settle();
  };

  const stopDead = async () => {
    await quiet();

    if (one?.isDead() === true) {
      await stop();
    }
  };

  const settle: () => Promise<void> = async () => {
    await stopDead();

    if (one === null) {
      await start();
    }
  };

  const ask = async <A>(what: (life: Life) => Asking<A>) => {
    const asked: Asked<A> = { answer: null };
    await settle();

    life?.fork(
      Effect.map(
        Effect.suspend(() => (life === null ? Effect.never : what(life))),
        (answer) => {
          asked.answer = answer;
        }
      )
    );

    await stopDead();

    return asked;
  };

  const pass = async (ms: number) => {
    await settle();
    await clocks.pass(ms, settle);
  };

  const goesWrong = async (trouble: Trouble) => {
    switch (trouble.do) {
      case "dies in": {
        world.diesIn = trouble.things;
        world.goesOn = trouble.goesOn;
        break;
      }

      case "dies at": {
        world.diesAt = trouble;
        world.goesOn = trouble.goesOn;
        break;
      }

      case "dies": {
        world.goesOn = trouble.goesOn;
        await stop();
        break;
      }

      case "docker is slow": {
        world.slowMs = trouble.ms;
        world.slowFor = trouble.times;
        break;
      }

      case "a pull is long": {
        world.pullMs = trouble.ms;
        break;
      }

      case "restic keeps tags": {
        world.keepsTags = trouble.keeps;
        break;
      }

      case "docker is down": {
        docker.answers = !trouble.down;
        calmFrom = Math.max(calmFrom, clocks.steady());
        break;
      }

      case "disk is full": {
        world.isFull = trouble.full;
        break;
      }

      case "clock is set": {
        clocks.set(trouble.ms);
        break;
      }

      default: {
        return trouble satisfies never;
      }
    }
  };

  const passUntil: (
    isDone: () => Promise<boolean> | boolean,
    left?: number
  ) => Promise<boolean> = async (isDone, left = MOST_LOOKS) => {
    await pass(LOOKS_MS);

    return (
      (await isDone()) || (left > 1 && (await passUntil(isDone, left - 1)))
    );
  };

  const heals = async (isBusy: () => boolean) => {
    docker.answers = true;
    world.isFull = false;
    world.keepsTags = false;
    world.pullMs = 0;
    world.slowFor = 0;
    calmFrom = Math.max(calmFrom, clocks.steady());
    world.diesIn = null;
    world.diesAt = null;
    await passUntil(() => !isBusy());
    await pass(LOOKS_MS);
  };

  const calmFor = () => (docker.answers ? clocks.steady() - calmFrom : 0);

  return {
    ask,
    calmFor,
    clocks,
    err,
    goesWrong,
    heals,
    out,
    pass,
    passUntil,
    start,
    stop,
  };
};

const MOST_UNSEEN_MS = 5 * MINUTE_MS;

/**
 * Whether devboxd leaves something it keeps alone for longer than any step but a pull takes. `ran` is
 * given each command, which looks at a thing where it names `label` and the thing. `saw` is told of a
 * thing devboxd looked at any other way.
 */
export const looksAt = (
  label: string,
  { calmFor, clocks }: Pick<ReturnType<typeof living>, "calmFor" | "clocks">
) => {
  const seen = new Map<string, number>();

  const saw = (name: string) => {
    seen.set(name, clocks.steady());
  };

  return {
    saw,
    ran: (argv: Argv) => {
      const found = argv.find((word) => word.startsWith(`label=${label}=`));

      if (found !== undefined) {
        saw(found.slice(`label=${label}=`.length));
      }
    },
    isLate: (name: string) => {
      const at = seen.get(name) ?? clocks.steady();
      seen.set(name, at);

      return Math.min(calmFor(), clocks.steady() - at) > MOST_UNSEEN_MS;
    },
  };
};
